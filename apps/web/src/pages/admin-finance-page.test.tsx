import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminFinancePage } from './admin-finance-page';

describe('admin finance page', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      currency: 'XOF',
      timezone: 'Africa/Abidjan',
      period: { key: '30d', start: '2026-11-12T00:00:00.000Z', end: '2026-12-11T00:00:00.000Z' },
      dataClassification: 'CONFIRMED_NON_SIMULATED_PROVIDER_TRANSACTIONS',
      liveProviderEnabled: false,
      today: { confirmedCollections: 0, confirmedRefunds: 0, afterRefunds: 0, confirmedPaymentCount: 0, confirmedRefundCount: 0 },
      week: { confirmedCollections: 0, confirmedRefunds: 0, afterRefunds: 0, confirmedPaymentCount: 0, confirmedRefundCount: 0 },
      month: { confirmedCollections: 0, confirmedRefunds: 0, afterRefunds: 0, confirmedPaymentCount: 0, confirmedRefundCount: 0 },
      historical: { confirmedCollections: 0, confirmedRefunds: 0, afterRefunds: 0, confirmedPaymentCount: 0, confirmedRefundCount: 0 },
      selectedPeriod: { confirmedCollections: 1250, confirmedRefunds: 250, afterRefunds: 1000, confirmedPaymentCount: 3, confirmedRefundCount: 1 },
      comparison: {
        start: '2026-10-13T00:00:00.000Z',
        end: '2026-11-11T23:59:59.999Z',
        previous: { confirmedCollections: 0, confirmedRefunds: 0, afterRefunds: 0, confirmedPaymentCount: 0, confirmedRefundCount: 0 },
        afterRefundsPercentChange: null,
        collectionsPercentChange: null,
      },
      daily: [{ day: '2026-12-10', confirmedCollections: 1250, confirmedRefunds: 250, afterRefunds: 1000 }],
      paymentMethods: [{
        method: 'WAVE',
        confirmedTransactionCount: 3,
        confirmedAmount: 1250,
        failedAttemptCount: 0,
        pendingAttemptCount: 0,
        successRateBasisPoints: 10000,
        failureRateBasisPoints: 0,
      }],
      plans: [{ name: 'Forfait 2 heures', paidPurchaseCount: 2, confirmedAmount: 1250 }],
    }));
  });

  it('shows confirmed collections separately from confirmed refunds and excludes simulation', async () => {
    render(<MemoryRouter><AdminFinancePage /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Revenus et rapports' })).toBeInTheDocument();
    expect(screen.getByText('FOURNISSEUR LIVE NON ACTIVÉ')).toBeInTheDocument();
    expect(screen.getAllByText(/1\s?250 FCFA/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^250 FCFA$/)).toBeInTheDocument();
    expect(screen.getByText(/1\s?000 FCFA/)).toBeInTheDocument();
    expect(screen.getByText('Ce montant n’est pas le bénéfice net.')).toBeInTheDocument();
  });
});
