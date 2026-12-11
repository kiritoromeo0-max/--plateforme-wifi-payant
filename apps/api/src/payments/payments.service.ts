import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AccessPassStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PurchaseStatus,
} from '@prisma/client';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { CinetPayPaymentProvider } from './cinetpay-payment-provider';
import { MockPaymentProvider } from './mock-payment-provider';
import type { PaymentProvider as PaymentProviderAdapter, PaymentMethod as PaymentMethodName, ProviderPaymentStatus } from './payment-provider';
import { PrismaService } from '../prisma/prisma.service';
import { generateReceiptPdf } from './receipt-pdf';

interface PaymentPage {
  page: number;
  pageSize: number;
  status?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  provider?: PaymentProvider;
  q?: string;
  from?: string;
  to?: string;
  sortBy?: 'createdAt' | 'confirmedAt' | 'amount';
  order?: 'asc' | 'desc';
  minAmount?: number;
  maxAmount?: number;
}

const adminPaymentInclude = {
  purchase: {
    select: {
      id: true,
      planNameSnapshot: true,
      customer: { select: { id: true, identifier: true, phone: true } },
      accessPass: { select: { id: true, status: true } },
    },
  },
  events: {
    orderBy: { receivedAt: 'desc' },
    take: 100,
    select: {
      id: true,
      providerStatus: true,
      eventType: true,
      signatureVerified: true,
      receivedAt: true,
      processedAt: true,
      processingStatus: true,
    },
  },
} satisfies Prisma.PaymentInclude;

type AdminPaymentRow = Prisma.PaymentGetPayload<{ include: typeof adminPaymentInclude }>;

function maskPhone(phone: string | null) {
  return phone ? phone.replace(/\d(?=\d{2})/g, '*') : null;
}

