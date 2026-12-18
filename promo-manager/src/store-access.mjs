import { validStoreToken, validateStoreJobs } from './uploader.mjs';

export const MAX_AUTH_TOKEN_BATCH = 100;

// Older providers only return a Map or reject the entire group. Only split
// failed groups for those providers. The Tequila bridge returns individual
// outcomes in a single pass, and still rejects global account/scope changes.
async function legacyResults(provider, stores) {
  try {
    return { tokens: await provider.getAuthTokens(stores), errors: new Map() };
  } catch (error) {
    if (stores.length === 1) {
      const errno = /\berrno\s*=\s*(-?\d{1,10})\b/i.exec(String(error?.message))?.[1];
      const reason = errno === '10101'
        ? 'DiDi no encontró autorización para esta tienda en la aplicación.'
        : 'No se pudo autenticar esta tienda.';
      return { tokens: new Map(), errors: new Map([[stores[0].id, reason + (errno ? ' (errno=' + errno + ')' : '')]]) };
    }
    const mid = Math.ceil(stores.length / 2);
    const left = await legacyResults(provider, stores.slice(0, mid));
    const right = await legacyResults(provider, stores.slice(mid));
    return { tokens: new Map([...left.tokens, ...right.tokens]), errors: new Map([...left.errors, ...right.errors]) };
  }
}

export async function resolveTokens(stores, supplied, provider, onProgress = null) {
  const tokens = new Map(), errors = new Map();
  if (!stores.length) return { tokens, errors };
  const manual = typeof supplied === 'string' ? supplied.trim() : '';
  if (stores.some(store => store.sharedAccount) && manual) {
    throw new Error('Las cuentas compartidas requieren la autenticación de cada tienda. No uses un token manual.');
  }
  if (manual && stores.length > 1) {
    throw new Error('Un solo auth_token no puede reutilizarse para varias tiendas. La autenticación múltiple se genera en Tequila.');
  }
  const single = stores.length === 1 && !stores[0].sharedAccount;
  const explicit = single && (manual || process.env[stores[0].authTokenEnv]?.trim());
  if (explicit) {
    if (!validStoreToken(explicit)) throw new Error('El token indicado no es válido.');
    tokens.set(stores[0].id, explicit);
    onProgress?.({ batchesDone: 1, batchesTotal: 1, storesDone: 1, storesTotal: 1 });
    return { tokens, errors };
  }
  const detailed = typeof provider?.getAuthTokenResults === 'function';
  if (!provider?.authConfigured || (!detailed && typeof provider.getAuthTokens !== 'function')) {
    throw new Error('No está configurada la autenticación segura para las tiendas seleccionadas.');
  }
  const owners = new Map();
  const batchesTotal = Math.ceil(stores.length / MAX_AUTH_TOKEN_BATCH);
  for (let index = 0; index < stores.length; index += MAX_AUTH_TOKEN_BATCH) {
    const batch = stores.slice(index, index + MAX_AUTH_TOKEN_BATCH);
    const result = detailed ? await provider.getAuthTokenResults(batch) : await legacyResults(provider, batch);
    for (const store of batch) {
      const value = result.tokens.get(store.id);
      const token = typeof value === 'string' ? value.trim() : '';
      const error = result.errors.get(store.id);
      if (error || !validStoreToken(token)) {
        errors.set(store.id, error || 'No se obtuvo una autorización válida para esta tienda.');
        continue;
      }
      const owner = owners.get(token);
      if (owner && owner !== store.id) {
        const message = 'DiDi devolvió la misma autorización para distintas tiendas. Revisa las vinculaciones.';
        errors.set(owner, message);
        errors.set(store.id, message);
        tokens.delete(owner);
        continue;
      }
      owners.set(token, store.id);
      tokens.set(store.id, token);
    }
    onProgress?.({
      batchesDone: Math.floor(index / MAX_AUTH_TOKEN_BATCH) + 1, batchesTotal,
      storesDone: index + batch.length, storesTotal: stores.length,
    });
  }
  return { tokens, errors };
}

function storeFailure(store, phase, message) {
  const code = /\berrno\s*=\s*(-?\d{1,10})\b/i.exec(message)?.[1];
  return {
    storeId: store.id, storeName: store.name || store.id, appShopId: store.appShopId,
    shopId: store.shopId, brandName: store.brandName, phase, message, errno: code ? Number(code) : null,
  };
}

// A failed store never contributes a request or falls back to another token.
// Keep the original jobs intact for the audit and count all omitted batches.
export async function prepareDestinations(stores, jobs, supplied, provider) {
  const groups = new Map(stores.map(store => [store.id, []]));
  for (const job of jobs) {
    const group = groups.get(job.store.id);
    if (!group) throw new Error('Hay un destino que no pertenece a la vista previa.');
    group.push(job);
  }
  const { tokens, errors } = await resolveTokens(stores, supplied, provider);
  const env = Object.create(null);
  const keys = new Map();
  const failures = [];
  for (const store of stores) {
    if (!tokens.has(store.id)) continue;
    const previous = keys.get(store.authTokenEnv);
    if (previous) {
      for (const id of [previous, store.id]) {
        errors.set(id, 'La configuración de autenticación se repite entre tiendas.');
        tokens.delete(id);
      }
    } else keys.set(store.authTokenEnv, store.id);
  }
  const eligible = new Set();
  for (const store of stores) {
    if (errors.has(store.id)) {
      failures.push(storeFailure(store, 'authentication', errors.get(store.id)));
      continue;
    }
    const group = groups.get(store.id);
    if (!group.length) continue;
    try {
      if (group.some(job => job.store.authTokenEnv !== store.authTokenEnv)) {
        throw new Error('El lote tiene una configuración de tienda distinta a la de la vista previa.');
      }
      env[store.authTokenEnv] = tokens.get(store.id);
      validateStoreJobs(group, env);
      eligible.add(store.id);
    } catch (error) {
      delete env[store.authTokenEnv];
      failures.push(storeFailure(store, 'validation', error.message));
    }
  }
  const authenticationFailures = failures.filter(f => f.phase === 'authentication');
  const filtered = jobs.filter(job => eligible.has(job.store.id));
  return {
    eligible, env, jobs: filtered,
    report: {
      storeFailures: failures, skippedStores: failures.length, skippedBatches: jobs.length - filtered.length,
      authenticationFailures, skippedAuthentication: authenticationFailures.length,
    },
  };
}
