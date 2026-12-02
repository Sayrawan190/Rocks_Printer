import { useApp } from '../AppContext.jsx';
import Icon from './Icon.jsx';

const MORE_PAGES = ['favorites', 'history', 'statistics', 'maintenance', 'admin'];

// Phone navigation: four tabs plus a raised "new request" action in the middle.
export default function BottomNav({ onAdd }) {
  const { t, page, navigate, drawer, setDrawer } = useApp();
  const moreActive = drawer === 'more' || MORE_PAGES.includes(page);

  const tab = (target, icon, label) => (
    <button
      type="button"
      className={`tab${page === target && drawer !== 'more' ? ' active' : ''}`}
      aria-current={page === target ? 'page' : undefined}
      onClick={() => { setDrawer(null); navigate(target); }}
    >
      <Icon name={icon} size={22} />
      <span>{label}</span>
    </button>
  );

  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {tab('home', 'home', t('home'))}
      {tab('queue', 'queue', t('queue'))}
      <button type="button" className="tab-fab" aria-label={t('addRequest')} onClick={onAdd}>
        <Icon name="plus" size={26} strokeWidth={2.4} />
      </button>
      {tab('inventory', 'spool', t('inventory'))}
      <button
        type="button"
        className={`tab${moreActive ? ' active' : ''}`}
        onClick={() => setDrawer(drawer === 'more' ? null : 'more')}
      >
        <Icon name="grid" size={22} />
        <span>{t('more')}</span>
      </button>
    </nav>
  );
}
