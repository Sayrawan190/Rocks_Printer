require('dotenv').config();

const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const session = require('express-session');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const pgSession = require('connect-pg-simple')(session);
const db = require('./db');
const push = require('./services/push');
const { DEFAULT_PRINTER_COST_SETTINGS, normalizeSettings, calculatePrintCost, repriceCostSnapshot } = require('./services/printCost');

const hasDatabaseConfig = process.env.DATABASE_URL || (
  process.env.PGHOST && process.env.PGDATABASE && process.env.PGUSER && process.env.PGPASSWORD
);

if (!hasDatabaseConfig) {
  console.error('Database configuration is missing. Set DATABASE_URL or the PGHOST/PGDATABASE/PGUSER/PGPASSWORD variables.');
  process.exit(1);
}

const sessionSecret = process.env.SESSION_SECRET;
if (process.env.NODE_ENV === 'production' && (!sessionSecret || sessionSecret.length < 32)) {
  console.error('SESSION_SECRET must contain at least 32 characters in production.');
  process.exit(1);
}

// TLS terminates at Cloudflare in the Dokploy tunnel setup, so the connection
// from Traefik to this container is HTTP. Allow explicitly enabling Secure
// cookies for deployments whose reverse proxy preserves the HTTPS scheme.
const sessionCookieSecure = process.env.SESSION_COOKIE_SECURE === 'true';

const app = express();
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, 'data', 'uploads'));
const UPLOAD_MAX_BYTES = Number(process.env.UPLOAD_MAX_BYTES) || 100 * 1024 * 1024;
const UPLOAD_QUOTA_BYTES = Number(process.env.UPLOAD_QUOTA_BYTES) || 10 * 1024 * 1024 * 1024;
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const PASSWORD_RESET_MIGRATION = '2026-09-02-reset-default-passwords';
const DEFAULT_PASSWORD = '1234';
const PRINT_COST_MIGRATION = '2026-09-10-print-costs';
const MODEL_UPLOAD_MIGRATION = '2026-09-25-model-uploads';
const BASIL_USERNAME_MIGRATION = '2026-12-03-rename-basel-to-basil';
const HISTORY_BACKFILL_MIGRATION = '2026-12-12-history-for-finished-queue-items';
const HISTORY_REPRICE_MIGRATION = '2026-12-12-reprice-history-to-current-filament';
const NOT_NOW_PRIORITY_MIGRATION = '2026-12-13-queue-priority-not-now';
// 'NotNow' keeps a request in the queue without making it the next print.
const QUEUE_PRIORITIES = ['Low','Normal','High','NotNow'];
const PAYMENTS_MIGRATION = '2026-12-13-payments-and-installments';
const TEAM_ACCOUNT_MIGRATION = '2026-12-26-rocks-team-account';
// ROCKS is the team, not a person: it owns prints and spools, but nobody signs in as it or pays as it.
const TEAM_USERNAME = 'Rocks';
// The "maintenance" records now hold any shared payment; the old types stay valid for existing rows.
const PAYMENT_TYPES = ['Filament','Maintenance','Repair','Purchased Part','Upgrade','Cleaning','Calibration','Consumable Purchase','Other'];
const INSTALLMENT_INTERVALS = ['Monthly','Weekly'];
const MAX_INSTALLMENTS = 36;
// Installment reminders go out once a day, from this hour on (Saudi time, UTC+3 all year).
const REMINDER_HOUR_RIYADH = 9;
const REMINDER_CHECK_MS = 60 * 60 * 1000;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function uploadError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function extensionOf(filename = '') {
  return path.extname(filename).toLowerCase();
}

function storedUploadPath(storageName) {
  const directory = path.resolve(UPLOAD_DIR);
  const resolved = path.resolve(directory, storageName || '');
  if (path.dirname(resolved) !== directory || path.basename(storageName || '') !== storageName) {
    throw new Error('Invalid model file path');
  }
  return resolved;
}

async function deleteStoredUpload(storageName) {
  if (!storageName) return;
  try {
    await fsp.unlink(storedUploadPath(storageName));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function discardRequestFile(file) {
  if (file?.filename) await deleteStoredUpload(file.filename);
}

async function uploadUsageBytes() {
  const entries = await fsp.readdir(UPLOAD_DIR, { withFileTypes: true });
  const sizes = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const stat = await fsp.stat(path.join(UPLOAD_DIR, entry.name));
    return stat.size;
  }));
  return sizes.reduce((total, size) => total + size, 0);
}

async function clearModelFileMetadata(queueId) {
  await db.query(`UPDATE queue_items
    SET model_file_name=NULL, model_file_storage_name=NULL, model_file_size=NULL, model_file_uploaded_at=NULL, updated_at=NOW()
    WHERE id=$1`, [queueId]);
}

