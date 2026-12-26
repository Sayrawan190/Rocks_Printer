import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtDate, fmtMoney } from '../i18n.js';
import { Badge, Empty, FilamentSwatch, FilterDate, FilterSelect, IconButton, Loader, PageHead, SearchBox, StatCard } from '../components/Shared.jsx';
import Icon from '../components/Icon.jsx';
import MaintenanceForm, { PAYMENT_TYPES } from '../forms/MaintenanceForm.jsx';

// Due dates are Saudi calendar days, matching the server's reminders.
const riyadhToday = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

function InstallmentRow({ inst, record, today, showTitle, onAction }) {
  const { t, me, language } = useApp();
  const paid = Boolean(inst.paid_at);
  const reported = Boolean(inst.reported_at) && !paid;
  const late = !paid && !reported && inst.due_date < today;
  const dueToday = !paid && !reported && inst.due_date === today;
  const isPayer = record.payer_id === me.id || me.is_admin;
  const status = paid ? 'paidLabel' : reported ? 'awaitingConfirm' : late ? 'overdue' : dueToday ? 'dueToday' : null;
  const tone = paid ? 'done' : reported ? 'pending' : late ? 'late' : dueToday ? 'today' : '';

  return (
    <li className={`installment ${tone}`}>
      <div className="installment-main">
        <strong>
          {showTitle ? `${record.title} · ` : ''}{t('installmentOf')} {inst.seq}/{record.installment_count}
        </strong>
        <span className="muted">
          {inst.user_name} → {record.payer_name} · <time>{fmtDate(inst.due_date, language)}</time>
        </span>
      </div>
      <b className="installment-amount" dir="ltr">{fmtMoney(inst.amount, 2)} <small>{t('sar')}</small></b>
      <div className="installment-actions">
        {status && <span className={`installment-status ${tone}`}>{t(status)}</span>}
        {!paid && !reported && inst.user_id === me.id && (
          <button className="btn secondary small" type="button" onClick={() => onAction(inst.id, 'report')}>{t('iTransferred')}</button>
        )}
        {!paid && isPayer && (
          <button className="btn primary small" type="button" onClick={() => onAction(inst.id, 'confirm')}>{t('confirmReceived')}</button>
        )}
        {paid && isPayer && (
          <button className="text-btn" type="button" onClick={() => onAction(inst.id, 'undo')}>{t('undo')}</button>
        )}
      </div>
    </li>
  );
}

