import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { menuCopyApi } from '../../api';
import type { Application, Brand } from '../../types';
import ApplicationSearchField from './ApplicationSearchField';
import BrandSearchField from './BrandSearchField';

type Scope = 'all_brand' | 'shop_list';
type Form = { brandId: string; brandLabel: string; brandCountry: string; applicationId: string; applicationLabel: string; mode: Scope; shopIds: string };
type Preview = { brand: { name: string }; application: { appName: string }; totalShops: number; mappedShops: number; unmappedShops: number; unmappedSample: string[]; remoteWriteEnabled: boolean };
type Batch = { id: string; status: string; phase: string; mode: Scope; totalShops: number; submittedShops: number; checkedShops: number; doneShops: number; partialShops: number; failedShops: number; errorMessage?: string; createdAt: string; finishedAt?: string; brand?: { brandName: string }; application?: { appName: string; appId: string } };
type Shop = { id: string; shopId: string; appShopId: string; status: string; itemCount: number; categoryCount: number; acceptedCount: number; issueCount: number; uploadTaskId?: string; errorMessage?: string };
type Detail = Batch & { shops: Shop[]; page: number; pageSize: number };

const emptyForm = (): Form => ({ brandId: '', brandLabel: '', brandCountry: '', applicationId: '', applicationLabel: '', mode: 'shop_list', shopIds: '' });
const parseShopIds = (value: string) => [...new Set(value.split(/[\s,;]+/).map(id => id.trim()).filter(Boolean))];
const active = (status: string) => status === 'pending' || status === 'running';
function message(reason: unknown) {
  const value = (reason as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return Array.isArray(value) ? value.join(', ') : value ?? (reason as Error)?.message ?? 'No se pudo completar la operación';
}
function date(value?: string) { return value ? new Date(value).toLocaleString() : '—'; }

export default function MenuReuploadSection() {
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(emptyForm);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const ids = parseShopIds(form.shopIds);
  const payload = { brandId: form.brandId, applicationId: form.applicationId, mode: form.mode,
    ...(form.mode === 'shop_list' ? { shopIds: ids } : {}) };
  const valid = !!form.brandId && !!form.applicationId && (form.mode === 'all_brand'
    || (ids.length > 0 && ids.length <= 5000 && ids.every(id => /^57\d{17}$/.test(id))));

  const { data: batches = [] } = useQuery<Batch[]>({
    queryKey: ['menu-reupload-batches'],
    queryFn: () => menuCopyApi.reuploadList().then(response => response.data),
    refetchInterval: query => (query.state.data as Batch[] | undefined)?.some(batch => active(batch.status)) ? 5000 : 30000,
  });
  const chosen = batches.find(batch => batch.id === selected);
  const { data: detail, isFetching: detailLoading } = useQuery<Detail>({
    queryKey: ['menu-reupload-detail', selected, page],
    enabled: !!selected,
    queryFn: () => menuCopyApi.reuploadDetail(selected!, page).then(response => response.data),
    refetchInterval: chosen && active(chosen.status) ? 5000 : false,
  });
  const check = useMutation({
    mutationFn: () => menuCopyApi.reuploadPreview(payload),
    onSuccess: response => { setPreview(response.data); setError(''); },
    onError: reason => { setPreview(null); setError(message(reason)); },
  });
  const create = useMutation({
    mutationFn: () => menuCopyApi.reuploadCreate(payload),
    onSuccess: response => {
      setSelected(response.data.id); setPage(1); setPreview(null); setError('');
      qc.invalidateQueries({ queryKey: ['menu-reupload-batches'] });
    },
    onError: reason => setError(message(reason)),
  });
  const stop = useMutation({
    mutationFn: (id: string) => menuCopyApi.reuploadStop(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['menu-reupload-batches'] }); qc.invalidateQueries({ queryKey: ['menu-reupload-detail'] }); },
    onError: reason => setError(message(reason)),
  });
  const update = (patch: Partial<Form>) => { setForm(current => ({ ...current, ...patch })); setPreview(null); setError(''); };

  return <div className="card" style={{ padding: 20, marginBottom: 16 }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
      <div>
        <strong style={{ fontSize: 16 }}>Recargar menú en la misma tienda</strong>
        <p className="text-muted" style={{ marginTop: 6, maxWidth: 760, lineHeight: 1.5 }}>
          Usa la aplicación elegida para descargar el menú original, conserva los datos de producto y aplica las categorías de Cross Menu Copy.
          Envía con uploadGrocery y merge policy 1. Consulta los taskID después de intentar todas las tiendas.
        </p>
      </div>
      <span className="badge">2 tiendas a la vez</span>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, marginTop: 18 }}>
      <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Marca</label>
        <BrandSearchField value={form.brandId} displayValue={form.brandLabel} onChange={(id, label, brand?: Brand) => update({ brandId: id, brandLabel: label, brandCountry: brand?.country ?? '', applicationId: '', applicationLabel: '' })} />
      </div>
      <div className="form-group" style={{ marginBottom: 0 }}><label className="form-label">Aplicación y credenciales</label>
        <ApplicationSearchField value={form.applicationId} displayValue={form.applicationLabel}
          applicationFilter={(app: Application) => !form.brandCountry || app.country === form.brandCountry}
          onChange={(id, label) => update({ applicationId: id, applicationLabel: label })} />
      </div>
    </div>
    <div className="form-group" style={{ marginTop: 14, maxWidth: 350 }}><label className="form-label">Alcance</label>
      <select className="form-input" value={form.mode} onChange={event => update({ mode: event.target.value as Scope, shopIds: '' })}>
        <option value="shop_list">Shop IDs específicos</option><option value="all_brand">Todas las tiendas de la marca</option>
      </select>
    </div>
    {form.mode === 'shop_list' && <div className="form-group"><label className="form-label">Shop IDs ({ids.length})</label>
      <textarea className="form-input td-mono" rows={4} value={form.shopIds} placeholder="Pega los shop_id separados por espacios, comas o líneas"
        onChange={event => update({ shopIds: event.target.value })} />
      <small className="text-muted">Máximo 5,000. Cada tienda debe pertenecer a la marca seleccionada.</small>
    </div>}
    {error && <div className="error-banner" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <button className="btn btn-ghost" disabled={!valid || check.isPending} onClick={() => check.mutate()}>{check.isPending ? 'Revisando…' : 'Revisar alcance'}</button>
      <button className="btn btn-primary" disabled={!preview || preview.unmappedShops > 0 || !preview.remoteWriteEnabled || create.isPending}
        onClick={() => {
          if (window.confirm(`Se reemplazará el menú de ${preview?.totalShops ?? 0} tienda(s) mediante la aplicación ${preview?.application.appName}. ¿Continuar?`)) create.mutate();
        }}>{create.isPending ? 'Creando lote…' : 'Iniciar recarga'}</button>
    </div>
    {preview && <div className="alert alert-info" style={{ marginTop: 14 }}>
      <strong>{preview.brand.name}</strong> · {preview.application.appName} · {preview.mappedShops}/{preview.totalShops} tiendas con app_shop_id.
      {preview.unmappedShops > 0 && <p style={{ marginTop: 6 }}>Falta mapeo para {preview.unmappedShops}: {preview.unmappedSample.join(', ')}</p>}
      {!preview.remoteWriteEnabled && <p style={{ marginTop: 6 }}>Este ambiente local tiene desactivadas las subidas externas. Puedes revisar el alcance; la ejecución remota permanece bloqueada.</p>}
    </div>}

    <div style={{ borderTop: '1px solid var(--border)', marginTop: 20, paddingTop: 16 }}>
      <strong>Lotes recientes</strong>
      {!batches.length && <p className="text-muted" style={{ marginTop: 10 }}>Aún no hay recargas registradas.</p>}
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        {batches.map(batch => <button key={batch.id} type="button" className="btn btn-ghost" onClick={() => { setSelected(batch.id); setPage(1); }}
          style={{ display: 'block', width: '100%', textAlign: 'left', border: selected === batch.id ? '1px solid var(--primary)' : undefined, padding: 12 }}>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><strong>{batch.brand?.brandName ?? (batch.mode === 'all_brand' ? 'Marca completa' : 'Shop IDs')}</strong><span className="badge">{batch.status}</span><span className="text-muted">{date(batch.createdAt)}</span></span>
          <span className="text-muted" style={{ display: 'block', marginTop: 3 }}>{batch.application?.appName ?? 'Aplicación'} · {batch.mode === 'all_brand' ? 'Marca completa' : 'Shop IDs específicos'}</span>
          <span className="text-muted" style={{ display: 'block', marginTop: 5 }}>{batch.phase} · {batch.submittedShops}/{batch.totalShops} enviadas · {batch.checkedShops}/{batch.submittedShops} consultadas · {batch.doneShops} completas · {batch.partialShops} con incidencias · {batch.failedShops} fallidas</span>
          <span style={{ display: 'block', width: '100%', height: 5, marginTop: 8, borderRadius: 4, background: 'var(--border)' }}><span style={{ display: 'block', width: `${batch.totalShops ? Math.min(100, batch.submittedShops / batch.totalShops * 100) : 0}%`, height: '100%', borderRadius: 4, background: 'var(--primary)' }} /></span>
        </button>)}
      </div>
      {selected && detail && <div style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <strong>Detalle por tienda</strong>
          {active(detail.status) && <button className="btn btn-ghost btn-sm" disabled={stop.isPending} onClick={() => {
            if (window.confirm('Detener este lote? Las cargas ya aceptadas por DiDi seguirán procesándose.')) stop.mutate(detail.id);
          }}>Detener lote</button>}
        </div>
        {detail.errorMessage && <p style={{ color: 'var(--red)', marginTop: 8 }}>{detail.errorMessage}</p>}
        <div style={{ overflowX: 'auto', marginTop: 10 }}><table className="data-table" style={{ width: '100%' }}><thead><tr><th>Shop ID</th><th>App Shop ID</th><th>Estado</th><th>Ítems</th><th>TaskID subida</th><th>Incidencias</th></tr></thead><tbody>
          {detail.shops.map(shop => <tr key={shop.id}><td className="td-mono">{shop.shopId}</td><td className="td-mono">{shop.appShopId}</td><td>{shop.status}</td><td>{shop.itemCount}</td><td className="td-mono">{shop.uploadTaskId ?? '—'}</td><td>{shop.issueCount}{shop.errorMessage && <small style={{ display: 'block', color: 'var(--red)' }}>{shop.errorMessage}</small>}</td></tr>)}
        </tbody></table></div>
        {detailLoading && <small className="text-muted">Actualizando…</small>}
        {detail.totalShops > 100 && <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12 }}>
          <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <span>Página {page} de {Math.ceil(detail.totalShops / 100)}</span>
          <button className="btn btn-ghost btn-sm" disabled={page >= Math.ceil(detail.totalShops / 100)} onClick={() => setPage(page + 1)}>Siguiente</button>
        </div>}
      </div>}
    </div>
  </div>;
}
