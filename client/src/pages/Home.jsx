import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtNum, fmtDate } from '../i18n.js';
import { Avatar, Badge, FilamentSwatch, Loader, StatCard } from '../components/Shared.jsx';
import { LogoMark } from '../components/Brand.jsx';
import Icon from '../components/Icon.jsx';
import HistoryList from '../components/HistoryList.jsx';
import AppPromo from '../components/AppPromo.jsx';
import FinishForm from '../forms/FinishForm.jsx';

function timing(current) {
  const now = current.status === 'Paused' && current.paused_at ? new Date(current.paused_at).getTime() : Date.now();
  const start = new Date(current.started_at).getTime();
  const end = new Date(current.ends_at).getTime();
  const remaining = Math.max(0, end - now);
  const total = Math.max(1, end - start);
  const progress = Math.min(1, Math.max(0, 1 - remaining / total));
  return { remaining, progress };
}

function clock(ms) {
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return [hours, minutes, seconds].map((v) => String(v).padStart(2, '0')).join(':');
}

function ProgressRing({ current }) {
  const { t } = useApp();
  const [state, setState] = useState(() => timing(current));

  useEffect(() => {
    setState(timing(current));
    const id = setInterval(() => setState(timing(current)), 1000);
    return () => clearInterval(id);
  }, [current]);

  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className={`ring${current.status === 'Paused' ? ' paused' : ''}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="ring-track" cx="60" cy="60" r={r} />
        <circle className="ring-fill" cx="60" cy="60" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - state.progress)} />
      </svg>
      <div className="ring-center">
        {/* Cinzel digits are proportional: each digit gets a fixed cell so the timer doesn't jitter. */}
        <strong className="countdown" dir="ltr" aria-label={clock(state.remaining)}>
          {clock(state.remaining).split('').map((ch, i) => (
            <span key={i} className={ch === ':' ? 'sep' : 'digit'} aria-hidden="true">{ch}</span>
          ))}
        </strong>
        <small>{t('timeRemaining')}</small>
        <span className="ring-percent" dir="ltr">{Math.round(state.progress * 100)}%</span>
      </div>
    </div>
  );
}

// `readOnly` is the guest view: no controls, and the owner only if the Admin shows names.
export function CurrentCard({ current, onChanged, readOnly = false }) {
  const { t, me, language, toast, openModal, navigate } = useApp();

  async function pauseResume(action) {
    try {
      await api(action === 'pause' ? '/api/current/pause' : '/api/current/resume', { method: 'POST' });
      onChanged();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function openFinish(result) {
    openModal(`${t('finish')} · ${t(result.toLowerCase())}`, <FinishForm result={result} estimatedGrams={current.estimated_grams} onDone={onChanged} />);
  }

  if (!current) {
    return (
      <section className="hero-card idle">
        <div className="hero-glow" aria-hidden="true" />
        <div className="idle-mark"><LogoMark size={64} /></div>
        <p className="eyebrow">{t('printerStatus')}</p>
        <h2>{t('printerReady')}</h2>
        {!readOnly && (
          <>
            <p className="muted">{t('queueHint')}</p>
            <button className="btn primary" type="button" onClick={() => navigate('queue')}>
              <Icon name="queue" /> {t('goToQueue')}
            </button>
          </>
        )}
      </section>
    );
  }

  return (
    <section className={`hero-card status-${String(current.status).toLowerCase()}`}>
      <div className="hero-glow" aria-hidden="true" />
      {current.image_url && <img className="hero-image" src={current.image_url} alt="" />}
      <div className="hero-head">
        <div>
          <p className="eyebrow live"><span className="live-dot" />{t('nowPrinting')}</p>
          <h2>{current.product_name}</h2>
          {current.owner_name && <p className="hero-owner"><Avatar name={current.owner_name} size="xs" isTeam={current.owner_is_team} />{current.owner_name}</p>}
        </div>
        <Badge value={current.status} />
      </div>

      <ProgressRing current={current} />

      <div className="detail-grid">
        <div><small>{t('filament')}</small><b className="with-swatch">{current.filament_name && <FilamentSwatch hex={current.filament_color_hex} />}{current.filament_name || '—'}</b></div>
        <div><small>{t('estimatedGrams')}</small><b>{fmtNum(current.estimated_grams, language, 1)}g</b></div>
        <div><small>{t('duration')}</small><b>{fmtNum(current.duration_minutes, language)} {t('minutes')}</b></div>
        <div><small>{t('started')}</small><b>{fmtDate(current.started_at, language, true)}</b></div>
        <div className="span-2"><small>{t('estimatedFinish')}</small><b>{fmtDate(current.ends_at, language, true)}</b></div>
      </div>

      {!readOnly && me?.is_admin && (
        <div className="hero-actions">
          {current.status === 'Paused'
            ? <button className="btn success" type="button" onClick={() => pauseResume('resume')}><Icon name="play" size={16} />{t('resume')}</button>
            : <button className="btn warning" type="button" onClick={() => pauseResume('pause')}><Icon name="pause" size={16} />{t('pause')}</button>}
          <button className="btn primary" type="button" onClick={() => openFinish('Completed')}><Icon name="check" size={18} />{t('finish')}</button>
          <button className="btn danger outline" type="button" onClick={() => openFinish('Failed')}><Icon name="alert" size={18} />{t('fail')}</button>
          <button className="btn ghost" type="button" onClick={() => openFinish('Canceled')}><Icon name="x" size={18} />{t('cancel')}</button>
        </div>
      )}
    </section>
  );
}

export default function Home() {
  const { t, me, language, toast, navigate } = useApp();
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api('/api/dashboard'));
    } catch (error) {
      toast(error.message, 'error');
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  if (!data) return <Loader />;
  const p = data.profile;

  return (
    <div className="home">
      <div className="greeting">
        <p className="muted">{t('welcome')},</p>
        <h2>{me?.display_name}</h2>
      </div>

      <AppPromo />

      <div className="home-grid">
        <CurrentCard current={data.current} onChanged={load} />

        <section className="section">
          <div className="section-title"><h3>{t('yourSummary')}</h3></div>
          <div className="stats-grid compact">
            <StatCard label={t('activeQueue')} value={fmtNum(p.active_queue, language)} icon="queue" tone="accent" />
            <StatCard label={t('totalPrints')} value={fmtNum(p.total_prints, language)} icon="printer" />
            <StatCard label={t('successful')} value={fmtNum(p.successful, language)} icon="check" tone="good" />
            <StatCard label={t('failedPrints')} value={fmtNum(p.failed, language)} icon="alert" tone="bad" />
            <StatCard label={t('requests')} value={fmtNum(p.total_requests, language)} icon="layers" />
            <StatCard label={t('gramsUsed')} value={`${fmtNum(p.grams, language, 1)}g`} icon="spool" />
          </div>
        </section>
      </div>

      <section className="section">
        <div className="section-title">
          <h3>{t('recentPrints')}</h3>
          <button className="text-btn" type="button" onClick={() => navigate('history')}>
            {t('history')} <Icon name="chevron" size={16} className="flip-rtl" />
          </button>
        </div>
        <HistoryList items={data.recent} compact />
      </section>
    </div>
  );
}
