import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  ApiError,
  getAdminRefunds,
  recordAdminRefundCompletion,
  requestAdminRefund,
  transitionAdminRefund,
  type AdminRefund,
} from '../api';
import { useAuth } from '../auth-context';
import { formatPrice } from '../portal/format';

const statusLabels: Record<AdminRefund['status'], string> = {
  REQUESTED: 'Demandé',
  UNDER_REVIEW: 'En examen',
  APPROVED: 'Approuvé',
  PROCESSING: 'Action externe en cours',
  SUCCEEDED: 'Confirmé par preuve',
  FAILED: 'Échec externe',
  REJECTED: 'Refusé',
};

export function AdminRefundsPage() {
  const { admin } = useAuth();
  const [items, setItems] = useState<AdminRefund[]>([]);
  const [statusFilter, setStatusFilter] = useState<AdminRefund['status'] | ''>('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [justification, setJustification] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [providerRefundReference, setProviderRefundReference] = useState('');
  const [proofReference, setProofReference] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminRefunds({ page, pageSize: 20, ...(statusFilter ? { status: statusFilter } : {}) });
      setItems(result.items);
      setTotal(result.total);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Impossible de charger les demandes de remboursement.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => { void reload(); }, [reload]);

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy('new');
    setError('');
    try {
      await requestAdminRefund({
        paymentId: paymentId.trim(),
        amount: Number(amount),
        reason: reason.trim(),
        justification: justification.trim(),
      });
      setPaymentId('');
      setAmount('');
      setReason('');
      setJustification('');
      await reload();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Impossible de créer la demande.');
    } finally {
      setBusy('');
    }
  }

  async function transition(refund: AdminRefund, action: 'review' | 'approve' | 'reject' | 'processing') {
    if (reviewNote.trim().length < 10) {
      setError('Ajoutez un motif détaillé d’au moins 10 caractères.');
      return;
    }
    setBusy(refund.id);
    setError('');
    try {
      await transitionAdminRefund(refund.id, action, reviewNote.trim());
      setReviewNote('');
      await reload();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Impossible de mettre à jour le remboursement.');
    } finally {
      setBusy('');
    }
  }

  async function recordCompletion(refund: AdminRefund) {
    if (reviewNote.trim().length < 10 || !providerRefundReference.trim() || !proofReference.trim()) {
      setError('La référence fournisseur, la preuve externe et une note de vérification sont requises.');
      return;
    }
    setBusy(refund.id);
    setError('');
    try {
      await recordAdminRefundCompletion(refund.id, {
        providerRefundReference: providerRefundReference.trim(),
        externalProofReference: proofReference.trim(),
        note: reviewNote.trim(),
      });
      setReviewNote('');
      setProviderRefundReference('');
      setProofReference('');
      await reload();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Impossible d’enregistrer la preuve de remboursement.');
    } finally {
      setBusy('');
    }
  }

  async function recordFailure(refund: AdminRefund) {
    if (reviewNote.trim().length < 10) {
      setError('Ajoutez une note expliquant l’échec externe.');
      return;
    }
    setBusy(refund.id);
    setError('');
    try {
      await transitionAdminRefund(refund.id, 'record-failure', reviewNote.trim());
      setReviewNote('');
      await reload();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'Impossible de mettre à jour le remboursement.');
    } finally {
      setBusy('');
    }
  }

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/">WIFI<span>PAYANT</span></Link>
        <Link className="text-button" to="/admin/finance">Retour aux revenus</Link>
      </header>
      <section className="dashboard-content">
        <div className="page-heading"><div>
          <p className="eyebrow">OPÉRATIONS FINANCIÈRES SENSIBLES</p>
          <h1>Remboursements</h1>
          <p className="muted">Aucune action de remboursement n’est exécutée par cette application.</p>
        </div></div>
        <nav className="finance-nav" aria-label="Gestion commerciale et financière">
          <Link to="/admin/sales">Ventes</Link><Link to="/admin/payments">Transactions</Link>
          <Link to="/admin/finance">Revenus et rapports</Link><Link className="active" to="/admin/refunds">Remboursements</Link>
          <Link to="/admin/finance/anomalies">Anomalies</Link>
        </nav>
        <div className="simulation-banner" role="status">
          <span className="simulation-dot" />
          <div><strong>ACTION EXTERNE REQUISE</strong><p>Une demande reste une demande. L’application n’appelle aucun endpoint de remboursement; une preuve vérifiée est obligatoire avant de l’enregistrer comme confirmée.</p></div>
        </div>
        <form className="refund-request-form" onSubmit={(event) => void submitRequest(event)}>
          <h2>Créer une demande</h2>
          <p className="muted">Le paiement doit être confirmé par un fournisseur non simulé. Le montant disponible est vérifié sous verrou transactionnel.</p>
          <label htmlFor="refund-payment-id">Identifiant interne du paiement</label>
          <input id="refund-payment-id" value={paymentId} onChange={(event) => setPaymentId(event.target.value)} required />
          <label htmlFor="refund-amount">Montant demandé (FCFA)</label>
          <input id="refund-amount" type="number" min="1" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required />
          <label htmlFor="refund-reason">Motif</label>
          <input id="refund-reason" maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} required />
          <label htmlFor="refund-justification">Justification</label>
          <textarea id="refund-justification" maxLength={2000} minLength={10} value={justification} onChange={(event) => setJustification(event.target.value)} required />
          <button className="primary-button" type="submit" disabled={busy === 'new'}>{busy === 'new' ? 'Création…' : 'Soumettre la demande'}</button>
        </form>
        <div className="customer-admin-filters">
          <div className="customer-admin-filter-field"><label htmlFor="refund-status">Statut</label><select id="refund-status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as AdminRefund['status'] | ''); setPage(1); }}>
            <option value="">Tous</option>
            {Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="loading-state">Chargement des demandes…</p> : items.length === 0 ? <p className="customer-admin-empty">Aucune demande de remboursement.</p> : (
          <div className="refund-list">
            {items.map((refund) => {
              const isRequester = refund.requestedBy.id === admin?.id;
              const canApprove = admin?.role === 'SUPER_ADMIN' && !isRequester;
              const canAct = refund.status === 'REQUESTED' || refund.status === 'UNDER_REVIEW' || refund.status === 'APPROVED' || refund.status === 'PROCESSING';
              return (
                <article className="dashboard-panel" key={refund.id}>
                  <div className="dashboard-panel-heading"><div><p className="eyebrow">{statusLabels[refund.status]} · {refund.provider}</p><h2>{formatPrice(refund.amount)} demandés</h2></div><time>{new Date(refund.createdAt).toLocaleString('fr-CI')}</time></div>
                  <p>{refund.reason} — {refund.justification}</p>
                  <p className="muted">{refund.planName} · {refund.customerIdentifier} · {refund.customerPhoneMasked ?? 'Téléphone absent'} · Paiement {refund.paymentReference}</p>
                  <p className="muted">Demandeur : {refund.requestedBy.name} · Approbateur : {refund.approvedBy?.name ?? '—'} · Paiement encaissé : {formatPrice(refund.paymentAmount)}</p>
                  {refund.resolutionNote && <p>Note : {refund.resolutionNote}</p>}
                  {refund.externalProofReference && <p>Preuve vérifiée : {refund.externalProofReference} · Réf. fournisseur : {refund.providerRefundReference}</p>}
                  {canAct && (
                    <div className="refund-actions">
                      <label htmlFor={`refund-note-${refund.id}`}>Note de revue / preuve (minimum 10 caractères)</label>
                      <textarea id={`refund-note-${refund.id}`} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} />
                      {refund.status === 'REQUESTED' && !isRequester && <button type="button" disabled={busy === refund.id} onClick={() => void transition(refund, 'review')}>Commencer l’examen</button>}
                      {(refund.status === 'REQUESTED' || refund.status === 'UNDER_REVIEW') && canApprove && <>
                        <button type="button" disabled={busy === refund.id} onClick={() => void transition(refund, 'approve')}>Approuver</button>
                        <button type="button" disabled={busy === refund.id} onClick={() => void transition(refund, 'reject')}>Refuser</button>
                      </>}
                      {refund.status === 'APPROVED' && admin?.role === 'SUPER_ADMIN' && <button type="button" disabled={busy === refund.id} onClick={() => void transition(refund, 'processing')}>Marquer l’action externe en cours</button>}
                      {(refund.status === 'APPROVED' || refund.status === 'PROCESSING') && admin?.role === 'SUPER_ADMIN' && <>
                        <button type="button" disabled={busy === refund.id} onClick={() => void recordFailure(refund)}>Enregistrer un échec externe vérifié</button>
                        <label htmlFor={`refund-provider-reference-${refund.id}`}>Référence du remboursement fournisseur</label>
                        <input id={`refund-provider-reference-${refund.id}`} value={providerRefundReference} onChange={(event) => setProviderRefundReference(event.target.value)} />
                        <label htmlFor={`refund-proof-${refund.id}`}>Référence de la preuve vérifiée</label>
                        <input id={`refund-proof-${refund.id}`} value={proofReference} onChange={(event) => setProofReference(event.target.value)} />
                        <button type="button" disabled={busy === refund.id} onClick={() => void recordCompletion(refund)}>Enregistrer le remboursement confirmé</button>
                      </>}
                    </div>
                  )}
                  {isRequester && !canApprove && refund.status === 'UNDER_REVIEW' && <p className="muted">La validation doit être faite par un autre administrateur SUPER_ADMIN.</p>}
                </article>
              );
            })}
          </div>
        )}
        <nav className="customer-admin-pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
          <span>{total} demande(s) · page {page}</span>
          <button type="button" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Suivant</button>
        </nav>
      </section>
    </main>
  );
}
