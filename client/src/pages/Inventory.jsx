import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtMoney, fmtNum } from '../i18n.js';
import { Avatar, Badge, Empty, FilterSelect, IconButton, PageHead, SearchBox } from '../components/Shared.jsx';
import Icon from '../components/Icon.jsx';
import FilamentForm from '../forms/FilamentForm.jsx';
import FilamentLog from '../components/FilamentLog.jsx';

function filamentStatus(f) {
  return Number(f.remaining_grams) <= 0 ? 'Empty' : Number(f.remaining_grams) < 100 ? 'Low' : 'Normal';
}

export default function Inventory() {
  const { t, me, users, language, filaments, loadFilaments, toast, openModal } = useApp();
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');

  useEffect(() => { loadFilaments().catch((error) => toast(error.message, 'error')); }, [loadFilaments, toast]);

  const filtered = useMemo(() => filaments.filter((f) => [f.name, f.material, f.color, f.notes, (f.owner_details || []).map((o) => o.name).join(' ')]
    .join(' ').toLowerCase().includes(search.toLowerCase()) && (!owner || (f.owner_details || []).some((o) => o.name === owner))), [filaments, search, owner]);

  const available = useMemo(() => filtered.filter((f) => Number(f.remaining_grams) > 0), [filtered]);
  const finished = useMemo(() => filtered.filter((f) => Number(f.remaining_grams) <= 0), [filtered]);
  const totalGrams = useMemo(() => available.reduce((s, f) => s + Number(f.remaining_grams), 0), [available]);

  function openAdd() {
    openModal(t('addFilament'), <FilamentForm onDone={loadFilaments} />);
  }
  function openEdit(f) {
    openModal(t('edit'), <FilamentForm filament={f} onDone={loadFilaments} />);
  }
  function openLog(f) {
    openModal(`${t('viewLog')} · ${f.name}`, <FilamentLog filamentId={f.id} owners={f.owner_details || []} />);
  }

  async function handleDelete(id) {
    if (!window.confirm(`${t('delete')}?`)) return;
    try {
      await api(`/api/filaments/${id}`, { method: 'DELETE' });
      await loadFilaments();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function renderCard(f) {
    const percent = Math.max(0, Math.min(100, (Number(f.remaining_grams) / Number(f.total_grams)) * 100));
    const status = filamentStatus(f);
    const critical = percent < 10;
    const price = f.price_sar !== null && f.price_sar !== undefined ? Number(f.price_sar) / Number(f.total_grams) : null;
    const color = f.color_hex || '#64748b';
    return (
      <article key={f.id} className={`spool-card${critical ? ' critical' : ''}${status === 'Empty' ? ' empty-spool' : ''}`}>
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

        <div className="lc-facts">
          <div><small>{t('pricePerGram')}</small><b>{price !== null ? `${fmtMoney(price, 3)} ${t('sar')}` : t('priceUnavailable')}</b></div>
          <div><small>{t('usage')}</small><b>{fmtNum(f.usage_count, language)}</b></div>
        </div>

        <div className="lc-foot">
          <span className="avatar-stack" title={(f.owner_details || []).map((o) => o.name).join(', ')}>
            {(f.owner_details || []).map((o) => <Avatar key={o.id ?? o.name} name={o.name} size="sm" />)}
          </span>
          <div className="row-actions">
            <IconButton icon="history" label={t('viewLog')} onClick={() => openLog(f)} />
            {me.is_admin && <IconButton icon="edit" label={t('edit')} onClick={() => openEdit(f)} />}
            {me.is_admin && <IconButton icon="trash" tone="danger" label={t('delete')} onClick={() => handleDelete(f.id)} />}
          </div>
        </div>
      </article>
    );
  }

  return (
    <>
      <PageHead
        subtitle={t('inventorySubtitle')}
        action={me.is_admin ? <button className="btn primary" onClick={openAdd}><Icon name="plus" />{t('addFilament')}</button> : null}
      />
      <div className="inline-stats">
        <div><small>{t('spools')}</small><b>{fmtNum(available.length, language)}</b></div>
        <div><small>{t('remainingGrams')}</small><b dir="ltr">{fmtNum(totalGrams / 1000, language, 2)} kg</b></div>
      </div>
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
        <div className="filter-row">
          <FilterSelect value={owner} onChange={setOwner} list={users.map((u) => u.display_name)} allLabel={t('allOwners')} />
        </div>
      </div>
      {!filtered.length ? <Empty icon="spool" title={t('noFilaments')} /> : (
        <>
          <div className="card-grid">{available.map(renderCard)}</div>
          {Boolean(finished.length) && (
            <section className="section">
              <div className="section-title"><h3>{t('finishedFilaments')}</h3></div>
              <div className="card-grid">{finished.map(renderCard)}</div>
            </section>
          )}
        </>
      )}
    </>
  );
}
