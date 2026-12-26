import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { StackedLogo } from './Brand.jsx';

export default function Login() {
  const { t, language, setLanguage, setMe, setGuest } = useApp();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guestAllowed, setGuestAllowed] = useState(false);

  useEffect(() => {
    api('/api/guest').then((r) => setGuestAllowed(r.enabled)).catch(() => {});
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const form = event.target;
    const fd = new FormData(form);
    try {
      const result = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({
          username: fd.get('username'),
          password: fd.get('password'),
          rememberMe: fd.has('rememberMe')
        })
      });
      form.reset();
      setMe(result.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-scene" aria-hidden="true">
        <svg className="login-mountains" viewBox="0 0 400 120" preserveAspectRatio="none">
          <path d="M0 120V84l70-44 44 30 86-62 72 58 46-24 82 46v32Z" />
        </svg>
      </div>
      <button className="lang-switch" type="button" onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}>
        {language === 'ar' ? 'EN' : 'عربي'}
      </button>

      <header className="login-hero">
        <StackedLogo width={196} className="login-logo" />
      </header>

      <section className="login-card">
        <h1>{t('welcome')}</h1>
        <p className="muted">{t('loginSubtitle')}</p>
        <form className="stack-form" onSubmit={handleSubmit}>
          <label>
            <span>{t('username')}</span>
            <select name="username" required defaultValue="Abdullah">
              <option value="Abdullah">Abdullah</option>
              <option value="Basil">Basil</option>
              <option value="Saleh">Saleh</option>
            </select>
          </label>
          <label>
            <span>{t('password')}</span>
            <input name="password" type="password" autoComplete="current-password" placeholder="••••" required />
          </label>
          <label className="check-row">
            <input name="rememberMe" type="checkbox" /> <span>{t('rememberMe')}</span>
          </label>
          <button className="btn primary wide lg" type="submit" disabled={submitting}>{t('login')}</button>
          {guestAllowed && <button className="btn secondary wide" type="button" onClick={() => setGuest(true)}>{t('guestEnter')}</button>}
          {error && <p className="form-error" role="alert">{error}</p>}
        </form>
      </section>
    </div>
  );
}
