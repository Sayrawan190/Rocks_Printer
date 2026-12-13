import { useId, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';

export function Field({ label, name, type = 'text', defaultValue = '', full = false, ...rest }) {
  return (
    <label className={full ? 'full' : ''}>
      <span>{label}</span>
      <input name={name} type={type} {...(rest.value === undefined ? { defaultValue: defaultValue ?? '' } : {})} {...rest} />
    </label>
  );
}

export function TextAreaField({ label, name, defaultValue = '', full = true, ...rest }) {
  return (
    <label className={full ? 'full' : ''}>
      <span>{label}</span>
      <textarea name={name} defaultValue={defaultValue ?? ''} {...rest} />
    </label>
  );
}

export function SelectField({ label, name, children, full = false, ...rest }) {
  return (
    <label className={full ? 'full' : ''}>
      <span>{label}</span>
      <select name={name} {...rest}>{children}</select>
    </label>
  );
}

export function FormButtons({ onClose, submitLabel, danger = false }) {
  const { t } = useApp();
  return (
    <div className="form-actions">
      <button className="btn secondary" type="button" onClick={onClose}>{t('close')}</button>
      <button className={`btn ${danger ? 'danger' : 'primary'}`} type="submit">{submitLabel || t('save')}</button>
    </div>
  );
}

const UPLOADED_PREFIX = '/uploads/images/';

// Phone photos are often 3-8 MB; shrink them before upload. GIFs keep their animation, and anything the
// browser can't decode (or that wouldn't get smaller) is sent as-is.
async function shrinkImage(file, maxSide = 1600) {
  if (file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

// An image given either as a link or as a picture uploaded from the device; both submit as one URL under `name`.
export function ImageField({ label, name, defaultValue = '' }) {
  const { t, toast } = useApp();
  const inputId = useId();
  const [value, setValue] = useState(defaultValue || '');
  const [mode, setMode] = useState(String(defaultValue || '').startsWith(UPLOADED_PREFIX) ? 'upload' : 'link');
  const [busy, setBusy] = useState(false);
  const uploaded = value.startsWith(UPLOADED_PREFIX);

  function switchMode(next) {
    if (next === mode) return;
    setMode(next);
    setValue('');
  }

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('image', await shrinkImage(file), file.name);
      const { url } = await api('/api/images', { method: 'POST', body });
      setValue(url);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="full upload-field image-field">
      <div className="image-field-head">
        <span className="field-label">{label}</span>
        <div className="segmented" role="group" aria-label={label}>
          <button type="button" className={mode === 'link' ? 'active' : ''} onClick={() => switchMode('link')}>{t('imageLinkOption')}</button>
          <button type="button" className={mode === 'upload' ? 'active' : ''} onClick={() => switchMode('upload')}>{t('imageUploadOption')}</button>
        </div>
      </div>
      <input type="hidden" name={name} value={value} />
      {mode === 'link' ? (
        <input type="url" dir="ltr" placeholder="https://" aria-label={label} value={uploaded ? '' : value} onChange={(e) => setValue(e.target.value)} />
      ) : (
        <div className={`upload-picker${uploaded ? ' selected' : ''}`}>
          <input id={inputId} className="visually-hidden" type="file" accept="image/*" onChange={handleFile} disabled={busy} />
          <label className="upload-button" htmlFor={inputId}>{busy ? t('uploadingImage') : uploaded ? t('replaceImage') : t('chooseImage')}</label>
          {!uploaded && !busy && <span className="upload-empty">{t('imageUploadHint')}</span>}
        </div>
      )}
      {value && (
        <div className="image-preview">
          <img src={value} alt="" />
          <button type="button" className="btn secondary small" onClick={() => setValue('')}>{t('removeImage')}</button>
        </div>
      )}
    </div>
  );
}
