import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import { api } from '../api.js';
import { FilterDate, FilterSelect, Loader, PageHead, SearchBox } from '../components/Shared.jsx';
import HistoryList from '../components/HistoryList.jsx';

export default function History() {
  const { t, users, toast } = useApp();
  const [items, setItems] = useState(null);
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('');
  const [result, setResult] = useState('');
  const [date, setDate] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await api('/api/history'));
    } catch (error) {
      toast(error.message, 'error');
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = search.toLowerCase();
    return items.filter((i) => [i.product_name, i.owner_name, i.filament_name, i.filament_color, i.result, i.note]
      .join(' ').toLowerCase().includes(q)
      && (!owner || i.owner_name === owner)
      && (!result || i.result === result)
      && (!date || String(i.finished_at).slice(0, 10) === date));
  }, [items, search, owner, result, date]);

  if (!items) return <Loader />;

  return (
    <>
      <PageHead subtitle={t('historySubtitle')} />
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
        <div className="filter-row">
          <FilterSelect value={result} onChange={setResult} list={['Completed', 'Failed', 'Canceled']} allLabel={t('allResults')} labelFor={(v) => t(v.toLowerCase())} />
          <FilterSelect value={owner} onChange={setOwner} list={users.map((u) => u.display_name)} allLabel={t('allOwners')} />
          <FilterDate value={date} onChange={setDate} />
        </div>
      </div>
      <HistoryList items={filtered} onDone={load} />
    </>
  );
}
