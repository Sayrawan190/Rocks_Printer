import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setUnauthorizedHandler } from './api.js';
import { words, extraWords } from './i18n.js';
import { setBadge, syncPush } from './push.js';

const AppContext = createContext(null);

export function useApp() {
  return useContext(AppContext);
}

export function AppProvider({ children }) {
  const [booted, setBooted] = useState(false);
  const [me, setMe] = useState(null);
  const [users, setUsers] = useState([]);
  const [filaments, setFilaments] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [language, setLanguageState] = useState(localStorage.getItem('printHubLanguage') || 'en');
  const [theme, setTheme] = useState(localStorage.getItem('printHubTheme') || 'dark');
  const [page, setPageState] = useState(localStorage.getItem('printHubPage') || 'home');
  // Looking around without an account; remembered so a refresh doesn't go back to the login screen.
  const [guest, setGuestState] = useState(localStorage.getItem('printHubGuest') === '1');
  const [toasts, setToasts] = useState([]);
  const [modal, setModal] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const meRef = useRef(me);
  meRef.current = me;

  const t = useCallback((key) => words[language]?.[key] || extraWords[language]?.[key] || words.en[key] || extraWords.en[key] || key, [language]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111111' : '#F0E8DA');
    localStorage.setItem('printHubTheme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('printHubLanguage', language);
  }, [language]);

  const toast = useCallback((message, kind = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list, { id, message, kind }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 3800);
  }, []);

  const setLanguage = useCallback((lang, save = false) => {
    setLanguageState(lang);
    if (save && meRef.current) api('/api/me/language', { method: 'PUT', body: JSON.stringify({ language: lang }) }).catch(() => {});
  }, []);

  const navigate = useCallback((nextPage) => {
    setPageState((current) => {
      const target = nextPage === 'admin' && !meRef.current?.is_admin ? 'home' : nextPage;
      localStorage.setItem('printHubPage', target);
      return target;
    });
  }, []);

  const loadUsers = useCallback(async () => setUsers(await api('/api/users')), []);
  const loadFilaments = useCallback(async () => setFilaments(await api('/api/filaments')), []);
  const loadNotifications = useCallback(async () => {
    if (!meRef.current) return;
    setNotifications(await api('/api/notifications'));
  }, []);

  const openModal = useCallback((title, body, eyebrow = 'ROCKS') => setModal({ title, body, eyebrow }), []);
  const closeModal = useCallback(() => setModal(null), []);

  const showLogin = useCallback(() => setMe(null), []);
  const setGuest = useCallback((on) => {
    if (on) localStorage.setItem('printHubGuest', '1');
    else localStorage.removeItem('printHubGuest');
    setGuestState(on);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => showLogin());
    (async () => {
      try {
        const { user } = await api('/api/me');
        setMe(user);
      } catch {
        setMe(null);
      } finally {
        setBooted(true);
      }
    })();
  }, [showLogin]);

  useEffect(() => {
    if (!me) return;
    setLanguage(me.language || language);
    (async () => {
      await Promise.all([loadUsers(), loadFilaments(), loadNotifications()]);
      navigate(localStorage.getItem('printHubPage') || 'home');
    })();
    syncPush();
    const id = setInterval(loadNotifications, 30000);
    const onVisible = () => { if (document.visibilityState === 'visible') loadNotifications().catch(() => {}); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  // Keep the Home Screen icon badge equal to this user's unread count.
  useEffect(() => {
    if (!me) return;
    setBadge(notifications.filter((n) => !n.is_read && n.user_id === me.id).length);
  }, [notifications, me]);

  // Opening the app from a push notification lands on the notifications panel.
  useEffect(() => {
    if (!me) return undefined;
    const params = new URLSearchParams(window.location.search);
    if (params.has('notifications')) {
      setDrawer('notifications');
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (!('serviceWorker' in navigator)) return undefined;
    const onMessage = (event) => {
      if (event.data?.type === 'open-notifications') {
        setDrawer('notifications');
        loadNotifications().catch(() => {});
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [me, loadNotifications]);

  // ROCKS is the team: it can own prints and spools, but only the members sign in, pay or become Admin.
  const team = useMemo(() => users.find((u) => u.is_team) || null, [users]);
  const members = useMemo(() => users.filter((u) => !u.is_team), [users]);

  const value = useMemo(() => ({
    booted, me, setMe, showLogin, guest, setGuest,
    users, members, team, loadUsers,
    filaments, loadFilaments,
    notifications, loadNotifications,
    language, setLanguage,
    theme, setTheme,
    page, navigate,
    t, toast, toasts,
    modal, openModal, closeModal,
    drawer, setDrawer
  }), [booted, me, showLogin, guest, setGuest, users, members, team, loadUsers, filaments, loadFilaments, notifications, loadNotifications, language, setLanguage, theme, page, navigate, t, toast, toasts, modal, openModal, closeModal, drawer]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
