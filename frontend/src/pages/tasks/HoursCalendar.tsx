import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { WeeklyCell } from './WeeklyHours';
import { useHoursUi } from './hours-ui';
import './hours-calendar.css';

type Period = WeeklyCell & { start: string; end: string };
type Store = { shopId: string; name: string | null; week?: WeeklyCell[]; periods: Period[] };
type Group = { brand: string; brandId: string; country: string; shops: Store[] };
type Entry = Store & { id: string; label: string; search: string };
const PAGE_SIZE = 50;

const copy = {
  en: {
    title: 'Store calendar', help: 'Select a day to see its Excel row. Times are local to the store. Only changes in this file are shown.',
    start: 'Start date', jump: 'Go to date', special: 'Special date', periods: 'Go to special dates',
    previous: 'Previous month', next: 'Next month', before: 'Before the update',
    unchanged: 'No change', original: 'The file leaves this day unchanged. Current hours are not shown.',
    instead: 'Replaces weekly hours', results: 'Stores in the calendar', selected: 'View store',
  },
  es: {
    title: 'Calendario por tienda', help: 'Elige un día para ver la fila de Excel. Los horarios se muestran en hora local de la tienda. Solo se ven los cambios de este archivo.',
    start: 'Fecha de inicio', jump: 'Ir a fecha', special: 'Fecha especial', periods: 'Ir a fechas especiales',
    previous: 'Mes anterior', next: 'Mes siguiente', before: 'Antes de la actualización',
    unchanged: 'Sin cambio', original: 'El archivo deja este día sin cambios. El horario actual no se muestra.',
    instead: 'Sustituye el horario semanal', results: 'Tiendas en el calendario', selected: 'Ver tienda',
  },
  'zh-CN': {
    title: '门店日历', help: '选择日期即可查看对应的 Excel 行。日历按门店当地时间显示，仅包含本文件中的更改。',
    start: '开始日期', jump: '跳转至日期', special: '特殊日期', periods: '跳转至特殊日期',
    previous: '上个月', next: '下个月', before: '更新前',
    unchanged: '无更改', original: '文件不会更改当天的营业时间。此处不显示原营业时间。',
    instead: '替换每周营业时间', results: '日历中的门店', selected: '查看门店',
  },
};

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// The preview sends weekly hours and special dates in separate groups. Keep the
// server's resolved store exceptions and combine both kinds only for display.
function mergeStores(groups: Group[]) {
  const stores = new Map<string, Entry>();
  for (const group of groups) {
    for (const shop of group.shops) {
      const id = group.brandId + '/' + shop.shopId;
      const entry = stores.get(id);
      if (!entry) {
        const label = [shop.name, group.brand, group.country, shop.shopId].filter(Boolean).join(' · ');
        stores.set(id, { ...shop, id, label, search: normalize(label + ' ' + group.brandId) });
      } else if (shop.week) entry.week = shop.week;
      else entry.periods = shop.periods;
    }
  }
  return [...stores.values()];
}

