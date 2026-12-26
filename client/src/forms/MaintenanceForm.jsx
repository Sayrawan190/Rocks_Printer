import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtMoney } from '../i18n.js';
import { Field, ImageField, TextAreaField, SelectField, FormButtons } from '../components/FormFields.jsx';
import FilamentOptions from '../components/FilamentOptions.jsx';

export const PAYMENT_TYPES = ['Filament', 'Maintenance', 'Repair', 'Purchased Part', 'Upgrade', 'Cleaning', 'Calibration', 'Consumable Purchase', 'Other'];
const MATERIALS = ['PLA', 'PLA+'];
const today = () => new Date().toISOString().slice(0, 10);

// Mirrors the server: each sharer's amount is split evenly, and the last installment takes the leftover halalas.
function splitShare(amount, count) {
  const cents = Math.round(Number(amount || 0) * 100);
  const base = Math.floor(cents / count);
  return { each: base / 100, last: (cents - base * (count - 1)) / 100 };
}

export default function MaintenanceForm({ record = null, onDone }) {
  const { t, me, users, members, team, closeModal, toast, navigate, loadNotifications, loadFilaments } = useApp();
  // ROCKS doesn't pay; it only shows on an old record that already has a ROCKS share, so it can be moved.
  const payers = record && team && (record.payer_id === team.id || record.payments.some((p) => p.user_id === team.id)) ? users : members;
  const [type, setType] = useState(record?.type || 'Filament');
  const [mode, setMode] = useState(record?.payment_mode || 'OneTime');
  const [filamentMode, setFilamentMode] = useState(record?.filament_id ? 'existing' : '');
  const [shares, setShares] = useState(() => Object.fromEntries(payers.map((u) => [
    u.id, record?.payments.find((p) => p.user_id === u.id)?.amount ?? 0
  ])));
  const [payerId, setPayerId] = useState(record?.payer_id ?? me.id);
  const [count, setCount] = useState(record?.installment_count || 4);
  const [date, setDate] = useState(record?.maintenance_date?.slice(0, 10) || today());

  const installments = mode === 'Installments';
  const validCount = Number.isInteger(Number(count)) && Number(count) >= 2;
  const owing = payers.filter((u) => u.id !== Number(payerId) && Number(shares[u.id]) > 0);

  async function handleSubmit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    data.payments = payers
      .map((u) => ({ userId: u.id, amount: Number(shares[u.id] || 0) }))
      .filter((p) => p.amount > 0);
    const id = record?.id;
    try {
      const saved = await api(id ? `/api/maintenance/${id}` : '/api/maintenance', { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) });
      if (filamentMode === 'new' && saved.filamentId) await loadFilaments();
      closeModal();
      toast('Payment saved');
      navigate('maintenance');
      await loadNotifications();
      onDone();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <Field label={t('title')} name="title" defaultValue={record?.title} required />
      <SelectField label={t('type')} name="type" value={type} onChange={(e) => setType(e.target.value)}>
        {PAYMENT_TYPES.map((v) => <option key={v} value={v}>{t(v.toLowerCase())}</option>)}
      </SelectField>
      <Field label={t('paymentDate')} name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      <Field label={t('totalCost')} name="totalCost" type="number" defaultValue={record?.total_cost || 0} required min="0" step="0.01" />

      {type === 'Filament' && (
        <div className="full form-section">
          <SelectField label={t('linkSpool')} name="filamentMode" value={filamentMode} onChange={(e) => setFilamentMode(e.target.value)} full>
            <option value="">{t('spoolNone')}</option>
            <option value="existing">{t('spoolExisting')}</option>
            <option value="new">{t('spoolNew')}</option>
          </SelectField>
          {filamentMode === 'existing' && (
            <SelectField label={t('filament')} name="filamentId" defaultValue={record?.filament_id ?? ''} required full>
              <FilamentOptions />
            </SelectField>
          )}
          {filamentMode === 'new' && (
            <div className="form-grid nested">
              <Field label={t('title')} name="spoolName" required />
              <SelectField label={t('material')} name="spoolMaterial" defaultValue="PLA">
                {MATERIALS.map((v) => <option key={v} value={v}>{v}</option>)}
              </SelectField>
              <Field label={t('color')} name="spoolColor" required />
              <Field label={t('colorHex')} name="spoolColorHex" type="color" defaultValue="#64748b" />
              <Field label={t('totalWeight')} name="spoolGrams" type="number" defaultValue={1000} required min="0.1" step="0.1" />
              {team && (
                <SelectField label={t('spoolOwner')} name="spoolOwner" defaultValue="payers" full>
                  <option value="payers">{t('spoolOwnerPayers')}</option>
                  <option value="team">{t('spoolOwnerTeam')}</option>
                </SelectField>
              )}
              <small className="muted full">{t('spoolNewHint')}</small>
            </div>
          )}
        </div>
      )}

      <div className="full">
        <span className="muted">{t('shares')}</span>
        {payers.map((u) => (
          <div key={u.id} className="payment-grid">
            <span>{u.display_name}</span>
            <input type="number" min="0" step="0.01" value={shares[u.id]} onChange={(e) => setShares({ ...shares, [u.id]: e.target.value })} />
          </div>
        ))}
        <small className="muted">{t('paymentsEqual')}</small>
      </div>

      <div className="full form-section">
        <div className="image-field-head">
          <span className="field-label">{t('paymentMode')}</span>
          <div className="segmented" role="group" aria-label={t('paymentMode')}>
            <button type="button" className={!installments ? 'active' : ''} onClick={() => setMode('OneTime')}>{t('oneTime')}</button>
            <button type="button" className={installments ? 'active' : ''} onClick={() => setMode('Installments')}>{t('installments')}</button>
          </div>
        </div>
        <input type="hidden" name="paymentMode" value={mode} />
        {installments && (
          <div className="form-grid nested">
            <SelectField label={t('payerLabel')} name="payerId" value={payerId} onChange={(e) => setPayerId(Number(e.target.value))} full>
              {payers.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
            </SelectField>
            <Field label={t('installmentCount')} name="installmentCount" type="number" value={count} onChange={(e) => setCount(e.target.value)} required min="2" max="36" step="1" />
            <SelectField label={t('installmentInterval')} name="installmentInterval" defaultValue={record?.installment_interval || 'Monthly'}>
              <option value="Monthly">{t('monthly')}</option>
              <option value="Weekly">{t('weekly')}</option>
            </SelectField>
            <Field label={t('firstDueDate')} name="firstDueDate" type="date" defaultValue={record?.first_due_date || date} required full />
            {validCount && owing.length > 0 && (
              <ul className="installment-preview full">
                {owing.map((u) => {
                  const { each, last } = splitShare(shares[u.id], Number(count));
                  return (
                    <li key={u.id}>
                      <span>{u.display_name} → {users.find((x) => x.id === Number(payerId))?.display_name}</span>
                      <b dir="ltr">{count} × {fmtMoney(each, 2)}{last !== each ? ` (${t('lastOne')} ${fmtMoney(last, 2)})` : ''} {t('sar')}</b>
                    </li>
                  );
                })}
              </ul>
            )}
            <small className="muted full">{t('installmentsHint')}</small>
          </div>
        )}
      </div>

      <Field label={t('store')} name="storeName" defaultValue={record?.store_name} />
      <Field label={t('printerOptional')} name="printerName" defaultValue={record?.printer_name ?? ''} />
      <Field label={t('invoiceLink')} name="invoiceLink" type="url" defaultValue={record?.invoice_link} full />
      <ImageField label={t('receiptImageLabel')} name="receiptImageUrl" defaultValue={record?.receipt_image_url} />
      <TextAreaField label={t('description')} name="description" defaultValue={record?.description} />
      <TextAreaField label={t('notes')} name="notes" defaultValue={record?.notes} />
      <FormButtons onClose={closeModal} />
    </form>
  );
}
