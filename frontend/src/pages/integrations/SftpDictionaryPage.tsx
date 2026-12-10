import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import Topbar from '../../components/layout/Topbar';
import { fileIntegrationsApi } from '../../api';
import './stock-dictionary.css';

type FileRule = { id: string; name: string; kind: string; active: boolean; filePattern: string;
  intervalMinutes: number | null; dailyTime: string | null; timezone: string;
  nextRunAt: string | null; lastRunAt: string | null };
type ApiRule = { id: string; active: boolean; fileRegex: string; delimiter: string; hasHeader: boolean;
  mapping: Record<string, unknown>; schedules: Array<{ mode: string; time: string }>;
  brand: { brandName: string }; nextRunAt: string | null; lastReadAt: string | null };
type Entry = { id: string; name: string; active: boolean; brand: { brandName: string } | null;
  format: 'didi_standard' | 'custom' | 'unverified';
  observedArrival: { period: string; timezone: string; summary: string } | null;
  observed: { file: string; date: string; delimiter: string; hasHeader: boolean; columns: string[]; notes: string } | null;
  fileIntegrationRules: FileRule[]; sftpApiRules: ApiRule[] };

const kind: Record<string, string> = { price_filter: 'Filtro por monto/UPC', stock_transform: 'Control de stock',
  complex_promotion_reader: 'Lectura de promociones', store_file_splitter: 'Separación por tienda',
  daily_status_activation: 'Activación diaria' };
function formatLabel(format: Entry['format']) {
  return format === 'didi_standard' ? 'Estándar DiDi' : format === 'custom' ? 'Custom' : 'Por verificar';
}
function time(value?: string | null) { return value ? new Date(value).toLocaleString('es-MX') : '—'; }