export function HoursCalendar({ groups, effectiveFrom }: { groups: Group[]; effectiveFrom?: string }) {
  const { t, lang, locale } = useHoursUi();
  const labels = copy[lang];
  const titleId = useId();
  const stores = useMemo(() => mergeStores(groups), [groups]);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const matches = useMemo(() => {
    const terms = normalize(query).trim().split(/\s+/);
    return terms[0] ? stores.filter(store => terms.every(term => store.search.includes(term))) : stores;
  }, [query, stores]);
  if (!stores.length) return null;

  const current = Math.min(index, matches.length - 1);
  const page = Math.floor(current / PAGE_SIZE);
  const offset = page * PAGE_SIZE;
  const store = matches[current];
  // Match the date used by the validator when the file is sent immediately.
  const from = effectiveFrom || new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date());

  return <section className="hours-calendar" aria-labelledby={titleId}>
    <h3 id={titleId}>{labels.title}</h3>
    <p>{labels.help}</p>
    {stores.length > 1 && <div className="hc-picker">
      <input className="form-input" type="search" value={query}
        onChange={e => { setQuery(e.target.value); setIndex(0); }}
        placeholder={t('Search by store, brand or ID')} aria-label={t('Search by store, brand or ID')} />
      {store && <select className="form-input" aria-label={labels.selected} title={store.label}
        value={current} onChange={e => setIndex(Number(e.target.value))}>
        {matches.slice(offset, offset + PAGE_SIZE).map((entry, i) =>
          <option key={offset + i} value={offset + i}>{entry.label}</option>)}
      </select>}
      {matches.length > PAGE_SIZE && <div className="hc-pager">
        <button className="btn btn-ghost" type="button" onClick={() => setIndex(offset - PAGE_SIZE)}
          disabled={!page}>{t('Previous')}</button>
        <span>{t('Page {n} of {total}', { n: page + 1, total: Math.ceil(matches.length / PAGE_SIZE) })}</span>
        <button className="btn btn-ghost" type="button" onClick={() => setIndex(offset + PAGE_SIZE)}
          disabled={offset + PAGE_SIZE >= matches.length}>{t('Next')}</button>
      </div>}
    </div>}
    {store ? <>
      <div className="hc-store" role="status">
        <strong>{store.label}</strong>
        {stores.length > 1 && <span>{labels.results} · {matches.length.toLocaleString(locale)}</span>}
      </div>
      <Month key={store.id + '/' + from} store={store} from={from} />
    </> : <p role="status">{t('No matching stores')}</p>}
  </section>;
}

// Dates are calendar labels. UTC arithmetic keeps dates and weekdays aligned
// even in time zones with midnight offsets or daylight saving time changes.
const dateOf = (iso: string) => new Date(iso + 'T00:00:00Z');
const leadingDays = (date: Date) => (date.getUTCDay() + 6) % 7;
const isoOf = (date: Date) => date.toISOString().slice(0, 10);
const lastDate = '9999-12-31';