async function makeSpaceForUpload(additionalBytes = 0) {
  let usedBytes = await uploadUsageBytes();
  if (usedBytes + additionalBytes <= UPLOAD_QUOTA_BYTES) return true;

  const { rows: candidates } = await db.query(`SELECT id, model_file_storage_name
    FROM queue_items
    WHERE model_file_storage_name IS NOT NULL AND status IN ('Done','Failed','Canceled')
    ORDER BY updated_at ASC, id ASC`);

  for (const candidate of candidates) {
    const filePath = storedUploadPath(candidate.model_file_storage_name);
    let deletedBytes = 0;
    try {
      deletedBytes = (await fsp.stat(filePath)).size;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await deleteStoredUpload(candidate.model_file_storage_name);
    await clearModelFileMetadata(candidate.id);
    usedBytes = Math.max(0, usedBytes - deletedBytes);
    if (usedBytes + additionalBytes <= UPLOAD_QUOTA_BYTES) return true;
  }
  return false;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, UPLOAD_DIR),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${extensionOf(file.originalname)}`)
  }),
  limits: { fileSize: UPLOAD_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!['.stl', '.3mf'].includes(extensionOf(file.originalname))) {
      return callback(uploadError('Only .stl and .3mf model files are allowed'));
    }
    callback(null, true);
  }
});

// Marks the ROCKS row as the team, and makes sure the Admin is a person who can sign in.
async function markTeamAccount(client) {
  await client.query('UPDATE users SET is_team=(LOWER(username)=LOWER($1))', [TEAM_USERNAME]);
  await client.query(`UPDATE admin_permissions
    SET user_id=(SELECT id FROM users WHERE NOT is_team ORDER BY (username='Abdullah') DESC, id LIMIT 1), updated_at=NOW()
    WHERE user_id IN (SELECT id FROM users WHERE is_team)`);
}

async function runMigrations() {
  await db.query(`CREATE TABLE IF NOT EXISTS app_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [PASSWORD_RESET_MIGRATION]);
    // Basil's account was created with the username 'Basel' while the app shows and
    // logs in as 'Basil'; align the username with the name everyone uses.
    const basilMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [BASIL_USERNAME_MIGRATION]);
    if (!basilMigration.rowCount) {
      await client.query(`UPDATE users SET username='Basil'
        WHERE username='Basel' AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(username)='basil')`);
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [BASIL_USERNAME_MIGRATION]);
    }
    const existing = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [PASSWORD_RESET_MIGRATION]);
    if (!existing.rowCount) {
      const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 12);
      await client.query(
        'UPDATE users SET password_hash=$1 WHERE username = ANY($2::text[])',
        [passwordHash, ['Abdullah', 'Basil', 'Saleh', 'Rocks']]
      );
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [PASSWORD_RESET_MIGRATION]);
    }
    const costMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [PRINT_COST_MIGRATION]);
    if (!costMigration.rowCount) {
      await client.query('ALTER TABLE print_history ADD COLUMN IF NOT EXISTS cost_snapshot JSONB');
      await client.query(`INSERT INTO app_settings(key,value) VALUES($1,$2::jsonb)
        ON CONFLICT(key) DO NOTHING`, ['printer_cost_settings', JSON.stringify(DEFAULT_PRINTER_COST_SETTINGS)]);
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [PRINT_COST_MIGRATION]);
    }
    const uploadMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [MODEL_UPLOAD_MIGRATION]);
    if (!uploadMigration.rowCount) {
      await client.query(`ALTER TABLE queue_items
        ADD COLUMN IF NOT EXISTS model_file_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS model_file_storage_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS model_file_size BIGINT,
        ADD COLUMN IF NOT EXISTS model_file_uploaded_at TIMESTAMPTZ`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_queue_upload_cleanup ON queue_items(updated_at ASC)
        WHERE model_file_storage_name IS NOT NULL AND status IN ('Done', 'Failed', 'Canceled')`);
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [MODEL_UPLOAD_MIGRATION]);
    }
    // The queue now lists only Pending/Printing work. Finished requests that never got a history row
    // (imported from Excel as already done/canceled) are copied into history once, so they stay visible.
    // Runs once only: a history row someone deletes later must not come back.
    const backfillMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [HISTORY_BACKFILL_MIGRATION]);
    if (!backfillMigration.rowCount) {
      await client.query(`INSERT INTO print_history
          (queue_id,product_name,owner_id,filament_id,filament_name,filament_color,grams,result,duration_minutes,finished_at,model_link,image_url,note)
        SELECT q.id, q.product_name, q.owner_id, q.filament_id, f.name, f.color,
               CASE WHEN q.status='Canceled' THEN 0 ELSE q.estimated_grams END,
               CASE q.status WHEN 'Done' THEN 'Completed' ELSE q.status END,
               CASE WHEN q.status='Canceled' THEN 0 ELSE q.estimated_duration_minutes END,
               q.updated_at, q.model_link, NULLIF(q.image_url,''), q.notes
        FROM queue_items q LEFT JOIN filaments f ON f.id=q.filament_id
        WHERE q.status IN ('Done','Failed','Canceled')
          AND NOT EXISTS (SELECT 1 FROM print_history h WHERE h.queue_id=q.id)`);
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [HISTORY_BACKFILL_MIGRATION]);
    }
    // Costs saved before filament changes were applied to history may hold an old price (often 0); align them once.
    const repriceMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [HISTORY_REPRICE_MIGRATION]);
    if (!repriceMigration.rowCount) {
      await repriceFilamentHistory(client);
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [HISTORY_REPRICE_MIGRATION]);
    }
    const notNowMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [NOT_NOW_PRIORITY_MIGRATION]);
    if (!notNowMigration.rowCount) {
      await client.query(`ALTER TABLE queue_items DROP CONSTRAINT IF EXISTS queue_items_priority_check,
        ADD CONSTRAINT queue_items_priority_check CHECK (priority IN ('Low','Normal','High','NotNow'))`);
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [NOT_NOW_PRIORITY_MIGRATION]);
    }
    const paymentsMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [PAYMENTS_MIGRATION]);
    if (!paymentsMigration.rowCount) {
      await client.query(`ALTER TABLE maintenance_records
        ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(12) NOT NULL DEFAULT 'OneTime',
        ADD COLUMN IF NOT EXISTS payer_id INTEGER REFERENCES users(id),
        ADD COLUMN IF NOT EXISTS installment_count INTEGER,
        ADD COLUMN IF NOT EXISTS installment_interval VARCHAR(10),
        ADD COLUMN IF NOT EXISTS first_due_date DATE,
        ADD COLUMN IF NOT EXISTS filament_id INTEGER REFERENCES filaments(id) ON DELETE SET NULL,
        ALTER COLUMN printer_name DROP NOT NULL`);
      await client.query(`ALTER TABLE maintenance_records
        DROP CONSTRAINT IF EXISTS maintenance_records_type_check,
        DROP CONSTRAINT IF EXISTS maintenance_records_payment_mode_check,
        ADD CONSTRAINT maintenance_records_type_check CHECK (type IN ('Filament','Maintenance','Repair','Purchased Part','Upgrade','Cleaning','Calibration','Consumable Purchase','Other')),
        ADD CONSTRAINT maintenance_records_payment_mode_check CHECK (payment_mode IN ('OneTime','Installments'))`);
      await client.query(`CREATE TABLE IF NOT EXISTS payment_installments (
        id BIGSERIAL PRIMARY KEY,
        maintenance_id INTEGER NOT NULL REFERENCES maintenance_records(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id),
        seq INTEGER NOT NULL CHECK (seq > 0),
        due_date DATE NOT NULL,
        amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
        reported_at TIMESTAMPTZ,
        paid_at TIMESTAMPTZ,
        confirmed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        last_reminded_on DATE,
        UNIQUE (maintenance_id, user_id, seq)
      )`);
      await client.query('CREATE INDEX IF NOT EXISTS idx_installments_unpaid_due ON payment_installments(due_date) WHERE paid_at IS NULL');
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [PAYMENTS_MIGRATION]);
    }
    const teamMigration = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [TEAM_ACCOUNT_MIGRATION]);
    if (!teamMigration.rowCount) {
      await client.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_team BOOLEAN NOT NULL DEFAULT FALSE');
      await markTeamAccount(client);
      // Sign out any device still using the ROCKS login. The session table only exists after the first start.
      const sessions = await client.query("SELECT to_regclass('session') IS NOT NULL AS found");
      if (sessions.rows[0].found) {
        await client.query("DELETE FROM session WHERE sess->>'userId' IN (SELECT id::text FROM users WHERE is_team)");
      }
      await client.query('INSERT INTO app_migrations (name) VALUES ($1)', [TEAM_ACCOUNT_MIGRATION]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

app.get('/healthz', asyncRoute(async (_req, res) => {
  await db.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '2mb' }));
app.use(session({
  store: new pgSession({ pool: db.pool, createTableIfMissing: true }),
  secret: sessionSecret || 'development-only-change-me',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: sessionCookieSecure,
    maxAge: 1000 * 60 * 60 * 24 * 14
  }
}));
app.use((req, res, next) => {
  if (req.path === '/' || req.path.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
  next();
});
app.use(express.static(PUBLIC_DIR));

function auth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Authentication required' });
  next();
}

// Guest access: the Admin decides whether visitors can look without an account, and what they see.
// Guests get no session, so every other route keeps answering 401 to them.
const GUEST_HISTORY_LIMITS = [5, 10, 20];
function normalizeGuestAccess(value) {
  return {
    enabled: value?.enabled === true,
    current: value?.current !== false,
    inventory: value?.inventory !== false,
    history: value?.history !== false,
    owners: value?.owners !== false,
    historyLimit: GUEST_HISTORY_LIMITS.includes(Number(value?.historyLimit)) ? Number(value.historyLimit) : GUEST_HISTORY_LIMITS[0]
  };
}

async function readGuestAccess() {
  const { rows } = await db.query("SELECT value FROM app_settings WHERE key='guest_access'");
  return normalizeGuestAccess(rows[0]?.value);
}

// Members open any picture; guests only the ones shown on their page.
const imageAccess = asyncRoute(async (req, res, next) => {
  if (req.session.userId) return next();
  const access = await readGuestAccess();
  if (access.enabled) {
    const { rowCount } = await db.query(`SELECT 1 WHERE
      ($2 AND EXISTS (SELECT 1 FROM current_print WHERE image_url=$1))
      OR ($3 AND EXISTS (SELECT 1 FROM (SELECT image_url FROM print_history ORDER BY finished_at DESC, id DESC LIMIT $4) h WHERE h.image_url=$1))`,
    [`/uploads/images/${req.params.name}`, access.current, access.history, access.historyLimit]);
    if (rowCount) {
      req.isGuest = true;
      return next();
    }
  }
  return res.status(401).json({ error: 'Authentication required' });
});

// Pictures attached to requests, favorites and receipts. Stored beside the model files, in their own folder,
// and referenced from the existing *_image_url columns as /uploads/images/<name>.
const IMAGE_DIR = path.join(UPLOAD_DIR, 'images');
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
fs.mkdirSync(IMAGE_DIR, { recursive: true });

// Detected from the file's first bytes, so the stored extension (and served type) never trusts the client.
function imageExtension(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a') return '.gif';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMAGE_MAX_BYTES, files: 1 }
});

app.post('/api/images', auth, imageUpload.single('image'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image received' });
  const extension = imageExtension(req.file.buffer);
  if (!extension) return res.status(400).json({ error: 'Only JPG, PNG, WebP and GIF images are allowed' });
  const name = `${crypto.randomUUID()}${extension}`;
  await fsp.writeFile(path.join(IMAGE_DIR, name), req.file.buffer);
  res.status(201).json({ url: `/uploads/images/${name}` });
}));

app.get('/uploads/images/:name', imageAccess, (req, res) => {
  if (!/^[0-9a-f-]{36}\.(jpg|png|gif|webp)$/.test(req.params.name)) return res.status(404).end();
  // A guest's copy must not stay in a shared cache after the Admin turns guest access off.
  const caching = req.isGuest
    ? { cacheControl: false, headers: { 'Cache-Control': 'private, max-age=600' } }
    : { maxAge: '30d', immutable: true };
  res.sendFile(path.join(IMAGE_DIR, req.params.name), caching, (error) => {
    if (error && !res.headersSent) res.status(error.statusCode === 404 ? 404 : 500).end();
  });
});

async function currentUser(userId) {
  const { rows } = await db.query(`
    SELECT u.id, u.username, u.display_name, u.language, u.last_login_at,
           (ap.user_id = u.id) AS is_admin
    FROM users u CROSS JOIN admin_permissions ap
    WHERE u.id = $1 AND ap.singleton = TRUE`, [userId]);
  return rows[0];
}

async function adminOnly(req, res, next) {
  const user = await currentUser(req.session.userId);
  if (!user?.is_admin) return res.status(403).json({ error: 'Admin permission required' });
  req.user = user;
  next();
}

function validNumber(value, min = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min ? number : null;
}

// A spool can only be used for prints of one of its owners, so ROCKS filament never goes into a personal print.
function ownsSpool(spool, ownerId) {
  return spool.owners.map(Number).includes(Number(ownerId));
}
const SPOOL_OWNER_ERROR = 'This filament is not shared with the selected owner';

async function getTeamId() {
  return (await db.query('SELECT id FROM users WHERE is_team LIMIT 1')).rows[0]?.id ?? null;
}

// Members manage their own waiting requests and the team's; the Admin manages all.
async function canManageRequest(user, item) {
  if (user.is_admin) return true;
  return item.status === 'Pending' && (item.owner_id === user.id || item.owner_id === await getTeamId());
}

function listOwners(value) {
  const list = Array.isArray(value) ? value.map(Number).filter(Number.isInteger) : [];
  return [...new Set(list)];
}

async function readPrinterCostSettings(executor = db) {
  const { rows } = await executor.query('SELECT value FROM app_settings WHERE key=$1', ['printer_cost_settings']);
  return normalizeSettings(rows[0]?.value || DEFAULT_PRINTER_COST_SETTINGS);
}

async function successRatesForHistory(executor, ownerIds) {
  const [owners, global] = await Promise.all([
    ownerIds.length ? executor.query(`SELECT owner_id, COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE result='Completed')::int AS successful
      FROM print_history WHERE owner_id = ANY($1::int[]) GROUP BY owner_id`, [ownerIds]) : Promise.resolve({ rows: [] }),
    executor.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE result='Completed')::int AS successful FROM print_history`)
  ]);
  const ownerRates = new Map(owners.rows.map((row) => [Number(row.owner_id), Number(row.total) ? Number(row.successful) / Number(row.total) : null]));
  const globalRow = global.rows[0];
  return {
    ownerRates,
    globalRate: Number(globalRow?.total) ? Number(globalRow.successful) / Number(globalRow.total) : null
  };
}

function recordCost(record, settings, rates) {
  if (record.cost_snapshot?.isComplete) return record.cost_snapshot;
  return calculatePrintCost({
    gramsUsed: record.grams,
    durationMinutes: record.duration_minutes,
    filament: { priceSar: record.current_filament_price_sar, totalGrams: record.current_filament_total_grams },
    ownerSuccessRate: rates.ownerRates.get(Number(record.owner_id)),
    globalSuccessRate: rates.globalRate,
    result: record.result,
    settings
  });
}

async function attachHistoryCosts(records, executor = db) {
  if (!records.length) return records;
  const [settings, rates] = await Promise.all([
    readPrinterCostSettings(executor),
    successRatesForHistory(executor, [...new Set(records.map((record) => Number(record.owner_id)))])
  ]);
  return records.map((record) => ({ ...record, cost: recordCost(record, settings, rates) }));
}

// Brings the saved costs of finished prints in line with their spool's current price and weight.
// Prints without a snapshot already use the live price, so only saved snapshots need updating.
async function repriceFilamentHistory(executor, filamentId = null) {
  const { rows } = await executor.query(`SELECT h.id, h.result, h.cost_snapshot, f.price_sar, f.total_grams
    FROM print_history h JOIN filaments f ON f.id = h.filament_id
    WHERE h.cost_snapshot IS NOT NULL AND ($1::int IS NULL OR h.filament_id = $1)`, [filamentId]);
  for (const row of rows) {
    const repriced = repriceCostSnapshot(row.cost_snapshot, { priceSar: row.price_sar, totalGrams: row.total_grams }, row.result);
    await executor.query('UPDATE print_history SET cost_snapshot=$1::jsonb WHERE id=$2',
      [repriced ? JSON.stringify(repriced) : null, row.id]);
  }
  return rows.length;
}

async function snapshotHistoryCost(executor, historyId) {
  const { rows } = await executor.query(`${historySelect} WHERE h.id=$1`, [historyId]);
  // An edit creates a fresh final cost using the current inputs; do not reuse
  // the previous immutable snapshot while producing the replacement.
  if (rows[0]) rows[0].cost_snapshot = null;
  const [record] = await attachHistoryCosts(rows, executor);
  if (record?.cost?.isComplete) {
    await executor.query('UPDATE print_history SET cost_snapshot=$1::jsonb WHERE id=$2', [JSON.stringify(record.cost), historyId]);
  } else {
    await executor.query('UPDATE print_history SET cost_snapshot=NULL WHERE id=$1', [historyId]);
  }
  return record?.cost;
}

// Everyone gets the ROCKS print notifications, so those say whose print it is.
const printOf = (p) => (p.team ? 'The ROCKS print' : 'Your print');
const teamAr = (p) => (p.team ? 'روكس ' : '');

