import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentProvider, PaymentStatus, Prisma, PurchaseStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { ListSalesQueryDto } from './dto/list-sales-query.dto';

function maskedPhone(phone: string | null) {
  if (!phone) return null;
  return phone.replace(/\d(?=\d{2})/g, '*');
}

function bounds(from?: string, to?: string) {
  const start = from ? new Date(from) : undefined;
  const end = to ? new Date(to) : undefined;
  if ((start && !Number.isFinite(start.getTime())) || (end && !Number.isFinite(end.getTime()))) {
    throw new BadRequestException('Période invalide.');
  }
  if (start && end && start > end) throw new BadRequestException('La date de début doit précéder la date de fin.');
  if (end && /^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) end.setUTCHours(23, 59, 59, 999);
  return { start, end };
}

@Injectable()
export class SalesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(query: ListSalesQueryDto) {
    const { start, end } = bounds(query.from, query.to);
    const filters: Prisma.PurchaseWhereInput[] = [];
    const where: Prisma.PurchaseWhereInput = {
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.planId ? { planId: query.planId } : {}),
      ...(start || end ? { createdAt: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } } : {}),
    };

    if (query.q?.trim()) {
      filters.push({
        OR: [
          ...( /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(query.q.trim())
            ? [{ id: query.q.trim() }]
            : []),
          { planNameSnapshot: { contains: query.q.trim(), mode: 'insensitive' } },
          { customer: { identifier: { contains: query.q.trim(), mode: 'insensitive' } } },
          { customer: { phone: { contains: query.q.trim() } } },
        ],
      });
    }

    if (query.status === 'PENDING_PAYMENT') {
      filters.push({
        status: PurchaseStatus.PENDING,
        OR: [
          { payments: { none: {} } },
          { payments: { some: { status: { in: [PaymentStatus.INITIALIZED, PaymentStatus.PENDING, PaymentStatus.UNKNOWN] } } } },
        ],
      });
    } else if (query.status === 'PAID') {
      filters.push({
        status: PurchaseStatus.PAID,
        accessPass: { isNot: null },
        payments: { none: { status: PaymentStatus.UNKNOWN } },
      });
    } else if (query.status === 'PAYMENT_FAILED') {
      filters.push({
        OR: [
          { status: PurchaseStatus.FAILED },
          {
            status: PurchaseStatus.PENDING,
            payments: {
              some: { status: { in: [PaymentStatus.FAILED, PaymentStatus.EXPIRED, PaymentStatus.CANCELLED] } },
              none: { status: { in: [PaymentStatus.INITIALIZED, PaymentStatus.PENDING, PaymentStatus.CONFIRMED, PaymentStatus.UNKNOWN] } },
            },
          },
        ],
      });
    } else if (query.status === 'CANCELLED') {
      filters.push({ status: PurchaseStatus.CANCELLED });
    } else if (query.status === 'REQUIRES_REVIEW') {
      filters.push({
        OR: [
          { payments: { some: { status: PaymentStatus.UNKNOWN } } },
          { status: PurchaseStatus.PAID, accessPass: { is: null } },
        ],
      });
    }

    if (filters.length > 0) where.AND = filters;
    const [total, purchases] = await Promise.all([
      this.prisma.purchase.count({ where }),
      this.prisma.purchase.findMany({
        where,
        orderBy: { [query.sortBy]: query.order },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          customer: { select: { id: true, identifier: true, phone: true } },
          payments: {
            orderBy: { createdAt: 'desc' },
            select: { id: true, provider: true, status: true, amount: true, currency: true, confirmedAt: true },
          },
          accessPass: { select: { id: true, status: true } },
        },
      }),
    ]);

    return {
      items: purchases.map((purchase) => {
        const requiresReview = purchase.payments.some((payment) => payment.status === PaymentStatus.UNKNOWN) ||
          (purchase.status === PurchaseStatus.PAID && !purchase.accessPass);
        const status = requiresReview
          ? 'REQUIRES_REVIEW'
          : purchase.status === PurchaseStatus.PAID
            ? 'PAID'
            : purchase.status === PurchaseStatus.FAILED
              ? 'PAYMENT_FAILED'
              : purchase.status === PurchaseStatus.CANCELLED
                ? 'CANCELLED'
                : 'PENDING_PAYMENT';
        return {
          id: purchase.id,
          reference: purchase.id,
          customer: {
            id: purchase.customer.id,
            identifier: purchase.customer.identifier,
            phoneMasked: maskedPhone(purchase.customer.phone),
          },
          plan: { id: purchase.planId, name: purchase.planNameSnapshot, durationSeconds: purchase.durationSeconds },
          amount: purchase.amount,
          currency: purchase.currency,
          status,
          accessStatus: purchase.accessPass?.status ?? null,
          paymentCount: purchase.payments.length,
          simulationMode: purchase.payments.length > 0 &&
            purchase.payments.every((payment) => payment.provider === PaymentProvider.SIMULATED),
          createdAt: purchase.createdAt.toISOString(),
          paidAt: purchase.paidAt?.toISOString() ?? null,
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async get(purchaseId: string) {
    const purchase = await this.prisma.purchase.findUnique({
      where: { id: purchaseId },
      include: {
        customer: { select: { id: true, identifier: true, phone: true } },
        payments: {
          orderBy: { createdAt: 'desc' },
          include: { events: { orderBy: { receivedAt: 'desc' }, take: 100 } },
        },
        accessPass: {
          select: {
            id: true,
            status: true,
            initialSeconds: true,
            remainingSeconds: true,
            activatedAt: true,
            expiresAt: true,
            deviceBinding: { select: { status: true, boundAt: true } },
            accessEvents: {
              orderBy: { createdAt: 'desc' },
              take: 100,
              select: { id: true, eventType: true, previousStatus: true, newStatus: true, source: true, createdAt: true },
            },
          },
        },
      },
    });
    if (!purchase) throw new NotFoundException('Vente introuvable.');

    const requiresReview = purchase.payments.some((payment) => payment.status === PaymentStatus.UNKNOWN) ||
      (purchase.status === PurchaseStatus.PAID && !purchase.accessPass);
    const status = requiresReview
      ? 'REQUIRES_REVIEW'
      : purchase.status === PurchaseStatus.PAID
        ? 'PAID'
        : purchase.status === PurchaseStatus.FAILED
          ? 'PAYMENT_FAILED'
          : purchase.status === PurchaseStatus.CANCELLED
            ? 'CANCELLED'
            : 'PENDING_PAYMENT';

    return {
      id: purchase.id,
      reference: purchase.id,
      status,
      customer: {
        id: purchase.customer.id,
        identifier: purchase.customer.identifier,
        phoneMasked: maskedPhone(purchase.customer.phone),
      },
      snapshot: {
        planName: purchase.planNameSnapshot,
        shortDescription: purchase.shortDescriptionSnapshot,
        description: purchase.descriptionSnapshot,
        amount: purchase.amount,
        currency: purchase.currency,
        durationSeconds: purchase.durationSeconds,
        validitySeconds: purchase.validitySecondsSnapshot,
        validityStartRule: purchase.validityStartRule,
        conditions: purchase.conditionsSnapshot,
      },
      createdAt: purchase.createdAt.toISOString(),
      paidAt: purchase.paidAt?.toISOString() ?? null,
      payments: purchase.payments.map((payment) => ({
        id: payment.id,
        provider: payment.provider,
        paymentMethod: payment.paymentMethod,
        merchantTransactionReference: payment.merchantTransactionReference,
        externalReference: payment.externalReference,
        providerTransactionId: payment.providerTransactionId,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        confirmedAt: payment.confirmedAt?.toISOString() ?? null,
        expiresAt: payment.expiresAt?.toISOString() ?? null,
        createdAt: payment.createdAt.toISOString(),
        events: payment.events.map((event) => ({
          id: event.id,
          providerStatus: event.providerStatus,
          eventType: event.eventType,
          signatureVerified: event.signatureVerified,
          processingStatus: event.processingStatus,
          receivedAt: event.receivedAt.toISOString(),
          processedAt: event.processedAt?.toISOString() ?? null,
        })),
      })),
      accessPass: purchase.accessPass
        ? {
            id: purchase.accessPass.id,
            status: purchase.accessPass.status,
            initialSeconds: purchase.accessPass.initialSeconds,
            remainingSeconds: purchase.accessPass.remainingSeconds,
            activatedAt: purchase.accessPass.activatedAt?.toISOString() ?? null,
            expiresAt: purchase.accessPass.expiresAt?.toISOString() ?? null,
            deviceBinding: purchase.accessPass.deviceBinding
              ? {
                  status: purchase.accessPass.deviceBinding.status,
                  boundAt: purchase.accessPass.deviceBinding.boundAt.toISOString(),
                }
              : null,
            events: purchase.accessPass.accessEvents.map((event) => ({
              id: event.id,
              eventType: event.eventType,
              previousStatus: event.previousStatus,
              newStatus: event.newStatus,
              source: event.source,
              createdAt: event.createdAt.toISOString(),
            })),
          }
        : null,
      simulationMode: purchase.payments.length > 0 &&
        purchase.payments.every((payment) => payment.provider === PaymentProvider.SIMULATED),
    };
  }
}