function Month({ store, from }: { store: Entry; from: string }) {
  const { t, lang, locale } = useHoursUi();
  const labels = copy[lang];
  const grid = useRef<HTMLDivElement>(null);
  const dates = useMemo(() => store.periods
    .filter(p => p.end >= from)
    .map(p => p.start < from ? { ...p, start: from } : p), [store.periods, from]);
  const [chosen, setChosen] = useState(() => dates[0]?.start ?? from);
  const month = chosen.slice(0, 7);
  const first = dateOf(month + '-01');
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  const full = format({ dateStyle: 'full' });
  const short = format({ dateStyle: 'medium' });
  const weekday = format({ weekday: 'short' });

  function move(amount: number) {
    const next = dateOf(month + '-01');
    next.setUTCMonth(next.getUTCMonth() + amount);
    const start = isoOf(next);
    setChosen(start < from ? from : start);
  }

  function navigate(e: KeyboardEvent<HTMLButtonElement>) {
    const jump = { ArrowDown: 7, ArrowUp: -7, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!jump) return;
    e.preventDefault();
    const next = dateOf(chosen);
    next.setUTCDate(next.getUTCDate() + jump);
    if (next < dateOf(from) || next > dateOf(lastDate)) return;
    setChosen(isoOf(next));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus());
  }

  function shifts(cell: WeeklyCell) {
    if (cell.hours.toUpperCase() === 'CLOSED') return [t('Closed')];
    if (cell.hours === '00:00-24:00' || cell.hours === 'Open 24 hours') return [t('Open 24 hours')];
    return cell.hours.split(',');
  }

  function lookup(iso: string) {
    const week = store.week?.[leadingDays(dateOf(iso))];
    const special = dates.find(p => p.start <= iso && iso <= p.end);
    const cell = iso < from ? undefined : special ?? week;
    const kind = special ? labels.special : t('Weekly hours');
    const source = cell && { brand: t('Brand'), shop: t('Store'), exception: t('Store exception') }[cell.source];
    const times = cell ? shifts(cell) : [iso < from ? labels.before : labels.unchanged];
    const info = cell ? [kind, source, t('Row') + ' ' + cell.sourceRow].join(' · ') : '';
    return { week, special, cell, times, info };
  }

  const selected = lookup(chosen);
  return <>
    <div className="hc-toolbar">
      <div className="hc-month">
        <button type="button" aria-label={labels.previous} className="btn btn-ghost" onClick={() => move(-1)}
          disabled={month <= from.slice(0, 7)}>‹</button>
        <strong aria-live="polite">{format({ month: 'long', year: 'numeric' }).format(first)}</strong>
        <button type="button" aria-label={labels.next} className="btn btn-ghost" onClick={() => move(1)}
          disabled={month === lastDate.slice(0, 7)}>›</button>
      </div>
      <div className="hc-jump">
        <input type="date" lang={lang} className="form-input" aria-label={labels.jump} title={labels.jump}
          value={chosen} min={from} max={lastDate} onChange={e => {
            if (e.target.value && e.target.validity.valid) setChosen(e.target.value);
          }} />
        <button type="button" className="btn btn-ghost" onClick={() => setChosen(from)}>{labels.start}</button>
        {!!dates.length && <select className="form-input" aria-label={labels.periods} value="" onChange={e => {
          if (e.target.value) setChosen(e.target.value);
        }}>
          <option value="" disabled>{labels.periods}</option>
          {dates.map(p => <option key={p.start} value={p.start}>
            {short.format(dateOf(p.start))}{p.start !== p.end && ' – ' + short.format(dateOf(p.end))}
          </option>)}
        </select>}
      </div>
    </div>
    <div className="hc-grid" ref={grid} role="group" aria-label={labels.title}>
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="hc-weekday" aria-hidden="true">
        {weekday.format(Date.UTC(2024, 0, 1 + i))}
      </div>)}
      {Array.from({ length: days }, (_, i) => {
        const iso = month + '-' + String(i + 1).padStart(2, '0');
        const { cell, special, times, info } = lookup(iso);
        const exception = cell?.source === 'exception';
        const closed = cell?.hours.toUpperCase() === 'CLOSED';
        const label = [full.format(dateOf(iso)), ...times, info].filter(Boolean).join(' · ');
        return <button type="button" key={iso} aria-pressed={iso === chosen} tabIndex={iso === chosen ? 0 : -1}
          aria-label={label} title={label} disabled={iso < from} onKeyDown={navigate} onClick={() => setChosen(iso)}
          style={i === 0 ? { gridColumnStart: leadingDays(first) + 1 } : undefined}
          className="hc-day" data-kind={!cell ? 'none' : special ? 'special' : 'weekly'}>
          <span className="hc-number">{i + 1}{exception && <b aria-hidden="true">★</b>}</span>
          <span className="hc-times" data-closed={closed}>{cell ? times.map(time => <span key={time}>{time}</span>) : '—'}</span>
          {closed && <b className="hc-closed" aria-hidden="true">×</b>}
        </button>;
      })}
    </div>
    <div className="hc-key">
      {store.week && <span data-kind="weekly">{t('Weekly hours')}</span>}
      {!!dates.length && <span data-kind="special">{t('Special dates')}</span>}
      <span><b>★</b> {t('Store exception')}</span>
      <span><b className="hc-cross">×</b> {t('Closed')}</span>
      {!store.week && <span>— {labels.unchanged}</span>}
    </div>
    <div className="hc-detail" role="status">
      <strong>{full.format(dateOf(chosen))}</strong>
      {selected.cell ? <>
        <b className={selected.cell.hours.toUpperCase() === 'CLOSED' ? 'closed' : ''}>{selected.times.join(' / ')}</b>
        <span>{selected.info}</span>
        {selected.special && selected.week && <small>{labels.instead} · {shifts(selected.week).join(' / ')}</small>}
      </> : <span>{labels.original}</span>}
    </div>
  </>;
}
