import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';

export default function ResetPasswordForm() {
  const { t, members, toast } = useApp();

  async function handleSubmit(event) {
    event.preventDefault();
    const userId = Number(new FormData(event.target).get('userId'));
    const user = members.find((u) => u.id === userId);
    if (!user || !window.confirm(`${t('resetPasswordConfirm')} ${user.display_name}?`)) return;
    try {
      await api(`/api/admin/users/${userId}/reset-password`, { method: 'POST' });
      toast(`${t('passwordResetDone')} ${user.display_name}`);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return (
    <form className="stack-form" onSubmit={handleSubmit}>
      <select name="userId" aria-label={t('owner')}>
        {members.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
      </select>
      <button className="btn warning wide" type="submit"><Icon name="refresh" />{t('resetPassword')}</button>
    </form>
  );
}
