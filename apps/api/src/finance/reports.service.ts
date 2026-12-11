import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { ListPaymentsQueryDto } from '../payments/dto/list-payments-query.dto';
import { PaymentsService } from '../payments/payments.service';
import type { ListSalesQueryDto } from '../sales/dto/list-sales-query.dto';
import { SalesService } from '../sales/sales.service';
import type { ListAnomaliesQueryDto } from './dto/finance-query.dto';
import { FinanceService } from './finance.service';
import { toCsv } from './csv';

interface PageResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

@Injectable()
export class FinancialReportsService {
  constructor(
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(FinanceService) private readonly finance: FinanceService,
  ) {}

  private async collect<T>(load: (page: number) => Promise<PageResult<T>>) {
    const first = await load(1);
    if (first.total > 5_000) {
      throw new BadRequestException('Le rapport dépasse 5 000 lignes; réduisez la période ou ajoutez un filtre.');
    }
    const items = [...first.items];
    for (let page = 2; items.length < first.total; page += 1) {
      const next = await load(page);
      items.push(...next.items);
    }
    return items;
  }

  async salesCsv(query: ListSalesQueryDto) {
    const items = await this.collect((page) => this.sales.list({ ...query, page, pageSize: 100 }));
    return toCsv([
      ['rapport', 'ventes'],
      ['genere_le', new Date().toISOString()],
      ['fuseau', 'Africa/Abidjan'],
      ['reference_commande', 'client_id', 'telephone_masque', 'forfait_snapshot', 'montant_xof', 'duree_secondes', 'statut', 'statut_acces', 'cree_le', 'paye_le', 'simulation'],
      ...items.map((item) => [
        item.reference,
        item.customer.identifier,
        item.customer.phoneMasked,
        item.plan.name,
        item.amount,
        item.plan.durationSeconds,
        item.status,
        item.accessStatus,
        item.createdAt,
        item.paidAt,
        item.simulationMode ? 'SIMULATION' : 'NON_SIMULE',
      ]),
    ]);
  }

  async paymentsCsv(query: ListPaymentsQueryDto) {
    const items = await this.collect((page) => this.payments.listAdmin({ ...query, page, pageSize: 100 }));
    return toCsv([
      ['rapport', 'transactions'],
      ['genere_le', new Date().toISOString()],
      ['fuseau', 'Africa/Abidjan'],
      ['reference_marchand', 'reference_externe', 'reference_fournisseur', 'commande', 'client_id', 'telephone_masque', 'fournisseur', 'moyen', 'montant', 'devise', 'statut', 'cree_le', 'confirme_le', 'expire_le'],
      ...items.map((item) => [
        item.merchantTransactionReference,
        item.externalReference,
        item.providerTransactionId,
        item.purchaseReference,
        item.customerIdentifier,
        item.customerPhoneMasked,
        item.provider,
        item.paymentMethod,
        item.amount,
        item.currency,
        item.status,
        item.createdAt.toISOString(),
        item.confirmedAt?.toISOString() ?? null,
        item.expiresAt?.toISOString() ?? null,
      ]),
    ]);
  }

  async anomaliesCsv(query: ListAnomaliesQueryDto) {
    const items = await this.collect((page) => this.finance.listAnomalies({ ...query, page, pageSize: 100 }));
    return toCsv([
      ['rapport', 'anomalies_financieres'],
      ['genere_le', new Date().toISOString()],
      ['fuseau', 'Africa/Abidjan'],
      ['id', 'type', 'gravite', 'statut', 'reference_commande', 'reference_paiement', 'description', 'justification_resolution', 'detecte_le', 'resolu_le'],
      ...items.map((item) => [
        item.id,
        item.type,
        item.severity,
        item.status,
        item.purchaseId,
        item.paymentReference,
        item.description,
        item.resolutionNote,
        item.detectedAt,
        item.resolvedAt,
      ]),
    ]);
  }
}
