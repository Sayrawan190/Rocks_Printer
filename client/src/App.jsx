import { AppProvider, useApp } from './AppContext.jsx';
import Login from './components/Login.jsx';
import Guest from './pages/Guest.jsx';
import Shell from './components/Shell.jsx';
import ToastRegion from './components/ToastRegion.jsx';

function Root() {
  const { booted, me, guest } = useApp();
  return (
    <>
      {booted && (me ? <Shell /> : guest ? <Guest /> : <Login />)}
      <ToastRegion />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}
