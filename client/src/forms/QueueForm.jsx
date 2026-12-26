import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { Field, ImageField, TextAreaField, SelectField, FormButtons } from '../components/FormFields.jsx';
import FilamentOptions from '../components/FilamentOptions.jsx';
import { QUEUE_PRIORITIES } from '../components/Shared.jsx';

// `prefill` seeds a new request's filament, grams and duration (from the cost calculator).
export default function QueueForm({ item = null, prefill = null, start = false, onDone }) {
  const { t, me, users, team, filaments, closeModal, toast, navigate, loadNotifications } = useApp();
  // The Admin runs the printer and adds prints for anyone; members add their own or the team's.
  const owners = me.is_admin ? users : users.filter((u) => u.id === me.id || u.is_team);
  const [ownerId, setOwnerId] = useState(() => {
    if (item) return item.owner_id;
    // Coming from the calculator with a ROCKS-only spool: the print can only be for ROCKS.
    const spoolOwners = filaments.find((f) => f.id === prefill?.filament_id)?.owners.map(Number) ?? [];
    return team && spoolOwners.includes(team.id) && !spoolOwners.includes(me.id) ? team.id : me.id;
  });
  const [selectedModelFile, setSelectedModelFile] = useState('');
  const seed = item ?? prefill;

  async function handleSubmit(event) {
    event.preventDefault();
    const id = item?.id;
    const url = start ? `/api/queue/${id}/start` : id ? `/api/queue/${id}` : '/api/queue';
    const method = start ? 'POST' : id ? 'PUT' : 'POST';
    const formData = new FormData(event.currentTarget);
    const body = !start && !id ? formData : JSON.stringify(Object.fromEntries(formData.entries()));
    try {
      await api(url, { method, body });
      closeModal();
      toast(start ? 'Print started' : 'Queue saved');
      navigate(start ? 'home' : 'queue');
      await loadNotifications();
      onDone();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <Field label={t('product')} name="productName" defaultValue={item?.product_name} required />
      {!item && (
        <SelectField label={t('owner')} name="ownerId" value={ownerId} onChange={(e) => setOwnerId(Number(e.target.value))}>
          {owners.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
        </SelectField>
      )}
      <SelectField label={t('filament')} name="filamentId" defaultValue={seed?.filament_id ?? ''} required>
        <FilamentOptions ownOnly ownerId={ownerId} />
      </SelectField>
      <Field label={t('estimatedGrams')} name="estimatedGrams" type="number" defaultValue={seed?.estimated_grams} required min="0.1" step="0.1" />
      <Field label={t('durationMinutes')} name="estimatedDurationMinutes" type="number" defaultValue={seed?.estimated_duration_minutes || 60} required min="1" />
      <SelectField label={t('priority')} name="priority" defaultValue={item?.priority || 'Normal'}>
        {QUEUE_PRIORITIES.map((v) => <option key={v} value={v}>{t(v.toLowerCase())}</option>)}
      </SelectField>
      <Field label={t('modelLink')} name="modelLink" type="url" defaultValue={item?.model_link} />
      {!item && !start && (
        <div className="full upload-field">
          <span className="field-label">{t('uploadModel')}</span>
          <div className={`upload-picker${selectedModelFile ? ' selected' : ''}`}>
            <input
              id="model-file"
              className="visually-hidden"
              name="modelFile"
              type="file"
              accept=".stl,.3mf"
              onChange={(event) => setSelectedModelFile(event.target.files?.[0]?.name || '')}
            />
            <label className="upload-button" htmlFor="model-file">{t('chooseModelFile')}</label>
            {selectedModelFile ? (
              <span className="upload-selected"><b aria-hidden="true">✓</b>{selectedModelFile}</span>
            ) : <span className="upload-empty">{t('noModelFileChosen')}</span>}
          </div>
          <small>{t('modelInputHint')}</small>
        </div>
      )}
      {item?.model_file_name && (
        <p className="form-file-note full">{t('attachedModel')}: {item.model_file_name}</p>
      )}
      <ImageField label={t('image')} name="imageUrl" defaultValue={item?.image_url} />
      <TextAreaField label={t('notes')} name="notes" defaultValue={item?.notes} />
      <FormButtons onClose={closeModal} />
    </form>
  );
}
