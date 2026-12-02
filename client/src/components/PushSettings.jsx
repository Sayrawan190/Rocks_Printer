import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { PUSH_CHANGED, currentSubscription, disablePush, enablePush, needsInstallForPush, pushSupported } from '../push.js';
import Icon from './Icon.jsx';
import InstallGuide from './InstallGuide.jsx';

// Settings rows for this device's push notifications. Render inside a .settings-list.
export function usePushState() {
  const [state, setState] = useState('loading');
  const refresh = useCallback(async () => {
    if (needsInstallForPush()) return setState('install');
    if (!pushSupported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    try {
      const sub = await currentSubscription();
      setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
    } catch {
      setState('off');
    }
  }, []);
  useEffect(() => {
    refresh();
    // Stay in sync with the other push controls and with changes made in iOS Settings.
    window.addEventListener(PUSH_CHANGED, refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(PUSH_CHANGED, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  return [state, refresh];
}

export default function PushSettings() {
  const { t, toast, openModal } = useApp();
  const [state, refresh] = usePushState();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    try {
      if (state === 'on') {
        await disablePush();
      } else {
        await enablePush();
        toast(t('pushEnabledToast'));
      }
    } catch (error) {
      toast(error.code === 'denied' ? t('pushDenied') : error.message, 'error');
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function sendTest() {
    try {
      const { delivered } = await api('/api/push/test', { method: 'POST' });
      toast(delivered ? t('pushTestSent') : t('pushNoDevice'), delivered ? 'success' : 'error');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  const sub = {
    loading: '…',
    install: t('pushNeedsInstall'),
    unsupported: t('pushUnsupported'),
    denied: t('pushDenied'),
    on: t('pushOnHint'),
    off: t('pushOffHint')
  }[state];

  return (
    <>
      {state === 'install' ? (
        <button type="button" className="settings-row link-row" onClick={() => openModal(t('installTitle'), <InstallGuide />)}>
          <span className="settings-icon"><Icon name="bell" /></span>
          <span className="settings-label">{t('pushOnDevice')}<small className="settings-sub">{sub}</small></span>
          <Icon name="chevron" className="row-chevron" />
        </button>
      ) : (
        <div className="settings-row">
          <span className="settings-icon"><Icon name="bell" /></span>
          <span className="settings-label">{t('pushOnDevice')}<small className="settings-sub">{sub}</small></span>
          {(state === 'on' || state === 'off') && (
            <button
              type="button"
              role="switch"
              aria-checked={state === 'on'}
              aria-label={t('pushOnDevice')}
              className={`switch${state === 'on' ? ' on' : ''}`}
              disabled={busy}
              onClick={toggle}
            >
              <span />
            </button>
          )}
        </div>
      )}
      {state === 'on' && (
        <button type="button" className="settings-row link-row" onClick={sendTest}>
          <span className="settings-icon"><Icon name="check" /></span>
          <span className="settings-label">{t('pushTest')}</span>
          <Icon name="chevron" className="row-chevron" />
        </button>
      )}
    </>
  );
}
