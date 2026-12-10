import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Topbar from '../../components/layout/Topbar';
import StatusBadge from '../../components/ui/StatusBadge';
import { autoFetchApi } from '../../api';
import './auto-fetch.css';

type FetchKind = 'stores' | 'menu';

interface FetchExecution {
  id: string;
  status: string;
  trigger: string;
  totalBrands: number;
  brandsSucceeded: number;
  totalShops: number;
  totalItems: number;
  progressPercent: number;
  currentBrand?: string;
  errorMessage?: string;
  createdAt: string;
  finishedAt?: string;
}

interface FetchBrand {
  id: string;
  brandName: string;
  brandId: string;
  kaType: 'KA' | 'CKA';
  active: boolean;
  manuallyIncluded: boolean;
  _count: { shops: number; items: number };
}

type CkaCandidate = Omit<FetchBrand, 'active' | 'manuallyIncluded'>;

interface FetchPool {
  id: string;
  kind: FetchKind;
  country: 'MX' | 'CO' | 'CR';
  name: string;
  active: boolean;
  executionHour: number;
  executionMinute: number;
  executionTimes: string[];
  timezone: string;
  nextRunAt: string;
  lastRunAt?: string;
  brands: FetchBrand[];
  kaBrands: FetchBrand[];
  ckaBrands: FetchBrand[];
  ckaCandidates: CkaCandidate[];
  executions: FetchExecution[];
}

const COUNTRY: Record<string, string> = { MX: 'México', CO: 'Colombia', CR: 'Costa Rica' };
const RUNNING_STATUSES = ['pending', 'running'];

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7"/><path d="m20 20-3.4-3.4"/>
  </svg>
);

const AutomationIcon = ({ kind }: { kind: FetchKind }) => kind === 'stores' ? (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M3 10h18l-1.5-5h-15z"/><path d="M5 10v9h14v-9M9 19v-5h6v5"/>
  </svg>
) : (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="m12 3-9 4.5 9 4.5 9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5l9 4.5 9-4.5"/>
  </svg>
);

const ChevronIcon = ({ expanded }: { expanded: boolean }) => (
  <svg className={expanded ? 'is-expanded' : ''} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="m5 7.5 5 5 5-5"/>
  </svg>
);

function nextAvailableTime(times: string[]) {
  for (let hour = 0; hour < 24; hour++) {
    const candidate = `${String(hour).padStart(2, '0')}:00`;
    if (!times.includes(candidate)) return candidate;
  }
  return null;
}

function apiError(error: unknown) {
  const response = error as { response?: { data?: { message?: string | string[] } } };
  const message = response.response?.data?.message;
  return Array.isArray(message) ? message.join(', ') : message ?? 'No se pudo completar la acción';
}

