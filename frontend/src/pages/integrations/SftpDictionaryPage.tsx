import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import Topbar from '../../components/layout/Topbar';
import { fileIntegrationsApi } from '../../api';
import { dateTime, formatName, formatsOf } from './sftp-dictionary.types';
import type { Entry, Family, Format, Variant } from './sftp-dictionary.types';
import './stock-dictionary.css';
import './sftp-dictionary.css';

const number = (n: number) => n.toLocaleString('es-MX');
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
function status(e: Entry) {
  if (!e.snapshot) return 'Pendiente de inspección';
  switch (e.snapshot.status) {
    case 'empty':
      return 'Sin archivos de datos';
    case 'disabled':
      return 'Cuenta desactivada al inspeccionar';
    case 'unavailable':
      return 'SFTP inaccesible al inspeccionar';
    case 'partial':
      return 'Inspección parcial';
    default:
      return 'Directorio inspeccionado';
  }
}
function Structure({ v, index, reference }: { v: Variant; index: number; reference?: Variant }) {
  return (
    <details className="sftp-variant" open={index === 0}>
      <summary>
        <strong>{formatName[v.format]}</strong>
        {v.sheet && <> · Hoja {v.sheet}</>} · {v.columns.length ? v.columns.length + ' columnas · ' : ''}
        {v.examples.length} {v.examples.length === 1 ? 'muestra' : 'muestras'}
      </summary>
      <p>{v.reason}</p>
      <dl className="sftp-facts">
        <div>
          <dt>Separador</dt>
          <dd>
            {v.sheet
              ? 'Celdas de Excel'
              : v.delimiter === '\t'
                ? 'Tabulación'
                : (v.delimiter ?? 'Por verificar')}
          </dd>
        </div>
        <div>
          <dt>Encabezado</dt>
          <dd>{v.hasHeader === null ? 'Por verificar' : v.hasHeader ? 'Sí' : 'Sin encabezado'}</dd>
        </div>
        <div>
          <dt>Codificación o contenedor</dt>
          <dd>{v.encoding ?? 'Por verificar'}</dd>
        </div>
        <div>
          <dt>Filas examinadas</dt>
          <dd>{number(v.rows)}</dd>
        </div>
      </dl>
      {v.columns.length > 0 && (
        <div className="stock-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Posición</th>
                <th>{v.hasHeader === false ? 'Campo por posición' : 'Campo observado'}</th>
                {reference && <th>Campo en YZAPromoProd</th>}
                <th>Valores observados</th>
              </tr>
            </thead>
            <tbody>
              {v.columns.map((c, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>{c.name ? <code>{c.name}</code> : 'Sin identificar'}</td>
                  {reference && <td><code>{reference.columns[i]?.name ?? '—'}</code></td>}
                  <td>{c.types.join(', ') || 'Sin datos'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="sftp-evidence">
        <summary>Archivos de muestra ({v.examples.length})</summary>
        {v.examples.map((e) => (
          <p key={e.file + (e.sheet ?? '')}>
            <code>{e.file}</code>
            {e.sheet && <> · Hoja {e.sheet}</>} · {number(e.size)} bytes · {dateTime(e.mtime, 'UTC')} UTC
          </p>
        ))}
      </details>
    </details>
  );
}
function FamilyView({ family: f, accountName, promoReference }: { family: Family; accountName: string; promoReference?: Variant }) {
  const h = f.frequency;
  const interval =
    h.medianMinutes === null
      ? 'Evidencia insuficiente'
      : h.medianMinutes < 60
        ? number(h.medianMinutes) + ' min'
        : number(Math.round((h.medianMinutes / 60) * 10) / 10) + ' h';
  return (
    <div>
      <h3 className="sftp-pattern">{f.pattern}</h3>
      <p>
        {number(f.count)} archivos en el listado · {f.variants.length}{' '}
        {f.variants.length === 1 ? 'estructura mostrada' : 'estructuras mostradas'}
      </p>
      <h4>Frecuencia observada</h4>
      <dl className="sftp-facts">
        <div>
          <dt>Intervalo mediano{h.byStore ? ' por tienda' : ''}</dt>
          <dd>{interval}</dd>
        </div>
        <div>
          <dt>Días con registros</dt>
          <dd>{number(h.days)}</dd>
        </div>
        <div>
          <dt>Primer registro del período</dt>
          <dd>{dateTime(h.from, h.timezone)}</dd>
        </div>
        <div>
          <dt>Última modificación</dt>
          <dd>{dateTime(h.to, h.timezone)}</dd>
        </div>
      </dl>
      <p className="text-muted">
        Zona {h.timezone}. Cálculo sobre {number(h.intervals)} intervalos entre modificaciones de los archivos
        disponibles, hasta 30 días hacia atrás desde el último. Una edición posterior puede cambiar la hora.
      </p>
      {h.hours.length > 0 && <p>Horas con modificaciones · {h.hours.map((t) => t + ':00').join(', ')}</p>}
      {h.namedDaily && (
        <p>
          <strong>{number(h.namedDaily.median)} lotes por tienda y día</strong> según las fechas y lotes del
          nombre. Mediana sobre {number(h.namedDaily.groups)} combinaciones de tienda y día en{' '}
          {number(h.namedDaily.days)} días.
        </p>
      )}
      <h4>Estructuras encontradas</h4>
      <p className="text-muted">
        {f.variants.some(v => v.format === 'didi_promotions') || /promo|oferta|offer/i.test(f.pattern)
          ? 'Las promociones se comparan con el CSV de YZAPromoProd. Tiene 14 campos separados por barra vertical (|). Se admiten nombres equivalentes y archivos sin encabezado cuando coinciden el orden y los tipos de datos.'
          : 'Para precios y stock se comprueba la plantilla de seis campos. Los esquemas sin referencia suficiente quedan por verificar.'}
      </p>
      {f.variants.map((v, i) => (
        <Structure key={i} v={v} index={i} reference={v.format === 'didi_promotions' ? promoReference : undefined} />
      ))}
      {accountName === 'Cencosud' && f.pattern.startsWith('DJ_PVP_DIDI_') && (
        <details className="sftp-evidence">
          <summary>Referencia documentada de Cencosud · 2 de diciembre de 2026</summary>
          <p>
            En la muestra DJ_PVP_DIDI_02122026_164829_0103.csv se identificaron UPC en la columna 2, código
            interno en la 3, tienda en la 4, stock en la 8 y precio en la 10. Es una referencia histórica para
            la variante de 12 columnas sin encabezado.
          </p>
        </details>
      )}
    </div>
  );
}
function Configuration({ entry: e }: { entry: Entry }) {
  const observed = e.snapshot?.schedules;
  const current = [
    ...e.fileIntegrationRules.map((r) => ({
      name: r.name,
      pattern: r.filePattern,
      active: r.active,
      timezone: r.timezone,
      when: r.stockRunTimes?.length
        ? r.stockRunTimes.join(', ')
        : r.dailyTime
          ? 'Diario ' + r.dailyTime
          : r.intervalMinutes
            ? 'Cada ' + r.intervalMinutes + ' min'
            : 'Manual',
    })),
    ...e.offerMenuUploadRules.map((r) => ({
      name: r.name,
      pattern: r.filePattern,
      active: r.active,
      timezone: r.timezone,
      when: r.scheduleHours.map((h) => String(h).padStart(2, '0') + ':00').join(', ') || 'Manual',
    })),
    ...e.sftpApiRules.map((r) => ({
      name: 'SFTP → API · ' + r.brand.brandName,
      pattern: r.fileRegex,
      active: r.active,
      timezone: 'America/Mexico_City',
      when: r.schedules.map((s) => s.time + ' ' + s.mode).join(', ') || 'Manual',
    })),
  ];
  const rules = observed ?? current;
  return (
    <section className="card stock-panel">
      <h2>Frecuencia configurada en Tequila</h2>
      <p>
        {observed
          ? 'Programación registrada en el entorno de origen al inspeccionarlo.'
          : 'Configuración actual de este entorno.'}
      </p>
      {rules.length === 0 ? (
        <p>Sin reglas de procesamiento programadas.</p>
      ) : (
        rules.map((r, i) => (
          <div className="dictionary-schedule" key={i}>
            <div>
              <strong>{r.name}</strong>
              <code>{r.pattern}</code>
            </div>
            <div>
              <b>{r.when}</b>
              <small>
                {r.timezone} · {r.active ? 'Activa' : 'En pausa'}
              </small>
            </div>
          </div>
        ))
      )}
      {e.sftpApiRules.length > 0 && (
        <details>
          <summary>Mapeo SFTP → API en este entorno</summary>
          {e.sftpApiRules.map((r) => (
            <div key={r.id} className="dictionary-mapping">
              <h3>{r.brand.brandName}</h3>
              <p>
                Separador configurado {r.delimiter} · {r.hasHeader ? 'Con encabezado' : 'Sin encabezado'}
              </p>
              <div className="stock-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Destino</th>
                      <th>Columna configurada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(r.mapping ?? {}).map(([k, v]) => (
                      <tr key={k}>
                        <td>{k}</td>
                        <td>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
export default function SftpDictionaryPage() {
  const query = useQuery<Entry[]>({
    queryKey: ['sftp-dictionary'],
    queryFn: () => fileIntegrationsApi.dictionary().then((r) => r.data),
    staleTime: 60_000,
  });
  const [search, setSearch] = useState(''),
    [format, setFormat] = useState<Format | 'all'>('all'),
    [selected, setSelected] = useState(''),
    [familyKey, setFamilyKey] = useState('');
  const entries = query.data ?? [],
    needle = normalize(search.trim());
  const promoReference = entries.find(e => e.name === 'YZAPromoProd')?.snapshot?.families
    ?.filter(f => /^promocionesdidi_.*\.csv$/i.test(f.pattern))
    .flatMap(f => f.variants)
    .find(v => v.format === 'didi_promotions' && v.hasHeader === true);
  const filtered = entries
    .map((e) => {
      const accountMatch = normalize([e.name, e.brand?.brandName].join(' ')).includes(needle);
      const families = (e.snapshot?.families ?? [])
        .map((f) => format === 'all' ? f : { ...f, variants: f.variants.filter((v) => v.format === format) })
        .filter((f) => (format === 'all' || f.variants.length > 0) &&
          (accountMatch ||
            normalize(
              [f.pattern, ...f.variants.flatMap((v) => v.columns.map((c) => c.name ?? ''))].join(' '),
            ).includes(needle)),
      );
      return {
        e,
        families,
        visible:
          families.length > 0 ||
          (accountMatch &&
            !e.snapshot?.families?.length &&
            (format === 'all' || format === 'unverified')),
      };
    })
    .filter((r) => r.visible);
  const choice =
    filtered.find((r) => r.e.id === selected) ?? filtered.find((r) => r.e.name === 'Soriana') ?? filtered[0];
  const e = choice?.e,
    family = choice?.families.find((f) => f.pattern === familyKey) ?? choice?.families[0];
  return (
    <>
      <Topbar breadcrumb={[{ label: 'Integraciones' }, { label: 'Diccionario SFTP' }]} />
      <main className="main-content stock-page">
        <header className="stock-heading">
          <div>
            <h1>Diccionario SFTP</h1>
            <p>Explora los archivos de cada cuenta, su estructura y sus horarios.</p>
          </div>
          <Link className="btn btn-secondary" to="/integrations/stock-control">
            Control de stock
          </Link>
        </header>
        {query.isLoading && <p role="status">Cargando diccionario…</p>}
        {query.isError && (
          <div role="alert">
            No se pudo cargar el diccionario.{' '}
            <button className="btn btn-ghost" onClick={() => void query.refetch()}>
              Reintentar
            </button>
          </div>
        )}
        {query.data && (
          <div className="dictionary-grid">
            <aside className="card dictionary-list">
              <h2>Cuentas SFTP</h2>
              <label>
                Buscar cuenta, archivo o campo
                <input
                  type="search"
                  value={search}
                  onChange={(ev) => setSearch(ev.target.value)}
                  placeholder="Ej. Soriana, inventario o UPC"
                />
              </label>
              <label>
                Formato
                <select
                  className="form-select"
                  value={format}
                  onChange={(ev) => setFormat(ev.target.value as typeof format)}
                >
                  <option value="all">Todos los formatos</option>
                  {Object.entries(formatName).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {filtered.length} de {entries.length} cuentas
              </small>
              <div className="dictionary-options">
                {filtered.map(({ e: a, families }) => (
                  <button
                    type="button"
                    key={a.id}
                    aria-pressed={a.id === e?.id}
                    className={a.id === e?.id ? 'selected' : ''}
                    onClick={() => {
                      setSelected(a.id);
                      setFamilyKey('');
                    }}
                  >
                    <strong>{a.name}</strong>
                    <span>
                      {families.length
                        ? families.length +
                          ' familias · ' +
                          formatsOf(families)
                            .map((value) => formatName[value])
                            .join(' / ')
                        : status(a)}
                    </span>
                  </button>
                ))}
              </div>
            </aside>
            <div className="dictionary-detail">
              {e ? (
                <>
                  <section className="card stock-panel">
                    <h2>{e.name}</h2>
                    <p>
                      {[e.brand?.brandName, status(e)].filter(Boolean).join(' · ')}
                      {e.snapshot ? ' · Revisado ' + dateTime(e.snapshot.checkedAt, 'UTC') + ' UTC' : ''}
                    </p>
                    {e.snapshot?.lastAttempt && (
                      <p role="status">
                        Último intento · {dateTime(e.snapshot.lastAttempt.checkedAt, 'UTC')} UTC ·{' '}
                        {e.snapshot.lastAttempt.status === 'disabled'
                          ? 'cuenta desactivada'
                          : 'conexión no disponible'}
                        . Se muestra la última inspección completada.
                      </p>
                    )}
                    {e.snapshot?.directories && (
                      <details className="sftp-evidence">
                        <summary>Alcance de la inspección</summary>
                        <p>Carpetas revisadas · {e.snapshot.directories.join(', ')}</p>
                        <p>
                          {number(e.snapshot.skipped ?? 0)} entradas fuera del inventario de datos (archivos
                          operativos, temporales, ocultos o enlaces). Se inspeccionan muestras de distintos
                          tamaños y fechas por familia.
                        </p>
                        {e.snapshot.limits?.map((t) => (
                          <p key={t}>{t}</p>
                        ))}
                      </details>
                    )}
                    {family ? (
                      <>
                        <label className="sftp-family-label">
                          Familia de archivos
                          <select
                            className="form-select"
                            value={family.pattern}
                            onChange={(ev) => setFamilyKey(ev.target.value)}
                          >
                            {choice.families.map((f) => (
                              <option key={f.pattern} value={f.pattern}>
                                {f.pattern} · {number(f.count)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <FamilyView key={e.id + family.pattern} family={family} accountName={e.name} promoReference={promoReference} />
                      </>
                    ) : (
                      <p>
                        {e.snapshot?.status === 'empty'
                          ? 'No se encontraron archivos de datos en las carpetas revisadas.'
                          : 'Sin muestra disponible para determinar estructura y frecuencia.'}
                      </p>
                    )}
                  </section>
                  <Configuration entry={e} />
                </>
              ) : (
                <section className="card stock-panel">Sin coincidencias para la búsqueda.</section>
              )}
            </div>
          </div>
        )}
      </main>
    </>
  );
}
