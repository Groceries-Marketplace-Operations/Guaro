import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createSorianaSftp } from '../src/soriana-sftp.mjs';
import { linkedAccounts, readBrandLinks } from '../src/brand-links.mjs';

const grants = [{ sftpApplicationId: '10000000-1111-4444-8111-000000000001', accountName: 'RFPPromoProd',
  applicationName: 'MX_P_RFP', brandIds: ['101', '102', '103', '104', '105'] }];
const grant = grants.find(g => g.accountName === 'RFPPromoProd');
const script = await readFile(new URL('../scripts/remote-soriana-sftp.cjs', import.meta.url), 'utf8');

test('production directory reads active promotion readers, preserves text IDs and invalidates edited links', async () => {
  const application = { id: 'app', appName: 'Shared API' };
  const row = {
    id: grant.sftpApplicationId, name: grant.accountName, linksUpdatedAt: new Date('2026-12-17T12:33:00Z'),
    brandLinks: ['5764608999999999999', '5764608999999999998'].map(brandId => ({ brand: { brandId, application } })),
  };
  let query;
  const db = { sftpApplication: { findMany: async args => { query = args; return [row]; } } };
  const links = await readBrandLinks(db);
  assert.deepEqual(query.where, {
    purpose: 'promotions', deletedAt: null, active: true,
    fileIntegrationRules: { some: { kind: 'complex_promotion_reader', deletedAt: null, active: true } },
  });
  assert.deepEqual(query.select.brandLinks.where, { brand: { deletedAt: null } });
  assert.doesNotMatch(JSON.stringify(query.select), /password|secret/i);
  assert.deepEqual(links.accounts[0].brandIds, ['5764608999999999999', '5764608999999999998']);
  assert.equal(links.accounts[0].applicationId, 'app');
  application.id = 'other-app-with-same-name';
  assert.notEqual((await readBrandLinks(db)).revision, links.revision);
  row.brandLinks[0].brand.application = null;
  assert.equal((await readBrandLinks(db)).accounts[0].applicationName, null);
  row.brandLinks = [];
  assert.deepEqual((await readBrandLinks(db)).accounts[0].brandIds, []);
});

test('directory errors cannot expose database connection details or load a fallback account', async () => {
  const db = { sftpApplication: { findMany: async () => { throw new Error('PRIVATE_DATABASE_ADDRESS'); } } };
  await assert.rejects(readBrandLinks(db), error => /Aplicaciones SFTP/.test(error.message) && !/PRIVATE/.test(error.message));
});

test('unlinked active account has no stores or token fallback, migrated single account keeps its refresh', async () => {
  const unlinked = { ...grant, brandIds: [], applicationName: null };
  const single = { sftpApplicationId: '10000000-1111-4444-8111-000000000008', accountName: 'SinglePromo', brandIds: ['900'] };
  const commands = [];
  const shop = { shopId: '5764608999999999999', appShopId: '001', name: 'Store' };
  const sftp = createSorianaSftp({
    links: linkedAccounts([unlinked, single]),
    runRemote: async command => {
      commands.push(command);
      if (command === 'bound-stores-account') {
        return { accountId: single.accountName, brandId: '900', stores: [shop] };
      }
      assert.equal(command, 'configuration');
      return { rules: [
        { active: true, sftpApplication: { id: unlinked.sftpApplicationId, name: unlinked.accountName, brand: null } },
        { active: true, sftpApplication: { id: single.sftpApplicationId, name: single.accountName,
          brand: { brandId: '900', brandName: 'Original', shops: [shop] } } },
      ] };
    },
  });
  const accounts = await sftp.listPromotionAccounts();
  const empty = accounts.find(account => account.id === unlinked.accountName);
  assert.equal(empty.managedLinks, true);
  assert.deepEqual(empty.brands, []);
  assert.deepEqual(empty.stores, []);
  await assert.rejects(sftp.listFiles(), /Selecciona una cuenta/);
  await assert.rejects(sftp.fetchPromotionAccountStores(unlinked.accountName), /Vincula una marca/);
  await assert.rejects(sftp.getAuthTokens([{ ...shop, sftpAccountId: unlinked.accountName, brandId: '900' }]), /no está autorizada/);
  await assert.rejects(sftp.getAuthTokens([shop]), /Selecciona una cuenta/);
  assert.equal((await sftp.fetchPromotionAccountStores(single.accountName)).stores[0].appShopId, '001');
  assert.deepEqual(commands, ['configuration', 'bound-stores-account']);
});

