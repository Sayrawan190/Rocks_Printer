import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtNum } from '../i18n.js';
import { Avatar, Empty, FilterSelect, IconButton, ImageThumb, Loader, PageHead, SearchBox } from '../components/Shared.jsx';
import Icon from '../components/Icon.jsx';
import FavoriteForm from '../forms/FavoriteForm.jsx';
import FavoriteQueueForm from '../forms/FavoriteQueueForm.jsx';

const DESIGN_SITES = [
  { name: 'Thingiverse', url: 'https://www.thingiverse.com' },
  { name: 'Printables', url: 'https://www.printables.com' },
  { name: 'Cults3D', url: 'https://cults3d.com' },
  { name: 'MakerWorld', url: 'https://makerworld.com' },
];

export default function Favorites() {
  const { t, me, users, team, language, toast, openModal } = useApp();
  const [items, setItems] = useState(null);
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await api('/api/favorites'));
    } catch (error) {
      toast(error.message, 'error');
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = search.toLowerCase();
    return items.filter((i) => [i.product_name, i.owner_name, i.filament_name, i.notes, (i.tags || []).join(' ')]
      .join(' ').toLowerCase().includes(q)
      && (!owner || i.owner_name === owner));
  }, [items, search, owner]);

  function openAdd() {
    openModal(t('addFavorite'), <FavoriteForm onDone={load} />);
  }
  function openEdit(item) {
    openModal(t('editFavorite'), <FavoriteForm item={item} onDone={load} />);
  }
  function openMoveToQueue(item) {
    openModal(t('moveToQueue'), <FavoriteQueueForm item={item} onDone={load} />);
  }

  async function handleDelete(id) {
    if (!window.confirm(`${t('delete')}?`)) return;
    try {
      await api(`/api/favorites/${id}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  if (!items) return <Loader />;

  return (
    <>
      <PageHead
        subtitle={t('favoriteSubtitle')}
        action={<button className="btn primary" onClick={openAdd}><Icon name="plus" />{t('addFavorite')}</button>}
      />
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
        <div className="filter-row">
          <FilterSelect value={owner} onChange={setOwner} list={users.map((u) => u.display_name)} allLabel={t('allOwners')} />
        </div>
      </div>
      <div className="site-strip">
        <span className="muted">{t('designSites')}</span>
        <div className="site-links">
          {DESIGN_SITES.map((site) => (
            <a key={site.name} className="link-chip" href={site.url} target="_blank" rel="noreferrer">
              {site.name}<Icon name="external" size={13} />
            </a>
          ))}
        </div>
      </div>
      {!filtered.length ? <Empty icon="star" title={t('noFavorites')} /> : (
        <div className="card-grid">
          {filtered.map((i) => (
            <article key={i.id} className="media-card">
              <div className="media">
                <ImageThumb url={i.image_url} size="lg" />
                {i.estimated_grams ? <span className="media-tag" dir="ltr">{fmtNum(i.estimated_grams, language, 1)}g</span> : null}
              </div>
              <div className="media-body">
                <h3>{i.product_name}</h3>
                {i.notes && <p className="muted clamp-2">{i.notes}</p>}
                {(i.tags || []).length > 0 && (
                  <div className="tag-row">
                    {(i.tags || []).map((tag) => <span key={tag} className="tag">#{tag}</span>)}
                  </div>
                )}
              </div>
              <div className="lc-foot">
                <span className="lc-foot-meta"><Avatar name={i.owner_name} size="xs" />{i.owner_name}</span>
                <div className="row-actions">
                  {(i.owner_id === me.id || me.is_admin) && <IconButton icon="edit" label={t('edit')} onClick={() => openEdit(i)} />}
                  {(i.owner_id === me.id || me.is_admin) && <IconButton icon="trash" tone="danger" label={t('delete')} onClick={() => handleDelete(i.id)} />}
                  {(i.owner_id === me.id || i.owner_id === team?.id) && (
                    <button className="btn primary small" type="button" onClick={() => openMoveToQueue(i)}>
                      <Icon name="queue" size={14} />{t('moveToQueue')}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
