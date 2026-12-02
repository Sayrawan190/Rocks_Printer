import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';

export default function ToastRegion() {
  const { toasts } = useApp();
  return (
    <div className="toast-region" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          <Icon name={toast.kind === 'error' ? 'alert' : 'check'} size={18} />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
