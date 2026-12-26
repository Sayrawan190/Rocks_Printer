import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtMoney, fmtNum } from '../i18n.js';
import { Avatar, Loader, PageHead, StatCard, SummaryRow } from '../components/Shared.jsx';

export default function Statistics() {
  const { t, language, toast } = useApp();
  const [d, setD] = useState(null);
  const [dash, setDash] = useState(null);

  useEffect(() => {
    Promise.all([api('/api/statistics'), api('/api/dashboard')])
      .then(([stats, dashboard]) => { setD(stats); setDash(dashboard); })
      .catch((error) => toast(error.message, 'error'));
  }, [toast]);

  if (!d || !dash) return <Loader />;
  const c = dash.cards;
  const total = Number(d.global.total) || 0;
  const share = (n) => (total ? (Number(n) / total) * 100 : 0);
  const totalMinutes = Number(d.global.print_minutes) || 0;
  const usage = d.users
    .map((u) => ({ ...u, percent: totalMinutes ? (u.print_minutes / totalMinutes) * 100 : 0 }))
    .sort((a, b) => b.print_minutes - a.print_minutes);
  const printTime = (minutes) => (minutes < 60
    ? `${fmtNum(minutes, language)} ${t('minutes')}`
    : `${fmtNum(minutes / 60, language, 1)} ${t('hours')}`);

  return (
    <>
      <PageHead subtitle={t('statisticsSubtitle')} />

      <section className="feature-stat">
        <div>
          <p className="eyebrow">{t('totalPrints')}</p>
          <strong className="feature-value">{fmtNum(total, language)}</strong>
          <p className="muted">{fmtNum(d.global.grams, language, 1)}g · {t('totalConsumed')}</p>
        </div>
        <div className="split-bar" aria-hidden="true">
          <span className="good" style={{ width: `${share(d.global.successful)}%` }} />
          <span className="bad" style={{ width: `${share(d.global.failed)}%` }} />
          <span className="warn" style={{ width: `${share(d.global.canceled)}%` }} />
        </div>
        <div className="split-legend">
          <span className="good">{t('successful')} <b>{fmtNum(d.global.successful, language)}</b></span>
          <span className="bad">{t('failedPrints')} <b>{fmtNum(d.global.failed, language)}</b></span>
          <span className="warn">{t('canceledPrints')} <b>{fmtNum(d.global.canceled, language)}</b></span>
        </div>
      </section>

      <section className="panel usage-panel">
        <div className="usage-head">
          <h3>{t('printerUsage')}</h3>
          <p className="muted">{t('printerUsageHint')}</p>
        </div>
        <ul className="usage-list">
          {usage.map((u) => (
            <li key={u.id} className="lc-row">
              <Avatar name={u.display_name} />
              <div className="lc-main">
                <div className="usage-row">
                  <b>{u.display_name}</b>
                  <span className="muted">{printTime(u.print_minutes)}</span>
                  <strong dir="ltr">{fmtNum(u.percent, language, 1)}%</strong>
                </div>
                <div className="progress" aria-hidden="true"><span style={{ width: `${u.percent}%` }} /></div>
              </div>
            </li>
          ))}
        </ul>
        <SummaryRow label={t('totalPrintTime')} value={printTime(totalMinutes)} />
      </section>

      <div className="stats-grid">
        <StatCard label={t('printerStatus')} value={dash.current ? t(dash.current.status.toLowerCase()) : t('idle')} note={dash.current ? dash.current.product_name : t('noActivePrint')} icon="printer" tone="accent" />
        <StatCard label={t('queueCount')} value={fmtNum(c.queue.pending, language)} icon="queue" />
        <StatCard label={t('spools')} value={fmtNum(c.filaments.count, language)} note={`${fmtNum(c.filaments.grams, language, 1)} ${t('grams')}`} icon="spool" />
        <StatCard label={t('printsMonth')} value={fmtNum(c.history.month, language)} icon="chart" />
        <StatCard label={t('favoriteItems')} value={fmtNum(c.favorites, language)} icon="star" />
        <StatCard label={t('maintenanceCost')} value={`${fmtMoney(d.maintenance.total_cost, 2)} ${t('sar')}`} icon="wrench" />
        <StatCard label={t('mostUsedFilament')} value={d.top.filament || '—'} icon="spool" />
        <StatCard label={t('mostUsedColor')} value={d.top.color || '—'} icon="flame" />
        <StatCard label={t('mostActiveUser')} value={d.top.active_user || '—'} icon="user" />
      </div>

      <div className="two-col">
        <section className="section">
          <div className="section-title"><h3>{t('userPerformance')}</h3></div>
          <div className="list">
            {d.users.map((u) => (
              <article key={u.display_name} className="list-card user-perf">
                <div className="lc-row">
                  <Avatar name={u.display_name} />
                  <div className="lc-main">
                    <div className="lc-title">
                      <h3>{u.display_name}</h3>
                      <strong className="perf-rate" dir="ltr">{fmtNum(u.success_rate, language, 1)}%</strong>
                    </div>
                    <div className="progress"><span style={{ width: `${u.success_rate}%` }} /></div>
                  </div>
                </div>
                <div className="lc-facts four">
                  <div><small>{t('totalPrints')}</small><b>{fmtNum(u.total_prints, language)}</b></div>
                  <div><small>{t('successful')}</small><b className="good">{fmtNum(u.successful, language)}</b></div>
                  <div><small>{t('failedPrints')}</small><b className="bad">{fmtNum(u.failed, language)}</b></div>
                  <div><small>{t('gramsUsed')}</small><b>{fmtNum(u.grams, language, 0)}g</b></div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-title"><h3>{t('maintenanceOverview')}</h3></div>
          <div className="panel">
            <div className="lc-facts four">
              <div><small>{t('repairs')}</small><b>{fmtNum(d.maintenance.repairs, language)}</b></div>
              <div><small>{t('upgrades')}</small><b>{fmtNum(d.maintenance.upgrades, language)}</b></div>
              <div><small>{t('parts')}</small><b>{fmtNum(d.maintenance.parts, language)}</b></div>
              <div><small>{t('commonType')}</small><b>{d.maintenance.common_type ? t(d.maintenance.common_type.toLowerCase()) : '—'}</b></div>
            </div>
            <div className="divider" />
            <div className="bar-list">
              {d.payments.map((p) => (
                <SummaryRow key={p.display_name} label={`${t('totalPaid')} · ${p.display_name}`} value={`${fmtMoney(p.paid, 2)} ${t('sar')}`} />
              ))}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
