import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtDate, fmtMoney } from '../i18n.js';
import { Badge, Empty, FilterDate, FilterSelect, IconButton, Loader, PageHead, SearchBox, StatCard } from '../components/Shared.jsx';
import Icon from '../components/Icon.jsx';
import MaintenanceForm from '../forms/MaintenanceForm.jsx';

const TYPES = ['Maintenance', 'Repair', 'Purchased Part', 'Upgrade', 'Cleaning', 'Calibration', 'Consumable Purchase', 'Other'];

export default function Maintenance() {
  const { t, me, users, language, toast, openModal } = useApp();
  const [items, setItems] = useState(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [user, setUser] = useState('');
  const [date, setDate] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await api('/api/maintenance'));
    } catch (error) {
      toast(error.message, 'error');
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = search.toLowerCase();
    return items.filter((i) => [i.title, i.description, i.type, i.store_name, i.notes, (i.payments || []).map((p) => p.user_name).join(' ')]
      .join(' ').toLowerCase().includes(q)
      && (!type || i.type === type)
      && (!user || i.payments.some((p) => p.user_name === user))
      && (!date || i.maintenance_date.slice(0, 10) === date));
  }, [items, search, type, user, date]);

  function openAdd() {
    openModal(t('addMaintenance'), <MaintenanceForm onDone={load} />);
  }
  function openEdit(record) {
    openModal(t('edit'), <MaintenanceForm record={record} onDone={load} />);
  }

  async function handleDelete(id) {
    if (!window.confirm(`${t('delete')}?`)) return;
    try {
      await api(`/api/maintenance/${id}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  if (!items) return <Loader />;

  const total = items.reduce((s, i) => s + Number(i.total_cost), 0);
  const repairs = items.filter((i) => i.type === 'Repair').length;
  const upgrades = items.filter((i) => i.type === 'Upgrade').length;
  const consumables = items.filter((i) => i.type === 'Consumable Purchase').reduce((s, i) => s + Number(i.total_cost), 0);
  const paid = (name) => items.flatMap((i) => i.payments).filter((p) => p.user_name === name).reduce((s, p) => s + Number(p.amount), 0);
  const expensive = [...items].sort((a, b) => Number(b.total_cost) - Number(a.total_cost))[0];

  return (
    <>
      <PageHead
        subtitle={t('maintenanceSubtitle')}
        action={me.is_admin ? <button className="btn primary" onClick={openAdd}><Icon name="plus" />{t('addMaintenance')}</button> : null}
      />

      <section className="feature-stat">
        <div>
          <p className="eyebrow">{t('maintenanceCost')}</p>
          <strong className="feature-value" dir="ltr">{fmtMoney(total, 2)} <small>{t('sar')}</small></strong>
          {expensive && <p className="muted">{t('mostExpensive')}: {expensive.title} · {fmtMoney(expensive.total_cost, 2)} {t('sar')}</p>}
        </div>
      </section>

      <div className="stats-grid scroll-x">
        <StatCard label={t('repairs')} value={repairs} icon="wrench" />
        <StatCard label={t('upgrades')} value={upgrades} icon="up" />
        <StatCard label={t('totalConsumed')} value={`${fmtMoney(consumables, 2)} ${t('sar')}`} icon="coins" />
        {users.map((u) => (
          <StatCard key={u.id} label={`${t('totalPaid')} · ${u.display_name}`} value={`${fmtMoney(paid(u.display_name), 2)} ${t('sar')}`} icon="user" />
        ))}
      </div>

      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
        <div className="filter-row">
          <FilterSelect value={type} onChange={setType} list={TYPES} allLabel={t('allTypes')} labelFor={(v) => t(v.toLowerCase())} />
          <FilterSelect value={user} onChange={setUser} list={users.map((u) => u.display_name)} allLabel={t('responsible')} />
          <FilterDate value={date} onChange={setDate} />
        </div>
      </div>

      {!filtered.length ? <Empty icon="wrench" title={t('noMaintenance')} /> : (
        <div className="list">
          {filtered.map((i) => (
            <article key={i.id} className="list-card">
              <div className="lc-row">
                <span className="lc-icon"><Icon name="wrench" /></span>
                <div className="lc-main">
                  <div className="lc-title">
                    <h3>{i.title}</h3>
                    <strong className="lc-amount" dir="ltr">{fmtMoney(i.total_cost, 2)} <small>{t('sar')}</small></strong>
                  </div>
                  {i.description && <p className="muted clamp-2">{i.description}</p>}
                </div>
              </div>
              {i.payments.length > 0 && (
                <div className="pay-row">
                  {i.payments.map((p) => (
                    <span key={p.user_id} className="pay-chip">{p.user_name} <b dir="ltr">{fmtMoney(p.amount, 2)}</b></span>
                  ))}
                </div>
              )}
              <div className="lc-foot">
                <span className="lc-foot-meta">
                  <Badge value={i.type} />
                  <time>{fmtDate(i.maintenance_date, language)}</time>
                  {i.store_name && <span className="muted">· {i.store_name}</span>}
                </span>
                {me.is_admin && (
                  <div className="row-actions">
                    <IconButton icon="edit" label={t('edit')} onClick={() => openEdit(i)} />
                    <IconButton icon="trash" tone="danger" label={t('delete')} onClick={() => handleDelete(i.id)} />
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
