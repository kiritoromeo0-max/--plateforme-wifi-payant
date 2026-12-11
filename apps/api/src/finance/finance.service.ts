import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  FinancialAnomalySeverity,
  FinancialAnomalyStatus,
  FinancialAnomalyType,
  PaymentProvider,
  PaymentStatus,
  Prisma,
  PurchaseStatus,
  RefundStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CompleteRefundDto,
  CreateRefundDto,
  FinancePeriodQueryDto,
  ListAnomaliesQueryDto,
  ListRefundsQueryDto,
  ResolveAnomalyDto,
} from './dto/finance-query.dto';
import { toCsv } from './csv';

const activeRefundStatuses = [
  RefundStatus.REQUESTED,
  RefundStatus.UNDER_REVIEW,
  RefundStatus.APPROVED,
  RefundStatus.PROCESSING,
  RefundStatus.SUCCEEDED,
];

function checkedInteger(value: number | bigint) {
  const amount = typeof value === 'bigint' ? Number(value) : value;
  if (!Number.isSafeInteger(amount)) {
    throw new InternalServerErrorException('Le montant agrégé dépasse la précision entière supportée.');
  }
  return amount;
}

function maskedPhone(phone: string | null) {
  return phone ? phone.replace(/\d(?=\d{2})/g, '*') : null;
}

