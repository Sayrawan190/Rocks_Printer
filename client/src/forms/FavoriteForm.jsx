import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { Field, ImageField, TextAreaField, SelectField, FormButtons } from '../components/FormFields.jsx';
import FilamentOptions from '../components/FilamentOptions.jsx';

export default function FavoriteForm({ item = null, onDone }) {
  const { t, closeModal, toast, navigate } = useApp();

  async function handleSubmit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    try {
      await api(item ? `/api/favorites/${item.id}` : '/api/favorites', { method: item ? 'PUT' : 'POST', body: JSON.stringify(data) });
      closeModal();
      toast('Favorite saved');
      navigate('favorites');
      onDone();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <Field label={t('product')} name="productName" defaultValue={item?.product_name} required />
      <Field label={t('estimatedGrams')} name="estimatedGrams" type="number" min="0.1" step="0.1" defaultValue={item?.estimated_grams} />
      <SelectField label={t('preferredFilament')} name="filamentId" defaultValue={item?.preferred_filament_id ?? ''}>
        <FilamentOptions ownOnly ownerId={item?.owner_id ?? null} />
      </SelectField>
      <Field label={t('tags')} name="tags" placeholder="phone, useful" defaultValue={(item?.tags || []).join(', ')} />
      <Field label={t('modelLink')} name="modelLink" type="url" defaultValue={item?.model_link} />
      <ImageField label={t('image')} name="imageUrl" defaultValue={item?.image_url} />
      <TextAreaField label={t('notes')} name="notes" defaultValue={item?.notes} />
      <FormButtons onClose={closeModal} />
    </form>
  );
}
