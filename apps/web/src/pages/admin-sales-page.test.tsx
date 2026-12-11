import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminSalesPage } from './admin-sales-page';

describe('admin sales page', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('lists purchase snapshots and applies search and status filters', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      items: [{
        id: 'purchase-1',
        reference: 'purchase-1',
        customer: { id: 'customer-1', identifier: 'client-01', phoneMasked: '********90' },
        plan: { id: 'plan-1', name: 'Forfait 2 heures', durationSeconds: 7200 },
        amount: 500,
        currency: 'XOF',
        status: 'PAID',
        accessStatus: 'READY',
        paymentCount: 1,
        simulationMode: true,
        createdAt: '2026-12-11T10:00:00.000Z',
        paidAt: '2026-12-11T10:01:00.000Z',
      }],
      page: 1,
      pageSize: 20,
      total: 1,
    }));

    render(<MemoryRouter><AdminSalesPage /></MemoryRouter>);
    expect(await screen.findByText('Forfait 2 heures')).toBeInTheDocument();
    expect(screen.getByText('********90')).toBeInTheDocument();
    expect(screen.getByText('READY')).toBeInTheDocument();
    expect(screen.getByText('Simulation')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Commande, forfait ou client'), { target: { value: 'client-01' } });
    fireEvent.change(screen.getByLabelText('Statut'), { target: { value: 'PAID' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('q=client-01'),
        expect.objectContaining({ credentials: 'include' }),
      );
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('status=PAID');
    });
  });
});
