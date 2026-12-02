import { useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { LogoMark, Wordmark } from './Brand.jsx';

export default function Login() {
  const { t, language, setLanguage, setMe } = useApp();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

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
        <span className="login-beam" />
        <svg className="login-mountains" viewBox="0 0 400 120" preserveAspectRatio="none">
          <path d="M0 120V78l38-26 26 18 34-40 30 30 22-12 40 46 30-34 26 22 38-48 34 34 24-14 58 44v22Z" />
        </svg>
      </div>
      <button className="lang-switch" type="button" onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}>
        {language === 'ar' ? 'EN' : 'عربي'}
      </button>

      <header className="login-hero">
        <LogoMark size={92} className="login-logo" />
        <Wordmark className="login-wordmark" />
        <p className="login-tagline" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <span>{t('taglineIdea')}</span>
          <span>{t('taglineMake')}</span>
        </p>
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
              <option value="Rocks">Rocks</option>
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
          {error && <p className="form-error" role="alert">{error}</p>}
        </form>
      </section>
    </div>
  );
}
