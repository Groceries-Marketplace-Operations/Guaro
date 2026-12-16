import { useMemo, useState } from 'react';
import { normalize } from './catalog';
import type { Outcome, Result } from './catalog';
import { download } from './export';
import type { Report } from './history';

const labels: Record<Outcome, string> = {
  VALIDA: 'Válida', INVALIDA: 'Fuera de lista', CORRECT: 'Correcta',
  MISPLACED: 'Mover', SIN_RESULTADO: 'Sin respuesta',
};
const fmt = (n: number) => n.toLocaleString('es-MX');
const pageSize = 25;
const categoryOf = (r: Result) => r.CategoriaSugerida || r.CategoriaActual;

function Distribution({ rows, onSelect }: { rows: Result[]; onSelect: (category: string) => void }) {
  if (!rows.length) return null;
  const origins = new Map<string, number>(), destinations = new Map<string, number>();
  const confidence = new Map([['Menos de 80%', 0], ['80–89%', 0], ['90–94%', 0], ['95–100%', 0]]);
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const r of rows) {
    add(origins, r.CategoriaActual || 'Sin categoría');
    add(destinations, r.CategoriaSugerida);
    const n = Number(r.Confianza);
    add(confidence, n < 80 ? 'Menos de 80%' : n < 90 ? '80–89%' : n < 95 ? '90–94%' : '95–100%');
  }
  const bars = (title: string, data: Map<string, number>) => {
    const values = Array.from(data);
    if (data !== confidence) values.sort((a, b) => b[1] - a[1]);
    const max = Math.max(...data.values());
    return <div><h3>{title}</h3>
      {values.slice(0, 8).map(([label, n]) => {
        const children = <><span>{label}</span><meter value={n} max={max} /><strong>{fmt(n)}</strong></>;
        return data === destinations
          ? <button key={label} onClick={() => onSelect(label)}>{children}</button>
          : <div key={label}>{children}</div>;
      })}
    </div>;
  };
  return <details className="che-ranks">
    <summary>Distribución de los cambios sugeridos</summary>
    <div>{bars('Categoría de origen', origins)}{bars('Categoría sugerida', destinations)}{bars('Confianza', confidence)}</div>
  </details>;
}

