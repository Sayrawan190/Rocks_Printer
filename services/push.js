const webpush = require('web-push');

// Only real browser push services are accepted as subscription endpoints, so the
// server can never be used to send requests to arbitrary hosts.
const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  '.googleapis.com',
  '.mozilla.com',
  '.mozaws.net',
  '.notify.windows.com'
];

let vapidPublicKey = null;

async function initPush(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_success_at TIMESTAMPTZ
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id)');

  let keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
    : null;
  if (!keys) {
    // No keys configured: generate a pair once and keep it in the database so
    // existing device subscriptions survive restarts and redeploys.
    const generated = webpush.generateVAPIDKeys();
    await db.query(`INSERT INTO app_settings(key,value) VALUES('vapid_keys',$1::jsonb)
      ON CONFLICT(key) DO NOTHING`, [JSON.stringify(generated)]);
    const { rows } = await db.query("SELECT value FROM app_settings WHERE key='vapid_keys'");
    keys = rows[0].value;
  }
  const subject = process.env.VAPID_SUBJECT || 'mailto:rocks-admin@example.com';
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  vapidPublicKey = keys.publicKey;
}

function getPublicKey() {
  return vapidPublicKey;
}

function validateSubscription(subscription) {
  const endpoint = String(subscription?.endpoint || '');
  const p256dh = String(subscription?.keys?.p256dh || '');
  const auth = String(subscription?.keys?.auth || '');
  if (!endpoint || !p256dh || !auth) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (!ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null;
  if (endpoint.length > 1000 || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

async function sendToUser(db, userId, { title, body, url = '/?notifications=1', tag, lang = 'ar' }) {
  if (!vapidPublicKey || !userId) return 0;
  const [{ rows: subscriptions }, { rows: unread }] = await Promise.all([
    db.query('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id=$1', [userId]),
    db.query('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id=$1 AND NOT is_read', [userId])
  ]);
  if (!subscriptions.length) return 0;
  const payload = JSON.stringify({
    title, body, url, tag, lang,
    dir: lang === 'ar' ? 'rtl' : 'ltr',
    badge: unread[0]?.count ?? 0
  });
  let delivered = 0;
  await Promise.all(subscriptions.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 60 * 60 * 24, urgency: 'high' }
      );
      delivered += 1;
      await db.query('UPDATE push_subscriptions SET last_success_at=NOW() WHERE id=$1', [sub.id]);
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        // The device unsubscribed or the app was removed from the home screen.
        await db.query('DELETE FROM push_subscriptions WHERE id=$1', [sub.id]);
      } else {
        console.error(`Push to subscription ${sub.id} failed:`, error.statusCode || '', error.body || error.message);
      }
    }
  }));
  return delivered;
}

module.exports = { initPush, getPublicKey, validateSubscription, sendToUser };
