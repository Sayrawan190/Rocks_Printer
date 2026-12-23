import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';
import Sheet from './Sheet.jsx';
import PushSettings from './PushSettings.jsx';
import { ADMIN_ITEM, NAV_ITEMS } from '../nav.js';

const IN_TABS = ['home', 'queue', 'inventory'];

export default function MoreSheet({ onCalculate }) {
  const { t, me, page, navigate, drawer, setDrawer, language, setLanguage, theme, setTheme } = useApp();
  const items = [...NAV_ITEMS.filter((i) => !IN_TABS.includes(i.page)), ...(me?.is_admin ? [ADMIN_ITEM] : [])];

  function go(target) {
    navigate(target);
    setDrawer(null);
  }

  return (
    <Sheet open={drawer === 'more'} onClose={() => setDrawer(null)} eyebrow={t('workspace')} title={t('menu')}>
      <div className="tile-grid">
        {items.map((item) => (
          <button key={item.page} type="button" className={`nav-tile${page === item.page ? ' active' : ''}`} onClick={() => go(item.page)}>
            <span className="nav-tile-icon"><Icon name={item.icon} size={22} /></span>
            <span>{t(item.key)}</span>
          </button>
        ))}
        <button type="button" className="nav-tile" onClick={onCalculate}>
          <span className="nav-tile-icon"><Icon name="calculator" size={22} /></span>
          <span>{t('costCalculator')}</span>
        </button>
      </div>

      <p className="group-label">{t('settings')}</p>
      <div className="settings-list">
        <PushSettings />
        <div className="settings-row">
          <span className="settings-icon"><Icon name="globe" /></span>
          <span className="settings-label">{t('languageLabel')}</span>
          <div className="segmented">
            <button type="button" className={language === 'ar' ? 'active' : ''} onClick={() => setLanguage('ar', true)}>عربي</button>
            <button type="button" className={language === 'en' ? 'active' : ''} onClick={() => setLanguage('en', true)}>EN</button>
          </div>
        </div>
        <div className="settings-row">
          <span className="settings-icon"><Icon name={theme === 'dark' ? 'moon' : 'sun'} /></span>
          <span className="settings-label">{t('appearance')}</span>
          <div className="segmented">
            <button type="button" className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')}>{t('darkMode')}</button>
            <button type="button" className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')}>{t('lightMode')}</button>
          </div>
        </div>
        <button type="button" className="settings-row link-row" onClick={() => setDrawer('profile')}>
          <span className="settings-icon"><Icon name="user" /></span>
          <span className="settings-label">{me?.display_name}<small className="settings-sub">{t('changePassword')} · {t('logout')}</small></span>
          <Icon name="chevron" className="row-chevron" />
        </button>
      </div>
      <p className="server-status center"><span className="status-dot" />{t('serverConnected')}</p>
    </Sheet>
  );
}
