import { useApp } from '../AppContext.jsx';
import { LogoMark } from './Brand.jsx';
import Icon from './Icon.jsx';

// Step-by-step "Add to Home Screen" guide for iPhone Safari.
export default function InstallGuide() {
  const { t, closeModal } = useApp();
  const steps = [
    { icon: 'share', text: t('installStep1') },
    { icon: 'plusSquare', text: t('installStep2') },
    { icon: 'bell', text: t('installStep3') }
  ];
  return (
    <div className="install-guide">
      <div className="install-hero">
        <span className="install-icon"><LogoMark size={44} /></span>
        <p className="muted">{t('installIntro')}</p>
      </div>
      <ol className="install-steps">
        {steps.map((step, index) => (
          <li key={step.icon}>
            <span className="install-step-num" dir="ltr">{index + 1}</span>
            <span className="install-step-text">{step.text}</span>
            <span className="install-step-icon"><Icon name={step.icon} /></span>
          </li>
        ))}
      </ol>
      <button className="btn primary wide" type="button" onClick={closeModal}>{t('gotIt')}</button>
    </div>
  );
}