const notificationText = {
  queue_added: {
    en: (p) => ({ title: 'Queue request added', message: `A new print request '${p.productName}' was added to the queue.` }),
    ar: (p) => ({ title: 'طلب جديد في الطابور', message: `تمت إضافة طلب طباعة جديد '${p.productName}' إلى الطابور.` })
  },
  print_started: {
    en: (p) => ({ title: 'Print started', message: `${printOf(p)} '${p.productName}' has been started by ${p.actor}. Filament: ${p.filament}. Estimated duration: ${p.duration} minutes.` }),
    ar: (p) => ({ title: 'بدأت الطباعة', message: `تم بدء طباعة ${teamAr(p)}'${p.productName}' بواسطة ${p.actor}. الفيلمنت: ${p.filament}. المدة المتوقعة: ${p.duration} دقيقة.` })
  },
  print_completed: {
    en: (p) => ({ title: 'Print Completed', message: `${printOf(p)} '${p.productName}' was marked Completed.` }),
    ar: (p) => ({ title: 'اكتملت الطباعة', message: `تم تحديد طباعة ${teamAr(p)}'${p.productName}' كمكتملة.` })
  },
  print_failed: {
    en: (p) => ({ title: 'Print Failed', message: `${printOf(p)} '${p.productName}' was marked Failed.` }),
    ar: (p) => ({ title: 'فشلت الطباعة', message: `تم تحديد طباعة ${teamAr(p)}'${p.productName}' كفاشلة.` })
  },
  print_canceled: {
    en: (p) => ({ title: 'Print Canceled', message: `${printOf(p)} '${p.productName}' was marked Canceled.` }),
    ar: (p) => ({ title: 'أُلغيت الطباعة', message: `تم تحديد طباعة ${teamAr(p)}'${p.productName}' كملغاة.` })
  },
  filament_empty: {
    en: (p) => ({ title: 'Filament empty', message: `${p.name} is empty.` }),
    ar: (p) => ({ title: 'الفيلمنت فارغ', message: `${p.name} أصبح فارغًا.` })
  },
  filament_low: {
    en: (p) => ({ title: 'Low filament', message: `${p.name} has ${p.remaining}g remaining.` }),
    ar: (p) => ({ title: 'الفيلمنت منخفض', message: `${p.name} تبقى منه ${p.remaining} جم.` })
  },
  maintenance: {
    en: (p) => ({ title: 'Payment added', message: `'${p.title}' was added to payments.` }),
    ar: (p) => ({ title: 'دفعة جديدة', message: `تمت إضافة '${p.title}' إلى المدفوعات.` })
  },
  installment_due: {
    en: (p) => ({
      title: 'Installment reminder',
      message: `${p.daysLeft > 0 ? `${p.daysLeft} days left` : p.daysLeft === 0 ? 'Due today' : `${-p.daysLeft} days late`}: transfer ${p.amount} SAR to ${p.payer}. Installment ${p.seq} of ${p.count} for '${p.title}'.`
    }),
    ar: (p) => ({
      title: 'تذكير بالقسط',
      message: `${p.daysLeft > 0 ? `باقي ${p.daysLeft} أيام` : p.daysLeft === 0 ? 'اليوم موعد القسط' : `القسط متأخر ${-p.daysLeft} يوم`}: حوّل لـ${p.payer} ${p.amount} ر.س. القسط ${p.seq} من ${p.count} لـ'${p.title}'.`
    })
  },
  installment_reported: {
    en: (p) => ({ title: 'Installment transferred', message: `${p.name} says they transferred ${p.amount} SAR to you (installment ${p.seq} of '${p.title}'). Confirm it in Payments.` }),
    ar: (p) => ({ title: 'تحويل قسط', message: `${p.name} حوّل لك ${p.amount} ر.س (القسط ${p.seq} من '${p.title}'). أكّد الاستلام من صفحة المدفوعات.` })
  },
  installment_confirmed: {
    en: (p) => ({ title: 'Installment received', message: `${p.payer} confirmed receiving ${p.amount} SAR (installment ${p.seq} of '${p.title}').` }),
    ar: (p) => ({ title: 'تم استلام القسط', message: `${p.payer} أكّد استلام ${p.amount} ر.س (القسط ${p.seq} من '${p.title}').` })
  },
  admin_changed: {
    en: (p) => ({ title: 'Admin changed', message: `${p.name} is now the Admin.` }),
    ar: (p) => ({ title: 'تغيير المدير', message: `${p.name} أصبح المدير الآن.` })
  },
  became_admin: {
    en: () => ({ title: 'You are Admin', message: 'Admin access has been transferred to you.' }),
    ar: () => ({ title: 'أنت المدير الآن', message: 'تم نقل صلاحية المدير إليك.' })
  },
  password_reset: {
    en: () => ({ title: 'Password reset', message: 'The Admin reset your password to the default. Please change it from your account settings.' }),
    ar: () => ({ title: 'إعادة تعيين كلمة المرور', message: 'أعاد المدير كلمة مرورك إلى الافتراضية. غيّرها من إعدادات حسابك.' })
  }
};

async function addNotification(client, { userId = null, type, params = {}, entityId = null, createdBy = null }) {
  let lang = 'ar';
  if (userId) {
    const { rows } = await client.query('SELECT language, is_team FROM users WHERE id=$1', [userId]);
    if (rows[0]?.is_team) {
      await notifyAll(client, { type, params: { ...params, team: true }, entityId, createdBy });
      return;
    }
    lang = rows[0]?.language === 'en' ? 'en' : 'ar';
  }
  const build = notificationText[type]?.[lang] || notificationText[type]?.ar;
  const { title, message } = build ? build(params) : { title: type, message: '' };
  await client.query(`INSERT INTO notifications
    (user_id, title, message, type, related_entity_id, created_by)
    VALUES ($1,$2,$3,$4,$5,$6)`, [userId, title, message, type, entityId, createdBy]);
  if (userId) {
    db.afterCommit(client, () => {
      push.sendToUser(db, userId, { title, body: message, lang, tag: type })
        .catch((error) => console.error('Push delivery failed:', error));
    });
  }
}

async function notifyAll(client, payload) {
  const { rows } = await client.query('SELECT id FROM users WHERE NOT is_team ORDER BY id');
  for (const row of rows) await addNotification(client, { ...payload, userId: row.id });
}

const queueSelect = `
  SELECT q.*, u.display_name AS owner_name, f.name AS filament_name,
         f.color AS filament_color, f.color_hex AS filament_color_hex, f.material, f.remaining_grams,
         f.owners AS filament_owners
  FROM queue_items q
  JOIN users u ON u.id = q.owner_id
  LEFT JOIN filaments f ON f.id = q.filament_id`;

const favoriteSelect = `
  SELECT fav.*, u.display_name AS owner_name, f.name AS filament_name,
         f.color AS filament_color
  FROM favorites fav JOIN users u ON u.id = fav.owner_id
  LEFT JOIN filaments f ON f.id = fav.preferred_filament_id`;

const historySelect = `
  SELECT h.*, u.display_name AS owner_name,
         sb.display_name AS started_by_name, fb.display_name AS finished_by_name,
         q.estimated_grams AS original_estimated_grams, q.estimated_duration_minutes AS original_duration_minutes,
         q.priority AS original_priority, q.notes AS original_notes,
         f.price_sar AS current_filament_price_sar, f.total_grams AS current_filament_total_grams,
         f.color_hex AS filament_color_hex, q.model_file_name
  FROM print_history h JOIN users u ON u.id = h.owner_id
  LEFT JOIN users sb ON sb.id = h.started_by
  LEFT JOIN users fb ON fb.id = h.finished_by
  LEFT JOIN queue_items q ON q.id = h.queue_id
  LEFT JOIN filaments f ON f.id = h.filament_id`;

app.post('/api/login', asyncRoute(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required' });
  const { rows } = await db.query('SELECT * FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(display_name)=LOWER($1)', [username]);
  const user = rows[0];
  const success = Boolean(user && !user.is_team && await bcrypt.compare(password, user.password_hash));
  await db.query(`INSERT INTO login_history (user_id, username_attempted, success, ip_address)
                  VALUES ($1,$2,$3,$4)`, [user?.id || null, username, success, req.ip]);
  if (!success) return res.status(401).json({ error: 'Incorrect username or password' });
  req.session.userId = user.id;
  if (req.body.rememberMe) req.session.cookie.maxAge = 1000 * 60 * 60 * 24 * 30;
  await db.query('UPDATE users SET last_login_at=NOW() WHERE id=$1', [user.id]);
  res.json({ user: await currentUser(user.id) });
}));

app.get('/api/guest', asyncRoute(async (_req, res) => {
  res.json({ enabled: (await readGuestAccess()).enabled });
}));

// Everything a guest can see. Columns are listed one by one so prices, links, files and notes never leak.
app.get('/api/guest/overview', asyncRoute(async (_req, res) => {
  const access = await readGuestAccess();
  if (!access.enabled) return res.status(403).json({ error: 'Guest access is turned off' });
  const owner = access.owners ? ', u.display_name AS owner_name, u.is_team AS owner_is_team' : '';
  const [current, filaments, history] = await Promise.all([
    access.current ? db.query(`SELECT cp.product_name, cp.status, cp.started_at, cp.ends_at, cp.paused_at, cp.duration_minutes,
        cp.estimated_grams, cp.filament_name, cp.image_url, f.color_hex AS filament_color_hex${owner}
      FROM current_print cp JOIN users u ON u.id=cp.owner_id LEFT JOIN filaments f ON f.id=cp.filament_id`) : null,
    access.inventory ? db.query(`SELECT f.id, f.name, f.material, f.color, f.color_hex, f.total_grams, f.remaining_grams
        ${access.owners ? `, COALESCE((SELECT jsonb_agg(jsonb_build_object('name',u.display_name,'is_team',u.is_team) ORDER BY u.id)
          FROM users u WHERE f.owners @> to_jsonb(u.id)),'[]') AS owner_details` : ''}
      FROM filaments f WHERE f.remaining_grams > 0 ORDER BY f.created_at DESC`) : null,
    access.history ? db.query(`SELECT h.id, h.product_name, h.result, h.grams, h.duration_minutes, h.finished_at,
        h.filament_name, h.filament_color, h.image_url, f.color_hex AS filament_color_hex${owner}
      FROM print_history h JOIN users u ON u.id=h.owner_id LEFT JOIN filaments f ON f.id=h.filament_id
      ORDER BY h.finished_at DESC, h.id DESC LIMIT $1`, [access.historyLimit]) : null
  ]);
  // A section the Admin turned off is absent, which is different from "nothing printing" (null).
  res.set('Cache-Control', 'no-store');
  res.json({
    ...(current && { current: current.rows[0] || null }),
    ...(filaments && { filaments: filaments.rows }),
    ...(history && { history: history.rows })
  });
}));

app.get('/api/admin/guest-access', auth, adminOnly, asyncRoute(async (_req, res) => {
  res.json(await readGuestAccess());
}));

app.put('/api/admin/guest-access', auth, adminOnly, asyncRoute(async (req, res) => {
  const access = normalizeGuestAccess(req.body);
  await db.query(`INSERT INTO app_settings(key,value) VALUES('guest_access',$1::jsonb)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`, [JSON.stringify(access)]);
  res.json(access);
}));

app.post('/api/logout', auth, (req, res, next) => {
  req.session.destroy((error) => error ? next(error) : res.json({ ok: true }));
});

app.get('/api/me', auth, asyncRoute(async (req, res) => {
  const user = await currentUser(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Session user no longer exists' });
  res.json({ user });
}));

app.get('/api/users', auth, asyncRoute(async (_req, res) => {
  const { rows } = await db.query(`SELECT u.id,u.username,u.display_name,u.language,u.last_login_at,u.is_team,
    (u.id=ap.user_id) AS is_admin FROM users u CROSS JOIN admin_permissions ap ORDER BY u.id`);
  res.json(rows);
}));

app.put('/api/me/language', auth, asyncRoute(async (req, res) => {
  const language = req.body.language;
  if (!['ar', 'en'].includes(language)) return res.status(400).json({ error: 'Unsupported language' });
  await db.query('UPDATE users SET language=$1 WHERE id=$2', [language, req.session.userId]);
  res.json({ ok: true });
}));

app.put('/api/me/password', auth, asyncRoute(async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body;
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'All password fields are required' });
  if (newPassword !== confirmPassword) return res.status(400).json({ error: 'New passwords do not match' });
  if (newPassword.length < 4) return res.status(400).json({ error: 'New password must be at least 4 characters' });
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.session.userId]);
  if (!await bcrypt.compare(currentPassword, rows[0].password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  const hash = await bcrypt.hash(newPassword, 12);
  await db.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, req.session.userId]);
  res.json({ ok: true });
}));

