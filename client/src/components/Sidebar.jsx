import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';
import { Wordmark } from './Brand.jsx';
import { ADMIN_ITEM, NAV_ITEMS } from '../nav.js';


// Desktop / tablet-landscape navigation rail. Hidden on phones (bottom nav takes over).
export default function Sidebar({ onAdd, onCalculate }) {
  const { t, me, page, navigate, language, setLanguage, theme, setTheme } = useApp();
  const items = me?.is_admin ? [...NAV_ITEMS, ADMIN_ITEM] : NAV_ITEMS;

  return (
    <aside className="sidebar">
      <button className="sidebar-brand" type="button" onClick={() => navigate('home')} aria-label="ROCKS">
        <Wordmark height={28} />
      </button>
      <button className="btn primary wide sidebar-cta" type="button" onClick={onAdd}>
        <Icon name="plus" /> {t('addRequest')}
      </button>
      <button className="btn secondary wide sidebar-cta" type="button" onClick={onCalculate}>
        <Icon name="calculator" /> {t('costCalculator')}
      </button>
      <nav className="nav-list" aria-label="Main navigation">
        {items.map((item) => (
          <button
            key={item.page}
            type="button"
            className={page === item.page ? 'active' : ''}
            aria-current={page === item.page ? 'page' : undefined}
            onClick={() => navigate(item.page)}
          >
            <Icon name={item.icon} />
            <span>{t(item.key)}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button className="chip-btn" type="button" onClick={() => setLanguage(language === 'en' ? 'ar' : 'en', true)}>
          <Icon name="globe" size={16} /> {language === 'ar' ? 'English' : 'العربية'}
        </button>
        <button className="chip-btn" type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} /> {theme === 'dark' ? t('lightMode') : t('darkMode')}
        </button>
        <p className="server-status"><span className="status-dot" />{t('serverConnected')}</p>
      </div>
    </aside>
  );
}
