import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { didiStoreBindingsApi } from '../../api';
import Modal from '../../components/ui/Modal';
import type { DidiQuickUnbindPreview, DidiStoreBindingExecution } from '../../types';

const MAX_SHOPS = 7_000;
const SHOP_ID = /^57\d{17}$/;
const ACTIVE = new Set(['pending', 'running']);
const STATUS_LABEL: Record<string, string> = {
  pending: 'En cola', running: 'En proceso', done: 'Completado',
  partial_success: 'Parcial', failed: 'Fallido', cancelled: 'Cancelado',
};
const environmentLabel = (value: string) => value === 'production'
  ? 'PRODUCCIÓN' : value === 'test' ? 'TEST' : 'SIN CONFIGURAR';

function parseShopIds(input: string) {
  const ids: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const part of input.split(/[\s,;|]+/).filter(Boolean)) {
    // Exports sometimes concatenate exact 19-digit IDs without delimiters.
    const pieces = /^\d+$/.test(part) && part.length > 19 && part.length % 19 === 0
      ? part.match(/.{19}/g) ?? [part]
      : [part];
    for (const id of pieces) {
      if (!SHOP_ID.test(id)) {
        invalid.push(id.slice(0, 36));
      } else if (seen.has(id)) {
        duplicates += 1;
      } else {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return { ids, invalid, duplicates };
}

function apiError(reason: unknown, fallback: string) {
  const message = (reason as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return Array.isArray(message) ? message.join(', ') : message ?? fallback;
}

function newIdempotencyKey() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function QuickUnbindRun({ initial }: { initial: DidiStoreBindingExecution }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['didi-store-bindings', 'execution', initial.id, 1, ''],
    queryFn: () => didiStoreBindingsApi.execution(initial.id, 1, 100).then(response => response.data),
    initialData: { execution: initial, items: { data: [], total: initial.totalShops, pageNo: 1, pageSize: 100, totalPages: 1 } },
    refetchInterval: query => ACTIVE.has(query.state.data?.execution.status ?? '') ? 3_000 : false,
    refetchOnWindowFocus: false,
  });
  const cancel = useMutation({
    mutationFn: () => didiStoreBindingsApi.cancelExecution(initial.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['didi-store-bindings', 'execution', initial.id] }),
  });
  const execution = detail.data?.execution ?? initial;
  const percent = execution.totalShops
    ? Math.round(100 * execution.processedShops / execution.totalShops)
    : 0;
  return <div className="card" style={{ padding: 14, marginTop: 10 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
      <strong>{execution.application.appName}</strong>
      <span className="badge">{STATUS_LABEL[execution.status] ?? execution.status}</span>
    </div>
    <p className="text-muted" style={{ fontSize: 12, margin: '6px 0' }}>
      {execution.processedShops === 0 && execution.currentBatch && ACTIVE.has(execution.status)
        ? `Buscando tiendas en DiDi · página ${execution.currentBatch} de ${execution.totalBatches}…`
        : execution.totalBatches === 0 && ACTIVE.has(execution.status)
          ? 'Buscando automáticamente las tiendas en DiDi…'
        : `${execution.processedShops}/${execution.totalShops} procesadas · ${execution.successfulShops} desvinculadas · ${execution.failedShops} fallidas · ${execution.unconfirmedShops} sin confirmar`}
    </p>
    <progress value={percent} max={100} style={{ width: '100%', height: 9 }} />
    {execution.currentShopId && <p className="text-muted td-mono" style={{ fontSize: 11 }}>Tienda actual: {execution.currentShopId}</p>}
    {detail.isError && <div className="error-banner">{apiError(detail.error, 'No se pudo actualizar el avance.')}</div>}
    {ACTIVE.has(execution.status) && !execution.cancelRequested && <button type="button" className="btn btn-ghost btn-sm" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancelar pendientes</button>}
    {cancel.isError && <div className="error-banner">{apiError(cancel.error, 'No se pudo cancelar.')}</div>}
    {detail.data?.items.data.some(item => item.message) && <details style={{ marginTop: 10 }}>
      <summary>Ver incidencias de las primeras 100 tiendas</summary>
      <div style={{ maxHeight: 170, overflow: 'auto', fontSize: 12 }}>
        {detail.data.items.data.filter(item => item.message).map(item => <p key={item.id} className="td-mono">{item.shopId}: {item.status} · {item.message}</p>)}
      </div>
    </details>}
    <small className="text-muted td-mono">Trabajo {execution.id}</small>
  </div>;
}

export default function DidiQuickUnbindSection() {
  const [input, setInput] = useState('');
  const [preview, setPreview] = useState<DidiQuickUnbindPreview | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [runs, setRuns] = useState<DidiStoreBindingExecution[]>([]);
  const [submissionErrors, setSubmissionErrors] = useState<Array<{ applicationName: string; shopIds: string[]; message: string }>>([]);
  const parsed = useMemo(() => parseShopIds(input), [input]);
  const previewMutation = useMutation({
    mutationFn: () => didiStoreBindingsApi.quickUnbindPreview(parsed.ids),
    onSuccess: response => { setPreview(response.data); setAcknowledged(false); },
  });
  const submitMutation = useMutation({
    mutationFn: () => didiStoreBindingsApi.quickUnbind({ shopIds: parsed.ids, idempotencyKey, acknowledged: true }),
    onSuccess: response => {
      setRuns(current => [...response.data.executions, ...current]);
      setSubmissionErrors(response.data.errors);
      setPreview(null);
      setAcknowledged(false);
      setInput(response.data.errors.flatMap(group => group.shopIds).join('\n'));
      if (response.data.errors.length === 0) setIdempotencyKey(newIdempotencyKey());
    },
  });
  const blocked = preview?.groups.filter(group => !group.guards.canUnbind) ?? [];
  const ready = parsed.ids.length > 0 && parsed.ids.length <= MAX_SHOPS && parsed.invalid.length === 0;

  return <div className="card" style={{ padding: 18, marginBottom: 14 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <div>
        <strong>Desvincular tiendas por Shop ID</strong>
        <p className="text-muted" style={{ fontSize: 12, marginTop: 5 }}>Pega los IDs. Guaro identifica la aplicación y busca las tiendas en DiDi; no necesitas App Shop ID ni número de página.</p>
      </div>
      <span className="badge">Unbind rápido</span>
    </div>
    <div className="form-group" style={{ marginTop: 14 }}>
      <label htmlFor="didi-quick-unbind-ids" className="form-label">Shop IDs de DiDi</label>
      <textarea
        id="didi-quick-unbind-ids"
        className="form-input td-mono"
        rows={5}
        maxLength={180_000}
        value={input}
        disabled={previewMutation.isPending || submitMutation.isPending}
        placeholder={'5764608123456789012\n5764608123456789013'}
        onChange={event => {
          setInput(event.target.value);
          setPreview(null);
          previewMutation.reset();
          submitMutation.reset();
          setSubmissionErrors([]);
          setIdempotencyKey(newIdempotencyKey());
        }}
      />
      <p className="form-hint">Uno por línea o separados por espacio, coma o punto y coma. También se separan listas de IDs de 19 dígitos pegados sin delimitadores.</p>
    </div>
    {parsed.invalid.length > 0 && <div className="error-banner">{parsed.invalid.length} valor(es) no son Shop IDs válidos de 19 dígitos: {parsed.invalid.slice(0, 3).join(', ')}</div>}
    {parsed.ids.length > MAX_SHOPS && <div className="error-banner">Máximo {MAX_SHOPS.toLocaleString('es-MX')} tiendas por operación.</div>}
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <span className="text-muted" style={{ fontSize: 12 }}>{parsed.ids.length.toLocaleString('es-MX')} ID(s) únicos{parsed.duplicates ? ` · ${parsed.duplicates} repetido(s) omitidos` : ''}</span>
      <button type="button" className="btn btn-primary" disabled={!ready || previewMutation.isPending || submitMutation.isPending} onClick={() => previewMutation.mutate()}>
        {previewMutation.isPending ? 'Validando IDs…' : 'Revisar y desvincular'}
      </button>
    </div>
    {previewMutation.isError && <div className="error-banner" style={{ marginTop: 12 }}>{apiError(previewMutation.error, 'No se pudieron validar los IDs.')}</div>}
    {submitMutation.isError && <div className="error-banner" style={{ marginTop: 12 }}>{apiError(submitMutation.error, 'No se pudo confirmar el trabajo. Puedes reintentar sin duplicarlo.')}</div>}
    {submissionErrors.length > 0 && <div className="error-banner" style={{ marginTop: 12 }}>
      No se pudieron iniciar {submissionErrors.reduce((count, group) => count + group.shopIds.length, 0)} tiendas. Sus IDs siguen en el campo para reintentar.
      {submissionErrors.map(group => <p key={group.applicationName} style={{ margin: '6px 0 0' }}>{group.applicationName}: {group.message}</p>)}
    </div>}
    {runs.length > 0 && <div style={{ marginTop: 18 }}><strong>Trabajos enviados</strong>{runs.map(run => <QuickUnbindRun key={run.id} initial={run} />)}</div>}
    {preview && <Modal title={`Confirmar Unbind de ${preview.total.toLocaleString('es-MX')} ${preview.total === 1 ? 'tienda' : 'tiendas'}`} onClose={() => { if (!submitMutation.isPending) setPreview(null); }} footer={<>
      <button type="button" className="btn btn-ghost" disabled={submitMutation.isPending} onClick={() => setPreview(null)}>Cancelar</button>
      <button type="button" className="btn btn-primary" disabled={!acknowledged || blocked.length > 0 || submitMutation.isPending} onClick={() => submitMutation.mutate()}>
        {submitMutation.isPending ? 'Creando trabajo…' : `Desvincular ${preview.total === 1 ? 'tienda' : 'tiendas'}`}
      </button>
    </>}>
      <p>Se {preview.groups.length === 1 ? 'creará' : 'crearán'} {preview.groups.length} {preview.groups.length === 1 ? 'trabajo' : 'trabajos'} en segundo plano. DiDi se consulta para confirmar cada tienda antes del Unbind.</p>
      {preview.groups.map(group => <div key={group.application.id} className="card" style={{ padding: 12, margin: '10px 0' }}>
        <strong>{group.application.appName}</strong> · {environmentLabel(group.application.environment)} · {group.shops.length} {group.shops.length === 1 ? 'tienda' : 'tiendas'}
        <div className="text-muted td-mono" style={{ fontSize: 11, marginTop: 5 }}>{group.shops.slice(0, 5).map(shop => shop.shopId).join(', ')}{group.shops.length > 5 ? '…' : ''}</div>
        {!group.guards.canUnbind && <div className="error-banner">
          {group.configurationError ?? 'Unbind no está habilitado para esta aplicación o tu cuenta.'}
          {group.configurationError && <div style={{ marginTop: 5 }}><a href={`${import.meta.env.BASE_URL}applications`}>Abrir Aplicaciones</a></div>}
        </div>}
      </div>)}
      {submitMutation.isError && <div className="error-banner">{apiError(submitMutation.error, 'No se pudo confirmar el trabajo. Reintenta; se conserva la clave para no duplicar el envío.')}</div>}
      <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', marginTop: 12 }}>
        <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />
        <span>Confirmo que quiero desvincular estas tiendas. Podrían dejar de recibir menú, inventario y pedidos en DiDi.</span>
      </label>
    </Modal>}
  </div>;
}
