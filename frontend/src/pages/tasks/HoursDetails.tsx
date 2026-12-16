import { useMemo, useState } from 'react';
import { useHoursUi } from './hours-ui';
import { WeeklyReview, type WeeklyCell } from './WeeklyHours';

type Period = {start:string; end:string; hours:string; sourceRow:number; source:'brand'|'exception'|'shop'};
type Shop = {name:string|null; shopId:string; periods:Period[]; week?:WeeklyCell[]};
export type Group = {weekly:boolean; brand:string; country:string; brandId:string; shops:Shop[]};

const PAGE = 40;
const countDays = (start:string,end:string) => (Date.parse(end || start)-Date.parse(start))/86400000+1;

export function HoursDetails({preview}:{preview:{groups:Group[];merchant:boolean}}){
  const {t,lang,locale}=useHoursUi();
  const [filter,setFilter] = useState('');
  const [onDate,setOnDate] = useState('');
  const [onlyClosed,setOnlyClosed] = useState(false);
  const [exceptions,setExceptions] = useState(false);
  const [page,setPage] = useState(0);

  const periods = useMemo(()=>preview?.groups.flatMap(group=>
    group.shops.flatMap(shop=>shop.periods.map(p=>({
      ...p, brand:group.brand, country:group.country, brandId:group.brandId, name:shop.name, id:shop.shopId,
      days:countDays(p.start,p.end),
    })))) ?? [],[preview]);
  const visible = useMemo(()=>{
    const q=filter.trim().toLowerCase();
    return periods.filter(p=>(!onlyClosed || p.hours==='CLOSED') && (!exceptions || p.source==='exception') &&
      (!onDate || (p.start<=onDate && p.end>=onDate)) &&
      (!q || [p.brand,p.brandId,p.name,p.id].join(' ').toLowerCase().includes(q)));
  },[periods,filter,onDate,onlyClosed,exceptions]);

  const dateGroups=preview?.groups.filter(group=>!group.weekly)??[];
  const weeklyGroups=useMemo(()=>preview?.groups.filter(group=>group.weekly)??[],[preview]);

  return <details className="hours-reference hp-details">
    <summary>{t('View all stores and Excel rows')}</summary>
        {weeklyGroups.length>0 && <div className="hours-result">
          <h3>{t('Weekly hours')}</h3>
          <WeeklyReview groups={weeklyGroups} merchant={preview.merchant}/>
        </div>}
        {periods.length>0 && <div className="hours-result">
          <h3>{t('Special dates')}</h3>
        <div className="hours-metrics">
          {[[t('Brands'),dateGroups.length],[t('Stores'),dateGroups.reduce((n,g)=>n+g.shops.length,0)],
            [t('Periods'),periods.length],[t('Exceptions'),periods.filter(p=>p.source==='exception').length],
            [t('Closed periods'),periods.filter(p=>p.hours==='CLOSED').length]].map(([label,value])=>
            <span key={label}>{label}<strong>{value.toLocaleString(locale)}</strong></span>)}
        </div>
        <p>{t('Special dates replace weekly hours for the dates shown. Store rows take priority over brand rows.')}</p>
        <div className="hours-tools">
          <input className="form-input" type="search" placeholder={t('Search by name, Shop ID or Brand ID')} aria-label={t('Search special hours')} value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}/>
          <label>{t('On date')} <input type="date" className="form-input" lang={lang} value={onDate} onChange={e=>{setOnDate(e.target.value);setPage(0);}}/></label>
          <label><input type="checkbox" checked={onlyClosed} onChange={e=>{setOnlyClosed(e.target.checked);setPage(0);}}/> {t('Closures only')}</label>
          <label><input type="checkbox" checked={exceptions} onChange={e=>{setExceptions(e.target.checked);setPage(0);}}/> {t('Exceptions only')}</label>
        </div>
        <div className="hours-table"><table aria-label={t('Special changes')}>
          <thead><tr><th>{t('Row')}</th><th>{t('Source')}</th><th>{t('Brand Name')}</th><th>{t('Store / Shop ID')}</th><th>{t('Dates')}</th><th>{t('Days')}</th><th>{t('Hours')}</th></tr></thead>
          <tbody>{visible.slice(page*PAGE,(page+1)*PAGE).map(p=>
            <tr key={p.id+'-'+p.start}>
              <td>{p.sourceRow}</td><td className={p.source==='exception'?'hours-exception':''}>{{brand:t('Brand'),shop:t('Store'),exception:t('Exception')}[p.source]}</td>
              <td>{p.brand} ({p.country})<small>{p.brandId}</small></td><td>{p.name || '—'}<small>{p.id}</small></td>
              <td>{p.start}{p.start!==p.end && <small>{t('to')} {p.end}</small>}</td><td>{p.days}</td>
              <td className={p.hours==='CLOSED'?'closed':''}>{p.hours.split(',').map(shift=><div key={shift}>{shift==='CLOSED'?t('Closed'):shift==='00:00-24:00'?t('Open 24 hours'):shift}</div>)}</td>
            </tr>)}
            {!visible.length && <tr><td colSpan={7}>{t('No matching periods')}</td></tr>}</tbody>
        </table></div>
        {visible.length>PAGE && <div className="hours-pager">
          <button type="button" className="btn btn-ghost" disabled={!page} onClick={()=>setPage(page-1)}>{t('Previous')}</button>
          {t('Page {n} of {total}',{n:page+1,total:Math.ceil(visible.length/PAGE)})}
          <button type="button" className="btn btn-ghost" disabled={(page+1)*PAGE>=visible.length} onClick={()=>setPage(page+1)}>{t('Next')}</button>
        </div>}
        </div>}

  </details>;
}