@Injectable()
export class FinanceService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private periodBounds(query: FinancePeriodQueryDto) {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    let start: Date;
    let end = now;
    switch (query.period) {
      case 'today':
        start = today;
        break;
      case 'yesterday':
        start = new Date(today.getTime() - 86_400_000);
        end = new Date(today.getTime() - 1);
        break;
      case '7d':
        start = new Date(today.getTime() - 6 * 86_400_000);
        break;
      case '90d':
        start = new Date(today.getTime() - 89 * 86_400_000);
        break;
      case 'month':
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        break;
      case 'previous-month':
        start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 1);
        break;
      case 'year':
        start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
        break;
      case 'custom': {
        if (!query.from || !query.to) throw new BadRequestException('Les deux dates sont requises pour une période personnalisée.');
        start = new Date(query.from);
        end = new Date(query.to);
        if (/^\d{4}-\d{2}-\d{2}$/.test(query.to)) end.setUTCHours(23, 59, 59, 999);
        if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
          throw new BadRequestException('Période personnalisée invalide.');
        }
        break;
      }
      default:
        start = new Date(today.getTime() - 29 * 86_400_000);
    }
    if (end.getTime() - start.getTime() > 366 * 86_400_000) {
      throw new BadRequestException('La période ne peut pas dépasser 366 jours.');
    }
    return { start, end };
  }

  private async aggregatePayments(start?: Date, end?: Date) {
    const result = await this.prisma.payment.aggregate({
      where: {
        status: PaymentStatus.CONFIRMED,
        provider: { not: PaymentProvider.SIMULATED },
        currency: 'XOF',
        confirmedAt: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) },
      },
      _sum: { amount: true },
      _count: { id: true },
    });
    return { amount: checkedInteger(result._sum.amount ?? 0), count: result._count.id };
  }

  private async aggregateRefunds(start?: Date, end?: Date) {
    const result = await this.prisma.refund.aggregate({
      where: {
        status: RefundStatus.SUCCEEDED,
        payment: { provider: { not: PaymentProvider.SIMULATED }, currency: 'XOF' },
        currency: 'XOF',
        completedAt: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) },
      },
      _sum: { amount: true },
      _count: { id: true },
    });
    return { amount: result._sum.amount ?? 0, count: result._count.id };
  }

  async revenue(query: FinancePeriodQueryDto) {
    const { start, end } = this.periodBounds(query);
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const weekStart = new Date(today);
    const weekday = (weekStart.getUTCDay() + 6) % 7;
    weekStart.setUTCDate(weekStart.getUTCDate() - weekday);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const previousEnd = new Date(start.getTime() - 1);
    const previousStart = new Date(start.getTime() - (end.getTime() - start.getTime() + 1));
    const [todayPayments, weekPayments, monthPayments, historicalPayments, periodPayments,
      todayRefunds, weekRefunds, monthRefunds, historicalRefunds, periodRefunds, dailyPayments, dailyRefunds,
      methodBreakdown, attemptBreakdown, planBreakdown, previousPayments, previousRefunds] = await Promise.all([
      this.aggregatePayments(today, now),
      this.aggregatePayments(weekStart, now),
      this.aggregatePayments(monthStart, now),
      this.aggregatePayments(),
      this.aggregatePayments(start, end),
      this.aggregateRefunds(today, now),
      this.aggregateRefunds(weekStart, now),
      this.aggregateRefunds(monthStart, now),
      this.aggregateRefunds(),
      this.aggregateRefunds(start, end),
      this.prisma.$queryRaw<Array<{ day: string; amount: bigint }>>`
        SELECT to_char("confirmedAt" AT TIME ZONE 'Africa/Abidjan', 'YYYY-MM-DD') AS day,
               SUM("amount") AS amount
        FROM "Payment"
        WHERE "status" = 'CONFIRMED' AND "provider" <> 'SIMULATED' AND "currency" = 'XOF'
          AND "confirmedAt" >= ${start} AND "confirmedAt" <= ${end}
        GROUP BY day ORDER BY day
      `,
      this.prisma.$queryRaw<Array<{ day: string; amount: bigint }>>`
        SELECT to_char(r."completedAt" AT TIME ZONE 'Africa/Abidjan', 'YYYY-MM-DD') AS day,
               SUM(r."amount") AS amount
        FROM "Refund" r
        JOIN "Payment" p ON p."id" = r."paymentId"
        WHERE r."status" = 'SUCCEEDED' AND p."provider" <> 'SIMULATED'
          AND r."currency" = 'XOF' AND p."currency" = 'XOF'
          AND r."completedAt" >= ${start} AND r."completedAt" <= ${end}
        GROUP BY day ORDER BY day
      `,
      this.prisma.$queryRaw<Array<{ method: string; count: bigint; amount: bigint }>>`
        SELECT "paymentMethod"::text AS method, COUNT(*) AS count, SUM("amount") AS amount
        FROM "Payment"
        WHERE "status" = 'CONFIRMED' AND "provider" <> 'SIMULATED' AND "currency" = 'XOF'
          AND "confirmedAt" >= ${start} AND "confirmedAt" <= ${end}
        GROUP BY "paymentMethod" ORDER BY SUM("amount") DESC
      `,
      this.prisma.payment.groupBy({
        by: ['paymentMethod', 'status'],
        where: {
          provider: { not: PaymentProvider.SIMULATED },
          currency: 'XOF',
          createdAt: { gte: start, lte: end },
        },
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<Array<{ name: string; purchases: bigint; amount: bigint }>>`
        SELECT pu."planNameSnapshot" AS name, COUNT(DISTINCT pu."id") AS purchases,
               SUM(p."amount") AS amount
        FROM "Payment" p
        JOIN "Purchase" pu ON pu."id" = p."purchaseId"
        WHERE p."status" = 'CONFIRMED' AND p."provider" <> 'SIMULATED' AND p."currency" = 'XOF'
          AND p."confirmedAt" >= ${start} AND p."confirmedAt" <= ${end}
        GROUP BY pu."planNameSnapshot" ORDER BY COUNT(DISTINCT pu."id") DESC
        LIMIT 20
      `,
      this.aggregatePayments(previousStart, previousEnd),
      this.aggregateRefunds(previousStart, previousEnd),
    ]);

    const daily = new Map<string, { gross: number; refunds: number }>();
    for (const row of dailyPayments) daily.set(row.day, { gross: checkedInteger(row.amount), refunds: 0 });
    for (const row of dailyRefunds) {
      const current = daily.get(row.day) ?? { gross: 0, refunds: 0 };
      current.refunds = checkedInteger(row.amount);
      daily.set(row.day, current);
    }
    const summarize = (payments: { amount: number; count: number }, refunds: { amount: number; count: number }) => ({
      confirmedCollections: payments.amount,
      confirmedRefunds: refunds.amount,
      afterRefunds: payments.amount - refunds.amount,
      confirmedPaymentCount: payments.count,
      confirmedRefundCount: refunds.count,
    });
    const methodAttempts = new Map<string, { confirmed: number; failed: number; pending: number }>();
    const failedStatuses: PaymentStatus[] = [PaymentStatus.FAILED, PaymentStatus.CANCELLED, PaymentStatus.EXPIRED];
    for (const item of attemptBreakdown) {
      const current = methodAttempts.get(item.paymentMethod) ?? { confirmed: 0, failed: 0, pending: 0 };
      const count = item._count._all;
      if (item.status === PaymentStatus.CONFIRMED) current.confirmed += count;
      else if (failedStatuses.includes(item.status)) current.failed += count;
      else current.pending += count;
      methodAttempts.set(item.paymentMethod, current);
    }
    const previous = summarize(previousPayments, previousRefunds);
    const selected = summarize(periodPayments, periodRefunds);
    const percentChange = (current: number, before: number) => before === 0
      ? null
      : Math.round(((current - before) / before) * 10_000) / 100;

    const confirmedByMethod = new Map(methodBreakdown.map((item) => [item.method, {
      count: checkedInteger(item.count),
      amount: checkedInteger(item.amount),
    }]));
    const methods = new Set([...confirmedByMethod.keys(), ...methodAttempts.keys()]);
    return {
      currency: 'XOF',
      timezone: 'Africa/Abidjan',
      period: { key: query.period, start: start.toISOString(), end: end.toISOString() },
      dataClassification: 'CONFIRMED_NON_SIMULATED_PROVIDER_TRANSACTIONS',
      liveProviderEnabled: process.env.PAYMENT_LIVE_ENABLED === 'true',
      today: summarize(todayPayments, todayRefunds),
      week: summarize(weekPayments, weekRefunds),
      month: summarize(monthPayments, monthRefunds),
      historical: summarize(historicalPayments, historicalRefunds),
      selectedPeriod: selected,
      comparison: {
        start: previousStart.toISOString(),
        end: previousEnd.toISOString(),
        previous,
        afterRefundsPercentChange: percentChange(selected.afterRefunds, previous.afterRefunds),
        collectionsPercentChange: percentChange(selected.confirmedCollections, previous.confirmedCollections),
      },
      daily: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([day, amounts]) => ({
        day,
        confirmedCollections: amounts.gross,
        confirmedRefunds: amounts.refunds,
        afterRefunds: amounts.gross - amounts.refunds,
      })),
      paymentMethods: [...methods].map((method) => {
        const amounts = confirmedByMethod.get(method) ?? { count: 0, amount: 0 };
        const attempts = methodAttempts.get(method) ?? { confirmed: 0, failed: 0, pending: 0 };
        const settled = attempts.confirmed + attempts.failed;
        return {
        method,
        confirmedTransactionCount: amounts.count,
        confirmedAmount: amounts.amount,
        failedAttemptCount: attempts.failed,
        pendingAttemptCount: attempts.pending,
        successRateBasisPoints: (() => {
          return settled > 0 ? Math.round((attempts.confirmed * 10_000) / settled) : null;
        })(),
        failureRateBasisPoints: (() => {
          return settled > 0 ? Math.round((attempts.failed * 10_000) / settled) : null;
        })(),
      }; }),
      plans: planBreakdown.map((item) => ({
        name: item.name,
        paidPurchaseCount: checkedInteger(item.purchases),
        confirmedAmount: checkedInteger(item.amount),
      })),
    };
  }

  async listRefunds(query: ListRefundsQueryDto) {
    const where: Prisma.RefundWhereInput = query.status
      ? { status: query.status as RefundStatus }
      : {};
    const [total, items] = await Promise.all([
      this.prisma.refund.count({ where }),
      this.prisma.refund.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          payment: {
            select: {
              id: true,
              merchantTransactionReference: true,
              provider: true,
              paymentMethod: true,
              amount: true,
              currency: true,
              confirmedAt: true,
              purchase: { select: { id: true, planNameSnapshot: true, customer: { select: { identifier: true, phone: true } } } },
            },
          },
          requestedByAdmin: { select: { id: true, name: true } },
          approvedByAdmin: { select: { id: true, name: true } },
        },
      }),
    ]);
    return {
      items: items.map((refund) => ({
        id: refund.id,
        paymentId: refund.paymentId,
        paymentReference: refund.payment.merchantTransactionReference,
        purchaseReference: refund.payment.purchase.id,
        planName: refund.payment.purchase.planNameSnapshot,
        customerIdentifier: refund.payment.purchase.customer.identifier,
        customerPhoneMasked: maskedPhone(refund.payment.purchase.customer.phone),
        provider: refund.payment.provider,
        paymentMethod: refund.payment.paymentMethod,
        paymentAmount: refund.payment.amount,
        amount: refund.amount,
        currency: refund.currency,
        reason: refund.reason,
        justification: refund.justification,
        status: refund.status,
        providerRefundReference: refund.providerRefundReference,
        externalProofReference: refund.externalProofReference,
        resolutionNote: refund.resolutionNote,
        requestedBy: refund.requestedByAdmin,
        approvedBy: refund.approvedByAdmin,
        createdAt: refund.createdAt.toISOString(),
        completedAt: refund.completedAt?.toISOString() ?? null,
        actionRequired: refund.status === RefundStatus.REQUESTED || refund.status === RefundStatus.APPROVED || refund.status === RefundStatus.PROCESSING,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async requestRefund(input: CreateRefundDto, adminId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Payment" WHERE "id" = ${input.paymentId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) throw new NotFoundException('Paiement introuvable.');
      const payment = await transaction.payment.findUnique({
        where: { id: input.paymentId },
        select: { id: true, status: true, provider: true, amount: true, currency: true },
      });
      if (!payment) throw new NotFoundException('Paiement introuvable.');
      if (payment.status !== PaymentStatus.CONFIRMED || payment.provider === PaymentProvider.SIMULATED) {
        throw new ConflictException('Seul un paiement fournisseur confirmé peut faire l’objet d’une demande de remboursement.');
      }
      const reserved = await transaction.refund.aggregate({
        where: { paymentId: payment.id, status: { in: activeRefundStatuses } },
        _sum: { amount: true },
      });
      const available = payment.amount - (reserved._sum.amount ?? 0);
      if (input.amount > available) throw new ConflictException('Le montant demandé dépasse le montant confirmé encore disponible.');

      const refund = await transaction.refund.create({
        data: {
          paymentId: payment.id,
          amount: input.amount,
          currency: payment.currency,
          reason: input.reason.trim(),
          justification: input.justification.trim(),
          requestedByAdminId: adminId,
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'REFUND_REQUESTED',
          resource: 'Refund',
          resourceId: refund.id,
          details: { paymentId: payment.id, amount: refund.amount, currency: refund.currency },
        },
      });
      return { id: refund.id, status: refund.status, amount: refund.amount, currency: refund.currency, externalActionRequired: true };
    });
  }

  async approveRefund(refundId: string, adminId: string, approve: boolean, note: string) {
    return this.prisma.$transaction(async (transaction) => {
      const refund = await transaction.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException('Demande de remboursement introuvable.');
      if (refund.requestedByAdminId === adminId) {
        throw new ConflictException('Le demandeur ne peut pas approuver ou rejeter sa propre demande.');
      }
      if (refund.status !== RefundStatus.REQUESTED && refund.status !== RefundStatus.UNDER_REVIEW) {
        throw new ConflictException('Cette demande ne peut plus être approuvée ou rejetée.');
      }
      const status = approve ? RefundStatus.APPROVED : RefundStatus.REJECTED;
      const updated = await transaction.refund.update({
        where: { id: refund.id },
        data: {
          status,
          approvedByAdminId: adminId,
          resolutionNote: note.trim(),
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: approve ? 'REFUND_APPROVED' : 'REFUND_REJECTED',
          resource: 'Refund',
          resourceId: refund.id,
          details: { paymentId: refund.paymentId, amount: refund.amount, note: note.trim() },
        },
      });
      return { id: updated.id, status: updated.status, amount: updated.amount, currency: updated.currency };
    });
  }

  async markRefundUnderReview(refundId: string, adminId: string, note: string) {
    return this.prisma.$transaction(async (transaction) => {
      const refund = await transaction.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException('Demande de remboursement introuvable.');
      if (refund.requestedByAdminId === adminId) {
        throw new ConflictException('Le demandeur ne peut pas examiner sa propre demande.');
      }
      if (refund.status !== RefundStatus.REQUESTED) throw new ConflictException('Cette demande n’est plus en attente d’examen.');
      const updated = await transaction.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.UNDER_REVIEW, resolutionNote: note.trim() },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'REFUND_UNDER_REVIEW',
          resource: 'Refund',
          resourceId: refund.id,
          details: { note: note.trim() },
        },
      });
      return { id: updated.id, status: updated.status };
    });
  }

  async markRefundProcessing(refundId: string, adminId: string, note: string) {
    return this.prisma.$transaction(async (transaction) => {
      const refund = await transaction.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException('Demande de remboursement introuvable.');
      if (refund.status !== RefundStatus.APPROVED) throw new ConflictException('Seule une demande approuvée peut passer en traitement.');
      const updated = await transaction.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.PROCESSING, resolutionNote: note.trim() },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'REFUND_EXTERNAL_PROCESSING_STARTED',
          resource: 'Refund',
          resourceId: refund.id,
          details: { note: note.trim(), externalActionRequired: true },
        },
      });
      return { id: updated.id, status: updated.status, externalActionRequired: true };
    });
  }

  async recordRefundCompletion(refundId: string, input: CompleteRefundDto, adminId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const refund = await transaction.refund.findUnique({
        where: { id: refundId },
        include: {
          payment: {
            select: {
              purchase: {
                select: { accessPass: { select: { id: true } } },
              },
            },
          },
        },
      });
      if (!refund) throw new NotFoundException('Demande de remboursement introuvable.');
      if (refund.status !== RefundStatus.APPROVED && refund.status !== RefundStatus.PROCESSING) {
        throw new ConflictException('La demande doit être approuvée avant d’enregistrer un remboursement externe.');
      }
      const updated = await transaction.refund.update({
        where: { id: refund.id },
        data: {
          status: RefundStatus.SUCCEEDED,
          providerRefundReference: input.providerRefundReference.trim(),
          externalProofReference: input.externalProofReference.trim(),
          resolutionNote: input.note.trim(),
          completedAt: new Date(),
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'REFUND_EXTERNAL_COMPLETION_RECORDED',
          resource: 'Refund',
          resourceId: refund.id,
          details: {
            paymentId: refund.paymentId,
            amount: refund.amount,
            providerRefundReference: input.providerRefundReference.trim(),
            proofReference: input.externalProofReference.trim(),
          },
        },
      });
      if (refund.payment.purchase.accessPass) {
        await transaction.auditLog.create({
          data: {
            adminId,
            action: 'REFUND_ACCESS_REVIEW_REQUIRED',
            resource: 'AccessPass',
            resourceId: refund.payment.purchase.accessPass.id,
            details: { refundId: refund.id, policy: 'MANUAL_REVIEW_REQUIRED' },
          },
        });
      }
      return { id: updated.id, status: updated.status, amount: updated.amount, currency: updated.currency };
    });
  }

  async recordRefundFailure(refundId: string, note: string, adminId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const refund = await transaction.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException('Demande de remboursement introuvable.');
      if (refund.status !== RefundStatus.APPROVED && refund.status !== RefundStatus.PROCESSING) {
        throw new ConflictException('Seule une demande approuvée ou en traitement peut échouer.');
      }
      const updated = await transaction.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.FAILED, resolutionNote: note.trim() },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: 'REFUND_EXTERNAL_FAILURE_RECORDED',
          resource: 'Refund',
          resourceId: refund.id,
          details: { note: note.trim() },
        },
      });
      return { id: updated.id, status: updated.status };
    });
  }

  async detectAnomalies() {
    const cutoff = new Date(Date.now() - 30 * 60 * 1000);
    const staleEventCutoff = new Date(Date.now() - 5 * 60 * 1000);
    const [paidWithoutPass, stalePayments, unprocessedEvents, mismatchedPayments, duplicatePayments, duplicateProviderRefs] =
      await Promise.all([
        this.prisma.purchase.findMany({
          where: { status: PurchaseStatus.PAID, accessPass: { is: null } },
          select: { id: true },
          take: 100,
          orderBy: { paidAt: 'asc' },
        }),
        this.prisma.payment.findMany({
          where: {
            provider: { not: PaymentProvider.SIMULATED },
            status: { in: [PaymentStatus.INITIALIZED, PaymentStatus.PENDING, PaymentStatus.UNKNOWN] },
            createdAt: { lt: cutoff },
          },
          select: { id: true, purchaseId: true, merchantTransactionReference: true },
          take: 100,
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.paymentEvent.findMany({
          where: { processingStatus: 'RECEIVED', receivedAt: { lt: staleEventCutoff } },
          select: { id: true, paymentId: true, payment: { select: { purchaseId: true } } },
          take: 100,
          orderBy: { receivedAt: 'asc' },
        }),
        this.prisma.payment.findMany({
          where: { status: PaymentStatus.CONFIRMED, provider: { not: PaymentProvider.SIMULATED } },
          select: { id: true, purchaseId: true, amount: true, currency: true, purchase: { select: { amount: true, currency: true } } },
          take: 1000,
          orderBy: { confirmedAt: 'desc' },
        }),
        this.prisma.$queryRaw<Array<{ purchaseId: string; count: bigint }>>`
          SELECT "purchaseId", COUNT(*) AS count
          FROM "Payment"
          WHERE "status" = 'CONFIRMED' AND "provider" <> 'SIMULATED'
          GROUP BY "purchaseId" HAVING COUNT(*) > 1
          ORDER BY COUNT(*) DESC LIMIT 100
        `,
        this.prisma.$queryRaw<Array<{ providerTransactionId: string; count: bigint }>>`
          SELECT "providerTransactionId", COUNT(*) AS count
          FROM "Payment"
          WHERE "providerTransactionId" IS NOT NULL AND "provider" <> 'SIMULATED'
          GROUP BY "providerTransactionId" HAVING COUNT(*) > 1
          ORDER BY COUNT(*) DESC LIMIT 100
        `,
      ]);

    const candidates: Array<{
      fingerprint: string;
      anomalyType: FinancialAnomalyType;
      severity: FinancialAnomalySeverity;
      relatedPurchaseId?: string;
      relatedPaymentId?: string;
      description: string;
    }> = [];
    for (const purchase of paidWithoutPass) candidates.push({
      fingerprint: `PAID_WITHOUT_PASS:${purchase.id}`,
      anomalyType: FinancialAnomalyType.PAID_PURCHASE_WITHOUT_ACCESS_PASS,
      severity: FinancialAnomalySeverity.ERROR,
      relatedPurchaseId: purchase.id,
      description: 'La commande est payée mais aucun droit d’accès n’est associé.',
    });
    for (const payment of stalePayments) candidates.push({
      fingerprint: `STALE_PAYMENT:${payment.id}`,
      anomalyType: FinancialAnomalyType.STALE_PENDING_PAYMENT,
      severity: FinancialAnomalySeverity.WARNING,
      relatedPurchaseId: payment.purchaseId,
      relatedPaymentId: payment.id,
      description: `Le paiement ${payment.merchantTransactionReference} attend une confirmation depuis plus de 30 minutes.`,
    });
    for (const event of unprocessedEvents) candidates.push({
      fingerprint: `UNPROCESSED_EVENT:${event.id}`,
      anomalyType: FinancialAnomalyType.UNPROCESSED_PROVIDER_EVENT,
      severity: FinancialAnomalySeverity.ERROR,
      relatedPurchaseId: event.payment.purchaseId,
      relatedPaymentId: event.paymentId,
      description: 'Une notification fournisseur reçue n’a pas été marquée comme traitée.',
    });
    for (const payment of mismatchedPayments) {
      if (payment.amount !== payment.purchase.amount) candidates.push({
        fingerprint: `AMOUNT_MISMATCH:${payment.id}`,
        anomalyType: FinancialAnomalyType.AMOUNT_MISMATCH,
        severity: FinancialAnomalySeverity.CRITICAL,
        relatedPurchaseId: payment.purchaseId,
        relatedPaymentId: payment.id,
        description: `Le montant confirmé (${payment.amount}) diffère du snapshot de commande (${payment.purchase.amount}).`,
      });
      if (payment.currency !== payment.purchase.currency) candidates.push({
        fingerprint: `CURRENCY_MISMATCH:${payment.id}`,
        anomalyType: FinancialAnomalyType.CURRENCY_MISMATCH,
        severity: FinancialAnomalySeverity.CRITICAL,
        relatedPurchaseId: payment.purchaseId,
        relatedPaymentId: payment.id,
        description: `La devise confirmée (${payment.currency}) diffère de la devise de commande (${payment.purchase.currency}).`,
      });
    }
    for (const duplicate of duplicatePayments) candidates.push({
      fingerprint: `DOUBLE_PAYMENT:${duplicate.purchaseId}`,
      anomalyType: FinancialAnomalyType.DOUBLE_PAYMENT,
      severity: FinancialAnomalySeverity.CRITICAL,
      relatedPurchaseId: duplicate.purchaseId,
      description: `${checkedInteger(duplicate.count)} paiements fournisseur confirmés pour une même commande.`,
    });
    for (const duplicate of duplicateProviderRefs) candidates.push({
      fingerprint: `DUPLICATE_PROVIDER_REF:${duplicate.providerTransactionId}`,
      anomalyType: FinancialAnomalyType.DUPLICATE_PROVIDER_REFERENCE,
      severity: FinancialAnomalySeverity.CRITICAL,
      description: `La référence fournisseur ${duplicate.providerTransactionId} est associée à plusieurs paiements.`,
    });

    await Promise.all(candidates.map((candidate) =>
      this.prisma.financialAnomaly.upsert({
        where: { fingerprint: candidate.fingerprint },
        create: candidate,
        update: { description: candidate.description, severity: candidate.severity },
      }),
    ));
  }

  async listAnomalies(query: ListAnomaliesQueryDto) {
    await this.detectAnomalies();
    const where: Prisma.FinancialAnomalyWhereInput = {
      ...(query.status ? { status: query.status as FinancialAnomalyStatus } : {}),
      ...(query.type ? { anomalyType: query.type as FinancialAnomalyType } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.financialAnomaly.count({ where }),
      this.prisma.financialAnomaly.findMany({
        where,
        orderBy: [{ severity: 'desc' }, { detectedAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          relatedPurchase: { select: { id: true } },
          relatedPayment: { select: { id: true, merchantTransactionReference: true } },
        },
      }),
    ]);
    return {
      items: items.map((item) => ({
        id: item.id,
        type: item.anomalyType,
        severity: item.severity,
        status: item.status,
        purchaseId: item.relatedPurchase?.id ?? null,
        paymentId: item.relatedPayment?.id ?? null,
        paymentReference: item.relatedPayment?.merchantTransactionReference ?? null,
        description: item.description,
        resolutionNote: item.resolutionNote,
        detectedAt: item.detectedAt.toISOString(),
        resolvedAt: item.resolvedAt?.toISOString() ?? null,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
      generatedAt: new Date().toISOString(),
    };
  }

  async resolveAnomaly(anomalyId: string, input: ResolveAnomalyDto, adminId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const anomaly = await transaction.financialAnomaly.findUnique({ where: { id: anomalyId } });
      if (!anomaly) throw new NotFoundException('Anomalie financière introuvable.');
      if (anomaly.status === FinancialAnomalyStatus.RESOLVED || anomaly.status === FinancialAnomalyStatus.IGNORED_WITH_REASON) {
        throw new ConflictException('Cette anomalie a déjà été clôturée.');
      }
      const resolved = input.status === 'RESOLVED' || input.status === 'IGNORED_WITH_REASON';
      const updated = await transaction.financialAnomaly.update({
        where: { id: anomaly.id },
        data: {
          status: input.status,
          resolutionNote: input.note.trim(),
          resolvedAt: resolved ? new Date() : null,
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId,
          action: resolved ? 'FINANCIAL_ANOMALY_RESOLVED' : 'FINANCIAL_ANOMALY_INVESTIGATING',
          resource: 'FinancialAnomaly',
          resourceId: anomaly.id,
          details: { type: anomaly.anomalyType, status: input.status, note: input.note.trim() },
        },
      });
      return { id: updated.id, status: updated.status, resolutionNote: updated.resolutionNote };
    });
  }

  async exportRevenue(query: FinancePeriodQueryDto) {
    const report = await this.revenue(query);
    return toCsv([
      ['rapport', 'revenus_confirmes'],
      ['periode_debut', report.period.start],
      ['periode_fin', report.period.end],
      ['fuseau', report.timezone],
      ['classification', report.dataClassification],
      ['devise', report.currency],
      [],
      ['jour', 'encaissements_confirmes_xof', 'remboursements_confirmes_xof', 'apres_remboursements_xof'],
      ...report.daily.map((item) => [item.day, item.confirmedCollections, item.confirmedRefunds, item.afterRefunds]),
    ]);
  }

}
