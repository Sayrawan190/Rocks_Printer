import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtDate } from '../i18n.js';
import { Empty } from './Shared.jsx';
import Icon from './Icon.jsx';
import Sheet from './Sheet.jsx';

export default function NotificationDrawer() {
  const { t, me, language, notifications, loadNotifications, toast, drawer, setDrawer } = useApp();
  const hasUnread = notifications.some((n) => !n.is_read);

  async function markAllRead() {
    try {
      await api('/api/notifications/read-all', { method: 'PUT' });
      await loadNotifications();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function markRead(id) {
    try {
      await api(`/api/notifications/${id}/read`, { method: 'PUT' });
      await loadNotifications();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return (
    <Sheet
      open={drawer === 'notifications'}
      onClose={() => setDrawer(null)}
      eyebrow={t('updates')}
      title={t('notifications')}
      headExtra={hasUnread ? <button className="text-btn" type="button" onClick={markAllRead}>{t('markAllRead')}</button> : null}
    >
      <div className="notification-list">
        {notifications.length ? notifications.map((n) => (
          <button key={n.id} type="button" className={`notification${n.is_read ? '' : ' unread'}`} onClick={() => markRead(n.id)}>
            <span className="notification-icon"><Icon name="bell" size={18} /></span>
            <span className="notification-body">
              <b>{n.title} {n.recipient_name && me?.is_admin ? <small>→ {n.recipient_name}</small> : null}</b>
              <span>{n.message}</span>
              <time>{fmtDate(n.created_at, language, true)}</time>
            </span>
          </button>
        )) : <Empty icon="bell" title={t('notifications')} />}
      </div>
    </Sheet>
  );
}
