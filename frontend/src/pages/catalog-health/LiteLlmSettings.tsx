import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorText, liteLlm, settingsKey, statusKey } from './liteLlm';
import { catalogHealthEnabled } from './enabled';
import './lite-llm-settings.css';

type Action = 'save' | 'remove' | 'test';
type Notice = { message: string; error?: boolean };

export default function LiteLlmSettings() {
  const cache = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: settingsKey, queryFn: liteLlm.settings, retry: false, staleTime: 0,
  });
  const [key, setKey] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirm, setConfirm] = useState(false);
  const invalid = !!key.trim() && !/^[\x21-\x7e]+$/.test(key.trim());

  async function perform(next: Action) {
    if (action || !data) return;
    setNotice(null);
    setAction(next);
    try {
      if (next === 'test') {
        const result = await liteLlm.test();
        setNotice(result.available
          ? { message: 'LiteLLM respondió y la clave tiene acceso a ' + result.model + '.' }
          : { message: 'LiteLLM respondió, pero el modelo ' + result.model + ' no figura entre los disponibles.', error: true });
        return;
      }
      const updated = next === 'save' ? await liteLlm.save(key.trim()) : await liteLlm.remove();
      setKey('');
      setConfirm(false);
      cache.setQueryData(settingsKey, updated);
      cache.setQueryData(statusKey, { configured: updated.configured, model: updated.model });
      setNotice({ message: next === 'remove' ? 'Se eliminó la clave compartida.'
        : 'Clave guardada. Las siguientes auditorías usarán esta clave.' });
    } catch (error) {
      setNotice({ error: true, message: errorText(error, 'No se pudo completar la operación. Inténtalo de nuevo.') });
    } finally { setAction(null); }
  }

  if (isPending) return <p role="status">Consultando la configuración de LiteLLM…</p>;
  if (isError) return <div role="alert">No se pudo leer la configuración de LiteLLM. <button className="btn btn-ghost" onClick={() => refetch()}>Reintentar</button></div>;

  return <section className="che-settings card">
    <header>
      <div>
        <p className="che-settings-label">Salud del catálogo</p>
        <h2>Conexión con LiteLLM</h2>
      </div>
      <span className={data.configured ? 'has-key' : ''}>{data.configured ? 'Clave configurada' : 'Sin configurar'}</span>
    </header>
    <p>Esta clave permite a quienes tienen acceso al catálogo auditar productos con <strong>{data.model}</strong>. Solo los superadministradores pueden cambiarla.</p>
    {data.updatedAt && <p>Última actualización{data.updatedBy ? ' por ' + data.updatedBy : ''} · {new Date(data.updatedAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
    <form autoComplete="off" onSubmit={e => { e.preventDefault(); if (key.trim() && !invalid && !confirm) void perform('save'); }}>
      <label htmlFor="che-new-key">{data.configured ? 'Nueva clave de LiteLLM' : 'Clave de LiteLLM'}</label>
      <div className="che-settings-actions">
        <input className="form-input" id="che-new-key" type="password" autoComplete="new-password" maxLength={2048}
          disabled={!!action || confirm} placeholder={data.configured ? 'Ingresa otra clave para reemplazar la actual' : 'Pega la API key del proyecto'}
          value={key} onChange={e => { setKey(e.target.value); setNotice(null); }} />
        <button className="btn btn-primary" disabled={!!action || !key.trim() || invalid || confirm}>
          {action === 'save' ? 'Guardando…' : data.configured ? 'Reemplazar clave' : 'Guardar clave'}
        </button>
      </div>
      <p>{invalid ? 'Pega solo la clave, sin espacios ni el prefijo Bearer.' : 'La clave se guarda cifrada en el servidor. Una vez guardada, no se puede consultar.'}</p>
    </form>
    {data.configured && <div className="che-settings-controls">
      {confirm ? <>
        <p>Si eliminas la clave, se interrumpirán las auditorías compartidas que aún necesiten consultar LiteLLM.</p>
        <div className="che-settings-actions">
          <button className="btn btn-danger" disabled={!!action} onClick={() => perform('remove')}>Confirmar eliminación</button>
          <button className="btn btn-ghost" disabled={!!action} onClick={() => setConfirm(false)}>Cancelar</button>
        </div>
      </> : <>
        <div className="che-settings-actions">
          <button className="btn btn-ghost" disabled={!!action || !!key} onClick={() => perform('test')}>{action === 'test' ? 'Probando…' : 'Probar conexión'}</button>
          <button className="btn btn-danger" disabled={!!action || !!key} onClick={() => { setConfirm(true); setNotice(null); }}>Eliminar clave</button>
        </div>
        <p>La prueba consulta los modelos desde el servidor de Tequila. Requiere acceso a la red interna y no envía productos.</p>
      </>}
    </div>}
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
    {catalogHealthEnabled && <Link to="/catalog/health">Ir a Salud del catálogo →</Link>}
  </section>;
}