app.get('/api/dashboard', auth, asyncRoute(async (req, res) => {
  const [current, queue, filaments, history, favorites, maintenance] = await Promise.all([
    db.query(`SELECT cp.*, u.display_name AS owner_name, sb.display_name AS started_by_name, f.color_hex AS filament_color_hex
      FROM current_print cp JOIN users u ON u.id=cp.owner_id JOIN users sb ON sb.id=cp.started_by
      LEFT JOIN filaments f ON f.id=cp.filament_id`),
    db.query(`SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status='Pending')::int AS pending FROM queue_items`),
    db.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(remaining_grams),0)::float AS grams FROM filaments`),
    db.query(`SELECT COUNT(*) FILTER (WHERE finished_at >= date_trunc('month',NOW()))::int AS month,
      COUNT(*) FILTER (WHERE result='Failed')::int AS failed,
      COUNT(*) FILTER (WHERE result='Canceled')::int AS canceled FROM print_history`),
    db.query('SELECT COUNT(*)::int AS count FROM favorites WHERE owner_id=$1', [req.session.userId]),
    db.query('SELECT COALESCE(SUM(total_cost),0)::float AS total FROM maintenance_records')
  ]);
  const recent = await db.query(`${historySelect} ORDER BY h.finished_at DESC LIMIT 5`);
  const recentWithCosts = await attachHistoryCosts(recent.rows);
  const profile = await db.query(`SELECT
      (SELECT COUNT(*) FROM queue_items WHERE owner_id=$1)::int AS total_requests,
      (SELECT COUNT(*) FROM queue_items WHERE owner_id=$1 AND status IN ('Pending','Printing'))::int AS active_queue,
      (SELECT COUNT(*) FROM favorites WHERE owner_id=$1)::int AS favorites,
      COUNT(h.*)::int AS total_prints,
      COUNT(h.*) FILTER (WHERE h.result='Completed')::int AS successful,
      COUNT(h.*) FILTER (WHERE h.result='Failed')::int AS failed,
      COUNT(h.*) FILTER (WHERE h.result='Canceled')::int AS canceled,
      COALESCE(SUM(h.grams),0)::float AS grams
    FROM print_history h WHERE h.owner_id=$1`, [req.session.userId]);
  res.json({
    current: current.rows[0] || null,
    cards: { queue: queue.rows[0], filaments: filaments.rows[0], history: history.rows[0], favorites: favorites.rows[0].count, maintenance: maintenance.rows[0].total },
    recent: recentWithCosts,
    profile: profile.rows[0]
  });
}));

app.get('/api/queue', auth, asyncRoute(async (_req, res) => {
  const { rows } = await db.query(`${queueSelect} WHERE q.status IN ('Pending','Printing')
    ORDER BY CASE WHEN q.status='Printing' THEN 0 WHEN q.priority='NotNow' THEN 2 ELSE 1 END, q.position, q.added_at`);
  res.json(rows);
}));

app.post('/api/queue', auth, upload.single('modelFile'), asyncRoute(async (req, res) => {
  const uploadedFile = req.file;
  let saved = false;
  try {
    const requester = await currentUser(req.session.userId);
    let ownerId = req.session.userId;
    // The Admin adds prints for anyone; members add their own or the team's (ROCKS).
    if (req.body.ownerId && Number(req.body.ownerId) !== ownerId) {
      const target = (await db.query('SELECT id, is_team FROM users WHERE id=$1', [Number(req.body.ownerId)])).rows[0];
      if (!target) return res.status(400).json({ error: 'Invalid owner' });
      if (!requester.is_admin && !target.is_team) return res.status(403).json({ error: 'You can only add prints for yourself or ROCKS' });
      ownerId = target.id;
    }
    const grams = validNumber(req.body.estimatedGrams, 0.01);
    const duration = validNumber(req.body.estimatedDurationMinutes, 1);
    if (!req.body.productName?.trim() || !grams || !duration || !req.body.filamentId) {
      return res.status(400).json({ error: 'Complete all required fields' });
    }

    const modelLink = String(req.body.modelLink || '').trim();
    if (modelLink) {
      let parsedLink;
      try { parsedLink = new URL(modelLink); } catch { parsedLink = null; }
      if (!parsedLink || !['http:', 'https:'].includes(parsedLink.protocol)) {
        return res.status(400).json({ error: 'Model link must be a valid http or https URL' });
      }
    }
    if (!modelLink && !uploadedFile) {
      return res.status(400).json({ error: 'Add a model link or attach a .stl or .3mf file' });
    }

    const filament = await db.query('SELECT * FROM filaments WHERE id=$1', [req.body.filamentId]);
    const spool = filament.rows[0];
    if (!spool) return res.status(404).json({ error: 'Filament not found' });
    if (!ownsSpool(spool, ownerId)) return res.status(403).json({ error: SPOOL_OWNER_ERROR });
    if (Number(spool.remaining_grams) < grams) return res.status(400).json({ error: 'Estimated grams exceed remaining filament' });
    if (uploadedFile && !await makeSpaceForUpload()) {
      return res.status(507).json({ error: 'Model storage is full. Remove completed requests or try again later.' });
    }

    const result = await db.query(`INSERT INTO queue_items
      (owner_id,product_name,filament_id,model_link,model_file_name,model_file_storage_name,model_file_size,model_file_uploaded_at,image_url,estimated_grams,estimated_duration_minutes,priority,notes,position)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,(SELECT COALESCE(MAX(position),0)+1 FROM queue_items)) RETURNING *`,
      [ownerId, req.body.productName.trim(), req.body.filamentId, modelLink || null,
       uploadedFile?.originalname || null, uploadedFile?.filename || null, uploadedFile?.size || null, uploadedFile ? new Date() : null,
       req.body.imageUrl || null, grams, Math.round(duration), QUEUE_PRIORITIES.includes(req.body.priority) ? req.body.priority : 'Normal', req.body.notes || null]);
    saved = true;
    await db.query('INSERT INTO queue_logs(queue_id,action,actor_id) VALUES($1,$2,$3)', [result.rows[0].id, 'Added', req.session.userId]);
    const admin = await db.query('SELECT user_id FROM admin_permissions WHERE singleton=TRUE');
    await addNotification(db, { userId:admin.rows[0].user_id, type:'queue_added',
      params:{ productName:req.body.productName.trim() }, entityId:result.rows[0].id, createdBy:req.session.userId });
    res.status(201).json(result.rows[0]);
  } finally {
    if (!saved) await discardRequestFile(uploadedFile);
  }
}));

app.put('/api/queue/:id', auth, asyncRoute(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM queue_items WHERE id=$1', [req.params.id]);
  const item = rows[0];
  if (!item) return res.status(404).json({ error: 'Queue item not found' });
  const user = await currentUser(req.session.userId);
  if (!await canManageRequest(user, item)) return res.status(403).json({ error: 'You cannot edit this request' });
  const grams = validNumber(req.body.estimatedGrams ?? item.estimated_grams, 0.01);
  const duration = validNumber(req.body.estimatedDurationMinutes ?? item.estimated_duration_minutes, 1);
  const filamentId = Number(req.body.filamentId ?? item.filament_id);
  const filament = await db.query('SELECT * FROM filaments WHERE id=$1', [filamentId]);
  if (!filament.rows[0] || Number(filament.rows[0].remaining_grams) < grams) return res.status(400).json({ error: 'Invalid filament or insufficient grams' });
  if (!ownsSpool(filament.rows[0], item.owner_id)) return res.status(403).json({ error: SPOOL_OWNER_ERROR });
  let modelLink = req.body.modelLink === undefined ? item.model_link : String(req.body.modelLink || '').trim();
  if (modelLink) {
    let parsedLink;
    try { parsedLink = new URL(modelLink); } catch { parsedLink = null; }
    if (!parsedLink || !['http:', 'https:'].includes(parsedLink.protocol)) {
      return res.status(400).json({ error: 'Model link must be a valid http or https URL' });
    }
  }
  await db.query(`UPDATE queue_items SET product_name=$1,filament_id=$2,model_link=$3,image_url=$4,
    estimated_grams=$5,estimated_duration_minutes=$6,priority=$7,notes=$8,updated_at=NOW() WHERE id=$9`,
    [req.body.productName?.trim() || item.product_name, filamentId, modelLink || null,
     req.body.imageUrl ?? item.image_url, grams, Math.round(duration), QUEUE_PRIORITIES.includes(req.body.priority) ? req.body.priority : item.priority,
     req.body.notes ?? item.notes, item.id]);
  res.json({ ok: true });
}));

app.get('/api/queue/:id/model-file', auth, adminOnly, asyncRoute(async (req, res) => {
  const item = (await db.query(`SELECT id, model_file_name, model_file_storage_name
    FROM queue_items WHERE id=$1`, [req.params.id])).rows[0];
  if (!item) return res.status(404).json({ error: 'Queue item not found' });
  if (!item.model_file_storage_name || !item.model_file_name) {
    return res.status(404).json({ error: 'No model file is attached to this request' });
  }

  const filePath = storedUploadPath(item.model_file_storage_name);
  try {
    await fsp.access(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') await clearModelFileMetadata(item.id);
    return res.status(404).json({ error: 'The model file is no longer available' });
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(filePath, item.model_file_name);
}));

app.delete('/api/queue/:id', auth, asyncRoute(async (req, res) => {
  const item = (await db.query('SELECT * FROM queue_items WHERE id=$1', [req.params.id])).rows[0];
  if (!item) return res.status(404).json({ error: 'Queue item not found' });
  const user = await currentUser(req.session.userId);
  if (!await canManageRequest(user, item)) return res.status(403).json({ error: 'You cannot delete this request' });
  if (item.status === 'Printing') return res.status(400).json({ error: 'Finish or cancel the active print first' });
  await db.query('DELETE FROM queue_items WHERE id=$1', [item.id]);
  try {
    await deleteStoredUpload(item.model_file_storage_name);
  } catch (error) {
    console.error(`Could not delete model file for queue item ${item.id}:`, error);
  }
  res.json({ ok: true });
}));

app.post('/api/queue/:id/reorder', auth, adminOnly, asyncRoute(async (req, res) => {
  const direction = req.body.direction === 'up' ? -1 : 1;
  const item = (await db.query('SELECT * FROM queue_items WHERE id=$1 AND status=$2', [req.params.id, 'Pending'])).rows[0];
  if (!item) return res.status(404).json({ error: 'Pending queue item not found' });
  // "Not now" requests are listed after the rest, so an item only swaps with one in its own group.
  const neighbor = (await db.query(`SELECT * FROM queue_items WHERE status='Pending' AND (priority='NotNow')=$2 AND
    position ${direction < 0 ? '<' : '>'} $1 ORDER BY position ${direction < 0 ? 'DESC' : 'ASC'} LIMIT 1`,
    [item.position, item.priority === 'NotNow'])).rows[0];
  if (neighbor) {
    const client = await db.getClient();
    try { await client.query('BEGIN');
      await client.query('UPDATE queue_items SET position=$1 WHERE id=$2', [neighbor.position, item.id]);
      await client.query('UPDATE queue_items SET position=$1 WHERE id=$2', [item.position, neighbor.id]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  res.json({ ok: true });
}));

app.post('/api/queue/:id/start', auth, adminOnly, asyncRoute(async (req, res) => {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const active = await client.query('SELECT 1 FROM current_print FOR UPDATE');
    if (active.rowCount) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Another print is already active' }); }
    const queue = await client.query(`${queueSelect} WHERE q.id=$1 FOR UPDATE OF q`, [req.params.id]);
    const item = queue.rows[0];
    if (!item || item.status !== 'Pending') { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Only pending items can be started' }); }
    const grams = validNumber(req.body.estimatedGrams ?? item.estimated_grams, 0.01);
    const duration = validNumber(req.body.estimatedDurationMinutes ?? item.estimated_duration_minutes, 1);
    const filamentId = Number(req.body.filamentId ?? item.filament_id);
    const filament = (await client.query('SELECT * FROM filaments WHERE id=$1 FOR UPDATE', [filamentId])).rows[0];
    if (!filament || Number(filament.remaining_grams) < grams) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Insufficient filament for this print' }); }
    if (!ownsSpool(filament, item.owner_id)) { await client.query('ROLLBACK'); return res.status(403).json({ error: SPOOL_OWNER_ERROR }); }
    const startedAt = new Date();
    const endsAt = new Date(startedAt.getTime() + duration * 60000);
    const productName = req.body.productName?.trim() || item.product_name;
    await client.query(`INSERT INTO current_print(singleton,queue_id,owner_id,product_name,filament_id,filament_name,
      filament_color,estimated_grams,duration_minutes,model_link,image_url,notes,started_at,ends_at,started_by)
      VALUES(TRUE,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [item.id,item.owner_id,productName,filament.id,filament.name,filament.color,grams,Math.round(duration),
       req.body.modelLink ?? item.model_link,req.body.imageUrl ?? item.image_url,req.body.notes ?? item.notes,startedAt,endsAt,req.user.id]);
    await client.query(`UPDATE queue_items SET status='Printing',product_name=$1,filament_id=$2,estimated_grams=$3,
      estimated_duration_minutes=$4,model_link=$5,image_url=$6,notes=$7,updated_at=NOW() WHERE id=$8`,
      [productName,filament.id,grams,Math.round(duration),req.body.modelLink ?? item.model_link,
       req.body.imageUrl ?? item.image_url,req.body.notes ?? item.notes,item.id]);
    await client.query('INSERT INTO queue_logs(queue_id,action,actor_id,details) VALUES($1,$2,$3,$4)',
      [item.id,'Started',req.user.id,JSON.stringify({ startedAt, endsAt, duration })]);
    await addNotification(client, { userId:item.owner_id, type:'print_started',
      params:{ productName, actor:req.user.display_name, filament:filament.name, duration:Math.round(duration) },
      entityId:item.id, createdBy:req.user.id });
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.post('/api/current/pause', auth, adminOnly, asyncRoute(async (_req, res) => {
  const result = await db.query(`UPDATE current_print SET status='Paused',paused_at=NOW(),updated_at=NOW()
    WHERE singleton=TRUE AND status='Printing' RETURNING *`);
  if (!result.rowCount) return res.status(400).json({ error: 'No running print to pause' });
  res.json({ ok: true });
}));

app.post('/api/current/resume', auth, adminOnly, asyncRoute(async (_req, res) => {
  const result = await db.query(`UPDATE current_print SET status='Printing',
    ends_at=ends_at+(NOW()-paused_at),paused_at=NULL,updated_at=NOW()
    WHERE singleton=TRUE AND status='Paused' RETURNING *`);
  if (!result.rowCount) return res.status(400).json({ error: 'No paused print to resume' });
  res.json({ ok: true });
}));

app.post('/api/current/finish', auth, adminOnly, asyncRoute(async (req, res) => {
  const resultType = req.body.result;
  if (!['Completed','Failed','Canceled'].includes(resultType)) return res.status(400).json({ error: 'Invalid final result' });
  const grams = validNumber(req.body.grams ?? 0, 0);
  if (grams === null) return res.status(400).json({ error: 'Invalid grams value' });
  if (resultType !== 'Completed' && !String(req.body.note || '').trim()) return res.status(400).json({ error: 'A reason note is required' });
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const active = (await client.query('SELECT * FROM current_print WHERE singleton=TRUE FOR UPDATE')).rows[0];
    if (!active) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'No active print' }); }
    const spool = active.filament_id ? (await client.query('SELECT * FROM filaments WHERE id=$1 FOR UPDATE', [active.filament_id])).rows[0] : null;
    if (spool && Number(spool.remaining_grams) < grams) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Consumed grams exceed remaining filament' }); }
    const elapsedReal = Math.max(0, Math.round((Date.now() - new Date(active.started_at).getTime()) / 60000));
    const elapsed = Math.min(elapsedReal, active.duration_minutes);
    const history = await client.query(`INSERT INTO print_history(queue_id,product_name,owner_id,filament_id,filament_name,
      filament_color,grams,result,duration_minutes,started_at,model_link,image_url,note,started_by,finished_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [active.queue_id,active.product_name,active.owner_id,active.filament_id,active.filament_name,active.filament_color,
       grams,resultType,elapsed,active.started_at,active.model_link,active.image_url,req.body.note || null,active.started_by,req.user.id]);
    await snapshotHistoryCost(client, history.rows[0].id);
    if (spool && grams > 0) {
      await client.query('UPDATE filaments SET remaining_grams=remaining_grams-$1,usage_count=usage_count+1 WHERE id=$2', [grams,spool.id]);
      await client.query(`INSERT INTO filament_logs(filament_id,history_id,product_name,owner_id,grams,result,note)
        VALUES($1,$2,$3,$4,$5,$6,$7)`, [spool.id,history.rows[0].id,active.product_name,active.owner_id,grams,resultType,req.body.note || null]);
    }
    const queueStatus = resultType === 'Completed' ? 'Done' : resultType;
    await client.query('UPDATE queue_items SET status=$1,updated_at=NOW() WHERE id=$2', [queueStatus,active.queue_id]);
    await client.query('INSERT INTO queue_logs(queue_id,action,actor_id,details) VALUES($1,$2,$3,$4)',
      [active.queue_id,resultType,req.user.id,JSON.stringify({ grams, note:req.body.note || null })]);
    await addNotification(client, { userId:active.owner_id, type:`print_${resultType.toLowerCase()}`,
      params:{ productName:active.product_name },
      entityId:history.rows[0].id, createdBy:req.user.id });
    if (spool) {
      const remaining = Number(spool.remaining_grams) - grams;
      if (remaining <= 0) await notifyAll(client, { type:'filament_empty', params:{ name:spool.name }, entityId:spool.id, createdBy:req.user.id });
      else if (remaining < 100) await notifyAll(client, { type:'filament_low', params:{ name:spool.name, remaining:remaining.toFixed(1) }, entityId:spool.id, createdBy:req.user.id });
    }
    await client.query('DELETE FROM current_print WHERE singleton=TRUE');
    await client.query('COMMIT');
    res.json({ ok: true, historyId: history.rows[0].id });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.get('/api/favorites', auth, asyncRoute(async (_req, res) => {
  const { rows } = await db.query(`${favoriteSelect} ORDER BY fav.added_at DESC`);
  res.json(rows);
}));

app.post('/api/favorites', auth, asyncRoute(async (req, res) => {
  if (!req.body.productName?.trim()) return res.status(400).json({ error: 'Product name is required' });
  const tags = String(req.body.tags || '').split(',').map(v => v.trim()).filter(Boolean);
  const grams = req.body.estimatedGrams ? validNumber(req.body.estimatedGrams, 0.01) : null;
  const { rows } = await db.query(`INSERT INTO favorites(owner_id,product_name,model_link,image_url,notes,estimated_grams,preferred_filament_id,tags)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [req.session.userId,req.body.productName.trim(),req.body.modelLink || null,
    req.body.imageUrl || null,req.body.notes || null,grams,req.body.filamentId || null,tags]);
  res.status(201).json(rows[0]);
}));

