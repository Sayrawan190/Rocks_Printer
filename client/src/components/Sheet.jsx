import { useEffect } from 'react';
import Icon from './Icon.jsx';

// Bottom sheet on phones, side panel (drawer) or centered dialog (modal) on larger screens.
export default function Sheet({ open, onClose, eyebrow, title, children, variant = 'drawer', headExtra = null }) {
  useEffect(() => {
    if (!open) return undefined;
    document.body.classList.add('scroll-lock');
    return () => document.body.classList.remove('scroll-lock');
  }, [open]);

  return (
    <div className={`sheet-layer ${variant}${open ? ' open' : ''}`} aria-hidden={!open} inert={!open}>
      <div className="sheet-backdrop" onClick={onClose} />
      <section className="sheet" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="sheet-grip" aria-hidden="true" />
        <header className="sheet-head">
          <div className="sheet-titles">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2>{title}</h2>
          </div>
          {headExtra}
          <button className="icon-btn ghost" type="button" aria-label="Close" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  );
}
