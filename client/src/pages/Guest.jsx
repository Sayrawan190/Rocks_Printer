import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { fmtNum } from '../i18n.js';
import { Empty, Loader } from '../components/Shared.jsx';
import { LogoMark } from '../components/Brand.jsx';
import Icon from '../components/Icon.jsx';
import HistoryList from '../components/HistoryList.jsx';
import SpoolCard from '../components/SpoolCard.jsx';
import { CurrentCard } from './Home.jsx';

const REFRESH_MS = 30000;

// Read-only page for visitors. The server sends only the sections the Admin allows, so a missing key means "not allowed".
export default function Guest() {
  const { t, language, setLanguage, theme, setTheme, setGuest, toast } = useApp();
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    const response = await fetch('/api/guest/overview');
    if (response.status === 403) {
      setGuest(false);
      toast(t('guestTurnedOff'), 'error');
      return;
    }
    if (!response.ok) throw new Error(t('guestLoadFailed'));
    setData(await response.json());
  }, [setGuest, toast, t]);

  useEffect(() => {
    load().catch((error) => toast(error.message, 'error'));
    // Later refreshes fail quietly: the page keeps the last data and tries again.
    const refresh = () => { if (document.visibilityState === 'visible') load().catch(() => {}); };
    const id = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, toast]);

  const nothing = data && !('current' in data) && !data.filaments && !data.history;

  return (
    <div className="guest-shell">
      <header className="topbar">
        <LogoMark size={30} />
        <div className="topbar-title">
          <p className="eyebrow">ROCKS</p>
          <h1>{t('guest')}</h1>
        </div>
        <div className="top-actions">
          <button className="icon-btn" type="button" aria-label={t('languageLabel')} onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}>
            <span className="guest-lang">{language === 'ar' ? 'EN' : 'ع'}</span>
          </button>
          <button className="icon-btn" type="button" aria-label={t('appearance')} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <button className="btn secondary small" type="button" onClick={() => setGuest(false)}>{t('login')}</button>
        </div>
      </header>

      {!data ? <Loader /> : (
        <main className="page-content">
          {nothing && <Empty title={t('guestNothing')} />}
          {'current' in data && <CurrentCard current={data.current} readOnly />}
          {data.filaments && (
            <section className="section">
              <div className="section-title">
                <h3>{t('spools')}</h3>
                <span className="muted">{fmtNum(data.filaments.length, language)}</span>
              </div>
              {data.filaments.length
                ? <div className="card-grid">{data.filaments.map((f) => <SpoolCard key={f.id} spool={f} guest />)}</div>
                : <Empty icon="spool" title={t('noFilaments')} />}
            </section>
          )}
          {data.history && (
            <section className="section">
              <div className="section-title"><h3>{t('recentPrints')}</h3></div>
              <HistoryList items={data.history} compact guest />
            </section>
          )}
        </main>
      )}
    </div>
  );
}