app.delete('/api/favorites/:id', auth, asyncRoute(async (req, res) => {
  const favorite = (await db.query('SELECT * FROM favorites WHERE id=$1', [req.params.id])).rows[0];
  const user = await currentUser(req.session.userId);
  if (!favorite) return res.status(404).json({ error: 'Favorite not found' });
  if (!user.is_admin && favorite.owner_id !== user.id) return res.status(403).json({ error: 'Cannot delete this favorite' });
  await db.query('DELETE FROM favorites WHERE id=$1', [favorite.id]);
  res.json({ ok: true });
}));

app.put('/api/favorites/:id', auth, asyncRoute(async (req, res) => {
  const favorite = (await db.query('SELECT * FROM favorites WHERE id=$1', [req.params.id])).rows[0];
  const user = await currentUser(req.session.userId);
  if (!favorite) return res.status(404).json({ error: 'Favorite not found' });
  if (!user.is_admin && favorite.owner_id !== user.id) return res.status(403).json({ error: 'Cannot edit this favorite' });
  if (!req.body.productName?.trim()) return res.status(400).json({ error: 'Product name is required' });
  const tags = String(req.body.tags || '').split(',').map(v => v.trim()).filter(Boolean);
  const grams = req.body.estimatedGrams ? validNumber(req.body.estimatedGrams, 0.01) : null;
  const { rows } = await db.query(`UPDATE favorites SET product_name=$1,model_link=$2,image_url=$3,notes=$4,
    estimated_grams=$5,preferred_filament_id=$6,tags=$7 WHERE id=$8 RETURNING *`,
    [req.body.productName.trim(),req.body.modelLink || null,req.body.imageUrl || null,req.body.notes || null,
     grams,req.body.filamentId || null,tags,favorite.id]);
  res.json(rows[0]);
}));

app.post('/api/favorites/:id/to-queue', auth, asyncRoute(async (req, res) => {
  const favorite = (await db.query('SELECT * FROM favorites WHERE id=$1', [req.params.id])).rows[0];
  // ROCKS favorites are queued for ROCKS by any member, since nobody signs in as ROCKS.
  const ownerId = favorite?.owner_id;
  if (!favorite || (ownerId !== req.session.userId && ownerId !== await getTeamId())) return res.status(404).json({ error: 'Favorite not found' });
  const filamentId = req.body.filamentId || favorite.preferred_filament_id;
  const grams = validNumber(req.body.estimatedGrams || favorite.estimated_grams, 0.01);
  const duration = validNumber(req.body.estimatedDurationMinutes, 1);
  const spool = (await db.query('SELECT * FROM filaments WHERE id=$1', [filamentId])).rows[0];
  if (!spool || !grams || !duration || !ownsSpool(spool, ownerId) || Number(spool.remaining_grams) < grams) {
    return res.status(400).json({ error: 'Choose an available filament, grams, and duration' });
  }
  await db.query(`INSERT INTO queue_items(owner_id,product_name,filament_id,model_link,image_url,estimated_grams,estimated_duration_minutes,notes,position)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,(SELECT COALESCE(MAX(position),0)+1 FROM queue_items))`,
    [ownerId,favorite.product_name,filamentId,favorite.model_link,favorite.image_url,grams,Math.round(duration),favorite.notes]);
  res.status(201).json({ ok: true });
}));

app.get('/api/filaments', auth, asyncRoute(async (req, res) => {
  const { rows } = await db.query(`SELECT f.*, COALESCE(jsonb_agg(jsonb_build_object('id',u.id,'name',u.display_name))
    FILTER (WHERE u.id IS NOT NULL),'[]') AS owner_details
    FROM filaments f LEFT JOIN users u ON f.owners @> to_jsonb(u.id)
    GROUP BY f.id ORDER BY f.created_at DESC`);
  res.json(rows);
}));

app.post('/api/filaments', auth, adminOnly, asyncRoute(async (req, res) => {
  const total = validNumber(req.body.totalGrams, 0.01);
  const remaining = validNumber(req.body.remainingGrams, 0);
  const owners = listOwners(req.body.owners);
  const price = validNumber(req.body.priceSar, 0);
  if (!req.body.name?.trim() || !req.body.color?.trim() || !total || remaining === null || remaining > total || !owners.length) return res.status(400).json({ error: 'Invalid filament fields' });
  if (req.body.priceSar === '' || req.body.priceSar == null || price === null) return res.status(400).json({ error: 'Filament price is required' });
  const material = ['PLA','PLA+'].includes(req.body.material) ? req.body.material : 'PLA';
  const { rows } = await db.query(`INSERT INTO filaments(name,material,color,color_hex,total_grams,remaining_grams,owners,price_sar,purchase_date,notes)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [req.body.name.trim(),material,req.body.color.trim(),req.body.colorHex || '#64748b',
    total,remaining,JSON.stringify(owners),price,req.body.purchaseDate || null,req.body.notes || null]);
  res.status(201).json(rows[0]);
}));

app.put('/api/filaments/:id', auth, adminOnly, asyncRoute(async (req, res) => {
  const total = validNumber(req.body.totalGrams, 0.01), remaining = validNumber(req.body.remainingGrams, 0);
  const owners = listOwners(req.body.owners);
  const price = validNumber(req.body.priceSar, 0);
  if (!req.body.name?.trim() || !req.body.color?.trim() || !total || remaining === null || remaining > total || !owners.length) return res.status(400).json({ error: 'Invalid filament fields' });
  if (req.body.priceSar === '' || req.body.priceSar == null || price === null) return res.status(400).json({ error: 'Filament price is required' });
  const material = ['PLA','PLA+'].includes(req.body.material) ? req.body.material : 'PLA';
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE filaments SET name=$1,material=$2,color=$3,color_hex=$4,total_grams=$5,remaining_grams=$6,
      owners=$7,price_sar=$8,purchase_date=$9,notes=$10 WHERE id=$11`, [req.body.name.trim(),material,req.body.color,
      req.body.colorHex || '#64748b',total,remaining,JSON.stringify(owners),price,req.body.purchaseDate || null,req.body.notes || null,req.params.id]);
    // Past prints follow the spool's current price, so fixing a missing or wrong price corrects their cost too.
    await repriceFilamentHistory(client, Number(req.params.id));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  res.json({ ok: true });
}));

