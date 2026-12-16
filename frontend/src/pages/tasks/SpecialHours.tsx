import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import client from '../../api/client';
import { hoursGuide } from './hours-guide';
import { useHoursUi } from './hours-ui';
import { WeeklyReview, type WeeklyCell } from './WeeklyHours';
import './special-hours.css';

type Period = {start:string; end:string; hours:string; sourceRow:number; source:'brand'|'exception'|'shop'};
type Shop = {name:string|null; shopId:string; periods:Period[]; week?:WeeklyCell[]};
type Group = {weekly:boolean; brand:string; country:string; brandId:string; shops:Shop[]};
type SkippedShop = {cell:string; shopId:string};
type Preview = {
  groups: Group[]; issues: {cell:string; message:string}[]; errors:number; ignored:number;
  skippedShops?: SkippedShop[];
  confirmation:string|null; live:boolean; merchant:boolean;
};
type Created = {weekly:boolean; id:string; brand:string; blocked:boolean; activationFailed:boolean};
const PAGE = 40;
const countDays = (start:string,end:string) => (Date.parse(end || start)-Date.parse(start))/86400000+1;
async function message(error: unknown) {
  const data = (error as {response?:{data?: Blob | {message?: string | string[]}}}).response?.data;
  try {
    const detail:unknown = data instanceof Blob ? JSON.parse(await data.text()).message : data?.message;
    if (typeof detail==='string' && detail) return detail;
    if (Array.isArray(detail) && typeof detail[0]==='string') return detail[0] as string;
  } catch { return 'Could not download the template.'; }
  return error instanceof Error && error.message==='Network Error' ? 'Network Error' : 'Could not process the file.';
}

type ReviewFile = {id:string;name:string;uploader:string;kind:string;size:number;uploadedAt:number;expiresAt:number};


