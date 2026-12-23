import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { Field, SelectField, FormButtons } from '../components/FormFields.jsx';
import FilamentOptions from '../components/FilamentOptions.jsx';
import CostDetails from '../components/CostDetails.jsx';

// Prices a print before it is queued. The server runs the same formula a finished print uses,
// so the estimate here matches what the print will cost later.
export default function CostCalculatorForm({ onAddToQueue }) {
  const { t, closeModal, toast } = useApp();
  const [filamentId, setFilamentId] = useState('');
  const [grams, setGrams] = useState('');
  const [minutes, setMinutes] = useState('');
  const [cost, setCost] = useState(null);

  const ready = filamentId !== '' && Number(grams) > 0 && Number(minutes) > 0;

  useEffect(() => {
    if (!ready) {
      setCost(null);
      return undefined;
    }
    let stale = false;
    // Wait for a short pause in typing, then ask once.
    const timer = setTimeout(async () => {
      try {
        const result = await api('/api/cost-estimate', {
          method: 'POST',
          body: JSON.stringify({ filamentId: Number(filamentId), grams: Number(grams), durationMinutes: Number(minutes) })
        });
        if (!stale) setCost(result);
      } catch (error) {
        if (!stale) toast(error.message, 'error');
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [ready, filamentId, grams, minutes, toast]);

  function handleSubmit(event) {
    event.preventDefault();
    onAddToQueue({ filament_id: Number(filamentId), estimated_grams: Number(grams), estimated_duration_minutes: Number(minutes) });
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <p className="muted full" style={{ margin: 0 }}>{t('costCalculatorHint')}</p>
      <SelectField label={t('filament')} name="filamentId" value={filamentId} onChange={(e) => setFilamentId(e.target.value)} full required>
        <FilamentOptions />
      </SelectField>
      <Field label={t('estimatedGrams')} name="grams" type="number" inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} required min="0.1" step="0.1" />
      <Field label={t('durationMinutes')} name="minutes" type="number" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} required min="1" step="1" />
      <div className="full">
        {ready && cost ? <CostDetails cost={cost} result="Completed" /> : <p className="muted" style={{ margin: 0 }}>{t('costEstimateEmpty')}</p>}
      </div>
      <FormButtons onClose={closeModal} submitLabel={t('addToQueue')} />
    </form>
  );
}
