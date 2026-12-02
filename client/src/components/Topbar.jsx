import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';
import { LogoMark } from './Brand.jsx';
import { Avatar } from './Shared.jsx';

const PAGE_META = {
  home: ['dashboard', 'dashboardSubtitle'],
  queue: ['queue', 'queueSubtitle'],
  favorites: ['favorites', 'favoriteSubtitle'],
  inventory: ['inventory', 'inventorySubtitle'],
  statistics: ['statistics', 'statisticsSubtitle'],
  history: ['history', 'historySubtitle'],
  maintenance: ['maintenance', 'maintenanceSubtitle'],
  admin: ['adminPanel', 'adminSubtitle']
};

export default function Topbar() {
  const { t, me, page, navigate, notifications, setDrawer } = useApp();
  const [titleKey] = PAGE_META[page] || PAGE_META.home;
  const unread = notifications.filter((n) => !n.is_read && n.user_id === me?.id).length;

  return (
    <header className="topbar">
      <button className="topbar-logo" type="button" aria-label="ROCKS" onClick={() => navigate('home')}>
        <LogoMark size={30} />
      </button>
      <div className="topbar-title">
        <p className="eyebrow">ROCKS</p>
        <h1>{t(titleKey)}</h1>
      </div>
      <div className="top-actions">
        <button className="icon-btn" type="button" aria-label={t('notifications')} onClick={() => setDrawer('notifications')}>
          <Icon name="bell" />
          {unread > 0 && <span className="count">{unread > 9 ? '9+' : unread}</span>}
        </button>
        <button className="profile-chip" type="button" onClick={() => setDrawer('profile')} aria-label={t('account')}>
          <Avatar name={me?.display_name} />
          <span className="profile-chip-text">
            <b>{me?.display_name}</b>
            <small>{me?.is_admin ? t('admin') : t('member')}</small>
          </span>
        </button>
      </div>
    </header>
  );
}