app.delete('/api/filaments/:id', auth, adminOnly, asyncRoute(async (req, res) => {
  const inUse = await db.query('SELECT 1 FROM current_print WHERE filament_id=$1', [req.params.id]);
  if (inUse.rowCount) return res.status(400).json({ error: 'Cannot delete filament used by current print' });
  await db.query('DELETE FROM filaments WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
}));

app.get('/api/filaments/:id/logs', auth, asyncRoute(async (req, res) => {
  const { rows } = await db.query(`SELECT fl.*,u.display_name AS owner_name FROM filament_logs fl
    LEFT JOIN users u ON u.id=fl.owner_id WHERE fl.filament_id=$1 ORDER BY fl.created_at DESC`, [req.params.id]);
  res.json(rows);
}));

app.get('/api/printer-cost-settings', auth, asyncRoute(async (_req, res) => {
  res.json(await readPrinterCostSettings());
}));

// Cost calculator: prices a print that hasn't happened yet, with the same formula and settings a finished
// print uses, as if it completes (so the requester's failure risk is included).
app.post('/api/cost-estimate', auth, asyncRoute(async (req, res) => {
  const filamentId = Number(req.body?.filamentId);
  if (!Number.isInteger(filamentId)) return res.status(400).json({ error: 'Filament is required' });
  const userId = Number(req.session.userId);
  const [filamentResult, settings, rates] = await Promise.all([
    db.query('SELECT price_sar, total_grams FROM filaments WHERE id=$1', [filamentId]),
    readPrinterCostSettings(),
    successRatesForHistory(db, [userId])
  ]);
  const filament = filamentResult.rows[0];
  if (!filament) return res.status(404).json({ error: 'Filament not found' });
  res.json(calculatePrintCost({
    gramsUsed: req.body.grams,
    durationMinutes: req.body.durationMinutes,
    // A spool with no price must show as "missing", not as free.
    filament: { priceSar: filament.price_sar ?? undefined, totalGrams: filament.total_grams },
    ownerSuccessRate: rates.ownerRates.get(userId),
    globalSuccessRate: rates.globalRate,
    result: 'Completed',
    settings
  }));
}));

app.put('/api/printer-cost-settings', auth, adminOnly, asyncRoute(async (req, res) => {
  const settings = normalizeSettings(req.body);
  await db.query(`INSERT INTO app_settings(key,value,updated_at) VALUES($1,$2::jsonb,NOW())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`, ['printer_cost_settings', JSON.stringify(settings)]);
  res.json(settings);
}));

app.get('/api/history', auth, asyncRoute(async (_req, res) => {
  const { rows } = await db.query(`${historySelect} ORDER BY h.finished_at DESC`);
  res.json(await attachHistoryCosts(rows));
}));

app.get('/api/history/:id/model-file', auth, asyncRoute(async (req, res) => {
  const record = (await db.query(`SELECT h.owner_id, q.id AS queue_id, q.model_file_name, q.model_file_storage_name
    FROM print_history h LEFT JOIN queue_items q ON q.id = h.queue_id WHERE h.id=$1`, [req.params.id])).rows[0];
  if (!record) return res.status(404).json({ error: 'History record not found' });
  const user = await currentUser(req.session.userId);
  if (!user.is_admin && record.owner_id !== user.id) return res.status(403).json({ error: 'You cannot download this file' });
  if (!record.model_file_storage_name || !record.model_file_name) {
    return res.status(404).json({ error: 'No model file is attached to this print' });
  }
  const filePath = storedUploadPath(record.model_file_storage_name);
  try {
    await fsp.access(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') await clearModelFileMetadata(record.queue_id);
    return res.status(404).json({ error: 'The model file is no longer available' });
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(filePath, record.model_file_name);
}));

async function verifyPassword(userId, password) {
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [userId]);
  return Boolean(rows[0] && await bcrypt.compare(String(password || ''), rows[0].password_hash));
}

app.put('/api/history/:id', auth, asyncRoute(async (req, res) => {
  const record = (await db.query('SELECT * FROM print_history WHERE id=$1', [req.params.id])).rows[0];
  if (!record) return res.status(404).json({ error: 'History record not found' });
  const user = await currentUser(req.session.userId);
  if (!user.is_admin && record.owner_id !== user.id) return res.status(403).json({ error: 'You cannot edit this record' });
  if (!await verifyPassword(user.id, req.body.password)) return res.status(401).json({ error: 'Incorrect password' });
  const grams = validNumber(req.body.grams ?? record.grams, 0);
  const duration = validNumber(req.body.durationMinutes ?? record.duration_minutes, 0);
  const result = ['Completed', 'Failed', 'Canceled'].includes(req.body.result) ? req.body.result : record.result;
  if (grams === null || duration === null) return res.status(400).json({ error: 'Invalid grams or duration' });
  const note = req.body.note ?? record.note;
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    if (record.filament_id) {
      const delta = Number(record.grams) - grams;
      if (delta !== 0) {
        const spool = (await client.query('SELECT * FROM filaments WHERE id=$1 FOR UPDATE', [record.filament_id])).rows[0];
        if (spool) {
          const newRemaining = Number(spool.remaining_grams) + delta;
          if (newRemaining < 0 || newRemaining > Number(spool.total_grams)) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'Grams change exceeds filament stock' });
          }
          await client.query('UPDATE filaments SET remaining_grams=$1 WHERE id=$2', [newRemaining, spool.id]);
        }
      }
    }
    await client.query(`UPDATE print_history SET product_name=$1,grams=$2,result=$3,duration_minutes=$4,note=$5 WHERE id=$6`,
      [req.body.productName?.trim() || record.product_name, grams, result, Math.round(duration), note, record.id]);
    await client.query('UPDATE filament_logs SET grams=$1,result=$2,note=$3 WHERE history_id=$4', [grams, result, note, record.id]);
    await snapshotHistoryCost(client, record.id);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.delete('/api/history/:id', auth, asyncRoute(async (req, res) => {
  const record = (await db.query('SELECT * FROM print_history WHERE id=$1', [req.params.id])).rows[0];
  if (!record) return res.status(404).json({ error: 'History record not found' });
  const user = await currentUser(req.session.userId);
  if (!user.is_admin && record.owner_id !== user.id) return res.status(403).json({ error: 'You cannot delete this record' });
  if (!await verifyPassword(user.id, req.body.password)) return res.status(401).json({ error: 'Incorrect password' });
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    if (record.filament_id && Number(record.grams) > 0) {
      const spool = (await client.query('SELECT * FROM filaments WHERE id=$1 FOR UPDATE', [record.filament_id])).rows[0];
      if (spool) {
        const restored = Math.min(Number(spool.total_grams), Number(spool.remaining_grams) + Number(record.grams));
        await client.query('UPDATE filaments SET remaining_grams=$1 WHERE id=$2', [restored, spool.id]);
      }
    }
    await client.query('DELETE FROM filament_logs WHERE history_id=$1', [record.id]);
    await client.query('DELETE FROM print_history WHERE id=$1', [record.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.post('/api/history/:id/requeue', auth, adminOnly, asyncRoute(async (req, res) => {
  const record = (await db.query(`SELECT h.*, q.estimated_grams AS original_estimated_grams,
    q.estimated_duration_minutes AS original_duration_minutes, q.priority AS original_priority, q.notes AS original_notes
    FROM print_history h LEFT JOIN queue_items q ON q.id = h.queue_id WHERE h.id=$1`, [req.params.id])).rows[0];
  if (!record) return res.status(404).json({ error: 'History record not found' });
  const filamentId = req.body.filamentId || record.filament_id;
  const grams = validNumber(req.body.estimatedGrams ?? record.original_estimated_grams ?? (record.grams > 0 ? record.grams : null), 0.01);
  const duration = validNumber(req.body.estimatedDurationMinutes ?? record.original_duration_minutes ?? record.duration_minutes, 1) || 60;
  const priority = QUEUE_PRIORITIES.includes(req.body.priority) ? req.body.priority : (record.original_priority || 'Normal');
  if (!filamentId || !grams) return res.status(400).json({ error: 'Choose an available filament and grams' });
  const spool = (await db.query('SELECT * FROM filaments WHERE id=$1', [filamentId])).rows[0];
  if (!spool) return res.status(404).json({ error: 'Filament not found' });
  if (!ownsSpool(spool, record.owner_id)) return res.status(403).json({ error: 'This filament is not shared with the owner' });
  if (Number(spool.remaining_grams) < grams) return res.status(400).json({ error: 'Estimated grams exceed remaining filament' });
  const result = await db.query(`INSERT INTO queue_items
    (owner_id,product_name,filament_id,model_link,image_url,estimated_grams,estimated_duration_minutes,priority,notes,position)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,(SELECT COALESCE(MAX(position),0)+1 FROM queue_items)) RETURNING *`,
    [record.owner_id, req.body.productName?.trim() || record.product_name, spool.id, record.model_link, record.image_url,
     grams, Math.round(duration), priority, req.body.notes ?? record.original_notes ?? record.note]);
  await db.query('INSERT INTO queue_logs(queue_id,action,actor_id) VALUES($1,$2,$3)', [result.rows[0].id, 'Added', req.user.id]);
  const admin = await db.query('SELECT user_id FROM admin_permissions WHERE singleton=TRUE');
  await addNotification(db, { userId:admin.rows[0].user_id, type:'queue_added',
    params:{ productName:result.rows[0].product_name }, entityId:result.rows[0].id, createdBy:req.user.id });
  res.status(201).json(result.rows[0]);
}));

app.get('/api/push/public-key', auth, (_req, res) => {
  const publicKey = push.getPublicKey();
  if (!publicKey) return res.status(503).json({ error: 'Push notifications are not available' });
  res.json({ publicKey });
});

app.post('/api/push/subscribe', auth, asyncRoute(async (req, res) => {
  const sub = push.validateSubscription(req.body?.subscription);
  if (!sub) return res.status(400).json({ error: 'Invalid push subscription' });
  const userAgent = String(req.get('user-agent') || '').slice(0, 300);
  // A device belongs to whoever is signed in on it now.
  await db.query(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
    VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id, p256dh=EXCLUDED.p256dh,
      auth=EXCLUDED.auth, user_agent=EXCLUDED.user_agent`,
  [req.session.userId, sub.endpoint, sub.p256dh, sub.auth, userAgent]);
  res.json({ ok: true });
}));

app.post('/api/push/unsubscribe', auth, asyncRoute(async (req, res) => {
  const endpoint = String(req.body?.endpoint || '');
  if (endpoint) await db.query('DELETE FROM push_subscriptions WHERE endpoint=$1 AND user_id=$2', [endpoint, req.session.userId]);
  res.json({ ok: true });
}));

app.get('/api/notifications', auth, asyncRoute(async (req, res) => {
  const user = await currentUser(req.session.userId);
  const query = user.is_admin
    ? `SELECT n.*,u.display_name AS recipient_name FROM notifications n LEFT JOIN users u ON u.id=n.user_id ORDER BY n.created_at DESC LIMIT 200`
    : `SELECT n.*,u.display_name AS recipient_name FROM notifications n LEFT JOIN users u ON u.id=n.user_id WHERE n.user_id=$1 ORDER BY n.created_at DESC LIMIT 200`;
  const { rows } = await db.query(query, user.is_admin ? [] : [user.id]);
  res.json(rows);
}));

app.put('/api/notifications/:id/read', auth, asyncRoute(async (req, res) => {
  const user = await currentUser(req.session.userId);
  await db.query(`UPDATE notifications SET is_read=TRUE WHERE id=$1 ${user.is_admin ? '' : 'AND user_id=$2'}`,
    user.is_admin ? [req.params.id] : [req.params.id,user.id]);
  res.json({ ok: true });
}));

app.put('/api/notifications/read-all', auth, asyncRoute(async (req, res) => {
  await db.query('UPDATE notifications SET is_read=TRUE WHERE user_id=$1', [req.session.userId]);
  res.json({ ok: true });
}));

const money = (value) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
const isDateText = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

app.get('/api/maintenance', auth, asyncRoute(async (_req, res) => {
  const { rows } = await db.query(`SELECT m.*, to_char(m.first_due_date,'YYYY-MM-DD') AS first_due_date,
    cb.display_name AS created_by_name, pr.display_name AS payer_name,
    f.name AS filament_name, f.color_hex AS filament_color_hex,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id',mp.user_id,'user_name',u.display_name,'amount',mp.amount) ORDER BY u.id)
      FROM maintenance_payments mp JOIN users u ON u.id=mp.user_id WHERE mp.maintenance_id=m.id),'[]') AS payments,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',pi.id,'user_id',pi.user_id,'user_name',u.display_name,'seq',pi.seq,
      'due_date',to_char(pi.due_date,'YYYY-MM-DD'),'amount',pi.amount,'reported_at',pi.reported_at,'paid_at',pi.paid_at)
      ORDER BY pi.due_date,u.id) FROM payment_installments pi JOIN users u ON u.id=pi.user_id WHERE pi.maintenance_id=m.id),'[]') AS installments
    FROM maintenance_records m JOIN users cb ON cb.id=m.created_by
    LEFT JOIN users pr ON pr.id=m.payer_id LEFT JOIN filaments f ON f.id=m.filament_id
    ORDER BY m.maintenance_date DESC,m.id DESC`);
  res.json(rows);
}));

// Splits each sharer's amount over the plan; the payer paid the store directly, so owes no transfers.
// Paid/reported state is kept for the same person and installment number when a plan is edited.
async function rebuildInstallments(client, recordId, plan, payments) {
  const old = (await client.query(`SELECT user_id,seq,reported_at,paid_at,confirmed_by,last_reminded_on::text AS last_reminded_on
    FROM payment_installments WHERE maintenance_id=$1`, [recordId])).rows;
  await client.query('DELETE FROM payment_installments WHERE maintenance_id=$1', [recordId]);
  if (!plan) return;
  const previous = new Map(old.map(row => [`${row.user_id}:${row.seq}`, row]));
  const unit = plan.interval === 'Weekly' ? 'weeks' : 'months';
  for (const payment of payments) {
    if (payment.userId === plan.payerId || payment.amount <= 0) continue;
    const cents = Math.round(payment.amount * 100);
    const base = Math.floor(cents / plan.count);
    for (let seq = 1; seq <= plan.count; seq++) {
      const amount = (seq === plan.count ? cents - base * (plan.count - 1) : base) / 100;
      const prev = previous.get(`${payment.userId}:${seq}`);
      await client.query(`INSERT INTO payment_installments
        (maintenance_id,user_id,seq,due_date,amount,reported_at,paid_at,confirmed_by,last_reminded_on)
        VALUES($1,$2,$3,($4::date + make_interval(${unit} => $5::int))::date,$6,$7,$8,$9,$10)`,
        [recordId, payment.userId, seq, plan.firstDue, seq - 1, amount,
         prev?.reported_at || null, prev?.paid_at || null, prev?.confirmed_by || null, prev?.last_reminded_on || null]);
    }
  }
}

async function saveMaintenance(req, res, id = null) {
  const user = await currentUser(req.session.userId);
  const body = req.body;
  const cost = validNumber(body.totalCost, 0);
  const payments = Array.isArray(body.payments) ? body.payments.map(p => ({ userId:Number(p.userId), amount:validNumber(p.amount,0) })) : [];
  if (!body.title?.trim() || !PAYMENT_TYPES.includes(body.type) || !isDateText(body.date) || cost === null || payments.some(p => !p.userId || p.amount === null)) {
    return res.status(400).json({ error: 'Invalid payment fields' });
  }
  const paid = payments.reduce((sum,p) => sum + p.amount, 0);
  if (Math.abs(paid - cost) > 0.009) return res.status(400).json({ error: 'Payments must equal total cost' });

  // ROCKS has no money of its own. Records that already have a ROCKS share stay editable.
  const teamId = await getTeamId();
  const usesTeam = teamId && (payments.some(p => p.userId === teamId && p.amount > 0)
    || (body.paymentMode === 'Installments' && Number(body.payerId) === teamId));
  if (usesTeam) {
    const already = id ? await db.query(`SELECT 1 FROM maintenance_records m WHERE m.id=$1 AND (m.payer_id=$2
      OR EXISTS (SELECT 1 FROM maintenance_payments mp WHERE mp.maintenance_id=m.id AND mp.user_id=$2))`, [id, teamId]) : { rowCount:0 };
    if (!already.rowCount) return res.status(400).json({ error: 'ROCKS cannot pay. Split the cost between the members' });
  }

  let plan = null;
  if (body.paymentMode === 'Installments') {
    plan = { count:Number(body.installmentCount), interval:body.installmentInterval, firstDue:body.firstDueDate, payerId:Number(body.payerId) };
    if (!Number.isInteger(plan.count) || plan.count < 2 || plan.count > MAX_INSTALLMENTS) return res.status(400).json({ error: `Installments must be between 2 and ${MAX_INSTALLMENTS}` });
    if (!INSTALLMENT_INTERVALS.includes(plan.interval) || !isDateText(plan.firstDue)) return res.status(400).json({ error: 'Choose how often installments are due and the first due date' });
    if (!(await db.query('SELECT 1 FROM users WHERE id=$1', [plan.payerId])).rowCount) return res.status(400).json({ error: 'Choose who paid the store' });
  }

  // A filament payment can point at a spool in the inventory, or add a new one.
  const filamentMode = body.type === 'Filament' ? body.filamentMode : '';
  let filamentId = null;
  let newSpool = null;
  if (filamentMode === 'existing') {
    filamentId = Number(body.filamentId);
    if (!filamentId || !(await db.query('SELECT 1 FROM filaments WHERE id=$1', [filamentId])).rowCount) return res.status(400).json({ error: 'Choose a filament spool' });
  } else if (filamentMode === 'new') {
    const total = validNumber(body.spoolGrams, 0.01);
    if (!body.spoolName?.trim() || !body.spoolColor?.trim() || !total) return res.status(400).json({ error: 'Enter the new spool name, color and weight' });
    const forTeam = body.spoolOwner === 'team' && teamId;
    const sharers = forTeam ? [teamId] : payments.filter(p => p.amount > 0).map(p => p.userId);
    newSpool = {
      name:body.spoolName.trim(), material:['PLA','PLA+'].includes(body.spoolMaterial) ? body.spoolMaterial : 'PLA',
      color:body.spoolColor.trim(), colorHex:body.spoolColorHex || '#64748b', total,
      owners:sharers.length ? sharers : [plan?.payerId || user.id]
    };
  }

  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    if (id) {
      const existing = (await client.query('SELECT created_by FROM maintenance_records WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!existing) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Payment not found' }); }
      if (!user.is_admin && existing.created_by !== user.id) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'You cannot edit this payment' }); }
    }
    if (newSpool) {
      const spool = await client.query(`INSERT INTO filaments(name,material,color,color_hex,total_grams,remaining_grams,owners,price_sar,purchase_date,notes)
        VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9) RETURNING id`, [newSpool.name,newSpool.material,newSpool.color,newSpool.colorHex,
        newSpool.total,JSON.stringify(newSpool.owners),cost,body.date,body.notes || null]);
      filamentId = spool.rows[0].id;
    }
    const values = [body.title.trim(),body.type,body.description || null,body.date,body.printerName?.trim() || null,cost,
      body.storeName || null,body.invoiceLink || null,body.receiptImageUrl || null,body.notes || null,
      plan ? 'Installments' : 'OneTime',plan?.payerId || null,plan?.count || null,plan?.interval || null,plan?.firstDue || null,filamentId];
    let recordId = id;
    if (id) {
      await client.query(`UPDATE maintenance_records SET title=$1,type=$2,description=$3,maintenance_date=$4,
        printer_name=$5,total_cost=$6,store_name=$7,invoice_link=$8,receipt_image_url=$9,notes=$10,
        payment_mode=$11,payer_id=$12,installment_count=$13,installment_interval=$14,first_due_date=$15,filament_id=$16,updated_at=NOW()
        WHERE id=$17`, [...values, id]);
      await client.query('DELETE FROM maintenance_payments WHERE maintenance_id=$1', [id]);
    } else {
      const result = await client.query(`INSERT INTO maintenance_records(title,type,description,maintenance_date,printer_name,total_cost,
        store_name,invoice_link,receipt_image_url,notes,payment_mode,payer_id,installment_count,installment_interval,first_due_date,filament_id,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`, [...values, user.id]);
      recordId = result.rows[0].id;
    }
    for (const p of payments) await client.query('INSERT INTO maintenance_payments(maintenance_id,user_id,amount) VALUES($1,$2,$3)', [recordId,p.userId,p.amount]);
    await rebuildInstallments(client, recordId, plan, payments);
    if (!id) await notifyAll(client, { type:'maintenance', params:{ title:body.title.trim() }, entityId:recordId, createdBy:user.id });
    await client.query('COMMIT');
    res.status(id ? 200 : 201).json({ ok: true, id:recordId, filamentId });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}

app.post('/api/maintenance', auth, asyncRoute((req,res) => saveMaintenance(req,res)));
app.put('/api/maintenance/:id', auth, asyncRoute((req,res) => saveMaintenance(req,res,Number(req.params.id))));
app.delete('/api/maintenance/:id', auth, asyncRoute(async (req,res) => {
  const user = await currentUser(req.session.userId);
  const record = (await db.query('SELECT created_by FROM maintenance_records WHERE id=$1', [req.params.id])).rows[0];
  if (!record) return res.status(404).json({ error: 'Payment not found' });
  if (!user.is_admin && record.created_by !== user.id) return res.status(403).json({ error: 'You cannot delete this payment' });
  await db.query('DELETE FROM maintenance_records WHERE id=$1', [req.params.id]); res.json({ ok:true });
}));

async function findInstallment(id) {
  return (await db.query(`SELECT pi.*, m.title, m.payer_id, u.display_name AS user_name, pr.display_name AS payer_name
    FROM payment_installments pi JOIN maintenance_records m ON m.id=pi.maintenance_id
    JOIN users u ON u.id=pi.user_id LEFT JOIN users pr ON pr.id=m.payer_id WHERE pi.id=$1`, [id])).rows[0];
}

// The person who owes says they transferred; reminders stop and the payer is asked to confirm.
app.post('/api/installments/:id/report', auth, asyncRoute(async (req,res) => {
  const item = await findInstallment(req.params.id);
  if (!item) return res.status(404).json({ error: 'Installment not found' });
  if (item.user_id !== req.session.userId) return res.status(403).json({ error: 'Only the person who owes this installment can report it' });
  if (item.paid_at) return res.status(400).json({ error: 'This installment is already confirmed' });
  const client = await db.getClient();
  try { await client.query('BEGIN');
    await client.query('UPDATE payment_installments SET reported_at=NOW() WHERE id=$1', [item.id]);
    if (item.payer_id) await addNotification(client, { userId:item.payer_id, type:'installment_reported',
      params:{ name:item.user_name, amount:money(item.amount), seq:item.seq, title:item.title }, entityId:item.maintenance_id, createdBy:req.session.userId });
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  res.json({ ok:true });
}));

// Only the payer who receives the money (or the Admin) confirms it arrived.
app.post('/api/installments/:id/confirm', auth, asyncRoute(async (req,res) => {
  const item = await findInstallment(req.params.id);
  const user = await currentUser(req.session.userId);
  if (!item) return res.status(404).json({ error: 'Installment not found' });
  if (!user.is_admin && item.payer_id !== user.id) return res.status(403).json({ error: 'Only the payer can confirm this installment' });
  const undo = req.body.undo === true;
  const client = await db.getClient();
  try { await client.query('BEGIN');
    if (undo) {
      await client.query('UPDATE payment_installments SET paid_at=NULL,confirmed_by=NULL,reported_at=NULL WHERE id=$1', [item.id]);
    } else if (!item.paid_at) {
      await client.query('UPDATE payment_installments SET paid_at=NOW(),confirmed_by=$1,reported_at=COALESCE(reported_at,NOW()) WHERE id=$2', [user.id, item.id]);
      await addNotification(client, { userId:item.user_id, type:'installment_confirmed',
        params:{ payer:item.payer_name || user.display_name, amount:money(item.amount), seq:item.seq, title:item.title }, entityId:item.maintenance_id, createdBy:user.id });
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  res.json({ ok:true });
}));

// Reminds whoever owes an unpaid installment: 3 days before, on the day, then every 2 days while late.
// last_reminded_on keeps it to one reminder a day even though the check runs every hour.
async function sendInstallmentReminders() {
  if (new Date(Date.now() + 3 * 3600 * 1000).getUTCHours() < REMINDER_HOUR_RIYADH) return;
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`WITH today AS (SELECT (NOW() AT TIME ZONE 'Asia/Riyadh')::date AS d)
      UPDATE payment_installments pi SET last_reminded_on=today.d
      FROM today, maintenance_records m, users payer
      WHERE m.id=pi.maintenance_id AND payer.id=m.payer_id AND m.payment_mode='Installments'
        AND pi.paid_at IS NULL AND pi.reported_at IS NULL AND pi.amount > 0
        AND pi.last_reminded_on IS DISTINCT FROM today.d
        AND (pi.due_date - today.d = 3 OR pi.due_date = today.d OR (pi.due_date < today.d AND (today.d - pi.due_date) % 2 = 0))
      RETURNING pi.user_id, pi.maintenance_id, pi.seq, pi.amount, (pi.due_date - today.d) AS days_left,
        m.title, m.installment_count, payer.display_name AS payer_name`);
    for (const r of rows) {
      await addNotification(client, { userId:r.user_id, type:'installment_due', entityId:r.maintenance_id,
        params:{ daysLeft:r.days_left, payer:r.payer_name, amount:money(r.amount), seq:r.seq, count:r.installment_count, title:r.title } });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Installment reminders failed:', error);
  } finally { client.release(); }
}

app.get('/api/statistics', auth, asyncRoute(async (_req, res) => {
  const users = await db.query(`SELECT u.id,u.display_name,
    COUNT(h.*)::int AS total_prints,COUNT(h.*) FILTER(WHERE h.result='Completed')::int AS successful,
    COUNT(h.*) FILTER(WHERE h.result='Failed')::int AS failed,COUNT(h.*) FILTER(WHERE h.result='Canceled')::int AS canceled,
    COALESCE(SUM(h.grams),0)::float AS grams,COALESCE(SUM(h.duration_minutes),0)::int AS print_minutes,
    ROUND(COALESCE(100.0*COUNT(h.*) FILTER(WHERE h.result='Completed')/NULLIF(COUNT(h.*),0),0),1)::float AS success_rate,
    (SELECT COUNT(*) FROM favorites WHERE owner_id=u.id)::int AS favorite_count,
    (SELECT COUNT(*) FROM queue_items WHERE owner_id=u.id AND status IN ('Pending','Printing'))::int AS queue_count
    FROM users u LEFT JOIN print_history h ON h.owner_id=u.id GROUP BY u.id ORDER BY u.id`);
  const global = await db.query(`SELECT COUNT(*)::int AS total,
    COUNT(*) FILTER(WHERE result='Completed')::int AS successful,COUNT(*) FILTER(WHERE result='Failed')::int AS failed,
    COUNT(*) FILTER(WHERE result='Canceled')::int AS canceled,COALESCE(SUM(grams),0)::float AS grams,
    COALESCE(SUM(duration_minutes),0)::int AS print_minutes FROM print_history`);
  const maintenance = await db.query(`SELECT COALESCE(SUM(total_cost),0)::float AS total_cost,
    COUNT(*) FILTER(WHERE type='Repair')::int AS repairs,COUNT(*) FILTER(WHERE type='Upgrade')::int AS upgrades,
    COUNT(*) FILTER(WHERE type='Purchased Part')::int AS parts,
    (SELECT type FROM maintenance_records GROUP BY type ORDER BY COUNT(*) DESC LIMIT 1) AS common_type
    FROM maintenance_records`);
  const payments = await db.query(`SELECT u.display_name,COALESCE(SUM(mp.amount),0)::float AS paid FROM users u
    LEFT JOIN maintenance_payments mp ON mp.user_id=u.id GROUP BY u.id
    HAVING NOT u.is_team OR SUM(mp.amount)>0 ORDER BY u.id`);
  const top = await db.query(`SELECT
    (SELECT filament_name FROM print_history WHERE filament_name IS NOT NULL GROUP BY filament_name ORDER BY COUNT(*) DESC LIMIT 1) AS filament,
    (SELECT filament_color FROM print_history WHERE filament_color IS NOT NULL GROUP BY filament_color ORDER BY COUNT(*) DESC LIMIT 1) AS color,
    (SELECT u.display_name FROM users u JOIN print_history h ON h.owner_id=u.id WHERE NOT u.is_team GROUP BY u.id ORDER BY COUNT(*) DESC LIMIT 1) AS active_user`);
  res.json({ users:users.rows, global:global.rows[0], maintenance:maintenance.rows[0], payments:payments.rows, top:top.rows[0] });
}));

app.post('/api/admin/transfer', auth, adminOnly, asyncRoute(async (req,res) => {
  const targetId = Number(req.body.userId);
  const target = (await db.query('SELECT * FROM users WHERE id=$1', [targetId])).rows[0];
  if (!target || target.is_team) return res.status(404).json({ error:'User not found' });
  const client = await db.getClient();
  try { await client.query('BEGIN');
    await client.query('UPDATE admin_permissions SET user_id=$1,updated_at=NOW() WHERE singleton=TRUE', [targetId]);
    await notifyAll(client, { type:'admin_changed', params:{ name:target.display_name }, createdBy:req.user.id });
    await addNotification(client, { userId:targetId, type:'became_admin', createdBy:req.user.id });
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  res.json({ ok:true });
}));

app.post('/api/admin/users/:id/reset-password', auth, adminOnly, asyncRoute(async (req,res) => {
  const targetId = Number(req.params.id);
  const target = (await db.query('SELECT id FROM users WHERE id=$1 AND NOT is_team', [targetId])).rows[0];
  if (!target) return res.status(404).json({ error:'User not found' });
  const hash = await bcrypt.hash(DEFAULT_PASSWORD, 12);
  const client = await db.getClient();
  try { await client.query('BEGIN');
    await client.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, targetId]);
    if (targetId !== req.user.id) await addNotification(client, { userId:targetId, type:'password_reset', createdBy:req.user.id });
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  res.json({ ok:true });
}));

app.get('/api/admin/export', auth, adminOnly, asyncRoute(async (_req,res) => {
  const tables = ['users','admin_permissions','app_settings','filaments','queue_items','queue_logs','current_print','favorites','print_history','filament_logs','notifications','maintenance_records','maintenance_payments','payment_installments'];
  const data = {};
  for (const table of tables) data[table] = (await db.query(`SELECT * FROM ${table}`)).rows;
  res.setHeader('Content-Disposition', `attachment; filename="print-hub-${new Date().toISOString().slice(0,10)}.json"`);
  res.json({ exportedAt:new Date().toISOString(), data });
}));

app.post('/api/admin/import', auth, adminOnly, asyncRoute(async (req,res) => {
  const payload = req.body?.data;
  if (!payload || typeof payload !== 'object') return res.status(400).json({ error:'Invalid export file' });
  const order = ['users','admin_permissions','app_settings','filaments','queue_items','queue_logs','current_print','favorites','print_history','filament_logs','notifications','maintenance_records','maintenance_payments','payment_installments'];
  if (!Array.isArray(payload.users) || !payload.users.length) return res.status(400).json({ error:'Import must contain users' });
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    await client.query(`TRUNCATE payment_installments,maintenance_payments,maintenance_records,notifications,filament_logs,print_history,
      favorites,current_print,queue_logs,queue_items,filaments,app_settings,admin_permissions,users RESTART IDENTITY CASCADE`);
    for (const table of order) {
      const rows = Array.isArray(payload[table]) ? payload[table] : [];
      for (const row of rows) {
        const columns = Object.keys(row).filter(key => /^[a-z_]+$/.test(key));
        if (!columns.length) continue;
        const placeholders = columns.map((_,index) => `$${index + 1}`).join(',');
        const quoted = columns.map(column => `"${column}"`).join(',');
        await client.query(`INSERT INTO ${table} (${quoted}) VALUES (${placeholders})`, columns.map(column => row[column]));
      }
    }
    // Backups made before ROCKS became the team don't have the flag.
    await markTeamAccount(client);
    for (const table of ['users','filaments','queue_items','favorites','print_history','filament_logs','notifications','maintenance_records','maintenance_payments','payment_installments','queue_logs']) {
      const serialColumn = table === 'print_history' || table === 'filament_logs' || table === 'notifications' || table === 'maintenance_payments' || table === 'queue_logs' ? 'id' : 'id';
      await client.query(`SELECT setval(pg_get_serial_sequence('${table}','${serialColumn}'), COALESCE((SELECT MAX(id) FROM ${table}),1), TRUE)`);
    }
    await client.query('COMMIT');
    res.json({ ok:true });
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.post('/api/admin/reset', auth, adminOnly, asyncRoute(async (req,res) => {
  if (req.body.confirm !== 'RESET') return res.status(400).json({ error:'Type RESET to confirm' });
  const client = await db.getClient();
  try { await client.query('BEGIN');
    await client.query('TRUNCATE current_print,queue_logs,filament_logs,print_history,queue_items,favorites,notifications,payment_installments,maintenance_payments,maintenance_records RESTART IDENTITY CASCADE');
    await client.query('UPDATE admin_permissions SET user_id=(SELECT id FROM users WHERE username=$1),updated_at=NOW() WHERE singleton=TRUE', ['Abdullah']);
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  res.json({ ok:true });
}));

app.use('/api', (_req,res) => res.status(404).json({ error:'API route not found' }));
app.get('/{*splat}', (_req,res) => res.sendFile(path.join(PUBLIC_DIR,'index.html')));

app.use((error, req, res, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    if (req.path === '/api/images') {
      return res.status(400).json({ error: `Image is too large. Maximum size is ${IMAGE_MAX_BYTES / 1024 / 1024} MB.` });
    }
    return res.status(400).json({ error: `Model file is too large. Maximum size is ${Math.floor(UPLOAD_MAX_BYTES / 1024 / 1024)} MB.` });
  }
  const message = process.env.NODE_ENV === 'production' && !error.expose ? 'Server error' : error.message;
  res.status(error.status || 500).json({ error:message });
});

async function start() {
  await runMigrations();
  try {
    await push.initPush(db);
  } catch (error) {
    console.error('Push notifications disabled:', error.message);
  }
  app.listen(PORT, () => console.log(`Print Hub running at http://localhost:${PORT}`));
  setTimeout(sendInstallmentReminders, 15 * 1000);
  setInterval(sendInstallmentReminders, REMINDER_CHECK_MS);
}

start().catch((error) => {
  console.error('Failed to start Print Hub:', error);
  process.exit(1);
});
