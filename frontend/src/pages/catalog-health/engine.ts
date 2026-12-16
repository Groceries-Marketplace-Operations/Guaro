import { SEP, validateCatalog } from './catalog';
import type { Catalog, Result } from './catalog';
import { isAxiosError } from 'axios';
import client from '../../api/client';
import { errorText } from './liteLlm';

const endpoint = 'https://llm-proxy.intra.didiglobal.com/v1/chat/completions';
type LocalTemplates = { model: string; first: string; second: string; schema: object };
type BatchResult = { results: Choice[]; input: number; output: number };
export type Progress = { stage: 'Clasificación' | 'Verificación'; done: number; total: number };
type Choice = { k: number; ubicacion: string; motivo: string; confianza: number };
type RequestOptions = { temporaryKey?: string; signal: AbortSignal; onProgress: (progress: Progress) => void };
class ConfigurationError extends Error {}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

// Las dos pasadas de CHE se emparejan con k. No se envían los IDs originales.
export async function audit(catalog: Catalog, { temporaryKey, signal, onProgress }: RequestOptions) {
  const { products, locations } = catalog;
  const valid = new Set(locations);

  const usage = { calls: 0, input: 0, output: 0 };
  const stop = new AbortController();
  const run = AbortSignal.any([signal, stop.signal]);

  let templates: LocalTemplates | undefined;
  if (temporaryKey) {
    onProgress({ stage: 'Clasificación', done: 0, total: products.length });
    try {
      templates = (await client.post<LocalTemplates>('/catalog-health/local-templates', { locations }, { signal })).data;
    } catch (err) {
      throw new ConfigurationError(errorText(err, 'No se pudo preparar la auditoría local.'));
    }
  }

  async function classify(ids: number[], previous?: Map<number, Choice>) {
    const rows = ids.map(k => {
      const p = products[k - 1];
      const first = previous?.get(k);
      return { k, producto: p.Producto, actual: p.Ubicacion, propuesta: first?.ubicacion, motivo: first?.motivo };
    });
    if (!templates || !temporaryKey) {
      try {
        const response = await client.post<BatchResult>('/catalog-health/audit', {
          stage: previous ? 'verify' : 'classify', locations, products: rows,
        }, { signal: run, timeout: 130000 });
        usage.calls++;
        usage.input += response.data.input;
        usage.output += response.data.output;
        return response.data.results;
      } catch (err) {
        run.throwIfAborted();
        if (isAxiosError(err) && err.response?.data?.retryable) throw err;
        throw new ConfigurationError(errorText(err, 'No se pudo auditar el lote. Revisa las categorías y la conexión con Tequila.'));
      }
    }
    // Únicamente la clave temporal introducida por el usuario viaja desde el navegador.
    const response = await fetch(endpoint, {
      method: 'POST', signal: AbortSignal.any([run, AbortSignal.timeout(120000)]),
      redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Authorization: 'Bearer ' + temporaryKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: templates.model, response_format: templates.schema, reasoning_effort: previous ? 'medium' : 'low',
        messages: [{ role: 'system', content: previous ? templates.second : templates.first }, { role: 'user', content: JSON.stringify(rows) }],
      }),
    });
    if (response.status === 401 || response.status === 403) throw new ConfigurationError('LiteLLM rechazó el acceso. Revisa la clave y los permisos del modelo.');
    if (!response.ok) {
      if (response.status !== 429 && response.status !== 408 && response.status < 500) {
        throw new ConfigurationError('LiteLLM rechazó la solicitud (HTTP ' + response.status + '). Revisa el modelo y las categorías.');
      }
      throw new Error('El servicio no está disponible.');
    }
    const body = await response.json();
    usage.calls++;
    usage.input += Number(body.usage?.prompt_tokens) || 0;
    usage.output += Number(body.usage?.completion_tokens) || 0;
    const content = JSON.parse(body.choices?.[0]?.message?.content ?? '{}');
    return Array.isArray(content.resultados) ? content.resultados as Choice[] : [];
  }

  async function pass(ids: number[], previous?: Map<number, Choice>) {
    const stage = previous ? 'Verificación' : 'Clasificación';
    const size = previous ? 50 : 100;
    const found = new Map<number, Choice>();
    let next = 0, finished = 0;
    const report = () => onProgress({ stage, done: finished, total: ids.length });
    report();
    async function worker() {
      while (next < ids.length) {
        const group = ids.slice(next, next + size);
        next += size;
        let pending = group;
        for (let attempt = 0; attempt < 6 && pending.length; attempt++) {
          run.throwIfAborted();
          if (attempt) await delay(Math.min(60000, 5000 * 2 ** (attempt - 1)), run);
          try {
            const matches = await classify(pending, previous);
            for (const candidate of matches) {
              if (!candidate || !pending.includes(candidate.k) || found.has(candidate.k)
                || !valid.has(candidate.ubicacion) || !Number.isInteger(candidate.confianza)
                || typeof candidate.motivo !== 'string') continue;
              found.set(candidate.k, { ...candidate, confianza: Math.max(0, Math.min(100, candidate.confianza)) });
            }
            pending = pending.filter(k => !found.has(k));
          } catch (err) {
            run.throwIfAborted();
            if (err instanceof ConfigurationError) throw err;
            if (err instanceof TypeError && !usage.calls && attempt > 0) {
              throw new ConfigurationError('El navegador no pudo conectar con LiteLLM. Revisa la VPN de Cisco y los permisos del navegador para la red local. Si continúa, solicita que se permita el origen de Tequila en LiteLLM.');
            }
          }
        }
        run.throwIfAborted();
        finished += group.length;
        report();
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(5, Math.ceil(ids.length / size)) }, worker));
    } catch (err) {
      stop.abort();
      throw err;
    }
    return found;
  }
  const keys = products.map((_, index) => index + 1);
  const first = await pass(keys);
  const changes = keys.filter(k => first.has(k) && first.get(k)?.ubicacion !== products[k - 1].Ubicacion);
  const second = changes.length ? await pass(changes, first) : new Map<number, Choice>();
  run.throwIfAborted();

  const rows: Result[] = validateCatalog(catalog).map((row, i) => {
    const p = products[i], a = first.get(i + 1), b = second.get(i + 1);
    const proposed = a && a.ubicacion !== p.Ubicacion ? a.ubicacion : '';
    if (!a || (proposed && !b)) return {
      ...row, Resultado: 'SIN_RESULTADO', Motivo: 'Sin respuesta válida de la IA.',
      Revisar: 'Sí', MotivoRevision: 'Requiere revisión manual.', PropuestaInicial: proposed,
    };
    const answer = b ?? a;
    const moves = answer.ubicacion !== p.Ubicacion;
    const [category, subcategory] = answer.ubicacion.split(SEP);
    const reasons: string[] = [];
    if (moves && answer.confianza < 90) reasons.push('Confianza menor a 90');
    if (moves && category === 'Otros') reasons.push('Destino en Otros');
    if (moves && b && b.ubicacion !== a.ubicacion) reasons.push('Los revisores discrepan');
    if (!valid.has(p.Ubicacion)) reasons.push('Ubicación original fuera de la lista');
    return {
      ...row, Resultado: moves ? 'MISPLACED' : 'CORRECT', CategoriaSugerida: moves ? category : '',
      SubcategoriaSugerida: moves ? subcategory : '', Confianza: answer.confianza, Motivo: answer.motivo,
      Revisar: reasons.length ? 'Sí' : 'No', MotivoRevision: reasons.join(' · '),
      DescartadoEnVerificacion: proposed && !moves ? 'Sí' : 'No', PropuestaInicial: proposed,
    };
  });
  return { rows, usage };
}
