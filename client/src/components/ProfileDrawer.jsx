import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { Avatar } from './Shared.jsx';
import Icon from './Icon.jsx';
import Sheet from './Sheet.jsx';
import PushSettings from './PushSettings.jsx';
import { disablePush } from '../push.js';

export default function ProfileDrawer() {
  const { t, me, toast, showLogin, drawer, setDrawer } = useApp();
  const [error, setError] = useState('');

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setError('');
    const form = event.target;
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      await api('/api/me/password', { method: 'PUT', body: JSON.stringify(data) });
      form.reset();
      toast('Password updated');
    } catch (err) {
      setError(err.message);
      toast(err.message, 'error');
    }
  }

  async function handleLogout() {
    try {
      // Stop this device receiving the signed-out account's notifications.
      await disablePush().catch(() => {});
      await api('/api/logout', { method: 'POST' });
    } finally {
      setDrawer(null);
      showLogin();
    }
  }

  return (
    <Sheet open={drawer === 'profile'} onClose={() => setDrawer(null)} eyebrow={t('account')} title={t('settings')}>
      <div className="profile-card">
        <Avatar name={me?.display_name} size="xl" />
        <div>
          <h3>{me?.display_name}</h3>
          <span className={`badge${me?.is_admin ? ' printing' : ''}`}>{me?.is_admin ? t('admin') : t('member')}</span>
        </div>
      </div>
      <div className="settings-list">
        <PushSettings />
      </div>
      <form className="stack-form panel" onSubmit={handlePasswordSubmit}>
        <h3>{t('changePassword')}</h3>
        <label>
          <span>{t('currentPassword')}</span>
          <input name="currentPassword" type="password" autoComplete="current-password" required />
        </label>
        <label>
          <span>{t('newPassword')}</span>
          <input name="newPassword" type="password" autoComplete="new-password" minLength={4} required />
        </label>
        <label>
          <span>{t('confirmPassword')}</span>
          <input name="confirmPassword" type="password" autoComplete="new-password" minLength={4} required />
        </label>
        <button className="btn secondary wide" type="submit">{t('updatePassword')}</button>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
      <button className="btn danger outline wide" type="button" onClick={handleLogout}>
        <Icon name="logout" /> {t('logout')}
      </button>
    </Sheet>
  );
}
