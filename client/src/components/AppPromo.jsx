import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { enablePush, isIOS, isStandalone } from '../push.js';
import { usePushState } from './PushSettings.jsx';
import { LogoMark } from './Brand.jsx';
import Icon from './Icon.jsx';
import InstallGuide from './InstallGuide.jsx';

const DISMISS_KEY = 'rocksPromoDismissed';

// Home-page banner: first "install the app", then (inside the installed app) "turn on notifications".
export default function AppPromo() {
  const { t, toast, openModal } = useApp();
  const [pushState, refreshPush] = usePushState();
  const [canPrompt, setCanPrompt] = useState(Boolean(window.__installPrompt));
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) || '');

  useEffect(() => {
    const onInstallable = () => setCanPrompt(true);
    window.addEventListener('rocks-installable', onInstallable);
    return () => window.removeEventListener('rocks-installable', onInstallable);
  }, []);

  let mode = null;
  if (isIOS() && !isStandalone()) mode = 'install-ios';
  else if (canPrompt && !isStandalone()) mode = 'install-prompt';
  else if (pushState === 'off' && Notification.permission === 'default') mode = 'enable-push';
  if (!mode || dismissed === mode) return null;

  function dismiss() {
    localStorage.setItem(DISMISS_KEY, mode);
    setDismissed(mode);
  }

  async function act() {
    if (mode === 'install-ios') {
      openModal(t('installTitle'), <InstallGuide />);
    } else if (mode === 'install-prompt') {
      const prompt = window.__installPrompt;
      if (!prompt) return;
      prompt.prompt();
      await prompt.userChoice.catch(() => null);
      window.__installPrompt = null;
      setCanPrompt(false);
    } else {
      try {
        await enablePush();
        toast(t('pushEnabledToast'));
      } catch (error) {
        toast(error.code === 'denied' ? t('pushDenied') : error.message, 'error');
      }
      refreshPush();
    }
  }

  const copy = mode === 'enable-push'
    ? { title: t('enablePushTitle'), text: t('enablePushText'), cta: t('enablePushCta'), icon: 'bell' }
    : { title: t('installTitle'), text: t('installText'), cta: mode === 'install-ios' ? t('installHow') : t('installApp'), icon: 'download' };

  return (
    <section className="app-promo" aria-live="polite">
      <span className="app-promo-icon">{mode === 'enable-push' ? <Icon name="bell" size={22} /> : <LogoMark size={28} />}</span>
      <div className="app-promo-body">
        <strong>{copy.title}</strong>
        <p>{copy.text}</p>
        <button className="btn primary small" type="button" onClick={act}>
          <Icon name={copy.icon} size={16} />{copy.cta}
        </button>
      </div>
      <button className="icon-btn ghost app-promo-close" type="button" aria-label={t('dismiss')} onClick={dismiss}>
        <Icon name="x" size={18} />
      </button>
    </section>
  );
}
