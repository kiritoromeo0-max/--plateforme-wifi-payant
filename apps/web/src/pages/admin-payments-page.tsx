import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  ApiError,
  downloadAdminPaymentReceipt,
  downloadAdminPaymentsCsv,
  getAdminPayment,
  getAdminPayments,
  verifyAdminPayment,
  type AdminPayment,
} from '../api';
import { formatPrice } from '../portal/format';

const statusLabels: Record<AdminPayment['status'], string> = {
  INITIALIZED: 'Initialisée',
  PENDING: 'En attente',
  CONFIRMED: 'Confirmée',
  FAILED: 'Échec',
  CANCELLED: 'Annulée',
  EXPIRED: 'Expirée',
  UNKNOWN: 'À vérifier',
};

const methodLabels: Record<AdminPayment['paymentMethod'], string> = {
  ORANGE_MONEY: 'Orange Money',
  MTN_MOBILE_MONEY: 'MTN Mobile Money',
  WAVE: 'Wave',
};

export function AdminPaymentsPage() {
  const [items, setItems] = useState<AdminPayment[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<AdminPayment['status'] | ''>('');
  const [method, setMethod] = useState<AdminPayment['paymentMethod'] | ''>('');
  const [provider, setProvider] = useState<AdminPayment['provider'] | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminPayments({
        page,
        ...(query ? { q: query } : {}),
        ...(status ? { status } : {}),
        ...(method ? { paymentMethod: method } : {}),
        ...(provider ? { provider } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(minAmount ? { minAmount: Number(minAmount) } : {}),
        ...(maxAmount ? { maxAmount: Number(maxAmount) } : {}),
      });
      setItems(result.items);
      setTotal(result.total);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de charger les paiements.');
    } finally {
      setLoading(false);
    }
  }, [from, maxAmount, method, minAmount, page, provider, query, status, to]);

  useEffect(() => { void reload(); }, [reload]);

  async function exportCsv() {
    setExporting(true);
    setError('');
    try {
      await downloadAdminPaymentsCsv({
        ...(query ? { q: query } : {}),
        ...(status ? { status } : {}),
        ...(method ? { paymentMethod: method } : {}),
        ...(provider ? { provider } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(minAmount ? { minAmount: Number(minAmount) } : {}),
        ...(maxAmount ? { maxAmount: Number(maxAmount) } : {}),
      });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de télécharger le rapport des transactions.');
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
          <p className="eyebrow">TRANSACTIONS FINANCIÈRES</p>
          <h1>Transactions</h1>
          <p className="muted">Toutes les tentatives de paiement, y compris les échecs et les confirmations en attente.</p>
        </div><button className="primary-button" type="button" disabled={exporting} onClick={() => void exportCsv()}>{exporting ? 'Export…' : 'Exporter CSV'}</button></div>
        <div className="simulation-banner" role="status">
          <span className="simulation-dot" />
          <div><strong>SIMULATION DISTINCTE DES ENCAISSEMENTS</strong><p>Les transactions simulées ne sont pas incluses dans les revenus financiers.</p></div>
        </div>
        <form className="customer-admin-filters" onSubmit={(event) => {
          event.preventDefault();
          setQuery(queryInput.trim());
          setPage(1);
        }}>
          <div className="customer-admin-filter-field"><label htmlFor="payment-search">Référence, commande ou client</label><input id="payment-search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} /></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-status">Statut</label><select id="payment-status" value={status} onChange={(event) => { setStatus(event.target.value as AdminPayment['status'] | ''); setPage(1); }}>
            <option value="">Tous</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-method">Moyen</label><select id="payment-method" value={method} onChange={(event) => { setMethod(event.target.value as AdminPayment['paymentMethod'] | ''); setPage(1); }}>
            <option value="">Tous</option>
            {Object.entries(methodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-provider">Fournisseur</label><select id="payment-provider" value={provider} onChange={(event) => { setProvider(event.target.value as AdminPayment['provider'] | ''); setPage(1); }}>
            <option value="">Tous</option><option value="CINETPAY">CinetPay</option><option value="SIMULATED">Simulation</option>
          </select></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-from">Du</label><input id="payment-from" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-to">Au</label><input id="payment-to" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-min-amount">Montant min. FCFA</label><input id="payment-min-amount" type="number" min="0" step="1" value={minAmount} onChange={(event) => { setMinAmount(event.target.value); setPage(1); }} /></div>
          <div className="customer-admin-filter-field"><label htmlFor="payment-max-amount">Montant max. FCFA</label><input id="payment-max-amount" type="number" min="0" step="1" value={maxAmount} onChange={(event) => { setMaxAmount(event.target.value); setPage(1); }} /></div>
          <button className="primary-button" type="submit">Rechercher</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="loading-state">Chargement des transactions…</p> : (
          <div className="customer-admin-table-wrap">
            <table className="customer-admin-table">
              <thead><tr><th>Référence</th><th>Commande / client</th><th>Montant</th><th>Moyen</th><th>Fournisseur</th><th>Statut</th><th>Dates</th><th>Action</th></tr></thead>
              <tbody>
                {items.map((payment) => (
                  <tr key={payment.id}>
                    <td>{payment.merchantTransactionReference}</td>
                    <td>{payment.purchaseReference}<small>{payment.customerIdentifier} · {payment.customerPhoneMasked ?? 'téléphone absent'}</small></td>
                    <td>{formatPrice(payment.amount)}</td>
                    <td>{methodLabels[payment.paymentMethod]}</td>
                    <td>{payment.provider}</td>
                    <td>{statusLabels[payment.status]}</td>
                    <td><small>Créée {new Date(payment.createdAt).toLocaleString('fr-CI')}</small>{payment.confirmedAt && <small>Confirmée {new Date(payment.confirmedAt).toLocaleString('fr-CI')}</small>}</td>
                    <td><Link className="text-button" to={`/admin/payments/${encodeURIComponent(payment.id)}`}>Consulter</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length === 0 && <p className="customer-admin-empty">Aucune transaction.</p>}
          </div>
        )}
        <nav className="customer-admin-pager"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button><span>{total} transaction(s) · page {page}</span><button type="button" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Suivant</button></nav>
      </section>
    </main>
  );
}

export function AdminPaymentDetailPage() {
  const { id } = useParams();
  const [payment, setPayment] = useState<AdminPayment | null>(null);
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);

  useEffect(() => {
    if (!id) return;
    void getAdminPayment(id).then(setPayment).catch((reason) => setError(reason instanceof ApiError ? reason.message : 'Impossible de charger la transaction.'));
  }, [id]);

  async function verify() {
    if (!id) return;
    setVerifying(true);
    setError('');
    try {
      setPayment(await verifyAdminPayment(id));
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de vérifier la transaction.');
    } finally {
      setVerifying(false);
    }
  }

  async function downloadReceipt() {
    if (!id) return;
    setDownloadingReceipt(true);
    setError('');
    try {
      await downloadAdminPaymentReceipt(id);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de télécharger le reçu.');
    } finally {
      setDownloadingReceipt(false);
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar"><Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link><Link className="text-button" to="/admin/payments">Retour aux paiements</Link></header>
      <section className="dashboard-content">
        <div className="page-heading"><div><p className="eyebrow">FICHE TRANSACTION</p><h1>{payment?.merchantTransactionReference ?? 'Paiement'}</h1></div></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!payment ? <p className="loading-state">Chargement…</p> : (
          <>
            <article className="notice"><strong>{statusLabels[payment.status]}</strong><p>{payment.planName} · {formatPrice(payment.amount)} · {methodLabels[payment.paymentMethod]} · {payment.provider}</p></article>
            <dl className="portal-summary-facts">
              <div><dt>Commande</dt><dd>{payment.purchaseReference}</dd></div>
              <div><dt>Client</dt><dd>{payment.customerIdentifier}<br />{payment.customerPhoneMasked ?? 'Téléphone absent'}</dd></div>
              <div><dt>Référence marchand</dt><dd>{payment.merchantTransactionReference}</dd></div>
              <div><dt>Référence interne fournisseur</dt><dd>{payment.externalReference}</dd></div>
              <div><dt>Référence fournisseur</dt><dd>{payment.providerTransactionId ?? '—'}</dd></div>
              <div><dt>Droit d’accès</dt><dd>{payment.accessPass ? `${payment.accessPass.status} · ${payment.accessPass.id}` : 'Non créé'}</dd></div>
              <div><dt>Confirmation</dt><dd>{payment.confirmedAt ? new Date(payment.confirmedAt).toLocaleString('fr-CI') : '—'}</dd></div>
            </dl>
            <button className="primary-button" type="button" disabled={verifying || payment.status === 'CONFIRMED'} onClick={() => void verify()}>{verifying ? 'Vérification…' : 'Interroger le fournisseur'}</button>
            <button type="button" disabled={downloadingReceipt || payment.status !== 'CONFIRMED'} onClick={() => void downloadReceipt()}>{downloadingReceipt ? 'Téléchargement…' : 'Télécharger le reçu PDF'}</button>
            <h2>Historique</h2>
            {payment.events.map((event) => <p key={event.id}><strong>{event.eventType}</strong> · {event.providerStatus} · {event.processingStatus} · {event.signatureVerified ? 'signature vérifiée' : 'signature non vérifiée'} · {new Date(event.receivedAt).toLocaleString('fr-CI')}</p>)}
          </>
        )}
      </section>
    </main>
  );
}
