const { Pool } = require('pg');

const sslEnabled = ['true', 'require'].includes(String(process.env.DATABASE_SSL || '').toLowerCase());
const pool = new Pool({
  ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {}),
  ssl: sslEnabled ? { rejectUnauthorized: false } : false
});

pool.on('error', (error) => console.error('Unexpected PostgreSQL error:', error));

// Clients track BEGIN/COMMIT/ROLLBACK so side effects (push notifications) can wait
// for the transaction to commit and are dropped if it rolls back.
function trackTransactions(client) {
  if (client.__tracksTransactions) return client;
  const originalQuery = client.query.bind(client);
  client.query = (...args) => {
    const text = typeof args[0] === 'string' ? args[0].trim().toUpperCase() : '';
    if (text === 'BEGIN') client.__afterCommit = [];
    const result = originalQuery(...args);
    if (text !== 'COMMIT' && text !== 'ROLLBACK') return result;
    const tasks = client.__afterCommit || [];
    client.__afterCommit = null;
    if (text === 'ROLLBACK' || !result || typeof result.then !== 'function') return result;
    return result.then((value) => {
      for (const task of tasks) {
        try { task(); } catch (error) { console.error('After-commit task failed:', error); }
      }
      return value;
    });
  };
  client.__tracksTransactions = true;
  return client;
}

// Runs fn once the executor's transaction commits, or right away outside a transaction.
function afterCommit(executor, fn) {
  if (executor && Array.isArray(executor.__afterCommit)) executor.__afterCommit.push(fn);
  else setImmediate(fn);
}

module.exports = {
  query: (text, params) => pool.query(text, params),
  getClient: async () => trackTransactions(await pool.connect()),
  afterCommit,
  pool
};