export default function SftpDictionaryPage() {
  const query = useQuery<Entry[]>({ queryKey: ['sftp-dictionary'],
    queryFn: () => fileIntegrationsApi.dictionary().then(response => response.data), staleTime: 60_000 });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | Entry['format']>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const entries = query.data ?? [];
  const filtered = useMemo(() => entries.filter(entry => {
    const text = `${entry.name} ${entry.brand?.brandName ?? ''} ${entry.fileIntegrationRules.map(rule => rule.filePattern).join(' ')}`.toLowerCase();
    return (filter === 'all' || entry.format === filter) && text.includes(search.trim().toLowerCase());
  }), [entries, filter, search]);
  const selected = filtered.find(entry => entry.id === selectedId)
    ?? (filter === 'all' && !search.trim() ? filtered.find(entry => entry.name === 'Soriana') : undefined)
    ?? filtered[0];
  return <><Topbar breadcrumb={[{ label: 'Integrations' }, { label: 'Diccionario SFTP' }]} />
    <main className="main-content stock-page">
      <header className="stock-heading"><div><span className="stock-kicker">INTEGRATIONS · FUENTES DE DATOS</span><h1>Diccionario SFTP</h1>
        <p>Consulta la estructura verificada y los horarios configurados de cada cuenta. No se muestran credenciales.</p></div>
        <Link to="/integrations/stock-control" className="btn btn-secondary">Control de stock</Link>
      </header>
      <div className="stock-summary">
        <div className="card"><small>Cuentas</small><strong>{entries.length}</strong><span>Registradas en este entorno</span></div>
        <div className="card"><small>Formato verificado</small><strong>{entries.filter(entry => entry.observed).length}</strong><span>Soriana y Cencosud</span></div>
        <div className="card"><small>Reglas configuradas</small><strong>{entries.reduce((sum, entry) => sum + entry.fileIntegrationRules.length + entry.sftpApiRules.length, 0)}</strong><span>Procesamiento y SFTP → API</span></div>
      </div>
      <div className="stock-notice">“Frecuencia configurada” indica cuándo Tequila revisa o envía archivos. La frecuencia con que cada proveedor deposita archivos requiere medición en su SFTP; no se infiere de la programación.</div>
      {query.isLoading && <p role="status">Cargando diccionario…</p>}
      {query.isError && <p className="stock-error" role="alert">No se pudo cargar el diccionario.</p>}
      <div className="dictionary-grid">
        <aside className="card dictionary-list"><div className="stock-section-head"><span>01</span><div><h2>Cuentas SFTP</h2><p>Busca y selecciona una fuente.</p></div></div>
          <input aria-label="Buscar cuenta SFTP" placeholder="Buscar cuenta, marca o archivo…" value={search} onChange={event => setSearch(event.target.value)} />
          <div className="dictionary-filters" aria-label="Filtrar por formato">{(['all', 'didi_standard', 'custom', 'unverified'] as const).map(value =>
            <button type="button" key={value} className={filter === value ? 'selected' : ''} onClick={() => { setFilter(value); setSelectedId(null); }}>{value === 'all' ? 'Todas' : formatLabel(value)}</button>)}</div>
          <div className="dictionary-options">{filtered.map(entry => <button type="button" key={entry.id} className={entry.id === selected?.id ? 'selected' : ''} onClick={() => setSelectedId(entry.id)}>
            <strong>{entry.name}</strong><span>{formatLabel(entry.format)} · {entry.fileIntegrationRules.length + entry.sftpApiRules.length} {entry.fileIntegrationRules.length + entry.sftpApiRules.length === 1 ? 'regla' : 'reglas'}</span></button>)}
            {!filtered.length && !query.isLoading && <p>No hay cuentas que coincidan.</p>}
          </div>
        </aside>
        <div className="dictionary-detail">{selected && <>
          <section className="card stock-panel"><div className="dictionary-title"><div><span className="stock-kicker">{formatLabel(selected.format)}</span><h2>{selected.name}</h2><p>{selected.brand?.brandName ?? 'Sin marca directa'} · {selected.active ? 'Cuenta habilitada' : 'Cuenta desactivada en este entorno'}</p></div><span className="dictionary-pill">{selected.observed ? 'Archivo verificado' : 'Estructura pendiente'}</span></div>
            {selected.observedArrival && <div className="dictionary-arrival"><small>Frecuencia de llegada observada · {selected.observedArrival.period} · {selected.observedArrival.timezone}</small><strong>{selected.observedArrival.summary}</strong></div>}
            {selected.observed ? <><div className="dictionary-facts"><div><small>Archivo de referencia</small><strong>{selected.observed.file}</strong></div><div><small>Separador</small><strong>{selected.observed.delimiter}</strong></div><div><small>Encabezado observado</small><strong>{selected.observed.hasHeader ? 'Sí' : 'No'}</strong></div><div><small>Columnas</small><strong>{selected.observed.columns.length}</strong></div></div>
              <p className="dictionary-note">{selected.observed.notes} Muestra revisada el {selected.observed.date}.</p>
              <div className="stock-table-wrap"><table><thead><tr><th>#</th><th>Campo observado</th><th>Uso</th></tr></thead><tbody>{selected.observed.columns.map((column, index) => <tr key={index}><td>{index + 1}</td><td><code>{column}</code></td><td>{column === 'stock' ? 'Existencias' : column === 'upc' ? 'Identificador de producto' : column === 'app_shop_id' ? 'Tienda' : column === 'unknown' ? 'Sin identificar' : 'Dato de origen'}</td></tr>)}</tbody></table></div>
            </> : <p>Esta cuenta aún no tiene una muestra verificada. Los patrones y mapeos configurados aparecen abajo; no se asumen nombres de columnas.</p>}
          </section>
          <section className="card stock-panel"><div className="stock-section-head"><span>02</span><div><h2>Frecuencias configuradas</h2><p>Horarios de ejecución en Tequila; no equivalen a la frecuencia de llegada del proveedor.</p></div></div>
            {!selected.fileIntegrationRules.length && !selected.sftpApiRules.length && <p>No hay reglas programadas para esta cuenta.</p>}
            {selected.fileIntegrationRules.map(rule => <div className="dictionary-schedule" key={rule.id}><div><strong>{rule.name}</strong><span>{kind[rule.kind] ?? rule.kind} · {rule.filePattern}</span></div><div><b>{rule.dailyTime ? `Diario ${rule.dailyTime}` : rule.intervalMinutes ? `Cada ${rule.intervalMinutes} min` : 'Manual'}</b><small>{rule.timezone} · {rule.active ? 'Activa' : 'En pausa'}</small></div></div>)}
            {selected.sftpApiRules.map(rule => <div className="dictionary-schedule" key={rule.id}><div><strong>SFTP → API · {rule.brand.brandName}</strong><span>Patrón: <code>{rule.fileRegex}</code></span></div><div><b>{rule.schedules.length} horarios</b><small>{rule.active ? 'Activa' : 'En pausa'} · MX</small></div>
              <div className="dictionary-times">{rule.schedules.map((schedule, index) => <span key={index}>{schedule.time} {schedule.mode}</span>)}</div>
            </div>)}
          </section>
          {selected.sftpApiRules.length > 0 && <section className="card stock-panel"><div className="stock-section-head"><span>03</span><div><h2>Mapeo SFTP → API</h2><p>Configuración guardada, independiente del formato observado.</p></div></div>
            {selected.sftpApiRules.map(rule => <div className="dictionary-mapping" key={rule.id}><h3>{rule.brand.brandName}</h3><p>Separador configurado: <code>{rule.delimiter}</code> · Encabezado configurado: {rule.hasHeader ? 'Sí' : 'No'} · Última lectura: {time(rule.lastReadAt)}</p>
              <div className="stock-table-wrap"><table><thead><tr><th>Destino</th><th>Columna configurada</th></tr></thead><tbody>{Object.entries(rule.mapping ?? {}).map(([key, value]) => <tr key={key}><td>{key}</td><td><code>{String(value)}</code></td></tr>)}</tbody></table></div></div>)}
          </section>}
        </>}</div>
      </div>
    </main></>;
}
