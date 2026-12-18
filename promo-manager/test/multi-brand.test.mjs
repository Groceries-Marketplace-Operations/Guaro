import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPromoServer } from '../src/server.mjs';

// Estos dos IDs se confundirían si el catálogo los convirtiera a Number.
const A = '5764608000000000001';
const B = '5764608000000000002';
const other = '5764608000000000003';
const brands = [{ brandId: A, brandName: 'Marca A' }, { brandId: B, brandName: 'Marca B' }];
const csv = code => Buffer.from(
  'shopid|activityid|activityname|startdate|enddate|activitttype|skuid|discountamount|discountpercentage|mxn_n|mxn_m|bxgy_x|bxgy_y|activityaction\n'
  + `${code}|12345|Prueba|2026-12-01 00:00:00|2026-12-31 23:59:59|2|7500000000001||20|||||1\n`,
);
function file(sourceShopId, day = '02') {
  return {
    name: `promocionesdidi_${sourceShopId}_202612${day}120000.csv`,
    sourceShopId, modifiedAt: `2026-12-${day}T12:00:00Z`, size: csv(sourceShopId).length, loadable: true,
  };
}

async function setup(t, { ambiguous = false, csvFor = csv, accountId = 'RFP', readLinks } = {}) {
  const stores = [];
  function add(brand, appShopId) {
    stores.push({
      ...brand, appShopId, shopId: `576460811111111111${stores.length}`,
      name: `${brand.brandName} ${appShopId}`, city: 'Monterrey',
    });
  }
  add(brands[0], '001');
  add(brands[1], '1');
  const files = [file('001', '01'), file('001'), file('1'), file('SINREGISTRO')];
  if (ambiguous) {
    add(brands[0], 'X2');
    add(brands[1], 'X2');
    files.push(file('X2'));
  }
  const downloads = [];
  const forbidden = t.mock.fn(() => { throw new Error('Esta prueba solo admite vistas previas'); });
  const provider = {
    configured: true, authConfigured: true, replacePromotionFile: forbidden, getAuthTokens: forbidden,
    async listPromotionAccounts() {
      return [{ id: accountId, name: accountId, brandId: '', brandName: '', brands, stores }];
    },
    async listFiles(options) {
      assert.equal(options.accountId, accountId);
      return files;
    },
    async download(fileName, options) {
      assert.equal(options.accountId, accountId);
      downloads.push(fileName);
      const match = files.find(entry => entry.name === fileName);
      return { fileName, buffer: csvFor(match.sourceShopId) };
    },
  };
  const auditRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'promo-multi-brand-'));
  const server = createPromoServer({ sorianaSftp: provider, fetchImpl: forbidden, auditRoot,
    readLinks, makeProvider: links => ({ ...provider, linkRevision: links.revision,
      listPromotionAccounts: async () => links.empty ? [] : provider.listPromotionAccounts() }),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(auditRoot, { recursive: true, force: true });
    assert.equal(forbidden.mock.callCount(), 0);
  });
  async function api(route, body, status = 200) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${route}`, body && {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, data.error || route);
    return data;
  }
  return { api, downloads, config: await api('config') };
}

const manual = { sftpAccountId: 'RFP', destinationMode: 'all', activityIds: ['12345'], types: [2] };
const automatic = {
  accountId: 'RFP', fileMode: 'latest', types: [2], newActivityId: '67890',
  updateDates: false, writeSftp: false, sendApi: true,
};

test('guardar vínculos invalida ambas vistas previas antes de autenticar o escribir', async t => {
  let links = { revision: 'old' };
  const { api } = await setup(t, { readLinks: async () => links });
  const { sessionId } = await api('files', { fileName: 'sample.csv', contentBase64: csv('001').toString('base64') });
  const a = await api('preview', { ...manual, sessionId, brandIds: [A] });
  const b = await api('sftp-automation/preview', { ...automatic, brandIds: [A] });
  links = { revision: 'new', empty: true };
  const loaded = await api('config');
  assert.deepEqual(loaded.sftpAccounts, []);
  assert.deepEqual(loaded.stores, []);
  for (const [path, id] of [['send', a.previewId], ['sftp-automation/execute', b.previewId]]) {
    const err = await api(path, { previewId: id, confirmed: true }, 400);
    assert.match(err.error, /Cambiaron las marcas/);
  }
});

test('cambio en otra pestaña detiene la preparación con el catálogo anterior', async t => {
  let rev = 1;
  const { api } = await setup(t, { readLinks: async () => ({ revision: String(rev) }) });
  rev++;
  const result = await api('sftp-automation/preview', { ...automatic, brandIds: [A] }, 400);
  assert.match(result.error, /Actualiza el gestor/);
});

test('una cuenta conserva dos marcas y la selección de todas las tiendas respeta sus IDs exactos', async t => {
  const { api, config } = await setup(t);
  assert.equal(config.sftpAccounts.length, 1);
  assert.deepEqual(config.sftpAccounts[0].brands.map(b => [b.brandId, b.storeCount]).sort(), [[A, 1], [B, 1]]);
  const storeA = config.stores.find(s => s.brandId === A);
  const storeB = config.stores.find(s => s.brandId === B);
  assert.equal(storeA.appShopId, '001');
  assert.equal(storeB.appShopId, '1');
  const { sessionId } = await api('files', { fileName: 'local.csv', contentBase64: csv('001').toString('base64') });
  const params = { ...manual, sessionId };
  const onlyA = await api('preview', { ...params, brandIds: [A] });
  assert.deepEqual(onlyA.stores.map(s => s.id), [storeA.id]);
  const both = await api('preview', { ...params, brandIds: [A, B] });
  assert.deepEqual(both.stores.map(s => s.id).sort(), [storeA.id, storeB.id].sort());
  await api('preview', { ...params, brandIds: [A], destinationMode: 'selected', storeIds: [storeB.id] }, 400);
  for (const brandIds of [undefined, [], [A, other]]) {
    await api('preview', { ...params, brandIds }, 400);
  }
});

test('el listado filtra después de resolver el código contra todas las marcas de la cuenta', async t => {
  const { api, downloads } = await setup(t, { ambiguous: true });
  const listing = await api('sftp-files?accountId=RFP');
  assert.equal(listing.total, 3);
  assert.deepEqual(listing.files.map(f => f.brandId).sort(), [A, A, B]);
  assert.equal(listing.files.find(f => f.sourceShopId === '1').brandName, 'Marca B');
  const filtered = await api(`sftp-files?accountId=RFP&brandIds=${A}`);
  assert.equal(filtered.total, 2);
  assert.ok(filtered.files.every(f => f.sourceShopId === '001'));
  assert.deepEqual(filtered.excluded, { unmatched: 1, ambiguous: 1, outsideSelection: 1 });
  const both = await api(`sftp-files?accountId=RFP&brandIds=${A},${B}`);
  assert.equal(both.total, 3);
  assert.deepEqual(downloads, []);
});

test('un archivo SFTP de A no permite seleccionar destinos de B, aunque ambas compartan cuenta', async t => {
  const { api, downloads, config } = await setup(t, { ambiguous: true });
  const params = { accountId: 'RFP', brandIds: [A] };
  for (const code of ['X2', 'SINREGISTRO', '1']) {
    await api('sftp-files/load', { ...params, fileName: file(code).name }, 400);
  }
  assert.deepEqual(downloads, []);
  const loaded = await api('sftp-files/load', { ...params, fileName: file('001').name });
  assert.equal(loaded.sourceBrandId, A);
  assert.equal(loaded.sourceStoreId, config.stores.find(s => s.appShopId === '001').id);
  const preview = { ...manual, sessionId: loaded.sessionId, destinationMode: 'selected' };
  await api('preview', { ...preview, brandIds: [A], storeIds: [loaded.sourceStoreId] });
  const storeB = config.stores.find(s => s.appShopId === '1');
  await api('preview', { ...preview, brandIds: [B], storeIds: [storeB.id] }, 400);
});

test('operación SFTP omite archivos ajenos, ambiguos o sin correspondencia antes de descargarlos', async t => {
  const { api, downloads } = await setup(t, { ambiguous: true });
  for (const brandIds of [undefined, [], [A, other]]) {
    await api('sftp-automation/preview', { ...automatic, brandIds }, 400);
  }
  await api('sftp-automation/preview', {
    ...automatic, brandIds: [B], fileMode: 'specific', fileName: file('001').name,
  }, 400);
  assert.deepEqual(downloads, []);
  const preview = await api('sftp-automation/preview', { ...automatic, brandIds: [A] });
  assert.deepEqual(downloads, [file('001').name]);
  assert.equal(preview.summary.readyFiles, 1);
  assert.equal(preview.files[0].store.appShopId, '001');
  assert.equal(preview.files[0].brandName, 'Marca A');
});

test('vista previa de ambas marcas toma solo el archivo más reciente de cada tienda', async t => {
  const { api, downloads } = await setup(t);
  const preview = await api('sftp-automation/preview', { ...automatic, brandIds: [A, B] });
  assert.deepEqual(downloads.sort(), [file('001').name, file('1').name].sort());
  assert.equal(preview.summary.storesToSend, 2);
  assert.equal(preview.summary.filesToEdit, 0);
  assert.deepEqual(preview.samplePayloads.map(p => [p.store.brandId, p.store.appShopId]).sort(), [[A, '001'], [B, '1']]);
});

const simulation = {
  accountId: 'RFPPromoProd', brandIds: [A, B], types: [2, 4, 8], fileMode: 'latest',
  simulationOnly: true, sendApi: false, writeSftp: false, updateDates: false,
};

test('simulación RFP sin ejecutar, separador adicional en la fecha y un archivo de solo encabezado', async t => {
  const { api, downloads } = await setup(t, {
    accountId: simulation.accountId,
    csvFor(code) {
      const text = csv(code).toString();
      return Buffer.from(code === '001' ? text.replace(' 23:59:59', ' :23:59:59') : text.split('\n')[0]+'\n');
    },
  });
  for (const flag of ['updateDates', 'sendApi', 'writeSftp']) {
    await api('sftp-automation/preview', { ...simulation, [flag]: true }, 400);
  }
  assert.deepEqual(downloads, []);
  const report = await api('sftp-automation/preview', simulation);
  assert.equal(report.executable, false);
  assert.equal(report.previewId, undefined);
  assert.equal(report.auditDirectory, undefined);
  assert.equal(report.totals.stores, 1);
  assert.equal(report.summary.skippedFiles, 1);
  assert.equal(report.summary.storesToSend, 0);
  assert.equal(report.summary.filesToEdit, 0);
  assert.equal(report.files.find(f => f.brandId === A).rules.normalizedDates, 1);
  const payload = report.samplePayloads[0].payload;
  assert.equal(payload.auth_token, '{{auth_token}}');
  assert.equal(payload.promo_list[0].activity_id, '12345');
  assert.equal(payload.promo_list[0].end_date, '2026-12-31 23:59:59');
});

test('RFP rechaza horas inválidas incluso si se corrige un separador', async t => {
  const { api } = await setup(t, { accountId: simulation.accountId,
    csvFor: code => Buffer.from(csv(code).toString().replace(' 23:59:59', ' :26:39:01')) });
  const report = await api('sftp-automation/preview', simulation);
  assert.equal(report.summary.blockedFiles, 2);
  assert.equal(report.totals.stores, 0);
});

test('rechaza el contenido de otra tienda aunque el nombre del archivo sí corresponda', async t => {
  const { api } = await setup(t, { accountId: simulation.accountId, csvFor: () => csv('1') });
  const report = await api('sftp-automation/preview', simulation);
  assert.equal(report.summary.blockedFiles, 1);
  assert.equal(report.samplePayloads[0].store.brandId, B);
  await api('sftp-files/load', {accountId: simulation.accountId, fileName:file('001').name, brandIds:[A]}, 400);
});

test('en diagnóstico la muestra de cada marca se resuelve en el SFTP compartido', async t => {
  const { api } = await setup(t, { accountId: simulation.accountId, ambiguous: true });
  const report = await api('diagnostics');
  assert.deepEqual(report.results.map(r => [r.brandId, r.sample.sourceShopId]).sort(), [[A, '001'], [B, '1']]);
  const changed = await api('diagnostics/sample', { accountId: simulation.accountId, fileName: file('1').name });
  assert.equal(changed.result.brandId, B);
  await api('diagnostics/sample', { accountId: simulation.accountId, fileName: file('X2').name }, 400);
});
