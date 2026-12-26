import { useEffect } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { Avatar, Badge, PageHead } from '../components/Shared.jsx';
import Icon from '../components/Icon.jsx';
import GuestAccessPanel from '../components/GuestAccessPanel.jsx';
import TransferForm from '../forms/TransferForm.jsx';
import ResetPasswordForm from '../forms/ResetPasswordForm.jsx';
import PrinterCostSettingsForm from '../forms/PrinterCostSettingsForm.jsx';

export default function Admin() {
  const { t, me, users, setMe, loadUsers, loadFilaments, loadNotifications, toast, navigate, setDrawer, openModal } = useApp();

  useEffect(() => {
    if (!me?.is_admin) navigate('home');
  }, [me, navigate]);

  if (!me?.is_admin) return null;
  const admin = users.find((u) => u.is_admin);

  async function handleExport() {
    try {
      const response = await fetch('/api/admin/export');
      if (!response.ok) throw new Error('Export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `print-hub-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function handleImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      try {
        const parsed = JSON.parse(await input.files[0].text());
        if (!window.confirm('Import this backup and replace current data?')) return;
        await api('/api/admin/import', { method: 'POST', body: JSON.stringify(parsed) });
        const { user } = await api('/api/me');
        setMe(user);
        await Promise.all([loadUsers(), loadFilaments(), loadNotifications()]);
        toast('Data imported');
        navigate('home');
      } catch (error) {
        toast(error.message, 'error');
      }
    };
    input.click();
  }

  return (
    <>
      <PageHead subtitle={t('adminSubtitle')} />
      <div className="admin-grid">
        <section className="panel admin-current">
          <p className="eyebrow">{t('currentAdmin')}</p>
          <div className="profile-card">
            <Avatar name={admin?.display_name} size="lg" />
            <div>
              <h3>{admin?.display_name}</h3>
              <Badge value="Admin" />
            </div>
          </div>
        </section>
        <GuestAccessPanel />
        <section className="panel">
          <div className="section-title"><h3>{t('transferAdmin')}</h3></div>
          <p className="muted">{t('transferWarning')}</p>
          <TransferForm />
        </section>
        <section className="panel">
          <div className="section-title"><h3>{t('resetPassword')}</h3></div>
          <p className="muted">{t('resetPasswordHint')}</p>
          <ResetPasswordForm />
        </section>
        <section className="panel">
          <div className="section-title"><h3>{t('dataTools')}</h3></div>
          <div className="stack-form">
            <button className="btn secondary wide" onClick={handleExport}><Icon name="download" />{t('exportData')}</button>
            <button className="btn secondary wide" onClick={handleImport}><Icon name="upload" />{t('importData')}</button>
          </div>
        </section>
        <section className="panel">
          <div className="section-title"><h3>{t('printerCostSettings')}</h3></div>
          <p className="muted">{t('printerCostSettingsHint')}</p>
          <button className="btn secondary wide" onClick={() => openModal(t('printerCostSettings'), <PrinterCostSettingsForm />)}><Icon name="sliders" />{t('settings')}</button>
        </section>
      </div>
      <section className="section">
        <div className="section-title"><h3>{t('quickLinks')}</h3></div>
        <div className="settings-list">
          <button type="button" className="settings-row link-row" onClick={() => navigate('inventory')}>
            <span className="settings-icon"><Icon name="spool" /></span><span className="settings-label">{t('openInventory')}</span><Icon name="chevron" className="row-chevron" />
          </button>
          <button type="button" className="settings-row link-row" onClick={() => navigate('history')}>
            <span className="settings-icon"><Icon name="history" /></span><span className="settings-label">{t('openHistory')}</span><Icon name="chevron" className="row-chevron" />
          </button>
          <button type="button" className="settings-row link-row" onClick={() => setDrawer('notifications')}>
            <span className="settings-icon"><Icon name="bell" /></span><span className="settings-label">{t('allNotifications')}</span><Icon name="chevron" className="row-chevron" />
          </button>
        </div>
      </section>
    </>
  );
}
