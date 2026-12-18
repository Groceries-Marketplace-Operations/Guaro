import fs from 'node:fs/promises';
import path from 'node:path';
import { posix } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import SftpClient from 'ssh2-sftp-client';

const PROMOTION_FILE = /^promocionesdidi_(.+?)_(\d{14})(?:_[^.]+)?\.(csv|txt|tsv|xlsx|xls)$/i;
const PROMOTION_EXTENSION = /\.(csv|txt|tsv|xlsx|xls)$/i;
const MAX_FILE_SIZE = 12 * 1024 * 1024;

function tokenKey({ accountId, appShopId, brandId, shopId }) {
  return JSON.stringify([accountId, appShopId, brandId, shopId]);
}

function authenticationMessage(failure) {
  if (failure?.error === 'ambiguous') return 'El App Shop ID es ambiguo en la cuenta compartida.';
  if (failure?.error === 'unverified') return 'La tienda no pertenece a la marca elegida en esta cuenta compartida.';
  if (failure?.error === 'timeout') return 'DiDi no respondió a tiempo al solicitar la autorización de esta tienda.';
  const errno = String(failure?.errno ?? '');
  if (errno === '10101') return 'DiDi no encontró autorización para esta tienda. Revisa su vínculo con la aplicación (errno=10101).';
  return /^-?\d{1,9}$/.test(errno)
    ? `DiDi rechazó la autenticación de esta tienda (errno=${errno}).`
    : 'No se pudo verificar la autorización de esta tienda.';
}

function nonEmpty(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Falta ${label} en la configuración SFTP de Soriana.`);
  return value.trim();
}

function normalizeRoot(value) {
  const root = posix.normalize(typeof value === 'string' && value.trim() ? value.trim() : '/upload');
  if (!root.startsWith('/')) throw new Error('La raíz SFTP de Soriana debe ser absoluta.');
  return root;
}

function safeFileName(value) {
  const name = String(value ?? '').trim();
  if (!name || name !== posix.basename(name) || name.includes('\\') || name.includes('\0') || !PROMOTION_FILE.test(name)) {
    throw new Error('Selecciona un archivo válido de promociones Soriana.');
  }
  return name;
}

function safeAccountFileName(value) {
  const name = String(value ?? '').trim();
  if (!name || name.length > 255 || name !== posix.basename(name) || name.includes('\\') || /[\u0000-\u001f\u007f]/.test(name) || !PROMOTION_EXTENSION.test(name)) {
    throw new Error('Selecciona un archivo válido de la cuenta SFTP de promociones.');
  }
  return name;
}

function fileTimestamp(value) {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)} ${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12, 14)}`;
}