export default function Maintenance() {
  const { t, me, users, members, language, toast, openModal, loadNotifications } = useApp();
  const [items, setItems] = useState(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [user, setUser] = useState('');
  const [date, setDate] = useState('');
  const today = riyadhToday();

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
    return items.filter((i) => [i.title, i.description, i.type, i.store_name, i.notes, i.filament_name, (i.payments || []).map((p) => p.user_name).join(' ')]
      .join(' ').toLowerCase().includes(q)
      && (!type || i.type === type)
      && (!user || i.payments.some((p) => p.user_name === user))
      && (!date || i.maintenance_date.slice(0, 10) === date));
  }, [items, search, type, user, date]);

  // For each person in each plan: every late or due installment, plus the next one coming up.
  const upcoming = useMemo(() => {
    if (!items) return [];
    const rows = [];
    for (const record of items) {
      const seen = new Set();
      for (const inst of record.installments) {
        if (inst.paid_at) continue;
        const key = inst.user_id;
        if (inst.due_date <= today || inst.reported_at || !seen.has(key)) rows.push({ inst, record });
        if (inst.due_date > today) seen.add(key);
      }
    }
    return rows.sort((a, b) => a.inst.due_date.localeCompare(b.inst.due_date));
  }, [items, today]);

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

  async function handleInstallment(id, action) {
    try {
      const path = action === 'report' ? 'report' : 'confirm';
      await api(`/api/installments/${id}/${path}`, { method: 'POST', body: JSON.stringify({ undo: action === 'undo' }) });
      await load();
      await loadNotifications();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  if (!items) return <Loader />;

  const total = items.reduce((s, i) => s + Number(i.total_cost), 0);
  const sumOf = (kind) => items.filter((i) => i.type === kind).reduce((s, i) => s + Number(i.total_cost), 0);
  const repairs = items.filter((i) => i.type === 'Repair').length;
  const paid = (name) => items.flatMap((i) => i.payments).filter((p) => p.user_name === name).reduce((s, p) => s + Number(p.amount), 0);
  const allInstallments = items.flatMap((i) => i.installments);
  const owedBy = (id) => allInstallments.filter((x) => x.user_id === id && !x.paid_at).reduce((s, x) => s + Number(x.amount), 0);
  const expensive = [...items].sort((a, b) => Number(b.total_cost) - Number(a.total_cost))[0];

  return (
    <>
      <PageHead
        subtitle={t('maintenanceSubtitle')}
        action={<button className="btn primary" onClick={openAdd}><Icon name="plus" />{t('addMaintenance')}</button>}
      />

      <section className="feature-stat">
        <div>
          <p className="eyebrow">{t('maintenanceCost')}</p>
          <strong className="feature-value" dir="ltr">{fmtMoney(total, 2)} <small>{t('sar')}</small></strong>
          {expensive && <p className="muted">{t('mostExpensive')}: {expensive.title} · {fmtMoney(expensive.total_cost, 2)} {t('sar')}</p>}
        </div>
      </section>

      {upcoming.length > 0 && (
        <section className="panel installments-panel">
          <div className="section-title"><h3>{t('upcomingInstallments')}</h3></div>
          <ul className="installment-list">
            {upcoming.map(({ inst, record }) => (
              <InstallmentRow key={inst.id} inst={inst} record={record} today={today} showTitle onAction={handleInstallment} />
            ))}
          </ul>
        </section>
      )}

      <div className="stats-grid scroll-x">
        <StatCard label={t('filament')} value={`${fmtMoney(sumOf('Filament'), 2)} ${t('sar')}`} icon="spool" />
        <StatCard label={t('repairs')} value={repairs} icon="wrench" />
        <StatCard label={t('upgrades')} value={`${fmtMoney(sumOf('Upgrade'), 2)} ${t('sar')}`} icon="up" />
        {users.filter((u) => !u.is_team || paid(u.display_name) > 0).map((u) => (
          <StatCard
            key={u.id}
            label={`${t('totalPaid')} · ${u.display_name}`}
            value={`${fmtMoney(paid(u.display_name), 2)} ${t('sar')}`}
            note={owedBy(u.id) > 0 ? `${t('remainingOwed')}: ${fmtMoney(owedBy(u.id), 2)} ${t('sar')}` : ''}
            icon="user"
          />
        ))}
      </div>

      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
        <div className="filter-row">
          <FilterSelect value={type} onChange={setType} list={PAYMENT_TYPES} allLabel={t('allTypes')} labelFor={(v) => t(v.toLowerCase())} />
          <FilterSelect value={user} onChange={setUser} list={members.map((u) => u.display_name)} allLabel={t('responsible')} />
          <FilterDate value={date} onChange={setDate} />
        </div>
      </div>

      {!filtered.length ? <Empty icon="coins" title={t('noMaintenance')} /> : (
        <div className="list">
          {filtered.map((i) => {
            const plan = i.payment_mode === 'Installments';
            const done = i.installments.filter((x) => x.paid_at).length;
            const canManage = me.is_admin || i.created_by === me.id;
            return (
              <article key={i.id} className="list-card">
                <div className="lc-row">
                  <span className="lc-icon"><Icon name={i.type === 'Filament' ? 'spool' : 'wrench'} /></span>
                  <div className="lc-main">
                    <div className="lc-title">
                      <h3>{i.title}</h3>
                      <strong className="lc-amount" dir="ltr">{fmtMoney(i.total_cost, 2)} <small>{t('sar')}</small></strong>
                    </div>
                    {i.filament_name && <p className="muted"><FilamentSwatch hex={i.filament_color_hex} /> {i.filament_name}</p>}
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
                {plan && (
                  <details className="installment-plan">
                    <summary>
                      <span>
                        {t('installments')} · {i.installment_count} × {t(i.installment_interval === 'Weekly' ? 'weekly' : 'monthly')}
                        {' · '}{t('paidDirect')}: {i.payer_name}
                      </span>
                      {i.installments.length > 0 && (
                        <span className="plan-progress">
                          <span className="progress"><span style={{ width: `${(done / i.installments.length) * 100}%` }} /></span>
                          <small dir="ltr">{done}/{i.installments.length}</small>
                        </span>
                      )}
                    </summary>
                    <ul className="installment-list">
                      {i.installments.map((inst) => (
                        <InstallmentRow key={inst.id} inst={inst} record={i} today={today} onAction={handleInstallment} />
                      ))}
                    </ul>
                  </details>
                )}
                <div className="lc-foot">
                  <span className="lc-foot-meta">
                    <Badge value={i.type} />
                    <time>{fmtDate(i.maintenance_date, language)}</time>
                    {i.store_name && <span className="muted">· {i.store_name}</span>}
                  </span>
                  {canManage && (
                    <div className="row-actions">
                      <IconButton icon="edit" label={t('edit')} onClick={() => openEdit(i)} />
                      <IconButton icon="trash" tone="danger" label={t('delete')} onClick={() => handleDelete(i.id)} />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
