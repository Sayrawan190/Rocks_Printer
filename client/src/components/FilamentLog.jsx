import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtDate, fmtNum } from '../i18n.js';
import { Avatar, Badge, Empty, Loader } from './Shared.jsx';

// Grams each person took from the spool, listing every owner (even at 0 g) plus anyone else who printed with it.
function usageByPerson(logs, owners) {
  const people = new Map();
  const keyOf = (id, name) => (id != null ? `id:${id}` : `name:${name || '—'}`);
  for (const o of owners) people.set(keyOf(o.id, o.name), { name: o.name, grams: 0, prints: 0 });
  for (const l of logs) {
    const key = keyOf(l.owner_id, l.owner_name);
    if (!people.has(key)) people.set(key, { name: l.owner_name || '—', grams: 0, prints: 0 });
    const person = people.get(key);
    person.grams += Number(l.grams) || 0;
    person.prints += 1;
  }
  return [...people.values()].sort((a, b) => b.grams - a.grams);
}

export default function FilamentLog({ filamentId, owners = [] }) {
  const { t, language, toast } = useApp();
  const [logs, setLogs] = useState(null);
  const people = useMemo(() => (logs ? usageByPerson(logs, owners) : []), [logs, owners]);
  const totalGrams = people.reduce((sum, p) => sum + p.grams, 0);

  useEffect(() => {
    api(`/api/filaments/${filamentId}/logs`).then(setLogs).catch((error) => toast(error.message, 'error'));
  }, [filamentId, toast]);

  if (!logs) return <Loader />;
  const showSplit = owners.length > 1;
  if (!logs.length && !showSplit) return <Empty icon="spool" title={t('noData')} />;

  return (
    <div className="log-list">
      {showSplit && (
        <section className="owner-split">
          <div className="owner-split-head">
            <b>{t('usageByOwner')}</b>
            <small>{t('totalConsumed')}: <span dir="ltr">{fmtNum(totalGrams, language, 1)}g</span></small>
          </div>
          {people.map((p) => {
            const share = totalGrams > 0 ? (p.grams / totalGrams) * 100 : 0;
            return (
              <div key={p.name} className="owner-split-row">
                <Avatar name={p.name} size="sm" />
                <div className="owner-split-main">
                  <div className="owner-split-line">
                    <span>{p.name}</span>
                    <strong dir="ltr">{fmtNum(p.grams, language, 1)}g</strong>
                  </div>
                  <div className="progress"><span style={{ width: `${share}%` }} /></div>
                  <small>{fmtNum(p.prints, language)} {t('printsWord')} · <span dir="ltr">{fmtNum(share, language, 0)}%</span></small>
                </div>
              </div>
            );
          })}
        </section>
      )}
      {!logs.length && <Empty icon="spool" title={t('noData')} />}
      {logs.map((l) => (
        <div key={l.id} className="log-row">
          <div className="log-main">
            <b>{l.product_name}</b>
            <small>{l.owner_name || '—'} · {fmtDate(l.created_at, language, true)}</small>
          </div>
          <div className="log-side">
            <strong>{fmtNum(l.grams, language, 1)}g</strong>
            <Badge value={l.result} />
          </div>
        </div>
      ))}
    </div>
  );
}
