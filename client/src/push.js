import { api } from './api.js';

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// iPhone only allows web push once the site is installed to the Home Screen.
export function needsInstallForPush() {
  return isIOS() && !isStandalone();
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Service worker registration failed', error));
}

function base64ToBytes(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(subscription, keyBytes) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const a = new Uint8Array(current);
  return a.length === keyBytes.length && a.every((v, i) => v === keyBytes[i]);
}

// serviceWorker.ready never settles if registration failed, so give up after a few seconds.
async function registration() {
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker is not available')), 5000));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

export const PUSH_CHANGED = 'rocks-push-changed';
const announce = () => window.dispatchEvent(new Event(PUSH_CHANGED));

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await registration();
  return reg.pushManager.getSubscription();
}

async function subscribeWithServerKey() {
  const { publicKey } = await api('/api/push/public-key');
  const key = base64ToBytes(publicKey);
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) });
  return sub;
}

// Must be called straight from a tap: iOS only shows the permission prompt for a user gesture.
export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    const error = new Error('denied');
    error.code = 'denied';
    throw error;
  }
  const sub = await subscribeWithServerKey();
  announce();
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe();
  announce();
}

// After sign-in: re-link an already-allowed device to the signed-in account.
export async function syncPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  try {
    await subscribeWithServerKey();
  } catch (error) {
    console.warn('Push sync failed', error);
  }
}

export function setBadge(count) {
  try {
    if (count > 0) navigator.setAppBadge?.(count)?.catch?.(() => {});
    else navigator.clearAppBadge?.()?.catch?.(() => {});
  } catch {
    // Badging is optional.
  }
}
