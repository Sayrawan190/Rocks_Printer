import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';
import { fmtDate, fmtNum } from '../i18n.js';
import { Avatar, Badge, Empty, FilamentSwatch, IconButton, ImageThumb } from './Shared.jsx';
import HistoryForm from '../forms/HistoryForm.jsx';
import HistoryDeleteForm from '../forms/HistoryDeleteForm.jsx';
import HistoryRequeueForm from '../forms/HistoryRequeueForm.jsx';
import CostCell from './CostCell.jsx';

// `guest` leaves out the cost, and the owner when the Admin hides names.
export default function HistoryList({ items, compact = false, guest = false, onDone }) {
  const { t, language, me, openModal } = useApp();
  if (!items.length) return <Empty icon="history" title={t('noHistory')} />;
  const canManage = !compact && onDone;

  return (
    <div className="list">
      {items.map((i) => {
        const canEdit = canManage && (me.is_admin || i.owner_id === me.id);
        const canRequeue = canManage && me.is_admin;
        const canDownload = !compact && i.model_file_name && (me.is_admin || i.owner_id === me.id);
        return (
          <article key={i.id} className={`list-card result-${String(i.result).toLowerCase()}`}>
            <div className="lc-row">
              {i.image_url ? (
                <a href={i.image_url} target="_blank" rel="noreferrer" aria-label={t('image')}><ImageThumb url={i.image_url} /></a>
              ) : <ImageThumb url={i.image_url} />}
              <div className="lc-main">
                <div className="lc-title">
                  <h3>{i.product_name}</h3>
                  <Badge value={i.result} />
                </div>
                <div className="lc-meta">
                  {i.owner_name && <span><Avatar name={i.owner_name} size="xs" isTeam={i.owner_is_team} />{i.owner_name}</span>}
                  <span><FilamentSwatch hex={i.filament_color_hex} />{i.filament_name || '—'}{i.filament_color ? ` · ${i.filament_color}` : ''}</span>
                </div>
              </div>
            </div>
            <div className={`lc-facts${guest ? ' two' : ''}`}>
              <div><small>{t('gramsUsed')}</small><b>{fmtNum(i.grams, language, 1)}g</b></div>
              <div><small>{t('duration')}</small><b>{fmtNum(i.duration_minutes, language)} {t('minutes')}</b></div>
              {!guest && <div><small>{t('cost')}</small><CostCell record={i} /></div>}
            </div>
            {!compact && (i.model_link || i.model_file_name) && (
              <div className="lc-extra">
                {i.model_link && <a className="link-chip" href={i.model_link} target="_blank" rel="noreferrer"><Icon name="external" size={14} />{t('view')}</a>}
                {i.model_file_name && (canDownload ? (
                  <a className="link-chip file" href={`/api/history/${i.id}/model-file`}><Icon name="download" size={14} />{i.model_file_name}</a>
                ) : <span className="link-chip file"><Icon name="file" size={14} />{i.model_file_name}</span>)}
              </div>
            )}
            {!compact && (i.note || i.finished_by_name) && (
              <p className="lc-note">
                {i.note && <span>{i.note}</span>}
                {i.finished_by_name && <small>{t('finishedBy')}: {i.finished_by_name}</small>}
              </p>
            )}
            <div className="lc-foot">
              <time>{fmtDate(i.finished_at, language, true)}</time>
              {(canEdit || canRequeue) && (
                <div className="row-actions">
                  {canRequeue && <IconButton icon="refresh" label={t('requeue')} onClick={() => openModal(t('requeue'), <HistoryRequeueForm record={i} onDone={onDone} />)} />}
                  {canEdit && <IconButton icon="edit" label={t('edit')} onClick={() => openModal(t('edit'), <HistoryForm record={i} onDone={onDone} />)} />}
                  {canEdit && <IconButton icon="trash" tone="danger" label={t('delete')} onClick={() => openModal(t('delete'), <HistoryDeleteForm record={i} onDone={onDone} />)} />}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