export default function Results({ report, onReview }: { report: Report; onReview: (id: string) => void }) {
  const { rows, usage, reviewed } = report;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [exportError, setExportError] = useState(false);
  const moves = useMemo(() => rows.filter(r => r.Resultado === 'MISPLACED'), [rows]);
  const categories = useMemo(() => [...new Set(rows.map(categoryOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [rows]);
  const correct = rows.filter(r => r.Resultado === (usage ? 'CORRECT' : 'VALIDA')).length;
  const pending = rows.filter(r => r.Revisar === 'Sí' && !reviewed.has(r.ID)).length;
  const unresolved = rows.filter(r => r.Resultado === 'SIN_RESULTADO').length;
  const discarded = rows.filter(r => r.DescartadoEnVerificacion === 'Sí').length;
  const percent = (100 * correct / rows.length).toLocaleString('es-MX', { maximumFractionDigits: 1 });

  const filtered = useMemo(() => {
    const q = normalize(query);
    return rows.filter(r => {
      if (category && categoryOf(r) !== category) return false;
      if (q && !normalize(r.Producto).includes(q) && !normalize(r.ID).includes(q)) return false;
      switch (filter) {
        case 'all': return true;
        case 'pending': return r.Revisar === 'Sí' && !reviewed.has(r.ID);
        case 'reviewed': return reviewed.has(r.ID);
        case 'cat': return r.Resultado === 'MISPLACED' && r.CategoriaActual !== r.CategoriaSugerida;
        case 'sub': return r.Resultado === 'MISPLACED' && r.CategoriaActual === r.CategoriaSugerida;
        default: return r.Resultado === filter;
      }
    });
  }, [rows, filter, category, query, reviewed]);
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const start = current * pageSize;
  const selectFilter = (value: string, cat = '') => {
    setFilter(value); setQuery(''); setCategory(cat); setPage(0);
  };
  const save = (kind: Parameters<typeof download>[0]) => {
    setExportError(false);
    try { download(kind, rows, reviewed); } catch { setExportError(true); }
  };
  const metrics = [
    { id: 'all', text: 'Productos', n: rows.length },
    { id: usage ? 'CORRECT' : 'VALIDA', text: (usage ? 'Correctos' : 'Pares válidos') + ' · ' + percent + '%', n: correct },
    { id: usage ? 'MISPLACED' : 'INVALIDA', text: usage ? 'Cambios sugeridos' : 'Fuera de lista', n: usage ? moves.length : rows.length - correct },
    { id: 'pending', text: 'Por revisar', n: pending },
  ];
  return <>
    <div className="che-metrics">
      {metrics.map(item => <button className="che-card" key={item.id} aria-pressed={filter === item.id && !query && !category}
        onClick={() => selectFilter(item.id)}>
        <span>{item.text}</span><strong>{fmt(item.n)}</strong>
      </button>)}
    </div>
    <section className="che-card che-results">
      <div className="che-row che-results-head">
        <h2>Resultados</h2>
        <div className="che-actions">
          {usage && <button className="btn btn-ghost" disabled={!moves.length} onClick={() => save('move')}>Cambios ({fmt(moves.length)})</button>}
          <button className="btn btn-ghost" disabled={!pending} onClick={() => save('review')}>Por revisar ({fmt(pending)})</button>
          <button className="btn btn-primary" onClick={() => save('all')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" /></svg>
            Excel completo
          </button>
        </div>
      </div>
      {exportError && <p className="che-error" role="alert">No se pudo generar el Excel. Intenta usar un archivo más pequeño.</p>}
      {usage && <div className="che-analysis">
        <p>{fmt(usage.calls)} {usage.calls === 1 ? 'llamada' : 'llamadas'} · {fmt(usage.input + usage.output)} tokens · {fmt(discarded)} {discarded === 1 ? 'cambio descartado' : 'cambios descartados'} en la verificación · {fmt(unresolved)} sin respuesta</p>
        <Distribution rows={moves} onSelect={c => selectFilter('MISPLACED', c)} />
      </div>}
      <div className="che-filters">
        <input type="search" placeholder="Buscar por producto o ID" aria-label="Buscar por producto o ID" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} />
        <select value={category} aria-label="Categoría final" onChange={e => { setCategory(e.target.value); setPage(0); }}>
          <option value="">Todas las categorías</option>
          {categories.map(c => <option key={c}>{c}</option>)}
        </select>
        <select value={filter} aria-label="Filtrar resultados" onChange={e => { setFilter(e.target.value); setPage(0); }}>
          <option value="all">Todos los resultados</option>
          <option value="pending">Por revisar</option>
          <option value="reviewed">Revisados</option>
          {usage ? <>
            <option value="CORRECT">Correctos</option><option value="MISPLACED">Cambios sugeridos</option>
            <option value="cat">Cambio de categoría</option><option value="sub">Solo subcategoría</option>
            <option value="SIN_RESULTADO">Sin respuesta</option>
          </> : <><option value="VALIDA">Pares válidos</option><option value="INVALIDA">Fuera de lista</option></>}
        </select>
        <button className="btn btn-ghost" onClick={() => selectFilter('all')}>Limpiar</button>
      </div>
      <div className="che-table" key={[current, filter, category, query].join('|')}>
        <table>
          <thead><tr><th>Producto</th><th>Ubicación actual</th>{usage && <th>Sugerencia</th>}<th>Resultado</th><th>Motivo</th><th>Revisado</th></tr></thead>
          <tbody>
            {filtered.slice(start, start + pageSize).map(r => <tr key={r.ID}>
              <td><strong>{r.Producto}</strong><small>ID {r.ID}</small></td>
              <td data-label="Ubicación actual">{r.CategoriaActual || '—'}<small>{r.SubcategoriaActual || '—'}</small></td>
              {usage && <td data-label="Sugerencia">{r.CategoriaSugerida || '—'}<small>{r.SubcategoriaSugerida}</small></td>}
              <td><span className={'che-status che-' + r.Resultado}>{labels[r.Resultado]}</span>
                {r.Confianza !== '' && <small>{r.Confianza}% de confianza</small>}</td>
              <td>{r.Motivo}{r.MotivoRevision && <small className="che-reason">{r.MotivoRevision}</small>}</td>
              <td><input type="checkbox" aria-label={'Marcar como revisado ' + r.ID} checked={reviewed.has(r.ID)} onChange={() => onReview(r.ID)} /></td>
            </tr>)}
          </tbody>
        </table>
        {!filtered.length && <p className="che-empty">No hay productos con estos filtros.</p>}
      </div>
      <div className="che-row che-paging">
        <span role="status">{filtered.length ? fmt(start + 1) + '–' + fmt(Math.min(start + pageSize, filtered.length)) : '0'} de {fmt(filtered.length)} productos</span>
        <div className="che-actions">
          <button className="btn btn-ghost btn-sm" disabled={!start} onClick={() => setPage(current - 1)}>Anterior</button>
          <button className="btn btn-ghost btn-sm" disabled={start + pageSize >= filtered.length} onClick={() => setPage(current + 1)}>Siguiente</button>
        </div>
      </div>
    </section>
  </>;
}