function modifiedIso(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const milliseconds = numeric < 10_000_000_000 ? numeric * 1000 : numeric;
  const date = new Date(milliseconds);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

function normalizedFiles(entries, { generic = false, accountId = '' } = {}) {
  return entries.flatMap(entry => {
    const name = String(entry.name ?? '');
    const match = PROMOTION_FILE.exec(name);
    if ((!generic && !match) || (generic && !PROMOTION_EXTENSION.test(name)) || (entry.type && entry.type !== '-')) return [];
    const timestampMatch = match ?? /^(?:[^_]+)_(.*?)_(\d{14})(?:_[^.]+)?\.(csv|txt|tsv|xlsx|xls)$/i.exec(name);
    const size = Number(entry.size ?? 0);
    return [{
      name,
      accountId,
      sourceShopId: timestampMatch?.[1] ?? '',
      fileTimestamp: timestampMatch?.[2] ? fileTimestamp(timestampMatch[2]) : null,
      size,
      modifiedAt: modifiedIso(entry.modifyTime),
      loadable: Number.isFinite(size) && size > 0 && size <= MAX_FILE_SIZE,
    }];
  }).sort((a, b) =>
    String(b.modifiedAt ?? b.fileTimestamp).localeCompare(String(a.modifiedAt ?? a.fileTimestamp))
    || b.name.localeCompare(a.name)
  );
}

async function credentialsFromFile(filePath) {
  const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
  const candidate = (raw.sftpApplications ?? []).find(application =>
    typeof application?.name === 'string' && application.name.trim().toLocaleLowerCase('es') === 'soriana'
  );
  if (!candidate || candidate.active === false) throw new Error('No existe una aplicación SFTP Soriana activa en el archivo de credenciales.');
  return {
    host: nonEmpty(candidate.host, 'host'),
    port: Number(candidate.port ?? 22),
    username: nonEmpty(candidate.username, 'username'),
    password: nonEmpty(candidate.password, 'password'),
    rootPath: normalizeRoot(candidate.rootPath),
  };
}

export function createSorianaSftp(options = {}) {
  const directory = options.links?.accounts;
  const byId = new Map((directory ?? []).map(row => [row.sftpApplicationId, row]));
  // Only admin-managed overrides need to travel with the bridge.
  // Unmodified single-brand accounts retain DiDi's normal store refresh.
  const grants = (directory ?? []).filter(row => row.editedAt || row.brandIds.length > 1)
    .map(({ sftpApplicationId, accountName, applicationId, applicationName, brandIds, editedAt }) =>
      ({ sftpApplicationId, accountName, applicationId, applicationName, brandIds, editedAt }));
  const sharedAccounts = new Map(grants.map(g => [g.accountName.toLowerCase(), g]));
  const credentialsFile = options.credentialsFile ?? process.env.SORIANA_CREDENTIALS_FILE?.trim() ?? '';
  const sshHost = options.sshHost ?? process.env.SORIANA_SFTP_SSH_HOST?.trim() ?? '';
  const sshIdentity = options.sshIdentity ?? process.env.SORIANA_SFTP_SSH_IDENTITY?.trim() ?? '';
  const sshContainer = options.sshContainer ?? process.env.SORIANA_SFTP_SSH_CONTAINER?.trim() ?? 'guaro-backend-1';
  const localRunner = options.localRunner ?? process.env.PROMO_SFTP_LOCAL_RUNNER === '1';
  const localRunnerCwd = options.localRunnerCwd ?? process.env.PROMO_BACKEND_CWD ?? '/app';
  const runRemote = options.runRemote ?? runBridge;
  const remoteConfigured = Boolean(options.runRemote) || localRunner || Boolean(sshHost && sshIdentity);
  const cacheMs = options.cacheMs ?? 60_000;
  let cache = { loadedAt: 0, files: [] };
  let storeDirectoryCache = { loadedAt: 0, value: null };
  let promotionAccountsCache = { loadedAt: 0, value: null };
  const accountFilesCache = new Map();

  async function runBridge(command, fileName = '', embeddedPayload = null) {
    if (!localRunner && (!/^[A-Za-z0-9_.@:-]+$/.test(sshHost) || !/^[A-Za-z0-9_.-]+$/.test(sshContainer))) {
      throw new Error('La configuración del puente SSH de Soriana no es válida.');
    }
    const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'remote-soriana-sftp.cjs');
    const script = await fs.readFile(scriptPath);
    const encoded = fileName ? Buffer.from(fileName).toString('base64url') : '';
    const remoteCommand = `docker exec -i ${sshContainer} node - ${command}${encoded ? ` ${encoded}` : ''}`;
    const embeddedPrefix = embeddedPayload === null
      ? null
      : Buffer.from(`globalThis.__PROMO_MANAGER_EMBEDDED = JSON.parse(Buffer.from('${Buffer.from(JSON.stringify(embeddedPayload)).toString('base64')}', 'base64').toString('utf8'));\n`);
    const policy = Buffer.from(JSON.stringify(grants)).toString('base64');
    const policyPrefix = Buffer.from(`globalThis.__PROMO_SFTP_BRANDS = JSON.parse(Buffer.from('${policy}', 'base64').toString('utf8'));\n`);
    const inputScript = Buffer.concat([policyPrefix, ...(embeddedPrefix ? [embeddedPrefix] : []), script]);
    const execute = () => new Promise((resolve, reject) => {
      const child = localRunner
        ? spawn(process.execPath, ['-', command, ...(encoded ? [encoded] : [])], {
          cwd: localRunnerCwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        })
        : spawn('ssh', [
          '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-i', sshIdentity,
          sshHost, remoteCommand,
        ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const stdout = [];
      const stderr = [];
      let outputBytes = 0;
      // 100 stores, five concurrent workers, 12 seconds per store. The
      // individual timers must expire first so valid results survive slow peers.
      const timeoutMs = command === 'bound-stores-account' ? 390_000
        : ['auth-tokens-accounts', 'auth-tokens'].includes(command) ? 265_000
        : ['download-account-batch', 'replace-account'].includes(command) ? 180_000 : 60_000;
      const outputLimit = command === 'download-account-batch' ? 64 * 1024 * 1024 : 20 * 1024 * 1024;
      const timer = setTimeout(() => child.kill(), timeoutMs);
      child.stdout.on('data', chunk => {
        outputBytes += chunk.length;
        if (outputBytes > outputLimit) child.kill();
        else stdout.push(chunk);
      });
      child.stderr.on('data', chunk => stderr.push(chunk));
      child.on('error', reject);
      child.on('close', code => {
        clearTimeout(timer);
        if (code !== 0) {
          if (command === 'auth-tokens' || command === 'auth-tokens-accounts') {
            reject(new Error('No se pudo validar la cuenta de promociones. Revisa los vínculos de las marcas y actualiza el gestor.'));
            return;
          }
          reject(new Error(`La consulta SFTP falló: ${Buffer.concat(stderr).toString('utf8').trim().slice(0, 1000) || `código ${code}`}`));
          return;
        }
        try { resolve(JSON.parse(Buffer.concat(stdout).toString('utf8'))); }
        catch { reject(new Error('La consulta SFTP devolvió una respuesta inválida.')); }
      });
      child.stdin.end(inputScript);
    });
    try {
      return await execute();
    } catch (error) {
      if (localRunner || !/(?:connection lost before handshake|connection reset|connection timed out|timed out while waiting for handshake|econnreset)/i.test(String(error?.message ?? error))) throw error;
      await new Promise(resolve => setTimeout(resolve, 750));
      return execute();
    }
  }

  async function withClient(action) {
    if (!credentialsFile) throw new Error('Configura SORIANA_CREDENTIALS_FILE para consultar el SFTP.');
    const credentials = await credentialsFromFile(path.resolve(credentialsFile));
    const client = new SftpClient('didi-promo-manager-soriana');
    try {
      await client.connect({
        host: credentials.host,
        port: credentials.port,
        username: credentials.username,
        password: credentials.password,
        readyTimeout: 30_000,
        keepaliveInterval: 10_000,
        keepaliveCountMax: 3,
        retries: 2,
        retry_minTimeout: 1500,
      });
      return await action(client, credentials.rootPath);
    } finally {
      await client.end().catch(() => false);
    }
  }

  async function requirePromotionAccount(accountId) {
    const id = String(accountId ?? '').trim();
    const account = (await listPromotionAccounts()).find(candidate => candidate.id === id);
    if (!account) throw new Error('Selecciona una cuenta SFTP de promociones configurada.');
    return account;
  }

  async function listFiles({ force = false, accountId = '' } = {}) {
    if (directory && !accountId) throw new Error('Selecciona una cuenta SFTP de promociones.');
    if (accountId) {
      const account = await requirePromotionAccount(accountId);
      const cached = accountFilesCache.get(account.id);
      if (!force && cached?.files.length && Date.now() - cached.loadedAt < cacheMs) return cached.files;
      if (!remoteConfigured && account.id !== 'soriana') throw new Error('El puente seguro de Tequila es necesario para consultar esta cuenta SFTP.');
      const entries = remoteConfigured
        ? await runRemote('list-account', JSON.stringify({ accountId: account.id }))
        : await withClient((client, rootPath) => client.list(rootPath));
      const files = normalizedFiles(entries, { generic: remoteConfigured, accountId: account.id });
      accountFilesCache.set(account.id, { loadedAt: Date.now(), files });
      return files;
    }
    if (!force && cache.files.length && Date.now() - cache.loadedAt < cacheMs) return cache.files;
    const entries = remoteConfigured
      ? await runRemote('list')
      : await withClient((client, rootPath) => client.list(rootPath));
    const files = normalizedFiles(entries);
    cache = { loadedAt: Date.now(), files };
    return files;
  }

  async function download(fileName, { accountId = '' } = {}) {
    const account = accountId ? await requirePromotionAccount(accountId) : null;
    const name = account ? safeAccountFileName(fileName) : safeFileName(fileName);
    const listed = (await listFiles({ accountId: account?.id ?? '' })).find(file => file.name === name);
    if (!listed) throw new Error('El archivo SFTP ya no aparece en el listado. Actualiza y vuelve a elegirlo.');
    if (!listed.loadable) throw new Error('El archivo SFTP está vacío o supera el máximo de 12 MB.');
    const buffer = remoteConfigured
      ? Buffer.from((await runRemote(account ? 'download-account' : 'download', account ? JSON.stringify({ accountId: account.id, fileName: name }) : name)).contentBase64, 'base64')
      : await withClient(async (client, rootPath) => client.get(posix.join(rootPath, name)));
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_FILE_SIZE) {
      throw new Error('El archivo SFTP descargado está vacío o supera el máximo de 12 MB.');
    }
    return { fileName: name, buffer };
  }

  async function downloadMany(fileNames, { accountId = '' } = {}) {
    const account = await requirePromotionAccount(accountId);
    if (!Array.isArray(fileNames) || !fileNames.length || fileNames.length > 1000) {
      throw new Error('Selecciona entre 1 y 1000 archivos SFTP para procesar.');
    }
    const names = [...new Set(fileNames.map(safeAccountFileName))];
    const listedFiles = await listFiles({ accountId: account.id });
    const listedByName = new Map(listedFiles.map(file => [file.name, file]));
    for (const name of names) {
      const listed = listedByName.get(name);
      if (!listed) throw new Error(`El archivo ${name} ya no aparece en el SFTP.`);
      if (!listed.loadable) throw new Error(`El archivo ${name} está vacío o supera 12 MB.`);
    }
    if (!remoteConfigured) {
      return withClient(async (client, rootPath) => {
        const result = [];
        for (const name of names) {
          const buffer = await client.get(posix.join(rootPath, name));
          if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_FILE_SIZE) throw new Error(`El archivo ${name} tiene un tamaño inválido.`);
          result.push({ fileName: name, buffer });
        }
        return result;
      });
    }
    const result = [];
    for (let index = 0; index < names.length; index += 20) {
      const chunk = names.slice(index, index + 20);
      const response = await runRemote('download-account-batch', JSON.stringify({ accountId: account.id, fileNames: chunk }));
      const files = Array.isArray(response.files) ? response.files : [];
      if (files.length !== chunk.length) throw new Error('El SFTP no devolvió todos los archivos solicitados.');
      for (const file of files) {
        const name = safeAccountFileName(file.fileName);
        const buffer = Buffer.from(String(file.contentBase64 ?? ''), 'base64');
        if (!buffer.length || buffer.length > MAX_FILE_SIZE) throw new Error(`El archivo ${name} tiene un tamaño inválido.`);
        result.push({ fileName: name, buffer });
      }
    }
    return result;
  }

  async function replacePromotionFile(accountId, fileName, buffer, options = {}) {
    if (!remoteConfigured) throw new Error('El puente seguro de Tequila es necesario para editar archivos SFTP.');
    const account = await requirePromotionAccount(accountId);
    const name = safeAccountFileName(fileName);
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_FILE_SIZE) {
      throw new Error('El archivo editado está vacío o supera 12 MB.');
    }
    const expectedSha256 = String(options.expectedSha256 ?? '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedSha256)) throw new Error('Falta la huella SHA-256 del archivo original.');
    const operationId = String(options.operationId ?? '').trim();
    if (!/^[A-Za-z0-9-]{8,80}$/.test(operationId)) throw new Error('El identificador de la operación SFTP no es válido.');
    const response = await runRemote('replace-account', '', {
      accountId: account.id,
      fileName: name,
      expectedSha256,
      operationId,
      contentBase64: buffer.toString('base64'),
    });
    accountFilesCache.delete(account.id);
    return response;
  }

  async function requestTokens(stores, partial) {
    if (!remoteConfigured) throw new Error('El puente seguro de Tequila es necesario para autenticar múltiples tiendas.');
    if (!Array.isArray(stores) || !stores.length) throw new Error('Selecciona al menos una tienda destino.');
    const selections = stores.map(store => ({
      accountId: String(store.sftpAccountId ?? '').trim(),
      appShopId: String(store.appShopId ?? '').trim(),
      brandId: String(store.brandId ?? '').trim(),
      shopId: String(store.shopId ?? '').trim(),
    }));
    const hasAccountScope = selections.every(selection => selection.accountId);
    if (selections.some(selection => Boolean(selection.accountId) !== hasAccountScope)) {
      throw new Error('La selección mezcla tiendas con y sin una cuenta SFTP asociada.');
    }
    const errors = new Map();
    const tokens = new Map();
    const byKey = new Map();
    const keyOf = hasAccountScope ? tokenKey : item => item.appShopId;
    for (const [index, selection] of selections.entries()) {
      const grant = sharedAccounts.get(selection.accountId.toLowerCase());
      if (directory) {
        const linked = await requirePromotionAccount(selection.accountId);
        if (!linked.brands.some(b => b.brandId === selection.brandId)) {
          throw new Error('La marca no está autorizada para esta cuenta SFTP.');
        }
      }
      if (grant && !grant.brandIds.includes(selection.brandId)) {
        throw new Error('La tienda o la marca no está autorizada para esta cuenta SFTP.');
      }
      if (!/^[A-Za-z0-9]{1,64}$/.test(selection.appShopId) || (grant && !/^\d{1,64}$/.test(selection.shopId))) {
        const message = 'La tienda no tiene un Shop ID o App Shop ID válido.';
        if (!partial) throw new Error(message);
        errors.set(stores[index].id, message);
        continue;
      }
      byKey.set(keyOf(selection), selection);
    }
    if (!byKey.size) return { tokens, errors };
    const pending = [...byKey.values()];
    const response = hasAccountScope
      ? await runRemote('auth-tokens-accounts', JSON.stringify(partial ? { partial, selections: pending } : pending))
      : await runRemote('auth-tokens', JSON.stringify([...byKey.keys()]));
    const results = new Map();
    const successes = hasAccountScope
      ? response.tokens
      : Object.entries(response.tokens ?? {}).map(([appShopId, token]) => ({ appShopId, token }));
    for (const item of [...(successes ?? []), ...(response.errors ?? [])]) {
      const key = keyOf(item);
      results.set(key, results.has(key) ? { error: 'ambiguous' } : item);
    }
    for (const [index, store] of stores.entries()) {
      if (errors.has(store.id)) continue;
      const result = results.get(keyOf(selections[index]));
      if (result?.error || typeof result?.token !== 'string' || !result.token.trim()) {
        errors.set(store.id, authenticationMessage(result));
      } else {
        tokens.set(store.id, result.token.trim());
      }
    }
    return { tokens, errors };
  }

  async function getAuthTokens(stores) {
    const { tokens, errors } = await requestTokens(stores, false);
    if (errors.size) throw new Error(errors.values().next().value);
    return tokens;
  }

  async function getStoreDirectory({ force = false } = {}) {
    if (!remoteConfigured) return { brandName: 'Soriana', stores: [] };
    if (!force && storeDirectoryCache.value && Date.now() - storeDirectoryCache.loadedAt < 5 * 60_000) {
      return storeDirectoryCache.value;
    }
    const response = await runRemote('stores');
    const stores = Array.isArray(response.stores) ? response.stores.map(store => ({
      shopId: String(store.shopId ?? ''),
      appShopId: String(store.appShopId ?? ''),
      name: String(store.name ?? '').trim(),
      city: String(store.city ?? '').trim(),
    })).filter(store => /^[A-Za-z0-9]{1,64}$/.test(store.appShopId)) : [];
    const value = { brandName: String(response.brandName ?? 'Soriana'), stores };
    storeDirectoryCache = { loadedAt: Date.now(), value };
    return value;
  }

  async function listPromotionAccounts({ force = false } = {}) {
    if (!remoteConfigured) return [{ id: 'soriana', name: 'Soriana', filePattern: 'promocionesdidi_*.csv', brands: [], stores: [] }];
    if (!force && promotionAccountsCache.value && Date.now() - promotionAccountsCache.loadedAt < 5 * 60_000) {
      return promotionAccountsCache.value;
    }
    const response = await runRemote('configuration');
    const seen = new Set();
    const accounts = (Array.isArray(response.rules) ? response.rules : []).flatMap(rule => {
      const name = String(rule?.sftpApplication?.name ?? '').trim();
      if (rule?.active !== true || !name || seen.has(name)) return [];
      seen.add(name);
      const grant = sharedAccounts.get(name.toLowerCase());
      const source = rule.sftpApplication;
      const linked = byId.get(source.id);
      if (directory && (!linked || linked.accountName !== name)) return [];
      const catalog = grant ? source.brands : (source.brand ? [source.brand] : []);
      if (grant && (grant.sftpApplicationId !== source.id || !Array.isArray(catalog)
        || catalog.length !== grant.brandIds.length || !grant.brandIds.every(id => catalog.some(b => b.brandId === id)))) {
        throw new Error(`Catálogo incompleto o no autorizado para ${name}.`);
      }
      const brands = catalog.map(brand => ({ brandId: String(brand.brandId), brandName: String(brand.brandName) }));
      if (linked && (brands.length !== linked.brandIds.length || brands.some(brand => !linked.brandIds.includes(brand.brandId)))) {
        // Never silently fall back to a previous association.
        return [];
      }
      const stores = catalog.flatMap((brand, index) => (brand.shops ?? []).map(store => ({
        ...brands[index],
        shopId: String(store?.shopId ?? '').trim(),
        appShopId: String(store?.appShopId ?? '').trim(),
        name: String(store?.name ?? '').trim(),
        city: String(store?.city ?? '').trim(),
      }))).filter(store => /^[A-Za-z0-9]{1,64}$/.test(store.appShopId));
      return [{
        id: name,
        name,
        managedLinks: Boolean(linked),
        strictScope: Boolean(grant),
        ruleName: String(rule.name ?? '').trim(),
        filePattern: String(rule.filePattern ?? '').trim(),
        brandId: brands.length === 1 ? brands[0].brandId : '',
        brandName: brands.length === 1 ? brands[0].brandName : '',
        brands,
        stores,
      }];
    }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
    promotionAccountsCache = { loadedAt: Date.now(), value: accounts };
    return accounts;
  }

  async function fetchPromotionAccountStores(accountId) {
    if (!remoteConfigured) throw new Error('El puente seguro de Tequila es necesario para actualizar las tiendas de la aplicación.');
    const id = String(accountId ?? '').trim();
    if (!id || id.length > 160) throw new Error('Selecciona una cuenta SFTP de promociones válida.');
    const account = directory ? await requirePromotionAccount(id) : null;
    if (account && !account.brands.length) throw new Error('Vincula una marca en Aplicaciones SFTP antes de actualizar tiendas.');
    if (sharedAccounts.has(id.toLowerCase())) {
      const account = (await listPromotionAccounts({ force: true })).find(item => item.id === id);
      if (!account?.stores.length) throw new Error('La cuenta compartida no tiene tiendas verificadas disponibles.');
      return account;
    }
    const response = await runRemote('bound-stores-account', JSON.stringify({ accountId: id }));
    if (account && (response.accountId !== account.id || response.brandId !== account.brandId)) {
      throw new Error('La vinculación de la cuenta cambió. Actualiza el gestor antes de continuar.');
    }
    const stores = Array.isArray(response.stores) ? response.stores.map(store => ({
      shopId: String(store?.shopId ?? '').trim(),
      appShopId: String(store?.appShopId ?? '').trim(),
      name: String(store?.name ?? '').trim(),
      city: String(store?.city ?? '').trim(),
    })).filter(store => /^\d{1,64}$/.test(store.shopId) && /^[A-Za-z0-9]{1,64}$/.test(store.appShopId)) : [];
    if (!stores.length) throw new Error('DiDi no devolvió tiendas vinculadas para la cuenta seleccionada.');
    return {
      id: String(response.accountId ?? id),
      name: String(response.accountId ?? id),
      brandId: String(response.brandId ?? '').trim(),
      brandName: String(response.brandName ?? '').trim(),
      stores,
    };
  }

  return {
    linkRevision: options.links?.revision,
    configured: remoteConfigured || Boolean(credentialsFile),
    authConfigured: remoteConfigured,
    listFiles,
    download,
    downloadMany,
    replacePromotionFile,
    getAuthTokens,
    getAuthTokenResults: stores => requestTokens(stores, true),
    getStoreDirectory,
    listPromotionAccounts,
    fetchPromotionAccountStores,
  };
}
