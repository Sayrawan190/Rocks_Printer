import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import Icon from './Icon.jsx';

const SECTIONS = [
  { key: 'current', icon: 'printer', label: 'currentPrinting' },
  { key: 'inventory', icon: 'spool', label: 'guestSeesSpools' },
  { key: 'history', icon: 'history', label: 'recentPrints' },
  { key: 'owners', icon: 'user', label: 'guestSeesOwners' }
];
const LIMITS = [5, 10, 20];

function Switch({ label, on, disabled, onClick }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} disabled={disabled} onClick={onClick}>
      <span />
    </button>
  );
}

// Every change is saved right away; guests see it on their next refresh.
export default function GuestAccessPanel() {
  const { t, toast } = useApp();
  const [access, setAccess] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api('/api/admin/guest-access').then(setAccess).catch((error) => toast(error.message, 'error'));
  }, [toast]);

  async function save(change) {
    setSaving(true);
    try {
      setAccess(await api('/api/admin/guest-access', { method: 'PUT', body: JSON.stringify({ ...access, ...change }) }));
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel guest-access">
      <div className="section-title">
        <h3>{t('guestAccess')}</h3>
        {access && <Switch label={t('guestAccess')} on={access.enabled} disabled={saving} onClick={() => save({ enabled: !access.enabled })} />}
      </div>
      <p className="muted">{t('guestAccessHint')}</p>
      {access?.enabled && (
        <div className="settings-list">
          {SECTIONS.map(({ key, icon, label }) => (
            <div key={key} className="settings-row">
              <span className="settings-icon"><Icon name={icon} /></span>
              <span className="settings-label">{t(label)}</span>
              <Switch label={t(label)} on={access[key]} disabled={saving} onClick={() => save({ [key]: !access[key] })} />
            </div>
          ))}
          {access.history && (
            <div className="settings-row">
              <span className="settings-icon"><Icon name="layers" /></span>
              <span className="settings-label">{t('guestHistoryLimit')}</span>
              <div className="segmented" role="group" aria-label={t('guestHistoryLimit')}>
                {LIMITS.map((n) => (
                  <button key={n} type="button" className={access.historyLimit === n ? 'active' : ''} aria-pressed={access.historyLimit === n} disabled={saving} onClick={() => save({ historyLimit: n })}>{n}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
