import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ApiError,
  downloadAdminSalesCsv,
  getAdminSale,
  getAdminSales,
  type AdminSale,
  type AdminSaleDetail,
} from '../api';
import { formatPrice } from '../portal/format';

const statusLabels: Record<AdminSale['status'], string> = {
  PENDING_PAYMENT: 'En attente de paiement',
  PAID: 'Payée',
  PAYMENT_FAILED: 'Paiement échoué',
  CANCELLED: 'Annulée',
  REQUIRES_REVIEW: 'À vérifier',
};

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

export function AdminSalesPage() {
  const [items, setItems] = useState<AdminSale[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<AdminSale['status'] | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminSales({
        page,
        pageSize: 20,
        ...(query ? { q: query } : {}),
        ...(status ? { status } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });
      setItems(result.items);
      setTotal(result.total);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de charger les ventes.');
    } finally {
      setLoading(false);
    }
  }, [from, page, query, status, to]);

  useEffect(() => { void reload(); }, [reload]);

  async function exportCsv() {
    setExporting(true);
    setError('');
    try {
      await downloadAdminSalesCsv({
        ...(query ? { q: query } : {}),
        ...(status ? { status } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de télécharger le rapport des ventes.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/">Retour au tableau de bord</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading"><div>
          <p className="eyebrow">GESTION COMMERCIALE</p>
          <h1>Ventes</h1>
          <p className="muted">Les commandes et paiements restent distincts des droits d’accès Wi-Fi.</p>
        </div><button className="primary-button" type="button" disabled={exporting} onClick={() => void exportCsv()}>{exporting ? 'Export…' : 'Exporter CSV'}</button></div>
        <form className="customer-admin-filters" onSubmit={(event) => {
          event.preventDefault();
          setQuery(queryInput.trim());
          setPage(1);
        }}>
          <div className="customer-admin-filter-field"><label htmlFor="sales-search">Commande, forfait ou client</label><input id="sales-search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} /></div>
          <div className="customer-admin-filter-field"><label htmlFor="sales-status">Statut</label><select id="sales-status" value={status} onChange={(event) => { setStatus(event.target.value as AdminSale['status'] | ''); setPage(1); }}>
            <option value="">Tous</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></div>
          <div className="customer-admin-filter-field"><label htmlFor="sales-from">Du</label><input id="sales-from" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></div>
          <div className="customer-admin-filter-field"><label htmlFor="sales-to">Au</label><input id="sales-to" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></div>
          <button className="primary-button" type="submit">Rechercher</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="loading-state">Chargement des ventes…</p> : (
          <div className="customer-admin-table-wrap">
            <table className="customer-admin-table">
              <thead><tr><th>Commande</th><th>Client</th><th>Forfait</th><th>Prix snapshot</th><th>Durée</th><th>Statut paiement</th><th>Accès</th><th>Date</th><th /></tr></thead>
              <tbody>{items.map((sale) => (
                <tr key={sale.id}>
                  <td>{sale.reference}</td>
                  <td>{sale.customer.identifier}<small>{sale.customer.phoneMasked ?? 'Téléphone absent'}</small></td>
                  <td>{sale.plan.name}</td>
                  <td>{formatPrice(sale.amount)}</td>
                  <td>{formatDuration(sale.plan.durationSeconds)}</td>
                  <td>{statusLabels[sale.status]}{sale.simulationMode && <small>Simulation</small>}</td>
                  <td>{sale.accessStatus ?? 'Non créé'}</td>
                  <td><small>{new Date(sale.createdAt).toLocaleString('fr-CI')}</small></td>
                  <td><Link className="text-button" to={`/admin/sales/${encodeURIComponent(sale.id)}`}>Détail</Link></td>
                </tr>
              ))}</tbody>
            </table>
            {items.length === 0 && <p className="customer-admin-empty">Aucune vente pour ces filtres.</p>}
          </div>
        )}
        <nav className="customer-admin-pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
          <span>{total} vente(s) · page {page}</span>
          <button type="button" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Suivant</button>
        </nav>
      </section>
    </main>
  );
}

export function AdminSaleDetailPage() {
  const { id } = useParams();
  const [sale, setSale] = useState<AdminSaleDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    void getAdminSale(id)
      .then(setSale)
      .catch((reason) => setError(reason instanceof ApiError ? reason.message : 'Impossible de charger la vente.'));
  }, [id]);

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/admin/sales">Retour aux ventes</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading"><div><p className="eyebrow">FICHE DE VENTE</p><h1>{sale?.reference ?? 'Vente'}</h1></div></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!sale ? <p className="loading-state">Chargement…</p> : (
          <>
            <div className="simulation-banner" role="status">
              <span className="simulation-dot" />
              <div><strong>{sale.simulationMode ? 'VENTE SIMULÉE' : 'STATUT COMMERCIAL'}</strong><p>Le paiement confirmé ne signifie pas que l’accès Wi-Fi est activé.</p></div>
            </div>
            <dl className="portal-summary-facts">
              <div><dt>Client</dt><dd>{sale.customer.identifier} · {sale.customer.phoneMasked ?? 'Téléphone absent'}</dd></div>
              <div><dt>Statut de la vente</dt><dd>{statusLabels[sale.status]}</dd></div>
              <div><dt>Commande créée</dt><dd>{new Date(sale.createdAt).toLocaleString('fr-CI')}</dd></div>
              <div><dt>Paiement confirmé</dt><dd>{sale.paidAt ? new Date(sale.paidAt).toLocaleString('fr-CI') : 'Non confirmé'}</dd></div>
              <div><dt>Forfait snapshot</dt><dd>{sale.snapshot.planName} · {formatDuration(sale.snapshot.durationSeconds)}</dd></div>
              <div><dt>Prix confirmé au moment de l’achat</dt><dd>{formatPrice(sale.snapshot.amount)} · {sale.snapshot.currency}</dd></div>
              <div><dt>Conditions snapshot</dt><dd>{sale.snapshot.conditions ?? 'Aucune condition enregistrée.'}</dd></div>
            </dl>
            <h2>Historique des paiements</h2>
            {sale.payments.length === 0 ? <p className="muted">Aucune tentative de paiement enregistrée.</p> : sale.payments.map((payment) => (
              <article className="dashboard-panel" key={payment.id}>
                <p><strong>{payment.merchantTransactionReference}</strong> · {payment.status} · {payment.provider} · {formatPrice(payment.amount)} {payment.currency}</p>
                <p className="muted">Référence fournisseur : {payment.providerTransactionId ?? '—'} · moyen : {payment.paymentMethod}</p>
                {payment.events.map((event) => (
                  <p key={event.id}><strong>{event.eventType}</strong> · {event.providerStatus} · {event.processingStatus} · {new Date(event.receivedAt).toLocaleString('fr-CI')}</p>
                ))}
              </article>
            ))}
            <h2>Droit d’accès associé</h2>
            {sale.accessPass ? (
              <article className="dashboard-panel">
                <p>{sale.accessPass.status} · temps restant {formatDuration(sale.accessPass.remainingSeconds)} / {formatDuration(sale.accessPass.initialSeconds)}</p>
                <p className="muted">Appareil : {sale.accessPass.deviceBinding?.status ?? 'Non associé'} · identifiant appareil masqué</p>
                {sale.accessPass.events.map((event) => <p key={event.id}>{event.eventType} · {event.source} · {new Date(event.createdAt).toLocaleString('fr-CI')}</p>)}
              </article>
            ) : <p className="muted">Aucun droit d’accès n’a été créé.</p>}
          </>
        )}
      </section>
    </main>
  );
}