test('both web assets use the authenticated Tequila proxy for JSON operations and file downloads', async () => {
  const assets = async base => Promise.all(['app.js', 'extra.css', 'styles.css', 'index.html'].map(async file =>
    (await readFile(new URL(base + file, import.meta.url), 'utf8')).replaceAll('\r\n', '\n')));
  const web = await assets('../web/');
  assert.deepEqual(web, await assets('../../frontend/public/promo-manager/'));
  assert.doesNotMatch(web.join(''), /127\.0\.0\.1|localhost/);
  assert.equal((web[0].match(/\/tequila\/api\/promo-manager/g) ?? []).length, 2);
  assert.equal((web[0].match(/Authorization:\s*`Bearer/g) ?? []).length, 2);
  assert.match(web[3], /href="\/tequila\/sftp-applications"/);
});

test('la política distingue marcas, cuenta y vigencia y rechaza duplicados e IDs redondeados', () => {
  const a = linkedAccounts(grants);
  assert.notEqual(a.revision, linkedAccounts([{ ...grant, editedAt: '2026-12-17' }]).revision);
  assert.throws(() => linkedAccounts([...grants, grant]));
  assert.throws(() => linkedAccounts([{ ...grant, brandIds: ['101', '101'] }]));
  assert.throws(() => linkedAccounts([{ ...grant, brandIds: [Number.MAX_SAFE_INTEGER + 1] }]));
});

test('quitar todas las marcas no recupera el vínculo anterior ni autoriza otra cuenta', async () => {
  const links = linkedAccounts([{ ...grant, editedAt: '2026-12-17', brandIds: [] }]);
  const sftp = createSorianaSftp({ links, runRemote: async command => {
    assert.equal(command, 'configuration');
    return { rules: [
      { active: true, sftpApplication: { id: grant.sftpApplicationId, name: grant.accountName,
        brand: { brandId: 'old' }, brands: [] } },
      { active: true, sftpApplication: { id: 'another', name: 'other', brand: { brandId: 'old' } } },
    ] };
  } });
  const accounts = await sftp.listPromotionAccounts();
  assert.deepEqual(accounts.map(a => a.brands), [[]]);
  await assert.rejects(sftp.getAuthTokens([{ sftpAccountId: grant.accountName, brandId: 'old', appShopId: '1' }]), /no está autorizada/);
});

// Execute both sides of the bridge with an in-memory database and a fake token provider.
function fixture() {
  const account = { name: grant.accountName, id: grant.sftpApplicationId };
  const mono = { name: 'Solo', id: 's1', brandId: 'b1' };
  const application = { id: 'a1', appName: 'MX_P_RFP', appId: 'test-app', appSecret: 'fake' };
  const brands = grant.brandIds.map((brandId, index) => ({
    brandId, brandName: 'Brand ' + index, application: { ...application },
    shops: [{ shopId: '576460854102661710' + index, appShopId: '00' + index, name: 'Store ' + index, city: 'Test' }],
  }));
  const single = { id: 'b1', brandId: '901', brandName: 'Single', shops: [{ shopId: '800', appShopId: '001' }] };
  const calls = [];
  const db = {
    fileIntegrationRule: {
      findMany: async () => [account, mono].map(a => ({ active: true, sftpApplication: { ...a } })),
      findFirst: async () => ({ id: 'active-rule' }),
    },
    sftpApplication: { findMany: async () => [account, mono] },
    brand: { findMany: async ({ where, select }) => where.id
      ? [select.application ? { id: single.id, brandId: single.brandId, application } : single] : brands },
    $disconnect() {},
  };
  async function runRemote(command, payload = '') {
    let out;
    let error;
    const modules = {
      'node:path': {}, 'node:crypto': {}, 'ssh2-sftp-client': {},
      '@prisma/client': { PrismaClient: class { constructor() { return db; } } },
      './dist/common/crypto.util': { decrypt: value => value },
      './dist/queue/handlers/didi-food.util': {
        getAuthToken: async (appId, secret, appShopId) => {
          calls.push([appId, appShopId]);
          return 'fake-' + appShopId;
        },
      },
    };
    await runInNewContext(script, {
      Buffer, __PROMO_SFTP_BRANDS: grants, require: name => modules[name],
      process: {
        argv: ['node', '-', command, Buffer.from(payload).toString('base64url')], env: {},
        stdout: { write: s => { out = s; } }, stderr: { write: s => { error = s; } },
      },
    });
    if (error) throw new Error(error);
    return JSON.parse(out);
  }
  const sftp = createSorianaSftp({ runRemote, links: { accounts: [
    ...grants, { sftpApplicationId: mono.id, accountName: mono.name, brandIds: [single.brandId] },
  ] } });
  return { sftp, account, calls, brands };
}

test('shared and single-brand accounts keep their respective ownership after refresh', async () => {
  const { sftp } = fixture();
  const [shared, single] = await sftp.listPromotionAccounts();
  assert.equal(shared.id, grant.accountName);
  assert.equal(shared.brandId, '');
  assert.equal(shared.brandName, '');
  assert.deepEqual(shared.brands.map(b => b.brandId), grant.brandIds);
  assert.deepEqual(shared.stores.map(s => s.brandId), grant.brandIds);
  assert.deepEqual(await sftp.fetchPromotionAccountStores(shared.id), shared);
  assert.equal(single.brandId, '901');
  assert.equal(single.stores[0].brandName, 'Single');
  assert.ok(!JSON.stringify(shared).includes('appSecret'));
});

test('authentication is scoped by shop, brand and account, even for the same appShopId across accounts', async () => {
  const { sftp, calls } = fixture();
  const [shared, single] = await sftp.listPromotionAccounts();
  const scope = (a, i) => ({ ...a.stores[i], id: a.id + i, sftpAccountId: a.id });
  const tokens = await sftp.getAuthTokens([scope(shared, 1), scope(shared, 4), scope(single, 0)]);
  assert.equal(tokens.get(grant.accountName + '4'), 'fake-004');
  assert.equal(tokens.size, 3);
  assert.equal(calls.length, 3);
});

test('a changed shop, mismatched brand or ambiguous appShopId stops the entire batch before token requests', async () => {
  const { sftp, calls, brands } = fixture();
  const [shared] = await sftp.listPromotionAccounts();
  const [a, b] = shared.stores.map((s, i) => ({ ...s, id: 't' + i, sftpAccountId: shared.id }));
  await assert.rejects(sftp.getAuthTokens([a, { ...b, brandId: a.brandId }]), /no pertenece/);
  await assert.rejects(sftp.getAuthTokens([a, { ...b, shopId: '1234' }]), /no pertenece/);
  await assert.rejects(sftp.getAuthTokens([{ ...a, brandId: '999' }]), /no está autorizada/);
  brands[1].shops[0].appShopId = a.appShopId;
  await assert.rejects(sftp.getAuthTokens([a]), /ambiguo/);
  assert.deepEqual(calls, []);
});

test('rejects replaced SFTP accounts and unexpected API credentials', async () => {
  const { sftp, account, brands } = fixture();
  brands[0].application.appName = 'Other';
  await assert.rejects(sftp.listPromotionAccounts(), /aplicación/);
  account.id = 'new-id';
  await assert.rejects(sftp.listPromotionAccounts(), /cuenta SFTP cambió/);
});

test('link changes just before authentication also stop an in-flight selection', async () => {
  const { sftp, account, calls } = fixture();
  const [shared] = await sftp.listPromotionAccounts();
  account.linksUpdatedAt = new Date();
  await assert.rejects(sftp.getAuthTokens([{ ...shared.stores[0], id: 'first', sftpAccountId: shared.id }]), /cambiaron/);
  assert.deepEqual(calls, []);
});