@Injectable()
export class PaymentsService implements OnModuleDestroy {
  private readonly pollTimer: NodeJS.Timeout | null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MockPaymentProvider) private readonly mockProvider: MockPaymentProvider,
    @Inject(CinetPayPaymentProvider) private readonly cinetPayProvider: CinetPayPaymentProvider,
  ) {
    this.pollTimer = this.adapter().name === 'CINETPAY'
      ? setInterval(() => { void this.pollPendingPayments(); }, 60_000)
      : null;
    if (this.pollTimer) this.pollTimer.unref();
  }

  onModuleDestroy() {
    if (this.pollTimer) clearInterval(this.pollTimer);
  }

  private adapter(): PaymentProviderAdapter {
    const liveEnabled = process.env.PAYMENT_LIVE_ENABLED === 'true';
    const provider = process.env.PAYMENT_PROVIDER?.trim().toLowerCase();
    if (liveEnabled && provider === 'cinetpay') return this.cinetPayProvider;
    return this.mockProvider;
  }

  getConfiguration() {
    const live = process.env.PAYMENT_LIVE_ENABLED === 'true' &&
      process.env.PAYMENT_PROVIDER?.trim().toLowerCase() === 'cinetpay';
    return {
      provider: live ? 'CINETPAY' : 'MOCK',
      liveEnabled: live,
      simulationMode: !live,
      currency: 'XOF',
      methods: live ? this.cinetPayProvider.availableMethods : this.mockProvider.availableMethods,
    };
  }

  async initialize(customerId: string, purchaseId: string, paymentMethod: PaymentMethodName) {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id: purchaseId, customerId },
      select: {
        id: true,
        amount: true,
        currency: true,
        status: true,
        createdAt: true,
        planNameSnapshot: true,
      },
    });
    if (!purchase) throw new NotFoundException('Commande introuvable.');
    if (purchase.status !== PurchaseStatus.PENDING) {
      throw new ConflictException('Cette commande n’est plus en attente de paiement.');
    }
    if (purchase.currency !== 'XOF') throw new BadRequestException('La devise de cette commande est invalide.');

    const method = this.toPrismaMethod(paymentMethod);
    const adapter = this.adapter();
    if (!adapter.availableMethods.includes(paymentMethod)) {
      throw new BadRequestException('Ce moyen de paiement n’est pas activé.');
    }
    const idempotencyKey = `purchase:${purchase.id}:method:${paymentMethod}`;

    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.payment.findUnique({
        where: { idempotencyKey },
      });
      if (existing) return this.toCustomerPayment(existing);

      const merchantReference = `WIFI${randomUUID().replace(/-/g, '').slice(0, 26)}`;
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const payment = await transaction.payment.create({
        data: {
          purchaseId: purchase.id,
          provider: adapter.name === 'CINETPAY' ? PaymentProvider.CINETPAY : PaymentProvider.SIMULATED,
          paymentMethod: method,
          merchantTransactionReference: merchantReference,
          externalReference: merchantReference,
          amount: purchase.amount,
          currency: purchase.currency,
          status: PaymentStatus.INITIALIZED,
          idempotencyKey,
          expiresAt,
        },
      });

      await transaction.auditLog.create({
        data: {
          action: 'PAYMENT_INITIALIZED',
          resource: 'Payment',
          resourceId: payment.id,
          details: {
            purchaseId: purchase.id,
            provider: payment.provider,
            paymentMethod,
            amount: purchase.amount,
            currency: purchase.currency,
            liveEnabled: process.env.PAYMENT_LIVE_ENABLED === 'true',
          },
        },
      });
      return this.toCustomerPayment(payment);
    }).then(async (payment) => {
      if (payment.status === 'CONFIRMED') return payment;
      try {
        const publicUrl = process.env.PORTAL_PUBLIC_URL?.trim();
        const baseUrl = publicUrl?.startsWith('https://') ? publicUrl : 'http://localhost:5173/portal';
        const initialized = await adapter.initialize({
          merchantTransactionReference: payment.merchantTransactionReference,
          amount: payment.amount,
          currency: 'XOF',
          paymentMethod,
          customerPhone: null,
          successUrl: `${baseUrl}/payment-result?paymentId=${encodeURIComponent(payment.id)}&result=success`,
          failedUrl: `${baseUrl}/payment-result?paymentId=${encodeURIComponent(payment.id)}&result=failed`,
          notifyUrl: `${this.requirePublicWebhookBase()}/api/webhooks/payments/cinetpay`,
        });
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            providerTransactionId: initialized.providerTransactionId,
            checkoutUrl: initialized.checkoutUrl,
            notifyTokenHash: initialized.notifyToken
              ? createHash('sha256').update(initialized.notifyToken).digest('hex')
              : null,
            status: initialized.status === 'CONFIRMED'
              ? PaymentStatus.UNKNOWN
              : this.toPrismaStatus(initialized.status),
            expiresAt: initialized.expiresAt,
          },
        });
        if (initialized.status === 'CONFIRMED') {
          await this.prisma.auditLog.create({
            data: {
              action: 'PAYMENT_PROVIDER_METADATA_MISMATCH',
              resource: 'Payment',
              resourceId: payment.id,
              details: { provider: adapter.name, reason: 'confirmation_without_status_verification' },
            },
          });
        }
        const updated = await this.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
        return this.toCustomerPayment(updated);
      } catch (reason) {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.UNKNOWN },
        });
        await this.prisma.auditLog.create({
          data: {
            action: 'PAYMENT_PROVIDER_ERROR',
            resource: 'Payment',
            resourceId: payment.id,
            details: { provider: adapter.name, error: 'initialization_failed' },
          },
        });
        throw adapter.handleProviderError(reason);
      }
    });
  }

  async getCustomerPayment(customerId: string, paymentId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, purchase: { customerId } },
      include: { purchase: { select: { id: true, planNameSnapshot: true } } },
    });
    if (!payment) throw new NotFoundException('Transaction introuvable.');
    await this.refreshPayment(payment.id);
    const refreshed = await this.prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: { purchase: { select: { id: true, planNameSnapshot: true } } },
    });
    return this.toCustomerPayment(refreshed);
  }

  async handleWebhook(rawBody: Buffer, headers: Readonly<Record<string, string | undefined>>) {
    const adapter = this.adapter();
    if (adapter.name === 'SIMULATED') throw new ServiceUnavailableException('Les webhooks réels sont désactivés en mode simulation.');
    const verification = await adapter.verifyWebhook(rawBody, headers);
    if (!verification.valid) {
      throw new BadRequestException('Notification de paiement invalide.');
    }
    if (!verification.providerEventId || !verification.merchantTransactionReference) {
      throw new BadRequestException('Notification de paiement incomplète.');
    }

    const webhookWhere: Prisma.PaymentWhereInput[] = [
      { merchantTransactionReference: verification.merchantTransactionReference },
    ];
    if (verification.providerTransactionId) {
      webhookWhere.push({ providerTransactionId: verification.providerTransactionId });
    }
    const payment = await this.prisma.payment.findFirst({
      where: { OR: webhookWhere },
    });
    if (!payment) {
      throw new NotFoundException('Transaction de paiement inconnue.');
    }
    const receivedHash = verification.notifyToken
      ? createHash('sha256').update(verification.notifyToken).digest()
      : null;
    const expectedHash = payment.notifyTokenHash
      ? Buffer.from(payment.notifyTokenHash, 'hex')
      : null;
    if (
      !receivedHash ||
      !expectedHash ||
      expectedHash.length !== receivedHash.length ||
      !timingSafeEqual(expectedHash, receivedHash)
    ) {
      await this.recordSecurityEvent(payment, verification, rawBody, 'INVALID_NOTIFY_TOKEN');
      throw new BadRequestException('Notification de paiement invalide.');
    }

    const eventCreated = await this.prisma.$transaction(async (transaction) => {
      const duplicate = await transaction.paymentEvent.findUnique({
        where: {
          provider_providerEventId: {
            provider: PaymentProvider.CINETPAY,
            providerEventId: verification.providerEventId!,
          },
        },
      });
      if (duplicate) return false;
      await transaction.paymentEvent.create({
        data: {
          paymentId: payment.id,
          provider: PaymentProvider.CINETPAY,
          providerEventId: verification.providerEventId,
          providerStatus: verification.providerStatus,
          eventType: 'WEBHOOK',
          signatureVerified: true,
          payloadHash: createHash('sha256').update(rawBody).digest('hex'),
          processingStatus: 'RECEIVED',
        },
      });
      return true;
    });
    if (!eventCreated) return { received: true, replayed: true };

    await this.refreshPayment(payment.id, verification);
    await this.prisma.paymentEvent.updateMany({
      where: {
        paymentId: payment.id,
        provider: PaymentProvider.CINETPAY,
        providerEventId: verification.providerEventId,
      },
      data: {
        processedAt: new Date(),
        processingStatus: 'PROCESSED',
      },
    });
    return { received: true, replayed: false };
  }

  async simulatePayment(customerId: string, paymentId: string, status: 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED') {
    if (process.env.PAYMENT_LIVE_ENABLED === 'true') throw new ConflictException('La simulation est désactivée en production.');
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, purchase: { customerId } },
    });
    if (!payment) throw new NotFoundException('Transaction introuvable.');
    await this.applyNormalizedStatus(payment.id, status, `MOCK_${status}`);
    return this.getCustomerPayment(customerId, paymentId);
  }

  private async refreshPayment(paymentId: string, _webhookStatus?: { providerStatus: string }) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { purchase: true },
    });
    if (!payment) return;
    if (payment.status === PaymentStatus.CONFIRMED) return;
    if (payment.provider === PaymentProvider.SIMULATED) return;
    if (!payment.providerTransactionId && !payment.merchantTransactionReference) return;
    if (payment.expiresAt && payment.expiresAt <= new Date()) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.EXPIRED },
      });
      return;
    }
    try {
      const status = await this.cinetPayProvider.getPaymentStatus(
        payment.providerTransactionId ?? payment.merchantTransactionReference,
      );
      await this.applyProviderStatus(payment.id, status);
    } catch {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: payment.status === PaymentStatus.UNKNOWN ? PaymentStatus.UNKNOWN : PaymentStatus.PENDING },
      });
      await this.prisma.auditLog.create({
        data: {
          action: 'PAYMENT_STATUS_CHECK_FAILED',
          resource: 'Payment',
          resourceId: payment.id,
          details: { provider: 'CINETPAY', error: 'status_verification_failed' },
        },
      });
    }
  }

  private async applyProviderStatus(paymentId: string, status: ProviderPaymentStatus) {
    if (status.status === 'CONFIRMED') {
      await this.confirmPayment(paymentId, status.rawStatus, status);
      return;
    }
    await this.applyNormalizedStatus(paymentId, status.status, status.rawStatus);
  }

  private async applyNormalizedStatus(paymentId: string, status: 'INITIALIZED' | 'PENDING' | 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN', rawStatus: string) {
    if (status === 'CONFIRMED') {
      await this.confirmPayment(paymentId, rawStatus);
      return;
    }
    const prismaStatus = this.toPrismaStatus(status);
    await this.prisma.payment.update({
      where: { id: paymentId },
      data: { status: prismaStatus },
    });
  }

  private async confirmPayment(
    paymentId: string,
    rawStatus: string,
    providerStatus?: ProviderPaymentStatus,
  ) {
    await this.prisma.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Payment" WHERE "id" = ${paymentId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException('Transaction introuvable.');
      const payment = await transaction.payment.findUnique({
        where: { id: paymentId },
        include: { purchase: true },
      });
      if (!payment) throw new NotFoundException('Transaction introuvable.');
      if (payment.status === PaymentStatus.CONFIRMED) return;

      const purchase = payment.purchase;
      if (
        payment.provider === PaymentProvider.CINETPAY &&
        (
          providerStatus?.amount !== payment.amount ||
          providerStatus?.currency !== payment.currency ||
          providerStatus?.merchantTransactionReference !== payment.merchantTransactionReference ||
          !payment.providerTransactionId ||
          providerStatus?.providerTransactionId !== payment.providerTransactionId
        )
      ) {
        await transaction.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.UNKNOWN },
        });
        await transaction.auditLog.create({
          data: {
            action: 'PAYMENT_PROVIDER_METADATA_MISMATCH',
            resource: 'Payment',
            resourceId: payment.id,
            details: {
              expectedAmount: payment.amount,
              receivedAmount: providerStatus?.amount ?? null,
              expectedCurrency: payment.currency,
              receivedCurrency: providerStatus?.currency ?? null,
              expectedMerchantReference: payment.merchantTransactionReference,
              receivedMerchantReference: providerStatus?.merchantTransactionReference ?? null,
              expectedProviderTransactionId: payment.providerTransactionId,
              receivedProviderTransactionId: providerStatus?.providerTransactionId ?? null,
            },
          },
        });
        return;
      }

      if (payment.amount !== purchase.amount || purchase.currency !== 'XOF') {
        await transaction.payment.update({
          where: { id: payment.id },
          data: { status: PaymentStatus.UNKNOWN },
        });
        await transaction.auditLog.create({
          data: {
            action: 'PAYMENT_AMOUNT_MISMATCH',
            resource: 'Payment',
            resourceId: payment.id,
            details: { paymentAmount: payment.amount, purchaseAmount: purchase.amount, currency: purchase.currency },
          },
        });
        return;
      }

      const confirmedPayments = await transaction.payment.count({
        where: { purchaseId: purchase.id, status: PaymentStatus.CONFIRMED },
      });
      await transaction.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.CONFIRMED, confirmedAt: new Date() },
      });
      if (purchase.status !== PurchaseStatus.PAID) {
        await transaction.purchase.update({
          where: { id: purchase.id },
          data: { status: PurchaseStatus.PAID, paidAt: new Date() },
        });
      }
      if (purchase.status === PurchaseStatus.PAID || confirmedPayments > 0) {
        await transaction.auditLog.create({
          data: {
            action: 'DOUBLE_PAYMENT_REVIEW',
            resource: 'Payment',
            resourceId: payment.id,
            details: { purchaseId: purchase.id, rawStatus, duplicateConfirmation: true },
          },
        });
      }
      const existingPass = await transaction.accessPass.findUnique({
        where: { purchaseId: purchase.id },
      });
      if (!existingPass) {
        const pass = await transaction.accessPass.create({
          data: {
            purchaseId: purchase.id,
            initialSeconds: purchase.durationSeconds,
            remainingSeconds: purchase.durationSeconds,
            status: AccessPassStatus.READY,
            validUntil: purchase.validitySecondsSnapshot === null ||
              purchase.validityStartRule === 'FIRST_CONNECTION'
              ? null
              : new Date(purchase.createdAt.getTime() + purchase.validitySecondsSnapshot * 1000),
          },
        });
        await transaction.accessEvent.create({
          data: {
            accessPassId: pass.id,
            eventType: 'ACCESS_READY',
            previousStatus: null,
            newStatus: AccessPassStatus.READY,
            source: 'PAYMENT',
            idempotencyKey: `access-ready:${pass.id}`,
            details: {
              purchaseId: purchase.id,
              paymentId: payment.id,
              mode: payment.provider === 'SIMULATED' ? 'SIMULATION' : 'LIVE_PENDING',
            },
          },
        });
        await transaction.auditLog.create({
          data: {
            action: 'ACCESS_PASS_CREATED',
            resource: 'AccessPass',
            resourceId: pass.id,
            details: { purchaseId: purchase.id, simulatedActivation: false, sourcePaymentId: payment.id },
          },
        });
      }
      await transaction.auditLog.create({
        data: {
          action: 'PAYMENT_CONFIRMED',
          resource: 'Payment',
          resourceId: payment.id,
          details: { purchaseId: purchase.id, rawStatus },
        },
      });
    });
  }

  async pollPendingPayments() {
    if (this.adapter().name === 'SIMULATED') return;
    const pending = await this.prisma.payment.findMany({
      where: {
        provider: PaymentProvider.CINETPAY,
        status: { in: [PaymentStatus.INITIALIZED, PaymentStatus.PENDING, PaymentStatus.UNKNOWN] },
        expiresAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      take: 100,
      orderBy: { createdAt: 'asc' },
    });
    for (const payment of pending) await this.refreshPayment(payment.id);
  }

  async listAdmin(query: PaymentPage) {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if ((from && !Number.isFinite(from.getTime())) || (to && !Number.isFinite(to.getTime())) || (from && to && from > to)) {
      throw new BadRequestException('Période de recherche invalide.');
    }
    if (query.minAmount !== undefined && query.maxAmount !== undefined && query.minAmount > query.maxAmount) {
      throw new BadRequestException('Le montant minimum doit être inférieur ou égal au maximum.');
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(query.to ?? '')) to.setUTCHours(23, 59, 59, 999);
    const searchTerm = query.q?.trim();
    const search = searchTerm
      ? [
          { merchantTransactionReference: { contains: searchTerm, mode: 'insensitive' as const } },
          { externalReference: { contains: searchTerm, mode: 'insensitive' as const } },
          { providerTransactionId: { contains: searchTerm, mode: 'insensitive' as const } },
          { purchase: { customer: { identifier: { contains: searchTerm, mode: 'insensitive' as const } } } },
          { purchase: { customer: { phone: { contains: searchTerm } } } },
          ...( /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(searchTerm)
            ? [{ purchase: { id: searchTerm } }]
            : []),
        ]
      : undefined;
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.provider ? { provider: query.provider } : {}),
      ...(query.minAmount !== undefined || query.maxAmount !== undefined
        ? { amount: { ...(query.minAmount !== undefined ? { gte: query.minAmount } : {}), ...(query.maxAmount !== undefined ? { lte: query.maxAmount } : {}) } }
        : {}),
      ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      ...(search ? { OR: search } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        orderBy: { [query.sortBy ?? 'createdAt']: query.order ?? 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: adminPaymentInclude,
      }),
    ]);
    return {
      items: items.map((payment) => this.toAdminPayment(payment)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getAdmin(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: adminPaymentInclude,
    });
    if (!payment) throw new NotFoundException('Transaction introuvable.');
    return this.toAdminPayment(payment);
  }

  async getReceiptPdf(paymentId: string, customerId?: string) {
    const payment = await this.prisma.payment.findFirst({
      where: {
        id: paymentId,
        ...(customerId ? { purchase: { customerId } } : {}),
      },
      include: { purchase: { select: { id: true, planNameSnapshot: true } } },
    });
    if (!payment) throw new NotFoundException('Transaction introuvable.');
    if (payment.status !== PaymentStatus.CONFIRMED || !payment.confirmedAt) {
      throw new ConflictException('Un reçu ne peut être généré qu’après confirmation du paiement.');
    }
    return generateReceiptPdf({
      reference: `REC-${payment.merchantTransactionReference}`,
      purchaseReference: payment.purchase.id,
      planName: payment.purchase.planNameSnapshot,
      amount: payment.amount,
      currency: payment.currency,
      paymentMethod: payment.paymentMethod,
      provider: payment.provider,
      status: payment.status,
      confirmedAt: payment.confirmedAt,
      simulation: payment.provider === PaymentProvider.SIMULATED,
    });
  }

  private toAdminPayment(payment: AdminPaymentRow) {
    return {
      id: payment.id,
      purchaseId: payment.purchaseId,
      purchaseReference: payment.purchase.id,
      planName: payment.purchase.planNameSnapshot,
      customerId: payment.purchase.customer.id,
      customerIdentifier: payment.purchase.customer.identifier,
      customerPhoneMasked: maskPhone(payment.purchase.customer.phone),
      amount: payment.amount,
      currency: payment.currency,
      paymentMethod: payment.paymentMethod,
      provider: payment.provider,
      merchantTransactionReference: payment.merchantTransactionReference,
      externalReference: payment.externalReference,
      providerTransactionId: payment.providerTransactionId,
      status: payment.status,
      confirmedAt: payment.confirmedAt,
      expiresAt: payment.expiresAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      accessPass: payment.purchase.accessPass,
      events: payment.events,
    };
  }

  async verifyAdmin(paymentId: string, adminId: string) {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Transaction introuvable.');
    await this.prisma.auditLog.create({
      data: {
        adminId,
        action: 'PAYMENT_MANUAL_VERIFY_REQUESTED',
        resource: 'Payment',
        resourceId: payment.id,
        details: { provider: payment.provider },
      },
    });
    await this.refreshPayment(payment.id);
    return this.getAdmin(payment.id);
  }

  private async recordSecurityEvent(
    payment: { id: string },
    verification: { providerStatus: string },
    rawBody: Buffer,
    reason: string,
  ) {
    await this.prisma.paymentEvent.create({
      data: {
        paymentId: payment.id,
        provider: PaymentProvider.CINETPAY,
        providerEventId: null,
        providerStatus: verification.providerStatus,
        eventType: 'INVALID_WEBHOOK',
        signatureVerified: false,
        payloadHash: createHash('sha256').update(rawBody).digest('hex'),
        processingStatus: reason,
      },
    });
  }

  private requirePublicWebhookBase() {
    const publicUrl = process.env.PORTAL_PUBLIC_URL?.trim();
    if (process.env.PAYMENT_LIVE_ENABLED === 'true') {
      if (!publicUrl || !publicUrl.startsWith('https://')) {
        throw new BadGatewayException('Une URL publique HTTPS est requise pour les paiements en production.');
      }
    }
    return publicUrl?.replace(/\/portal.*$/, '').replace(/\/$/, '') || 'http://localhost:3000';
  }

  private toPrismaMethod(method: PaymentMethodName): PaymentMethod {
    if (method === 'MTN_MOBILE_MONEY') return PaymentMethod.MTN_MOBILE_MONEY;
    if (method === 'WAVE') return PaymentMethod.WAVE;
    return PaymentMethod.ORANGE_MONEY;
  }

  private toPrismaStatus(status: 'INITIALIZED' | 'PENDING' | 'CONFIRMED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN'): PaymentStatus {
    if (status === 'CONFIRMED') return PaymentStatus.CONFIRMED;
    if (status === 'FAILED') return PaymentStatus.FAILED;
    if (status === 'CANCELLED') return PaymentStatus.CANCELLED;
    if (status === 'EXPIRED') return PaymentStatus.EXPIRED;
    if (status === 'UNKNOWN') return PaymentStatus.UNKNOWN;
    if (status === 'PENDING') return PaymentStatus.PENDING;
    return PaymentStatus.INITIALIZED;
  }

  private toCustomerPayment(payment: {
    id: string;
    purchaseId: string;
    merchantTransactionReference: string;
    provider: PaymentProvider;
    paymentMethod: PaymentMethod;
    amount: number;
    currency: string;
    status: PaymentStatus;
    checkoutUrl: string | null;
    confirmedAt: Date | null;
    expiresAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: payment.id,
      purchaseId: payment.purchaseId,
      merchantTransactionReference: payment.merchantTransactionReference,
      provider: payment.provider,
      paymentMethod: payment.paymentMethod,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      checkoutUrl: payment.checkoutUrl,
      confirmedAt: payment.confirmedAt?.toISOString() ?? null,
      expiresAt: payment.expiresAt?.toISOString() ?? null,
      createdAt: payment.createdAt.toISOString(),
      simulationMode: payment.provider === PaymentProvider.SIMULATED,
    };
  }
}
