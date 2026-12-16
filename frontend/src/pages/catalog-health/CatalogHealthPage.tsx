import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import Topbar from '../../components/layout/Topbar';
import { useT } from '../../i18n';
import { readCatalog, SEP, validateCatalog } from './catalog';
import { Link } from 'react-router-dom';
import { audit } from './engine';
import { settingsPath, useLiteLlmStatus } from './liteLlm';
import type { Progress } from './engine';
import { historyFor, openReport } from './history';
import type { Report, Summary } from './history';
import Results from './Results';
import artwork from './productos.webp';
import sample from './catalogo_prueba_1000.xlsx?url';
import './catalog-health.css';

const sampleName = 'catalogo_prueba_1000.xlsx';
const date = (time: number) => new Date(time).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
const icon = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor"
  fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

function Upload({ busy, onLoad }: { busy: boolean; onLoad: (file?: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  return <div className="che-upload">
    <section className="che-card che-file">
      <h2>Subir catálogo</h2>
      <input type="file" accept=".xlsx" ref={input} hidden onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) onLoad(file);
      }} />
      <button className={'che-drop' + (drag ? ' is-over' : '')} disabled={busy} onClick={() => input.current?.click()}
        onDragOver={event => { event.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={event => {
          event.preventDefault(); setDrag(false);
          if (!busy && event.dataTransfer.files[0]) onLoad(event.dataTransfer.files[0]);
        }}>
        <span className="che-icon">{icon('M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5')}</span>
        <strong>{busy ? 'Leyendo el archivo…' : 'Arrastra tu Excel aquí'}</strong>
        <span>Libro de Excel (.xlsx) con dos hojas</span>
        <span className="btn btn-primary">Seleccionar archivo</span>
      </button>
      <div className="che-row che-sample">
        <button className="che-link" disabled={busy} onClick={() => onLoad()}>
          {icon('M6 4l13 8-13 8z')} Probar ejemplo
        </button>
        <a href={sample} download={sampleName}>{icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5')} Descargar ejemplo</a>
      </div>
    </section>
    <aside className="che-card che-format">
      <h2>Formato del Excel</h2>
      <p>Usa estos nombres y columnas en cada hoja.</p>
      <div><span>01</span><div><h3>Catalogo</h3><p>ID, Producto, Categoría y Subcategoría.</p></div></div>
      <div><span>02</span><div><h3>Categorias</h3><p>Categoría y Subcategoría, con una combinación válida por fila.</p></div></div>
      <p className="che-tip">Guarda los ID como texto para que Excel conserve todos los dígitos y los ceros iniciales.</p>
    </aside>
  </div>;
}

function AuditPanel({ progress, start, cancel }: {
  progress: Progress | null; start: (temporaryKey?: string) => void; cancel: () => void;
}) {
  const { account } = useAuth();
  const admin = account?.roles.includes('super_admin');
  const { data, isPending, isError, refetch } = useLiteLlmStatus();
  const [key, setKey] = useState('');
  if (progress) return <section className="che-card che-ai che-row" role="status">
    <strong>{progress.stage} · {progress.done.toLocaleString('es-MX')} de {progress.total.toLocaleString('es-MX')}</strong>
    <progress max={progress.total} value={progress.done} aria-label={progress.stage} />
    <button className="btn btn-ghost" onClick={cancel}>Cancelar</button>
  </section>;
  return <details className="che-card che-ai" onToggle={e => { if (!e.currentTarget.open) setKey(''); }}>
    <summary>Auditar con IA <span>VPN de Cisco</span></summary>
    <section className="che-ai-tools">
      <h3>Desde este equipo con VPN de Cisco</h3>
      <p>Conéctate a la VPN desde la aplicación de Cisco. Aquí escribe únicamente tu clave de API de LiteLLM. Nunca ingreses tu usuario o contraseña de la VPN en Tequila.</p>
      <p>El navegador enviará los nombres y categorías de los productos a LiteLLM. La clave se usa solo para esta auditoría y no se guarda en Tequila.</p>
      <form className="che-actions" autoComplete="off" onSubmit={event => {
        event.preventDefault();
        if (/^[\x21-\x7e]{1,2048}$/.test(key.trim())) { start(key.trim()); setKey(''); }
      }}>
        <input type="password" placeholder="Clave de API de LiteLLM" aria-label="Clave temporal de LiteLLM" autoComplete="new-password" maxLength={2048} value={key} onChange={e => setKey(e.target.value)} />
        <button className="btn btn-primary" disabled={!/^[\x21-\x7e]{1,2048}$/.test(key.trim())}>Auditar desde el navegador</button>
      </form>
      {key.trim() && /[^\x21-\x7e]/.test(key.trim()) && <p role="alert">Escribe la clave sin espacios ni el prefijo Bearer.</p>}
    </section>
    <details className="che-ai-tools">
    <summary>Desde el servidor de Tequila</summary>
    {isPending ? <p role="status">Consultando LiteLLM…</p> : isError ?
      <p role="alert">No se pudo consultar la configuración. <button className="che-link" onClick={() => refetch()}>Reintentar</button></p>
      : data.configured ? <>
        <p>Tequila enviará los nombres y categorías a LiteLLM ({data.model}) y verificará los cambios en una segunda pasada. La clave compartida se usa desde el servidor.</p>
        <div className="che-actions che-ai-tools">
          <button className="btn btn-primary" onClick={() => start()}>Iniciar auditoría</button>
          {admin && <Link to={settingsPath} target="_blank" rel="noopener noreferrer" className="che-link">Configurar LiteLLM</Link>}
        </div>
      </> : <>
        <p>{admin ? 'Configura la clave compartida para habilitar las auditorías desde el servidor.' : 'Un superadministrador debe configurar la clave compartida para auditar desde el servidor.'}</p>
        {admin && <p><Link to={settingsPath} target="_blank" rel="noopener noreferrer" className="che-link">Configurar LiteLLM</Link></p>}
      </>}
    </details>
  </details>;
}

function Workspace({ account }: { account: string }) {
  const admin = useAuth().account?.roles.includes('super_admin');
  const [report, setReport] = useState<Report | null>(null);
  const [history, setHistory] = useState<Summary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const running = useRef<AbortController | null>(null);
  const busy = reading || !!progress;
  useEffect(() => {
    let active = true;
    historyFor(account).then(items => { if (active) setHistory(items); }).catch(() => { if (active) setStorageWarning(true); });
    return () => { active = false; running.current?.abort(); };
  }, [account]);

  const persist = (change: Report | string) => {
    historyFor(account, change).then(items => { setHistory(items); setStorageWarning(false); })
      .catch(() => setStorageWarning(true));
  };
  function show(item: Report | null) {
    setReport(item); setHistoryOpen(false); setError('');
  }
  function save(item: Report) {
    show(item);
    persist(item);
  }
  async function load(file?: File) {
    if (busy) return;
    setError(''); setReading(true); setHistoryOpen(false);
    try {
      if (file && !/\.xlsx$/i.test(file.name)) throw new Error('Selecciona un libro de Excel en formato .xlsx.');
      const contents = file ?? await fetch(sample);
      if (contents instanceof Response && !contents.ok) throw new Error('No se pudo abrir el ejemplo.');
      const catalog = readCatalog(await contents.arrayBuffer());
      save({
        id: crypto.randomUUID(), account, created: Date.now(), file: file?.name ?? sampleName,
        locations: catalog.locations, warnings: catalog.warnings, rows: validateCatalog(catalog), reviewed: new Set(),
      });
    } catch (e) {
      setError(e instanceof Error && !('code' in e) ? e.message : 'El archivo no es un Excel válido. Revisa que no esté dañado ni protegido con contraseña.');
    } finally { setReading(false); }
  }

  async function run(temporaryKey?: string) {
    if (!report || running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setError(''); setHistoryOpen(false);
    try {
      const products = report.rows.map(r => ({
        ID: r.ID, Producto: r.Producto, Categoria: r.CategoriaActual, Subcategoria: r.SubcategoriaActual,
        Ubicacion: r.CategoriaActual + SEP + r.SubcategoriaActual,
      }));
      const result = await audit({ products, locations: report.locations, warnings: report.warnings },
        { temporaryKey, signal: controller.signal, onProgress: setProgress });
      if (!controller.signal.aborted) save({
        ...report, ...result, id: crypto.randomUUID(), created: Date.now(), reviewed: new Set(),
      });
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo completar la auditoría.');
    } finally { running.current = null; setProgress(null); }
  }

  async function restore(id: string) {
    setReading(true);
    try { show(await openReport(account, id)); }
    catch { setError('No se pudo recuperar el análisis del historial.'); }
    finally { setReading(false); }
  }

  const historyButton = <button className="btn btn-ghost" aria-expanded={historyOpen} disabled={busy} onClick={() => setHistoryOpen(!historyOpen)}>
    {icon('M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2')} Historial ({history.length})
  </button>;
  return <main className="main-content che-page"><div className="che-wrap">
    {report ? <header className="che-row che-heading">
      <div>
        <div className="che-label">{report.usage ? 'Auditoría con IA' : 'Validación local'}</div>
        <h1>{report.file}</h1>
        <p>{date(report.created)} · {report.locations.length.toLocaleString('es-MX')} combinaciones permitidas</p>
      </div>
      <div className="che-actions">
        {historyButton}
        <button className="btn btn-primary" disabled={busy} onClick={() => show(null)}>Nuevo análisis</button>
      </div>
    </header> : <header className="che-hero che-card">
      <div className="che-label">Catalog Health Engine</div>
      <h1>Salud del catálogo</h1>
      <p>Valida las categorías de tus productos en Excel. Con IA también puedes detectar productos mal ubicados y obtener sugerencias de cambio.</p>
      <div className="che-actions">
        {historyButton}
        {admin && <Link className="btn btn-ghost" to={settingsPath}>
          {icon('M4 8h6m4 0h6M4 16h10m4 0h2M10 6v4h4V6zM14 14v4h4v-4z')} Configurar LiteLLM
        </Link>}
      </div>
      <img src={artwork} alt="" />
    </header>}
    {error && <p className="che-error" role="alert">{error}</p>}
    {storageWarning && <p className="che-warning" role="status">El historial local no está disponible. Descarga tus resultados antes de salir.</p>}
    {historyOpen && <section className="che-card che-history">
      <h2>Historial</h2>
      <p>Se guardan hasta 15 análisis de tu cuenta en este navegador.</p>
      {!history.length && <p>Aún no tienes análisis guardados.</p>}
      {history.map(item => <div key={item.id} className="che-row">
        <button className="che-link" disabled={busy} onClick={() => restore(item.id)}>
          {item.file}<small>{date(item.created)} · {item.usage ? 'IA' : 'Local'} · {item.count.toLocaleString('es-MX')} productos</small>
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => {
          if (!window.confirm('¿Eliminar este análisis del historial local?')) return;
          if (item.id === report?.id) setReport(null);
          persist(item.id);
        }}>Eliminar</button>
      </div>)}
    </section>}
    {report ? <>
      {report.warnings.map(w => <p key={w} className="che-warning">{w}</p>)}
      {!report.usage && <p className="che-note">La validación local comprueba si cada par de categoría y subcategoría existe en la hoja Categorias.</p>}
      <AuditPanel key={'ai-' + report.id} progress={progress} start={run} cancel={() => running.current?.abort()} />
      {!progress && <Results key={report.id} report={report} onReview={id => {
        const reviewed = new Set(report.reviewed);
        if (reviewed.has(id)) reviewed.delete(id); else reviewed.add(id);
        save({ ...report, reviewed });
      }} />}
    </> : <Upload busy={reading} onLoad={load} />}
  </div></main>;
}

export default function CatalogHealthPage() {
  const { account } = useAuth();
  const t = useT();
  return <>
    <Topbar breadcrumb={[{ label: t('nav.catalog'), href: '/brands' }, { label: t('nav.catalogHealth') }]} />
    {account && <Workspace key={account.id} account={account.id} />}
  </>;
}
