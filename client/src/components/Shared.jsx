import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';
import { LogoMark } from './Brand.jsx';

// 'NotNow' keeps a request in the queue but marks it as not to be printed yet.
export const QUEUE_PRIORITIES = ['Low', 'Normal', 'High', 'NotNow'];

export function Badge({ value }) {
  const { t } = useApp();
  const cls = String(value).toLowerCase().replaceAll(' ', '-');
  return <span className={`badge ${cls}`}>{t(String(value).toLowerCase()) || value}</span>;
}

export function Empty({ title, text = '', icon = null, action = null }) {
  return (
    <div className="empty-state">
      <span className="empty-art">{icon ? <Icon name={icon} size={30} /> : <LogoMark size={40} />}</span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function ImageThumb({ url, size = 'md' }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className={`thumb ${size} placeholder`}><LogoMark size={size === 'lg' ? 34 : 22} /></span>;
  return <img className={`thumb ${size}`} src={url} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

// The filament's actual color as a dot; falls back to the generic spool icon when the color isn't known.
export function FilamentSwatch({ hex, size = 14 }) {
  if (!hex) return <Icon name="spool" size={size} />;
  return <span className="filament-swatch" style={{ '--swatch': hex, width: size, height: size }} aria-hidden="true" />;
}

const TEAM_LOGO_SIZE = { xs: 16, sm: 17, md: 21, lg: 32, xl: 42 };

// `isTeam` is for guests, who don't load the user list.
export function Avatar({ name = '', size = 'md', isTeam = false }) {
  const { team } = useApp();
  if (isTeam || (team && name === team.display_name)) {
    return <span className={`avatar team ${size}`} aria-hidden="true"><LogoMark size={TEAM_LOGO_SIZE[size]} title="" /></span>;
  }
  return <span className={`avatar ${size}`} aria-hidden="true">{String(name || '?')[0]?.toUpperCase()}</span>;
}

export function Loader() {
  return (
    <div className="loader" role="status" aria-label="Loading">
      <LogoMark size={34} />
    </div>
  );
}

export function StatCard({ label, value, note = '', icon = null, tone = '' }) {
  return (
    <article className={`stat-card${tone ? ` ${tone}` : ''}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && <span className="stat-icon"><Icon name={icon} size={16} /></span>}
      </div>
      <strong className="stat-value">{value}</strong>
      {note && <small className="stat-note">{note}</small>}
    </article>
  );
}

// Page intro: the page title lives in the top bar, so this carries the description and primary action.
export function PageHead({ subtitle, action = null }) {
  return (
    <div className="page-head">
      <p className="muted">{subtitle}</p>
      {action}
    </div>
  );
}

export function SummaryRow({ label, value }) {
  return (
    <div className="item-meta">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function SearchBox({ value, onChange }) {
  const { t } = useApp();
  return (
    <label className="search-box">
      <Icon name="search" size={18} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('search')} aria-label={t('search')} />
    </label>
  );
}

export function FilterSelect({ id, value, onChange, list, allLabel, labelFor = (v) => v }) {
  return (
    <select id={id} className={`filter-chip${value ? ' active' : ''}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{allLabel}</option>
      {list.map((v) => (
        <option key={v} value={v}>{labelFor(v)}</option>
      ))}
    </select>
  );
}

export function FilterDate({ value, onChange }) {
  return <input type="date" className={`filter-chip${value ? ' active' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function IconButton({ icon, label, onClick, tone = 'secondary', href, ...rest }) {
  const cls = `icon-action ${tone}`;
  if (href) {
    return <a className={cls} href={href} title={label} aria-label={label} {...rest}><Icon name={icon} size={18} /></a>;
  }
  return (
    <button className={cls} type="button" onClick={onClick} title={label} aria-label={label} {...rest}>
      <Icon name={icon} size={18} />
    </button>
  );
}
