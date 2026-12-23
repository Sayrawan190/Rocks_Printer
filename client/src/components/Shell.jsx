import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import Sidebar from './Sidebar.jsx';
import Topbar from './Topbar.jsx';
import BottomNav from './BottomNav.jsx';
import MoreSheet from './MoreSheet.jsx';
import NotificationDrawer from './NotificationDrawer.jsx';
import ProfileDrawer from './ProfileDrawer.jsx';
import Modal from './Modal.jsx';
import QueueForm from '../forms/QueueForm.jsx';
import CostCalculatorForm from '../forms/CostCalculatorForm.jsx';
import Home from '../pages/Home.jsx';
import Queue from '../pages/Queue.jsx';
import Favorites from '../pages/Favorites.jsx';
import Inventory from '../pages/Inventory.jsx';
import Statistics from '../pages/Statistics.jsx';
import History from '../pages/History.jsx';
import Maintenance from '../pages/Maintenance.jsx';
import Admin from '../pages/Admin.jsx';

const PAGES = {
  home: Home,
  queue: Queue,
  favorites: Favorites,
  inventory: Inventory,
  statistics: Statistics,
  history: History,
  maintenance: Maintenance,
  admin: Admin
};

export default function Shell() {
  const { t, page, closeModal, setDrawer, openModal } = useApp();
  // Bumped after a quick-add so the current page remounts and reloads its data.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        closeModal();
        setDrawer(null);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closeModal, setDrawer]);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [page]);

  const openRequest = useCallback((prefill = null) => {
    setDrawer(null);
    openModal(t('addRequest'), <QueueForm prefill={prefill} onDone={() => setVersion((v) => v + 1)} />);
  }, [openModal, setDrawer, t]);
  const openAdd = useCallback(() => openRequest(), [openRequest]);
  const openCalculator = useCallback(() => {
    setDrawer(null);
    openModal(t('costCalculator'), <CostCalculatorForm onAddToQueue={openRequest} />);
  }, [openModal, openRequest, setDrawer, t]);

  const PageComponent = PAGES[page] || Home;

  return (
    <div className="app-shell">
      <Sidebar onAdd={openAdd} onCalculate={openCalculator} />
      <main className="main">
        <Topbar />
        <div className="page-content" key={`${page}-${version}`}>
          <PageComponent />
        </div>
      </main>
      <BottomNav onAdd={openAdd} />
      <MoreSheet onCalculate={openCalculator} />
      <NotificationDrawer />
      <ProfileDrawer />
      <Modal />
    </div>
  );
}
