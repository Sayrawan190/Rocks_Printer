import { useEffect, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { fmtDate, fmtNum } from '../i18n.js';
import { Badge, Empty, Loader } from './Shared.jsx';

export default function FilamentLog({ filamentId }) {
  const { t, language, toast } = useApp();
  const [logs, setLogs] = useState(null);

  useEffect(() => {
    api(`/api/filaments/${filamentId}/logs`).then(setLogs).catch((error) => toast(error.message, 'error'));
  }, [filamentId, toast]);

  if (!logs) return <Loader />;
  if (!logs.length) return <Empty icon="spool" title={t('noData')} />;

  return (
    <div className="log-list">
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
