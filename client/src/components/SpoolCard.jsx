import { useApp } from '../AppContext.jsx';
import { fmtMoney, fmtNum } from '../i18n.js';
import { Avatar, Badge } from './Shared.jsx';

function filamentStatus(f) {
  return Number(f.remaining_grams) <= 0 ? 'Empty' : Number(f.remaining_grams) < 100 ? 'Low' : 'Normal';
}

// `guest` leaves out the price and usage, which guests are never sent.
export default function SpoolCard({ spool: f, guest = false, actions = null }) {
  const { t, language } = useApp();
  const percent = Math.max(0, Math.min(100, (Number(f.remaining_grams) / Number(f.total_grams)) * 100));
  const status = filamentStatus(f);
  const critical = percent < 10;
  const price = f.price_sar !== null && f.price_sar !== undefined ? Number(f.price_sar) / Number(f.total_grams) : null;
  const color = f.color_hex || '#64748b';
  return (
    <article className={`spool-card${critical ? ' critical' : ''}${status === 'Empty' ? ' empty-spool' : ''}`}>
      <div className="spool-head">
        <span className="spool-visual" style={{ '--spool': color, '--fill': `${percent}%` }} aria-hidden="true">
          <span className="spool-core" />
        </span>
        <div className="spool-title">
          <h3>{f.name}</h3>
          <span className="muted">{f.material} · {f.color}</span>
        </div>
        <Badge value={status} />
      </div>

      <div className="spool-meter">
        <div className="spool-meter-top">
          <strong dir="ltr">{fmtNum(f.remaining_grams, language, 0)}<small>/{fmtNum(f.total_grams, language, 0)}g</small></strong>
          <span dir="ltr">{Math.round(percent)}%</span>
        </div>
        <div className={`progress ${status.toLowerCase()}`}><span style={{ width: `${percent}%` }} /></div>
      </div>

      {!guest && (
        <div className="lc-facts">
          <div><small>{t('pricePerGram')}</small><b>{price !== null ? `${fmtMoney(price, 3)} ${t('sar')}` : t('priceUnavailable')}</b></div>
          <div><small>{t('usage')}</small><b>{fmtNum(f.usage_count, language)}</b></div>
        </div>
      )}

      {/* Guests don't know who an initial stands for, so they get the names. */}
      {guest ? f.owner_details && (
        <div className="lc-meta">
          {f.owner_details.map((o) => <span key={o.name}><Avatar name={o.name} size="xs" isTeam={o.is_team} />{o.name}</span>)}
        </div>
      ) : (
        <div className="lc-foot">
          <span className="avatar-stack" title={(f.owner_details || []).map((o) => o.name).join(', ')}>
            {(f.owner_details || []).map((o) => <Avatar key={o.id ?? o.name} name={o.name} size="sm" />)}
          </span>
          {actions}
        </div>
      )}
    </article>
  );
}
