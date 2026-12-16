import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import { useHoursUi } from './hours-ui';

type Mode = 'weekly'|'special'|'both';
type Brand = { brandId:string; brandName:string; country:string; count:number };
type Shop = { shopId:string; name:string|null; city:string|null };
type Choice = Brand & { scope:'each'|'all'|'selected'; shopIds:string[] };
type Props = {
  base:string; busy:boolean; downloading:boolean;
  download:(body:{mode:Mode; selections:Pick<Choice,'scope'|'shopIds'|'brandId'>[]})=>void;
};
const modes = [
  ['weekly','Permanent hours','Monday – Sunday','M3 7h18v14H3zM3 11h18M8 3v5m8-5v5M7 15h3m4 0h3M7 18h3'],
  ['special','Special dates','24 – 31 Dec','M3 6h18v15H3zM3 10h18M8 3v4m8-4v4M8 15l3 3 5-5'],
  ['both','Both','Week + dates','M9 4H4v16h16v-5M14 3v8m-4-4h8M8 13h4m-4 3h8'],
] as const;
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

function StoreList({base,choice,update}:{base:string;choice:Choice;update:(ids:string[])=>void}) {
  const {t}=useHoursUi();
  const [query,setQuery]=useState('');
  const [q,setQ]=useState('');
  const [page,setPage]=useState(0);
  useEffect(()=>{
    const timer=setTimeout(()=>{setQ(query);setPage(0);},250);
    return ()=>clearTimeout(timer);
  },[query]);
  const {data,isError}=useQuery({
    queryKey:[base,'shops',choice.brandId,q,page],
    queryFn:async({signal})=>(await client.get<{rows:Shop[];more:boolean}>(base+'/shops/'+choice.brandId,{params:{q,page},signal})).data,
    retry:1,
  });
  const ids=new Set(choice.shopIds);
  return <div className="hp-stores">
    <input className="form-input" type="search" placeholder={t('Store, city or Shop ID')} aria-label={t('Store, city or Shop ID')}
      maxLength={120} value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="hp-list" key={q+':'+page}>
      {isError?<p role="alert">{t('Could not load the catalog.')}</p>:!data||q!==query?<p>{t('Loading…')}</p>:
        data.rows.length?data.rows.map(shop=><label key={shop.shopId}>
          <input type="checkbox" checked={ids.has(shop.shopId)} onChange={e=>update(e.target.checked?[...choice.shopIds,shop.shopId]:choice.shopIds.filter(id=>id!==shop.shopId))}/>
          <span>{shop.name||shop.city}<small>{shop.shopId}{shop.city?' · '+shop.city:''}</small></span>
        </label>):<p>{t('No matches')}</p>}
    </div>
    <div className="hp-between"><b>{t('{n} selected',{n:ids.size})}</b>
      {(page>0||data?.more)&&<div>
        <button type="button" className="hp-text" disabled={!page} onClick={()=>setPage(page-1)}>{t('Previous')}</button>
        <button type="button" className="hp-text" disabled={!data?.more} onClick={()=>setPage(page+1)}>{t('Next')}</button>
      </div>}
    </div>
  </div>;
}

export function HoursTemplatePicker({base,busy,downloading,download}:Props) {
  const {t}=useHoursUi();
  const [mode,setMode]=useState<Mode>('both');
  const [query,setQuery]=useState('');
  const [open,setOpen]=useState(false);
  const [choices,setChoices]=useState<Choice[]>([]);
  const {data:brands,isError}=useQuery({
    queryKey:[base,'brands'],enabled:open,staleTime:60000,retry:1,
    queryFn:async({signal})=>(await client.get<Brand[]>(base+'/brands',{signal})).data,
  });
  const chosen=new Set(choices.map(b=>b.brandId));
  const q=norm(query.trim());
  const options=open?brands?.filter(b=>!chosen.has(b.brandId)&&norm([b.brandName,b.country,b.brandId].join(' ')).includes(q)):[];
  const add=(b:Brand)=>{
    setChoices([...choices,{...b,scope:'each',shopIds:[]}]);
    setOpen(false);setQuery('');
  };
  const patch=(item:Choice,change:Partial<Choice>)=>setChoices(choices.map(b=>b===item?{...item,...change}:b));
  const count=choices.reduce((n,b)=>n+(b.scope==='each'?b.count:b.scope==='all'?1:b.shopIds.length),0)*(mode==='both'?2:1);
  const missing=choices.some(b=>b.scope==='selected'&&!b.shopIds.length);
  const selections=choices.map(({brandId,scope,shopIds})=>({brandId,scope,shopIds:scope==='selected'?shopIds:[]}));
  return <section className="card hp-prepare">
    <h2><span>1</span>{t('Prepare your Excel')}</h2>
    <p>{t('Choose what to fill in. All three use the same Hours sheet.')}</p>
    <div className="hp-modes" role="group" aria-label={t('Hours to prepare')}>
      {modes.map(([key,label,hint,path])=><button key={key} type="button" aria-pressed={mode===key} onClick={()=>setMode(key)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
        <strong>{t(label)}</strong><small>{t(hint)}</small>
      </button>)}
    </div>
    <div className="hp-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
      <label>{t('Prefill brands and stores (optional)')}
        <input type="search" placeholder={t('Find a brand by name or ID')} className="form-input" value={query}
          onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);}}
          onKeyDown={e=>{if(e.key==='Escape')setOpen(false);if(e.key==='Enter'&&open&&options?.length===1){e.preventDefault();add(options[0]);}}}/>
      </label>
      {open&&<div className="hp-results hp-list">
        {isError?<p role="alert">{t('Could not load the catalog.')}</p>:!options?<p>{t('Loading…')}</p>:!options.length?<p>{t('No matches')}</p>:
          options.slice(0,50).map(b=><button type="button" key={b.brandId} onMouseDown={e=>e.preventDefault()} onClick={()=>add(b)}>
            <span>{b.brandName}<small>{b.country} · {b.brandId}</small></span><small>{t('{n} stores',{n:b.count})}</small>
          </button>)}
        {!!options&&options.length>50&&<p>{t('Type more letters to narrow the list.')}</p>}
      </div>}
    </div>
    {choices.map(b=><div key={b.brandId} className="hp-choice">
      <div className="hp-between"><strong>{b.brandName} · {b.country}</strong>
        <button className="hp-text" type="button" onClick={()=>setChoices(choices.filter(x=>x!==b))}>{t('Remove')}</button>
      </div>
      <select className="form-input" aria-label={b.brandName} value={b.scope} onChange={e=>patch(b,{scope:e.target.value as Choice['scope']})}>
        <option value="each">{t('List each store ({n})',{n:b.count})}</option>
        <option value="all">{t('Same hours for the whole brand (ALL)')}</option>
        <option value="selected">{t('Choose specific stores')}</option>
      </select>
      {b.scope==='selected'&&<StoreList choice={b} base={base} update={shopIds=>patch(b,{shopIds})}/>}
    </div>)}
    <p className="hp-tip" aria-live="polite">{missing?t('Choose at least one store per brand.'):count>20000?t('Split the selection into files of up to 20,000 rows.'):
      count?t('{n} rows ready. Fill in the hours only for the stores you want to change.',{n:count}):t('Leave this blank to download an empty template.')}</p>
    <button type="button" className="btn btn-primary" disabled={busy||missing||count>20000} onClick={()=>download({mode,selections})}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
      {downloading?t('Preparing…'):t('Download template')}
    </button>
  </section>;
}
