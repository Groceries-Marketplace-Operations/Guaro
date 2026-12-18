import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createSorianaSftp } from '../src/soriana-sftp.mjs';

const script = await readFile(new URL('../scripts/remote-soriana-sftp.cjs', import.meta.url), 'utf8');
const grant = { sftpApplicationId: 'sftp', accountName: 'Shared', applicationName: 'MX', brandIds: ['100', '200'] };
const application = { id: 'a', appName: 'MX', appId: 'test', appSecret: 'PRIVATE' };
const store = code => ({
  id: 'store-' + code, sftpAccountId: grant.accountName, brandId: '100',
  shopId: String(5764607584313806000n + BigInt(code)), appShopId: String(code),
});

// Run both real bridge entry points without a database, network or credentials.
function fixture(stores) {
  const brands = grant.brandIds.map(brandId => ({
    brandId, application, shops: stores.filter(s => s.brandId === brandId),
  }));
  const account = { id: grant.sftpApplicationId, name: grant.accountName };
  const db = {
    fileIntegrationRule: {
      findMany: async () => [{ active: true, sftpApplication: { ...account } }],
      findFirst: async () => ({ id: 'active' }),
    },
    sftpApplication: { findMany: async () => [account] },
    brand: { findMany: async () => brands, findFirst: async () => ({ application }) },
    $disconnect() {},
  };
  const calls = [];
  const modules = {
    'node:path': {}, 'node:crypto': {}, 'ssh2-sftp-client': {},
    '@prisma/client': { PrismaClient: class { constructor() { return db; } } },
    './dist/common/crypto.util': { decrypt: value => value },
    './dist/queue/handlers/didi-food.util': {
      async getAuthToken(app, secret, code) {
        calls.push(code);
        if (code === '86') throw new Error('refresh failed ' + secret + ' (errno=10101)');
        if (code === '87') throw new Error('upstream error ?app_secret=' + secret);
        return 'fake-' + code;
      },
    },
  };
  async function runRemote(command, payload = '') {
    let output, failure;
    await runInNewContext(script, {
      Buffer, AbortSignal, __PROMO_SFTP_BRANDS: [grant], require: name => modules[name],
      process: {
        argv: ['node', '-', command, Buffer.from(payload).toString('base64url')], env: {},
        stdout: { write: s => { output = s; } }, stderr: { write: s => { failure = s; } },
      },
    });
    if (failure) throw new Error(failure);
    assert.doesNotMatch(output, /PRIVATE/);
    return JSON.parse(output);
  }
  return {
    shared: createSorianaSftp({ runRemote, links: { accounts: [grant] } }),
    legacy: createSorianaSftp({ runRemote }), calls,
  };
}

test('one 10101 in 28 stores preserves 27 tokens in one pass, including stores after the error', async () => {
  const stores = [store(86), ...Array.from({ length: 27 }, (_, i) => store(i + 1))];
  const { shared, calls } = fixture(stores);
  const { tokens, errors } = await shared.getAuthTokenResults(stores);
  assert.equal(tokens.size, 27);
  assert.equal(tokens.get('store-27'), 'fake-27');
  assert.equal(tokens.has('store-86'), false);
  assert.equal(errors.size, 1);
  assert.match(errors.get('store-86'), /\(errno=10101\)/);
  assert.equal(calls.length, 28);
  assert.equal(new Set(calls).size, 28);
});

test('a missing, ambiguous or changed shop cannot receive credentials or block a valid neighbor', async () => {
  const { shared, calls } = fixture([store(1), store(2), { ...store(2), brandId: '200' }, store(3)]);
  const { tokens, errors } = await shared.getAuthTokenResults([
    store(1), store(2), { ...store(3), shopId: '100' }, store(4),
  ]);
  assert.deepEqual(calls, ['1']);
  assert.deepEqual([...tokens], [['store-1', 'fake-1']]);
  assert.match(errors.get('store-2'), /ambiguo/);
  assert.match(errors.get('store-3'), /no pertenece/);
  assert.match(errors.get('store-4'), /no pertenece/);
});

test('legacy authentication isolates failures, redacts upstream errors and keeps the strict interface', async () => {
  const { legacy, calls } = fixture([]);
  const stores = ['86', '87', '88'].map(id => ({ id, appShopId: id }));
  const { tokens, errors } = await legacy.getAuthTokenResults(stores);
  assert.deepEqual([...tokens], [['88', 'fake-88']]);
  assert.match(errors.get('86'), /10101/);
  assert.doesNotMatch(errors.get('87'), /PRIVATE|upstream|secret/);
  assert.deepEqual(calls, ['86', '87', '88']);
  await assert.rejects(legacy.getAuthTokens(stores), /10101/);
});

test('an unauthorized brand still stops the operation before requesting credentials', async () => {
  const { shared, calls } = fixture([store(1), store(2)]);
  await assert.rejects(shared.getAuthTokenResults([store(1), { ...store(2), brandId: '300' }]), /no está autorizada/);
  assert.deepEqual(calls, []);
});
