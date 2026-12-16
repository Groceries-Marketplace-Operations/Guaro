import { useMemo, useState } from 'react';
import guide from './special-hours-examples.json';

export type WeeklyCell = {hours:string; source:'brand'|'shop'|'exception';sourceRow:number};
type Brand = {brand:string;brandId:string;country:string;shops:{shopId:string;name:string|null;week?:WeeklyCell[]}[]};
const PAGE=40;

function timeLabel(value:string) {
  if (value.toLowerCase()==='closed') return <span className="closed">Closed</span>;
  if (value==='00:00-24:00' || value==='Open 24 hours') return <span className="weekly-all-day">Open 24 hours</span>;
  return value.split(',').map(shift=><div key={shift}>{shift}</div>);
}

export function WeeklyReview({groups,merchant}:{groups:Brand[];merchant:boolean}) {
  const [filter,setFilter]=useState('');
  const [weekday,setWeekday]=useState(-1);
  const [closed,setClosed]=useState(false);
  const [exceptions,setExceptions]=useState(false);
  const [page,setPage]=useState(0);
  const stores=useMemo(()=>groups.flatMap(group=>group.shops.map(shop=>({
    ...shop,week:shop.week??[],brand:group.brand,brandId:group.brandId,country:group.country,
  }))),[groups]);
  const days=guide.days.map((label,i)=>({label,i})).filter(d=>weekday<0 || d.i===weekday);
  const visible=useMemo(()=>{
    const q=filter.trim().toLowerCase();
    return stores.filter(shop=>(!q || [shop.brand,shop.brandId,shop.name,shop.shopId].join(' ').toLowerCase().includes(q)) &&
      shop.week.some((d,i)=>(weekday<0 || weekday===i) && (!closed || d.hours==='CLOSED') && (!exceptions || d.source==='exception')));
  },[stores,filter,closed,weekday,exceptions]);
  const totals=useMemo(()=>{
    let closedDays=0, split=0, special=0;
    for (const shop of stores) for (const day of shop.week) {
      if(day.hours==='CLOSED') closedDays++;
      if(day.hours.includes(',')) split++;
      if(day.source==='exception') special++;
    }
    return {closedDays,split,special};
  },[stores]);
  return <>
    <div className="hours-metrics">
      {[['Brands',groups.length],['Stores',stores.length],['Days with breaks',totals.split],['Closed days',totals.closedDays],['Store exceptions',totals.special]].map(([label,count])=>
        <span key={label}>{label}<strong>{count.toLocaleString('en-US')}</strong></span>)}
    </div>
    <p>Review each store before confirming. {totals.special>0 && 'Highlighted days replace brand hours. '}
    </p>
    <div className="hours-tools">
      <input type="search" className="form-input" aria-label="Search changes" placeholder="Search by store, brand or ID" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}/>
      <select className="form-input" aria-label="Weekday" value={weekday} onChange={e=>{setWeekday(Number(e.target.value));setPage(0);}}>
        <option value={-1}>Full week</option>{guide.days.map((label,i)=><option value={i} key={label}>{label}</option>)}
      </select>
      <label><input type="checkbox" checked={closed} onChange={e=>{setClosed(e.target.checked);setPage(0);}}/> Closures only</label>
      {!merchant && <label><input type="checkbox" checked={exceptions} onChange={e=>{setExceptions(e.target.checked);setPage(0);}}/> Exceptions only</label>}
    </div>
    <div className="hours-table weekly-table weekly-preview"><table aria-label="Weekly changes">
      <thead><tr><th>Store / Brand</th>{days.map(d=><th key={d.i}>{d.label}</th>)}</tr></thead>
      <tbody>{visible.slice(page*PAGE,(page+1)*PAGE).map(shop=>
        <tr key={shop.shopId}>
          <td><b>{shop.name || '—'}</b><small>{shop.shopId}</small><small title={'Brand ID '+shop.brandId}>{shop.brand} ({shop.country})</small></td>
          {days.map(({i})=>{
            const day=shop.week[i];
            return <td key={i} className={day.source==='exception'?'weekly-exception':''}>
              {timeLabel(day.hours)}
              <small title={{brand:'Brand',shop:'Store',exception:'Store exception'}[day.source]}>{day.source==='exception'?'Override':'Row'} {day.sourceRow}</small>
            </td>;
          })}
        </tr>)}
        {!visible.length && <tr><td colSpan={days.length+1}>No matching stores</td></tr>}
      </tbody>
    </table></div>
    {visible.length>PAGE && <div className="hours-pager">
      <button type="button" className="btn btn-ghost" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      {page+1} of {Math.ceil(visible.length/PAGE)}
      <button type="button" className="btn btn-ghost" disabled={(page+1)*PAGE>=visible.length} onClick={()=>setPage(page+1)}>Next</button>
    </div>}
  </>;
}
