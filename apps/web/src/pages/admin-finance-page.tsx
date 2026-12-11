import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ApiError,
  downloadAdminFinanceRevenueCsv,
  getAdminFinanceRevenue,
  type AdminRevenueReport,
} from '../api';
import { formatPrice } from '../portal/format';

const periods = [
  ['today', 'Aujourd’hui'],
  ['yesterday', 'Hier'],
  ['7d', '7 derniers jours'],
  ['30d', '30 derniers jours'],
  ['90d', '90 derniers jours'],
  ['month', 'Ce mois'],
  ['previous-month', 'Mois précédent'],
  ['year', 'Cette année'],
  ['custom', 'Période personnalisée'],
];

export function AdminFinancePage() {
  const [period, setPeriod] = useState('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<AdminRevenueReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (period === 'custom' && (!from || !to)) {
      setLoading(false);
      setReport(null);
      setError('Choisissez une date de début et une date de fin.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    void getAdminFinanceRevenue(period, period === 'custom' ? from : undefined, period === 'custom' ? to : undefined)
      .then((result) => { if (active) setReport(result); })
      .catch((reason) => { if (active) setError(reason instanceof ApiError ? reason.message : 'Impossible de charger le rapport financier.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [from, period, to]);

  const activeSummary = report?.selectedPeriod;
  const maxDaily = Math.max(1, ...(report?.daily.map((item) => item.confirmedCollections) ?? []));

  async function exportCsv() {
    setExporting(true);
    setError('');
    try {
      await downloadAdminFinanceRevenueCsv(period, period === 'custom' ? from : undefined, period === 'custom' ? to : undefined);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Impossible de télécharger le rapport.');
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
          <p className="eyebrow">GESTION FINANCIÈRE</p>
          <h1>Revenus et rapports</h1>
          <p className="muted">Encaissements confirmés moins remboursements confirmés — ce montant n’est pas le bénéfice net.</p>
        </div></div>
        <nav className="finance-nav" aria-label="Gestion commerciale et financière">
          <Link to="/admin/sales">Ventes</Link>
          <Link to="/admin/payments">Transactions</Link>
          <Link className="active" to="/admin/finance">Revenus et rapports</Link>
          <Link to="/admin/refunds">Remboursements</Link>
          <Link to="/admin/finance/anomalies">Anomalies</Link>
        </nav>
        <div className="simulation-banner" role="status">
          <span className="simulation-dot" />
          <div>
            <strong>{report?.liveProviderEnabled ? 'DONNÉES FOURNISSEUR NON SIMULÉES' : 'FOURNISSEUR LIVE NON ACTIVÉ'}</strong>
            <p>Les paiements simulés sont exclus. Seuls les paiements fournisseur confirmés en XOF sont comptabilisés; aucune donnée fictive n’est ajoutée.</p>
          </div>
        </div>
        <div className="dashboard-period-controls finance-period">
          <label htmlFor="finance-period">Période</label>
          <select id="finance-period" value={period} onChange={(event) => setPeriod(event.target.value)}>
            {periods.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </div>
        {period === 'custom' && (
          <div className="customer-admin-filters">
            <div className="customer-admin-filter-field"><label htmlFor="finance-from">Du</label><input id="finance-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
            <div className="customer-admin-filter-field"><label htmlFor="finance-to">Au</label><input id="finance-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></div>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {loading && !report ? <p className="loading-state">Chargement des revenus…</p> : report && activeSummary && (
          <>
            <section className="stats-grid finance-stats-grid" aria-label="Revenus confirmés">
              <article className="stat-card"><p>Encaissements confirmés</p><strong>{formatPrice(activeSummary.confirmedCollections)}</strong><small>{activeSummary.confirmedPaymentCount} paiement(s) · période sélectionnée</small></article>
              <article className="stat-card"><p>Remboursements confirmés</p><strong>{formatPrice(activeSummary.confirmedRefunds)}</strong><small>{activeSummary.confirmedRefundCount} remboursement(s)</small></article>
              <article className="stat-card"><p>Après remboursements</p><strong>{formatPrice(activeSummary.afterRefunds)}</strong><small>Ce montant n’est pas le bénéfice net.</small></article>
            </section>
            <article className="dashboard-panel finance-comparison">
              <div><p className="eyebrow">COMPARAISON DE PÉRIODES ÉQUIVALENTES</p><strong>Après remboursements</strong></div>
              <p>{report.comparison.afterRefundsPercentChange === null
                ? 'Comparaison indisponible : la période précédente est à zéro.'
                : `${report.comparison.afterRefundsPercentChange > 0 ? '+' : ''}${report.comparison.afterRefundsPercentChange.toFixed(2)} % par rapport à la période précédente.`}</p>
            </article>
            <section className="finance-summary-grid">
              <article className="dashboard-panel"><h2>Aujourd’hui</h2><strong>{formatPrice(report.today.afterRefunds)}</strong><small>Net des remboursements confirmés</small></article>
              <article className="dashboard-panel"><h2>Cette semaine</h2><strong>{formatPrice(report.week.afterRefunds)}</strong><small>Depuis le lundi · Africa/Abidjan</small></article>
              <article className="dashboard-panel"><h2>Ce mois</h2><strong>{formatPrice(report.month.afterRefunds)}</strong><small>Depuis le premier du mois</small></article>
              <article className="dashboard-panel"><h2>Historique</h2><strong>{formatPrice(report.historical.afterRefunds)}</strong><small>Confirmations fournisseur non simulées</small></article>
            </section>
            <section className="dashboard-chart-grid finance-detail-grid">
              <article className="dashboard-panel">
                <div className="dashboard-panel-heading"><div><p className="eyebrow">TENDANCE</p><h2>Encaissements journaliers</h2></div></div>
                {report.daily.length === 0 ? <p className="muted">Aucun encaissement confirmé sur cette période.</p> : (
                  <div className="dashboard-bars">
                    {report.daily.map((item) => <div className="dashboard-bar-column" key={item.day}>
                      <div className="dashboard-bar" style={{ height: `${Math.max(4, item.confirmedCollections / maxDaily * 100)}%` }} title={`${item.day} : ${formatPrice(item.confirmedCollections)}`} />
                      <span>{item.day.slice(5)}</span>
                    </div>)}
                  </div>
                )}
              </article>
              <article className="dashboard-panel">
                <div className="dashboard-panel-heading"><div><p className="eyebrow">OPÉRATEURS</p><h2>Par moyen de paiement</h2></div></div>
                {report.paymentMethods.length === 0 ? <p className="muted">Aucune transaction confirmée.</p> : <div className="dashboard-method-list">
                  {report.paymentMethods.map((item) => <div key={item.method}>
                    <span>{item.method}</span><strong>{item.confirmedTransactionCount} confirmé(s)</strong>
                    <small>{formatPrice(item.confirmedAmount)} · échecs {item.failedAttemptCount} · en attente {item.pendingAttemptCount}</small>
                    <small>{item.successRateBasisPoints === null ? 'Taux non calculable' : `Réussite ${(item.successRateBasisPoints / 100).toFixed(2)} %`} · {item.failureRateBasisPoints === null ? 'échec non calculable' : `échec ${(item.failureRateBasisPoints / 100).toFixed(2)} %`}</small>
                  </div>)}
                </div>}
              </article>
            </section>
            <article className="dashboard-panel finance-plans-panel">
              <div className="dashboard-panel-heading"><div><p className="eyebrow">VENTES CONFIRMÉES</p><h2>Forfaits les plus vendus</h2></div></div>
              {report.plans.length === 0 ? <p className="muted">Aucune vente confirmée par un fournisseur sur cette période.</p> : (
                <ol className="dashboard-plan-list">{report.plans.map((item) => <li key={item.name}><span>{item.name}</span><strong>{item.paidPurchaseCount} achat(s)</strong><small>{formatPrice(item.confirmedAmount)}</small></li>)}</ol>
              )}
            </article>
            <div className="dashboard-export-row">
              <span>Généré le {new Date().toLocaleString('fr-CI', { timeZone: report.timezone })} · {report.timezone}</span>
              <button className="primary-button" type="button" disabled={exporting || period === 'custom' && (!from || !to)} onClick={() => void exportCsv()}>{exporting ? 'Export…' : 'Télécharger CSV'}</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