async function downloadFile(path:string,name:string) {
  const {data}=await client.get<Blob>(path,{responseType:'blob'});
  const link=document.createElement('a');
  const url=URL.createObjectURL(data);
  link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function HoursGuides({taskTypeId}:{taskTypeId:string}) {
  const {t}=useHoursUi();
  const [busy,setBusy]=useState('');
  const [failed,setFailed]=useState(false);
  async function getGuide(lang:'en'|'es') {
    setBusy(lang);
    setFailed(false);
    try {
      await downloadFile('/tasks/special-hours/'+taskTypeId+'/guide/'+lang,
        lang==='en'?'Tequila-Business-Hours-Guide.pdf':'Tequila-Guia-de-horarios.pdf');
    } catch {
      setFailed(true);
    } finally { setBusy(''); }
  }
  return <div className="hours-guides">
    <span>{t('Comparison guide (PDF)')}</span>
    {(['en','es'] as const).map(code=><button className="btn btn-ghost" type="button" key={code}
      onClick={()=>getGuide(code)} disabled={!!busy}>
      {busy===code?t('Downloading…'):<span lang={code}>{code==='en'?'English':'Español'}</span>}
    </button>)}
    {failed && <span role="alert">{t('Could not download the guide. Please try again.')}</span>}
  </div>;
}

type BrandExample = {key:string;label:string};

function BrandExamples({base}:{base:string}) {
  const {t}=useHoursUi();
  const [open,setOpen]=useState(false);
  const [files,setFiles]=useState<BrandExample[]>();
  const [error,setError]=useState<{brand?:string}>();
  const [busy,setBusy]=useState('');
  useEffect(()=>{
    if (!open) return;
    const request=new AbortController();
    client.get<BrandExample[]>(base+'/examples',{signal:request.signal}).then(({data})=>{
      if (!request.signal.aborted) setFiles(data);
    }).catch(()=>{
      if (!request.signal.aborted) setError({});
    });
    return ()=>request.abort();
  },[open,base]);

  async function download({key,label}:BrandExample) {
    setBusy(key);setError(undefined);
    try {
      await downloadFile(base+'/examples/'+encodeURIComponent(key),'Tequila-Example-'+key+'.xlsx');
    } catch {
      setError({brand:label});
    } finally {setBusy('');}
  }

  return <details className="hours-brand-examples" onToggle={e=>{
    setOpen(e.currentTarget.open);setError(undefined);setFiles(undefined);
  }}>
    <summary>{t('Download examples by brand')}</summary>
    {open && <div aria-live="polite">
      {error && <p role="alert">{error.brand
        ? t('Could not download the example for {brand}. Try again or check your access to this brand.',{brand:error.brand})
        : t('Could not load the examples. Close and reopen this section to try again.')}</p>}
      {!files && !error && <p>{t('Loading examples…')}</p>}
      {files?.length===0 && <p>{t('No examples are available for the brands you can access.')}</p>}
      {!!files?.length && <>
        <p>{t('Hours contains real schedules for three stores, retrieved from DiDi on December 15, 2026. Upload to preview. Confirm only if you intend to replace the schedules.')}</p>
        <div className="hours-example-links">
          {files.map(item=><button type="button" key={item.key} className="btn btn-ghost"
            aria-label={t('Download example for {brand}',{brand:item.label})} disabled={!!busy} onClick={()=>download(item)}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
            {busy===item.key?t('Downloading…'):item.label}
          </button>)}
        </div>
      </>}
    </div>}
  </details>;
}

function HoursNotice({taskTypeId,revision}:{taskTypeId:string;revision?:unknown}) {
  const {t,locale}=useHoursUi();
  const localTime = (ms:number)=>new Date(ms).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const [open,setOpen]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [files,setFiles]=useState<ReviewFile[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const base='/tasks/special-hours/'+taskTypeId+'/reviews';
  useEffect(()=>{
    if (!open) return;
    let active=true;
    setError('');setLoading(true);setFiles([]);
    client.get<ReviewFile[]>(base).then(r=>{if (active) setFiles(r.data);})
      .catch(()=>{if (active) setError('Could not load the recent files. Try refreshing.');})
      .finally(()=>{if (active) setLoading(false);});
    const timer=window.setInterval(()=>setFiles(list=>list.filter(f=>f.expiresAt>Date.now())),30000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[open,base,refresh,revision]);
  const download=async (item:ReviewFile)=>{
    setBusy(item.id);setError('');
    try {
      await downloadFile(base+'/'+item.id,item.name);
    } catch (e) {setError(await message(e));} finally {setBusy('');}
  };
  return <div className="hours-safety">
    <details className="hours-reviews" onToggle={e=>setOpen(e.currentTarget.open)}>
      <summary>{t('Recent files · 24 hours')}</summary>
      {open && <>
        <div className="hours-link">
          <span>{t('Valid uploads are available for 24 hours, including previews. A saved file does not confirm that hours were updated.')}</span>
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>{t('Refresh')}</button>
        </div>
        {error && <p role="alert">{t(error)}</p>}
        {loading ? <p>{t('Loading files…')}</p> : !files.length && !error ? <p>{t('No files in the last 24 hours.')}</p> : files.length>0 &&
          <div className="hours-table">
            <table aria-label={t('Recent hours files')}><thead><tr><th>{t('File')}</th><th>{t('Uploaded by')}</th><th>{t('Uploaded')}</th><th>{t('Expires')}</th><th>{t('Original')}</th></tr></thead>
              <tbody>{files.map(f=><tr key={f.id}>
                <td>{f.name}<small>{t(f.kind)} · {Math.ceil(f.size/1024).toLocaleString(locale)} KB</small></td>
                <td>{f.uploader}</td><td>{localTime(f.uploadedAt)}</td><td>{localTime(f.expiresAt)}</td>
                <td><button type="button" className="btn btn-ghost" disabled={!!busy} onClick={()=>download(f)}>{busy===f.id?t('Downloading…'):t('Download')}</button></td>
              </tr>)}</tbody>
            </table>
          </div>}
      </>}
    </details>
  </div>;
}

function HoursExamples() {
  const {t,lang}=useHoursUi();
  const examples=hoursGuide(lang);
  const [selected,setSelected] = useState(-1);
  const group = selected===-1?{title:t('Completed example'),tip:'',note:'',rows:examples.complete}:examples.groups[selected];
  const updates = selected===examples.groups.length;
  return <section className="card hours-example">
    <h2>{t('Examples')} <small>{t('Fictional stores')}</small></h2>
    <div className="hours-cases" role="group" aria-label={t('Example categories')}>
      <button type="button" aria-pressed={selected===-1} onClick={()=>setSelected(-1)}>{t('Completed example')}</button>
      {[...examples.groups.map(g=>g.label),t('Replacing hours'),t('Common errors')].map((label,i)=>
        <button key={label} type="button" aria-pressed={selected===i} onClick={()=>setSelected(i)}>{label}</button>
      )}
    </div>
    <div aria-live="polite">
      {group ? <>
        {selected!==-1 && <><h3>{group.title}</h3><p>{group.tip}</p></>}
        <div className="hours-table"><table aria-label={group.title}>
          <thead><tr>{examples.headers.map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{group.rows.map((row,i)=>
            <tr key={i}>{row.map((v,j)=>
              <td key={j} className={v==='CLOSED'?'closed':v==='ALL'?'hours-exception':j===6&&v.includes(',')?'hours-split':''}>
                {j===6 && v.includes(',') ? v.split(',').map((shift,index)=>
                  <span key={shift}>{index>0 && <>,<wbr/></>}{shift}</span>) : v}
              </td>)}
            </tr>)}</tbody>
        </table></div>
        {group.note && <p>{group.note}</p>}
      </> : <>
        <h3>{updates?t('How updates replace previous hours'):t('Common errors and fixes')}</h3>
        <dl className="hours-fixes">{(updates ? examples.updates : examples.errors).map(([label,fix])=>
          <div key={label}><dt>{label}</dt><dd>{fix}</dd></div>)}</dl>
      </>}
    </div>
    {selected!==-1 && <div className="hours-guide">
      <span><b>ALL</b> {t('Use Brand Name or Brand ID')}</span>
      <span><b>{t('One day')}</b> {t('Leave To blank')}</span>
      <span><b>{t('Two shifts')}</b> {t('Use Hours and Second shift')}</span>
    </div>}
  </section>;
}

function SkippedShops({rows,empty}:{rows:SkippedShop[];empty:boolean}) {
  const {t}=useHoursUi();
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(0);
  const matches=useMemo(()=>{
    const query=search.trim().toUpperCase();
    return query?rows.filter(row=>row.shopId.includes(query) || row.cell===query):rows;
  },[rows,search]);
  return <aside className="hours-notice hours-skipped" aria-label={t('Skipped rows')}>
    <strong>{t(rows.length===1?'{n} row skipped.':'{n} rows skipped.',{n:rows.length})}</strong>{' '}
    {rows.length===1?t('Tequila could not find this Shop ID.'):t('Tequila could not find the Shop IDs in these rows.')}
    {empty && <p>{t('There are no changes to send. Check the Shop IDs and upload the corrected file.')}</p>}
    <details open={rows.length<=3}>
      <summary>{t('Review skipped Shop IDs')}</summary>
      {rows.length>PAGE && <input className="form-input" type="search" aria-label={t('Search skipped Shop IDs or cells')}
        placeholder={t('Search by Shop ID or cell')} value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>}
      <div className="hours-table">
        <table aria-label={t('Skipped Shop IDs')}>
          <thead><tr><th scope="col">{t('Excel cell')}</th><th scope="col">{t('Shop ID')}</th></tr></thead>
          <tbody>{matches.slice(page*PAGE,(page+1)*PAGE).map(row=>
            <tr key={row.cell}><td>{row.cell}</td><td>{row.shopId}</td></tr>)}
            {!matches.length && <tr><td colSpan={2}>{t('No matching rows')}</td></tr>}
          </tbody>
        </table>
      </div>
      {matches.length>PAGE && <div className="hours-pager">
        <button type="button" className="btn btn-ghost" disabled={!page} onClick={()=>setPage(page-1)}>{t('Previous')}</button>
        <span>{t('Page {n} of {total}',{n:page+1,total:Math.ceil(matches.length/PAGE)})}</span>
        <button type="button" className="btn btn-ghost" disabled={(page+1)*PAGE>=matches.length} onClick={()=>setPage(page+1)}>{t('Next')}</button>
      </div>}
    </details>
  </aside>;
}

export default function SpecialHours({taskTypeId}:{taskTypeId:string}) {
  const {t,locale,lang}=useHoursUi();
  const examples=hoursGuide(lang);
  const base='/tasks/special-hours/'+taskTypeId;
  const picker=useRef<HTMLInputElement>(null);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  const [file,setFile] = useState<File>();
  const [preview,setPreview] = useState<Preview>();
  const [consent,setConsent] = useState(false);
  const [created,setCreated] = useState<Created[]>();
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
  async function download() {
    if (busy) return;
    setBusy('download');setError('');
    try {
      await downloadFile(base+'/template','Tequila-Business-Hours.xlsx');
    } catch (e) {setError(await message(e));} finally {setBusy('');}
  }

  async function review(next: File) {
    if (busy) return;
    setError('');setFile(next);setPreview(undefined);setFilter('');setOnDate('');setOnlyClosed(false);setExceptions(false);setConsent(false);setPage(0);
    if (!/\.xlsx$/i.test(next.name) || next.size>5*1024*1024) {
      setError('Choose an .xlsx file up to 5 MB.'); return;
    }
    setBusy('review');
    try {
      const form = new FormData();form.append('file',next);
      setPreview((await client.post<Preview>(base+'/preview',form)).data);
    } catch(e) {setError(await message(e));} finally {setBusy('');}
  }

  async function submit() {
    if (busy || !file || !consent || !preview?.live || !preview.confirmation || preview.errors) return;
    setBusy('confirm');setError('');
    try {
      const form = new FormData();form.append('file',file);form.append('confirmation',preview.confirmation);
      setCreated((await client.post<{tasks:Created[]}>(base+'/confirm',form)).data.tasks);
    } catch(e) {setError(await message(e));setConsent(false);} finally {setBusy('');}
  }

  return <div className="hours-panel">
    <header className="hours-header">
      <div>
        <h1>{t('🧪 Business Hours Update')}</h1>
        <p>{t('Use the same Excel file for every brand and store. You can share it directly with merchants.')}</p>
      </div>
      <button type="button" className="btn btn-primary" disabled={!!busy} onClick={download}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
        {busy==='download'?t('Preparing…'):t('Download template')}
      </button>
    </header>
    {created ? <section className="card" aria-live="polite">
      <h2>{t('Tasks by brand')}</h2>
      <p>{t('Open a task to review the results for each store.')}</p>
      {created.map(task=><div className="hours-link" key={task.id}>
        <Link to={'/tasks/'+task.id}>{task.brand} · {task.weekly?t('Weekly'):t('Special dates')}</Link>
        <span>{task.activationFailed ? t('Check task activation') : task.blocked ? t('Awaiting brand activation') : t('View task')}</span>
      </div>)}
      <button type="button" className="btn btn-ghost" onClick={()=>{setCreated(undefined);setFile(undefined);setPreview(undefined);setConsent(false);}}>{t('New upload')}</button>
    </section> : <>
      <section className="card hours-upload">
        <h2>{t('Fill in the Hours sheet')}</h2>
        <p>{t('Enter a Shop ID for one store. For the whole brand, enter ALL in Shop ID and add the Brand Name or Brand ID.')}</p>
        <div className="hours-hints">
          <div><strong>{t('Weekly hours')}</strong><span>{t('Monday – Friday')}</span><small>{t('Cover all seven days. Use Closed for days off.')}</small></div>
          <div><strong>{t('Special dates')}</strong><span>2030-12-24</span><small>{t('Leave To blank for one day or add an end date.')}</small></div>
        </div>
        <HoursGuides key={taskTypeId+"-guides"} taskTypeId={taskTypeId}/>
        <BrandExamples key={taskTypeId} base={base}/>
        <input ref={picker} type="file" hidden accept=".xlsx" onChange={e=>{const selected=e.target.files?.[0];e.target.value='';if(selected)void review(selected);}}/>
        <button type="button" className="hours-drop" disabled={!!busy} onClick={()=>picker.current?.click()}
          onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(e.dataTransfer.files[0])void review(e.dataTransfer.files[0]);}}>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
          <strong>{busy==='review'?t('Checking stores and hours…'):file?.name || t('Upload completed Excel or drop it here')}</strong>
          <small>{file?t('Choose a different file'):t('Excel .xlsx · Up to 5 MB')}</small>
        </button>
        <p className="hours-preview-note">{t('Uploading only opens a preview. You can combine weekdays and dates on separate rows.')}</p>
      </section>
      <aside className="hours-notice" role="note">
        <strong>{t('Updating existing hours')}</strong> {examples.notice}
      </aside>
      {error && <div className="error-banner" role="alert">{t(error)}</div>}
      {preview && <section className="card hours-review" aria-live="polite">
        <h2>{t('Review changes')}</h2>
        {preview.ignored>0 && <p>{t(preview.ignored===1?'Skipped {n} row without changes.':'Skipped {n} rows without changes.',{n:preview.ignored})}</p>}
        {!!preview.skippedShops?.length && <SkippedShops rows={preview.skippedShops} empty={!preview.errors && !preview.groups.length}/>}
      {preview.errors>0 && <div className="hours-errors" role="alert">
        <strong>{t(preview.errors===1?'Fix {n} error and upload the corrected workbook.':'Fix {n} errors and upload the corrected workbook.',{n:preview.errors})}</strong>
        {preview.issues.map((issue,i)=><div key={i}><b>{issue.cell}</b> {t(issue.message)}</div>)}
        {preview.errors>preview.issues.length && <div>{t('Showing the first {n} errors.',{n:preview.issues.length})}</div>}
      </div>}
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
        {!preview.errors && preview.groups.length>0 && <div className="hours-confirm">
          {preview.live ? <>
            <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> {t('I confirm all replacements, including closures and rows hidden by filters.')}</label>
            <button type="button" className="btn btn-primary" disabled={!!busy || !consent} onClick={submit}>{busy==='confirm'?t('Creating tasks…'):t('Create tasks and send to DiDi')}</button>
          </> : <strong>{t('Preview only. No tasks will be created or changes sent to DiDi.')}</strong>}
        </div>}
    </section>}
    </>}
    <HoursNotice key={taskTypeId} taskTypeId={taskTypeId} revision={preview}/>
    <details className="hours-reference">
      <summary>{t('Examples and common errors')}</summary>
      <HoursExamples/>
    </details>
  </div>;
}