function formatDateTime(value: string | undefined, timezone: string) {
  if (!value) return 'Sin ejecuciones registradas';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Fecha no disponible';
  try {
    return new Intl.DateTimeFormat('es-MX', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(date);
  } catch {
    return date.toLocaleString('es-MX');
  }
}

function nextRunLabel(pool: FetchPool) {
  if (!pool.active) return 'Programación pausada';
  const nextRun = new Date(pool.nextRunAt);
  if (!Number.isFinite(nextRun.getTime()) || nextRun.getUTCFullYear() >= 9999) return 'Próxima ejecución pendiente';
  return `Próxima: ${formatDateTime(pool.nextRunAt, pool.timezone)}`;
}

function triggerLabel(trigger: string) {
  if (trigger === 'manual_brand') return 'Ejecución manual de marca';
  if (trigger === 'manual_pool') return 'Ejecución manual de país';
  if (trigger === 'scheduled') return 'Ejecución programada';
  return trigger.replaceAll('_', ' ');
}

function poolBrands(pool: FetchPool) {
  return [...pool.kaBrands, ...pool.ckaBrands];
}

export default function AutoFetchPage({ kind }: { kind: FetchKind }) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState<string>('');
  const [ckaSelection, setCkaSelection] = useState<Record<string, string>>({});
  const [brandSearch, setBrandSearch] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const title = kind === 'stores' ? 'Auto Stores Fetch' : 'Auto Menu Fetch';
  const description = kind === 'stores'
    ? 'Mantén actualizado el inventario de tiendas, ubicación y datos operativos de cada marca.'
    : 'Construye y refresca el catálogo global de UPC y appItemId que consumen las automatizaciones.';

  const { data: pools = [], isLoading } = useQuery<FetchPool[]>({
    queryKey: ['auto-fetch', kind],
    queryFn: () => autoFetchApi.listPools(kind).then(response => response.data),
    refetchInterval: query => {
      const data = query.state.data as FetchPool[] | undefined;
      return data?.some(pool => pool.executions.some(execution => RUNNING_STATUSES.includes(execution.status))) ? 4000 : 30_000;
    },
  });
  const action = useMutation({
    mutationFn: (request: () => Promise<unknown>) => request(),
    onSuccess: () => {
      setError('');
      setNotice('Cambio aplicado correctamente.');
      qc.invalidateQueries({ queryKey: ['auto-fetch', kind] });
    },
    onError: (err: unknown) => {
      setNotice('');
      setError(apiError(err));
    },
  });

  const allBrands = pools.flatMap(pool => poolBrands(pool));
  const activePools = pools.filter(pool => pool.active).length;
  const activeBrands = allBrands.filter(brand => brand.active).length;
  const totalShops = allBrands.reduce((sum, brand) => sum + brand._count.shops, 0);
  const totalItems = allBrands.reduce((sum, brand) => sum + brand._count.items, 0);
  const runningPools = pools.filter(pool => RUNNING_STATUSES.includes(pool.executions[0]?.status ?? '')).length;
  const failedPools = pools.filter(pool => pool.executions[0]?.status === 'failed').length;

  const brandTable = (pool: FetchPool, brands: FetchBrand[], running: boolean, isCka: boolean) => {
    const query = (brandSearch[pool.id] ?? '').trim().toLocaleLowerCase();
    const visibleBrands = brands.filter(brand => !query
      || `${brand.brandName} ${brand.brandId}`.toLocaleLowerCase().includes(query));

    if (visibleBrands.length === 0) {
      return <div className="auto-fetch-brand-empty">{query ? 'No hay marcas que coincidan con la búsqueda.' : 'No hay marcas en este grupo.'}</div>;
    }

    return (
      <div className="table-wrap auto-fetch-brand-table">
        <table>
          <thead><tr><th>Marca {isCka ? 'CKA' : 'KA'}</th><th>Brand ID</th><th>Cobertura</th><th>Programación</th><th>Acciones</th></tr></thead>
          <tbody>{visibleBrands.map(brand => <tr key={brand.id}>
            <td><strong>{brand.brandName}</strong></td>
            <td className="td-mono">{brand.brandId}</td>
            <td>
              <span className="auto-fetch-coverage"><strong>{brand._count.shops.toLocaleString()}</strong> tiendas</span>
              {kind === 'menu' && <span className="auto-fetch-coverage"><strong>{brand._count.items.toLocaleString()}</strong> ítems</span>}
            </td>
            <td><StatusBadge status={brand.active ? 'active' : 'inactive'} /></td>
            <td>
              <div className="auto-fetch-row-actions">
                <button className="btn btn-ghost btn-sm" disabled={action.isPending}
                  onClick={() => action.mutate(() => autoFetchApi.updateBrand(pool.id, brand.id, !brand.active))}>
                  {brand.active ? 'Pausar' : 'Reanudar'}
                </button>
                {!running ? <button className="btn btn-primary btn-sm" disabled={action.isPending}
                  onClick={() => action.mutate(() => autoFetchApi.runBrand(pool.id, brand.id))}>
                  Ejecutar
                </button> : <button className="btn btn-danger btn-sm" disabled={action.isPending}
                  onClick={() => action.mutate(() => autoFetchApi.stopBrand(pool.id, brand.id))}>
                  Detener
                </button>}
                {isCka && <button className="btn btn-ghost btn-sm auto-fetch-remove" disabled={action.isPending} onClick={() => {
                  if (window.confirm(`¿Quitar ${brand.brandName} del pool CKA?`)) action.mutate(() => autoFetchApi.removeCkaBrand(pool.id, brand.id));
                }}>Quitar</button>}
              </div>
            </td>
          </tr>)}</tbody>
        </table>
      </div>
    );
  };

  return (
    <>
      <Topbar breadcrumb={[{ label: title }]} />
      <main className="main-content auto-fetch-page">
        <section className="auto-fetch-hero">
          <div className="auto-fetch-hero-copy">
            <div className="auto-fetch-hero-icon"><AutomationIcon kind={kind} /></div>
            <div>
              <span className="auto-fetch-eyebrow">Automatización de catálogo</span>
              <h1>{title}</h1>
              <p>{description}</p>
            </div>
          </div>
          <nav className="auto-fetch-mode-switch" aria-label="Cambiar tipo de sincronización">
            <Link className={kind === 'stores' ? 'is-active' : ''} to="/integrations/auto-stores-fetch">Tiendas</Link>
            <Link className={kind === 'menu' ? 'is-active' : ''} to="/integrations/auto-menu-fetch">Menú</Link>
          </nav>
        </section>

        <section className="auto-fetch-summary" aria-label="Resumen de automatización">
          <article className="auto-fetch-stat">
            <span>Países activos</span>
            <strong>{activePools}<small> / {pools.length}</small></strong>
            <p>{activePools === pools.length && pools.length > 0 ? 'Cobertura completa' : 'Revisa los países pausados'}</p>
          </article>
          <article className="auto-fetch-stat">
            <span>Marcas habilitadas</span>
            <strong>{activeBrands}<small> / {allBrands.length}</small></strong>
            <p>KA automáticas + CKA manuales</p>
          </article>
          <article className="auto-fetch-stat">
            <span>{kind === 'stores' ? 'Tiendas cubiertas' : 'Catálogo disponible'}</span>
            <strong>{(kind === 'stores' ? totalShops : totalItems).toLocaleString()}</strong>
            <p>{kind === 'stores' ? 'Tiendas entre todos los pools' : `${totalShops.toLocaleString()} tiendas de referencia`}</p>
          </article>
          <article className={`auto-fetch-stat ${runningPools ? 'is-running' : failedPools ? 'has-issues' : ''}`}>
            <span>Estado operativo</span>
            <strong>{runningPools ? `${runningPools} en curso` : failedPools ? `${failedPools} con error` : 'En espera'}</strong>
            <p>{runningPools ? 'Actualización automática cada 4 s' : failedPools ? 'Revisa la última ejecución' : 'Sin ejecuciones activas'}</p>
          </article>
        </section>

        <aside className="auto-fetch-guide">
          <div className="auto-fetch-guide-mark">i</div>
          <div>
            <strong>Cómo funciona</strong>
            <p>
              Las marcas KA se incluyen automáticamente y las CKA se agregan manualmente por país. Pausar evita futuras ejecuciones; detener solicita una cancelación segura del proceso en curso.
              {kind === 'menu' && ' Cada marca conserva un catálogo único: los ítems no se duplican por tienda.'}
            </p>
          </div>
        </aside>

        {notice && <div className="auto-fetch-feedback is-success">{notice}<button aria-label="Cerrar confirmación" onClick={() => setNotice('')}>×</button></div>}
        {error && <div className="auto-fetch-feedback is-error">{error}<button aria-label="Cerrar error" onClick={() => setError('')}>×</button></div>}
        {isLoading && <div className="auto-fetch-loading">Cargando configuración por país…</div>}
        {!isLoading && pools.length === 0 && <div className="auto-fetch-empty">
          <AutomationIcon kind={kind} />
          <h2>No hay países configurados</h2>
          <p>Los pools aparecerán aquí cuando exista una configuración para esta automatización.</p>
        </div>}

        <div className="auto-fetch-pools">
          {pools.map(pool => {
            const latest = pool.executions[0];
            const running = !!latest && RUNNING_STATUSES.includes(latest.status);
            const time = `${String(pool.executionHour).padStart(2, '0')}:${String(pool.executionMinute).padStart(2, '0')}`;
            const executionTimes = pool.executionTimes?.length ? pool.executionTimes : [time];
            const managedBrands = poolBrands(pool);
            const poolActiveBrands = managedBrands.filter(brand => brand.active).length;
            const poolShops = managedBrands.reduce((sum, brand) => sum + brand._count.shops, 0);
            const poolItems = managedBrands.reduce((sum, brand) => sum + brand._count.items, 0);
            const isExpanded = expanded === pool.id;
            const progress = Math.min(100, Math.max(0, latest?.progressPercent ?? 0));

            return (
              <section className={`auto-fetch-pool ${pool.active ? '' : 'is-paused'}`} key={pool.id}>
                <header className="auto-fetch-pool-header">
                  <div className="auto-fetch-country">
                    <span className="auto-fetch-country-code">{pool.country}</span>
                    <div>
                      <div className="auto-fetch-country-heading">
                        <h2>{COUNTRY[pool.country]}</h2>
                        <StatusBadge status={pool.active ? 'active' : 'inactive'} />
                      </div>
                      <p>{pool.timezone}</p>
                    </div>
                  </div>
                  <div className="auto-fetch-pool-actions">
                    <button className="btn btn-ghost btn-sm" disabled={action.isPending}
                      onClick={() => action.mutate(() => autoFetchApi.updatePool(pool.id, { active: !pool.active }))}>
                      {pool.active ? 'Pausar programación' : 'Reanudar programación'}
                    </button>
                    {!running ? <button className="btn btn-primary btn-sm" disabled={action.isPending}
                      onClick={() => action.mutate(() => autoFetchApi.runPool(pool.id))}>
                      Ejecutar ahora
                    </button> : <button className="btn btn-danger btn-sm" disabled={action.isPending}
                      onClick={() => action.mutate(() => autoFetchApi.stopPool(pool.id))}>
                      Detener ejecución
                    </button>}
                  </div>
                </header>

                <div className="auto-fetch-pool-metrics">
                  <div><span>Marcas</span><strong>{managedBrands.length}</strong><small>{pool.kaBrands.length} KA · {pool.ckaBrands.length} CKA</small></div>
                  <div><span>Habilitadas</span><strong>{poolActiveBrands}</strong><small>{managedBrands.length - poolActiveBrands} pausadas</small></div>
                  <div><span>Tiendas</span><strong>{poolShops.toLocaleString()}</strong><small>cobertura registrada</small></div>
                  {kind === 'menu' && <div><span>Ítems únicos</span><strong>{poolItems.toLocaleString()}</strong><small>catálogo consolidado</small></div>}
                </div>

                <div className="auto-fetch-schedule">
                  <div className="auto-fetch-schedule-copy">
                    <span>Programación</span>
                    <strong>{nextRunLabel(pool)}</strong>
                    <small>Última ejecución: {formatDateTime(pool.lastRunAt, pool.timezone)}</small>
                  </div>
                  <div className="auto-fetch-schedule-editor">
                    {kind === 'menu' ? <>
                      <div className="auto-fetch-times">
                        {executionTimes.map((executionTime, index) => (
                          <label className="auto-fetch-time" key={`${executionTime}-${index}`}>
                            <span className="sr-only">Horario {index + 1}</span>
                            <input className="form-input" type="time" value={executionTime} aria-label={`Horario ${index + 1}`}
                              disabled={action.isPending}
                              onChange={event => {
                                if (!event.target.value) return;
                                const next = executionTimes.map((value, current) => current === index ? event.target.value : value);
                                action.mutate(() => autoFetchApi.updatePool(pool.id, { executionTimes: next }));
                              }} />
                            <button type="button" aria-label={`Quitar horario ${executionTime}`}
                              disabled={executionTimes.length === 1 || action.isPending}
                              onClick={() => action.mutate(() => autoFetchApi.updatePool(pool.id, {
                                executionTimes: executionTimes.filter((_, current) => current !== index),
                              }))}>×</button>
                          </label>
                        ))}
                      </div>
                      <button className="btn btn-ghost btn-sm" disabled={executionTimes.length >= 24 || action.isPending}
                        onClick={() => {
                          const additional = nextAvailableTime(executionTimes);
                          if (additional) action.mutate(() => autoFetchApi.updatePool(pool.id, { executionTimes: [...executionTimes, additional] }));
                        }}>+ Agregar horario</button>
                    </> : <label className="auto-fetch-single-time">
                      <span>Hora diaria</span>
                      <input className="form-input" type="time" value={time} disabled={action.isPending}
                        onChange={event => {
                          if (!event.target.value) return;
                          const [executionHour, executionMinute] = event.target.value.split(':').map(Number);
                          action.mutate(() => autoFetchApi.updatePool(pool.id, { executionHour, executionMinute }));
                        }} />
                    </label>}
                    <small>Los cambios se guardan al seleccionar un horario.</small>
                  </div>
                </div>

                {latest && <div className={`auto-fetch-execution ${running ? 'is-running' : ''} ${latest.status === 'failed' ? 'has-error' : ''}`}>
                  <div className="auto-fetch-execution-head">
                    <div>
                      <span>Última ejecución</span>
                      <strong><StatusBadge status={latest.status} /> {latest.currentBrand || triggerLabel(latest.trigger)}</strong>
                    </div>
                    <div className="auto-fetch-execution-date">
                      <strong>{progress}%</strong>
                      <span>{formatDateTime(latest.createdAt, pool.timezone)}</span>
                    </div>
                  </div>
                  <div className="auto-fetch-progress" aria-label={`Progreso ${progress}%`}>
                    <div style={{ width: `${progress}%` }} />
                  </div>
                  <div className="auto-fetch-execution-results">
                    <span><strong>{latest.brandsSucceeded}</strong> / {latest.totalBrands} marcas</span>
                    <span><strong>{latest.totalShops.toLocaleString()}</strong> tiendas</span>
                    {kind === 'menu' && <span><strong>{latest.totalItems.toLocaleString()}</strong> ítems</span>}
                  </div>
                  {latest.errorMessage && <div className="auto-fetch-execution-error">{latest.errorMessage}</div>}
                </div>}

                <button className="auto-fetch-manage-toggle" aria-expanded={isExpanded}
                  onClick={() => setExpanded(isExpanded ? '' : pool.id)}>
                  <span>{isExpanded ? 'Ocultar administración de marcas' : 'Administrar marcas'}</span>
                  <ChevronIcon expanded={isExpanded} />
                </button>

                {isExpanded && <div className="auto-fetch-brand-management">
                  <div className="auto-fetch-brand-toolbar">
                    <div>
                      <h3>Marcas del pool</h3>
                      <p>Pausa, ejecuta o detén marcas de forma individual.</p>
                    </div>
                    <div className="search-wrap auto-fetch-brand-search">
                      <SearchIcon />
                      <input value={brandSearch[pool.id] ?? ''} placeholder="Buscar marca o Brand ID…"
                        aria-label={`Buscar marcas de ${COUNTRY[pool.country]}`}
                        onChange={event => setBrandSearch(current => ({ ...current, [pool.id]: event.target.value }))} />
                    </div>
                  </div>
                  <section className="auto-fetch-brand-section">
                    <div className="auto-fetch-brand-section-title">
                      <div><span className="auto-fetch-brand-kind">KA</span><div><h4>Marcas automáticas</h4><p>Se incorporan por clasificación y no requieren alta manual.</p></div></div>
                      <strong>{pool.kaBrands.length}</strong>
                    </div>
                    {brandTable(pool, pool.kaBrands, running, false)}
                  </section>
                  <section className="auto-fetch-brand-section">
                    <div className="auto-fetch-brand-section-title">
                      <div><span className="auto-fetch-brand-kind is-cka">CKA</span><div><h4>Marcas manuales</h4><p>Agrega únicamente las marcas que deban formar parte de este pool.</p></div></div>
                      <strong>{pool.ckaBrands.length}</strong>
                    </div>
                    <div className="auto-fetch-add-cka">
                      <select className="form-select" value={ckaSelection[pool.id] ?? ''}
                        aria-label={`Agregar marca CKA a ${COUNTRY[pool.country]}`}
                        onChange={event => setCkaSelection(current => ({ ...current, [pool.id]: event.target.value }))}>
                        <option value="">Selecciona una marca CKA…</option>
                        {pool.ckaCandidates.map(brand => <option key={brand.id} value={brand.id}>{brand.brandName} · {brand.brandId}</option>)}
                      </select>
                      <button className="btn btn-primary btn-sm" disabled={!ckaSelection[pool.id] || action.isPending} onClick={() => {
                        const brandId = ckaSelection[pool.id];
                        action.mutate(() => autoFetchApi.addCkaBrand(pool.id, brandId));
                        setCkaSelection(current => ({ ...current, [pool.id]: '' }));
                      }}>+ Agregar CKA</button>
                    </div>
                    {brandTable(pool, pool.ckaBrands, running, true)}
                  </section>
                </div>}
              </section>
            );
          })}
        </div>
      </main>
    </>
  );
}
