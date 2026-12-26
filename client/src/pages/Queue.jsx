import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtDate, fmtNum } from '../i18n.js';
import { Avatar, Badge, FilamentSwatch, Empty, QUEUE_PRIORITIES, FilterSelect, IconButton, ImageThumb, Loader, PageHead, SearchBox } from '../components/Shared.jsx';
import Icon from '../components/Icon.jsx';
import QueueForm from '../forms/QueueForm.jsx';

export default function Queue() {
  const { t, me, users, team, language, toast, openModal } = useApp();
  const [items, setItems] = useState(null);
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');
  const [priority, setPriority] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await api('/api/queue'));
    } catch (error) {
      toast(error.message, 'error');
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = search.toLowerCase();
    return items.filter((i) => [i.product_name, i.owner_name, i.filament_name, i.material, i.filament_color, i.notes, i.status, i.priority]
      .join(' ').toLowerCase().includes(q)
      && (!owner || i.owner_name === owner)
      && (!priority || i.priority === priority));
  }, [items, search, owner, priority]);

  function openAdd() {
    openModal(t('addRequest'), <QueueForm onDone={load} />);
  }
  function openEdit(item) {
    openModal(t('edit'), <QueueForm item={item} onDone={load} />);
  }
  function openStart(item) {
    openModal(t('startPrinting'), <QueueForm item={item} start onDone={load} />);
  }

  async function handleDelete(id) {
    if (!window.confirm(`${t('delete')}?`)) return;
    try {
      await api(`/api/queue/${id}`, { method: 'DELETE' });
      toast('Deleted');
      await load();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function handleReorder(id, direction) {
    try {
      await api(`/api/queue/${id}/reorder`, { method: 'POST', body: JSON.stringify({ direction }) });
      await load();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  if (!items) return <Loader />;
  // Requests marked "not now" stay listed but take no place in line.
  const pendingIds = items.filter((i) => i.status === 'Pending' && i.priority !== 'NotNow').map((i) => i.id);

  return (
    <>
      <PageHead
        subtitle={t('queueSubtitle')}
        action={<button className="btn primary desktop-only" onClick={openAdd}><Icon name="plus" />{t('addRequest')}</button>}
      />
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
        <div className="filter-row">
          <FilterSelect value={owner} onChange={setOwner} list={users.map((u) => u.display_name)} allLabel={t('allOwners')} />
          <FilterSelect value={priority} onChange={setPriority} list={QUEUE_PRIORITIES} allLabel={t('allPriorities')} labelFor={(v) => t(v.toLowerCase())} />
        </div>
      </div>
      {!filtered.length ? (
        <Empty icon="queue" title={t('noQueue')} text={t('noQueueText')} action={<button className="btn primary" onClick={openAdd}><Icon name="plus" />{t('addRequest')}</button>} />
      ) : (
        <div className="list">
          {filtered.map((i) => {
            const own = i.owner_id === me.id || i.owner_id === team?.id;
            const pending = i.status === 'Pending';
            const position = pendingIds.indexOf(i.id) + 1;
            const canEdit = pending && (own || me.is_admin);
            const adminPending = pending && me.is_admin;
            const onHold = pending && i.priority === 'NotNow';
            return (
              <article key={i.id} className={`list-card${onHold ? ' on-hold' : ''}`}>
                <div className="lc-row">
                  <div className="thumb-wrap">
                    <ImageThumb url={i.image_url} />
                    {position > 0 && <span className="position" dir="ltr">#{position}</span>}
                    {onHold && <span className="position hold" title={t('notnow')}><Icon name="stop" size={12} strokeWidth={2.4} /></span>}
                  </div>
                  <div className="lc-main">
                    <div className="lc-title">
                      <h3>{i.product_name}</h3>
                      {i.status === 'Printing' && <Badge value={i.status} />}
                    </div>
                    <div className="lc-meta">
                      <span><Avatar name={i.owner_name} size="xs" />{i.owner_name}</span>
                      <span><FilamentSwatch hex={i.filament_color_hex} />{i.filament_name || '—'}</span>
                      <span><Icon name="layers" size={14} />{fmtNum(i.estimated_grams, language, 1)}g</span>
                    </div>
                  </div>
                </div>
                {(i.model_link || i.model_file_name || i.notes) && (
                  <div className="lc-extra">
                    {i.model_link && <a className="link-chip" href={i.model_link} target="_blank" rel="noreferrer"><Icon name="external" size={14} />{t('view')}</a>}
                    {i.model_file_name && <span className="link-chip file"><Icon name="file" size={14} />{i.model_file_name}</span>}
                    {i.notes && <p className="lc-note">{i.notes}</p>}
                  </div>
                )}
                <div className="lc-foot">
                  <span className="lc-foot-meta">
                    <Badge value={i.priority} />
                    <time>{fmtDate(i.added_at, language)}</time>
                  </span>
                  <div className="row-actions">
                    {me.is_admin && i.model_file_name && (
                      <IconButton icon="download" label={t('downloadModel')} href={`/api/queue/${i.id}/model-file`} />
                    )}
                    {adminPending && <IconButton icon="up" label={t('moveUp')} onClick={() => handleReorder(i.id, 'up')} />}
                    {adminPending && <IconButton icon="down" label={t('moveDown')} onClick={() => handleReorder(i.id, 'down')} />}
                    {canEdit && <IconButton icon="edit" label={t('edit')} onClick={() => openEdit(i)} />}
                    {canEdit && <IconButton icon="trash" tone="danger" label={t('delete')} onClick={() => handleDelete(i.id)} />}
                    {adminPending && !onHold && (
                      <button className="btn primary small" type="button" onClick={() => openStart(i)}>
                        <Icon name="play" size={14} />{t('startPrinting')}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
