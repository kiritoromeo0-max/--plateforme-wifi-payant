import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ApiError,
  downloadAdminAnomaliesCsv,
  getAdminFinancialAnomalies,
  resolveAdminFinancialAnomaly,
  type AdminFinancialAnomaly,
} from '../api';

const severityLabels: Record<AdminFinancialAnomaly['severity'], string> = {
  CRITICAL: 'Critique',
  ERROR: 'Erreur',
  WARNING: 'Avertissement',
  INFO: 'Information',
};

const statusLabels: Record<AdminFinancialAnomaly['status'], string> = {
  OPEN: 'Ouverte',
  INVESTIGATING: 'En cours d’analyse',
  RESOLVED: 'Résolue',
  IGNORED_WITH_REASON: 'Ignorée avec motif',
};

export function AdminFinancialAnomaliesPage() {
  const [items, setItems] = useState<AdminFinancialAnomaly[]>([]);
  const [status, setStatus] = useState<AdminFinancialAnomaly['status'] | ''>('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState('');
  const [exporting, setExporting] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getAdminFinancialAnomalies({ page, pageSize: 20, ...(status ? { status } : {}) });
      setItems(result.items);
      setTotal(result.total);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de charger les anomalies.');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => { void reload(); }, [reload]);

  async function exportCsv() {
    setExporting(true);
    setError('');
    try {
      await downloadAdminAnomaliesCsv({ ...(status ? { status } : {}) });
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de télécharger le rapport des anomalies.');
    } finally {
      setExporting(false);
    }
  }

  async function transition(item: AdminFinancialAnomaly, nextStatus: 'INVESTIGATING' | 'RESOLVED' | 'IGNORED_WITH_REASON') {
    const note = notes[item.id]?.trim() ?? '';
    if (note.length < 10) {
      setError('Ajoutez un motif détaillé d’au moins 10 caractères.');
      return;
    }
    setSavingId(item.id);
    setError('');
    try {
      await resolveAdminFinancialAnomaly(item.id, nextStatus, note);
      setNotes((current) => ({ ...current, [item.id]: '' }));
      await reload();
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de mettre à jour l’anomalie.');
    } finally {
      setSavingId('');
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
          <p className="eyebrow">CONTRÔLE DES TRANSACTIONS</p>
          <h1>Anomalies financières</h1>
          <p className="muted">Les détections sont enregistrées et chaque clôture exige une justification auditée.</p>
        </div><button className="primary-button" type="button" disabled={exporting} onClick={() => void exportCsv()}>{exporting ? 'Export…' : 'Exporter CSV'}</button></div>
        <nav className="finance-nav" aria-label="Gestion commerciale et financière">
          <Link to="/admin/sales">Ventes</Link><Link to="/admin/payments">Transactions</Link>
          <Link to="/admin/finance">Revenus et rapports</Link><Link to="/admin/refunds">Remboursements</Link>
          <Link className="active" to="/admin/finance/anomalies">Anomalies</Link>
        </nav>
        <div className="customer-admin-filters">
          <div className="customer-admin-filter-field"><label htmlFor="anomaly-status">État</label><select id="anomaly-status" value={status} onChange={(event) => { setStatus(event.target.value as AdminFinancialAnomaly['status'] | ''); setPage(1); }}>
            <option value="">Tous</option>
            {Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading ? <p className="loading-state">Analyse des transactions…</p> : items.length === 0 ? <p className="customer-admin-empty">Aucune anomalie trouvée.</p> : (
          <div className="finance-anomaly-list">
            {items.map((item) => {
              const closed = item.status === 'RESOLVED' || item.status === 'IGNORED_WITH_REASON';
              return (
                <article className={`dashboard-panel anomaly-${item.severity.toLowerCase()}`} key={item.id}>
                  <div className="dashboard-panel-heading">
                    <div><p className="eyebrow">{severityLabels[item.severity]} · {statusLabels[item.status]}</p><h2>{item.type.replaceAll('_', ' ')}</h2></div>
                    <time>{new Date(item.detectedAt).toLocaleString('fr-CI')}</time>
                  </div>
                  <p>{item.description}</p>
                  <div className="anomaly-links">
                    {item.purchaseId && <Link to={`/admin/sales/${encodeURIComponent(item.purchaseId)}`}>Voir la vente</Link>}
                    {item.paymentId && <Link to={`/admin/payments/${encodeURIComponent(item.paymentId)}`}>Voir la transaction</Link>}
                  </div>
                  {item.resolutionNote && <p className="muted">Justification : {item.resolutionNote}</p>}
                  {!closed && (
                    <div className="anomaly-actions">
                      <label htmlFor={`anomaly-note-${item.id}`}>Note de suivi / justification</label>
                      <textarea id={`anomaly-note-${item.id}`} value={notes[item.id] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} />
                      <div>
                        <button type="button" disabled={savingId === item.id} onClick={() => void transition(item, 'INVESTIGATING')}>En cours d’analyse</button>
                        <button type="button" disabled={savingId === item.id} onClick={() => void transition(item, 'RESOLVED')}>Résoudre</button>
                        <button type="button" disabled={savingId === item.id} onClick={() => void transition(item, 'IGNORED_WITH_REASON')}>Ignorer avec motif</button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <nav className="customer-admin-pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
          <span>{total} anomalie(s) · page {page}</span>
          <button type="button" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Suivant</button>
        </nav>
      </section>
    </main>
  );
}
