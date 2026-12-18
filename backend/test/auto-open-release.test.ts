import { encrypt } from '../src/common/crypto.util';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AutoOpenStatus } from '@prisma/client';
import {
  AutoOpenProcessor,
  buildAutoOpenCountryNotification,
  buildEmergencyProtection,
  LIVE_AUTO_OPEN_EMERGENCY_STATUSES,
} from '../src/integrations/auto-open.processor';
import { AutoOpenVerificationProcessor } from '../src/integrations/auto-open-verification.processor';
import { AutoOpenPoolsService } from '../src/integrations/auto-open-pools.service';
import { AutoOpenSelectionService } from '../src/integrations/auto-open-selection.service';
import { hourInTimezone } from '../src/integrations/auto-open.scheduler';
import { crClosureConflict } from '../src/integrations/store-cr.util';

interface FakeBrandRun {
  id: string;
  executionId: string;
  brandId: string;
  brandName: string;
  status: AutoOpenStatus;
  totalShops: number;
  shopsProcessed: number;
  shopsOpened: number;
  shopsWouldOpen: number;
  shopsSkippedEmergency: number;
  shopsFailed: number;
  errorMessage: string | null;
  shopErrors: unknown[];
  createdAt: Date;
}

function fixture(
  dryRun: boolean,
  serverWritesEnabled: boolean,
  dynamicEmergency = false,
  webhookId: string | null = null,
  guardEmergency = false,
  crProtected = false,
  guardCr = false,
) {
  const encryptionKey = 'ab'.repeat(32);
  const queued: Array<{ name: string; data: { executionId: string; brandRunId: string } }> = [];
  const notifications: Array<{ webhookId: string; payload: any }> = [];
  const execution: Record<string, any> = {
    id: 'execution-1', status: AutoOpenStatus.pending, dryRun,
    remoteWritesEnabled: !dryRun && serverWritesEnabled,
    totalBrands: 0, brandsCompleted: 0, brandsFailed: 0, totalShops: 0,
    shopsOpened: 0, shopsWouldOpen: 0, shopsSkippedEmergency: 0, shopsFailed: 0,
    progressPercent: 0,
    pool: { id: 'pool-1', name: 'KA test', country: 'MX', webhookId },
  };
  const results: Array<{ brandRunId: string; shopId: string; outcome: string; reason: string; code?: string }> = [];
  const brandRuns: FakeBrandRun[] = [];
  const matchesStatus = (where: any, actual: AutoOpenStatus) => !where?.status || where.status === actual;
  const prisma = {
    shop: { findMany: async () => [] },
    autoOpenShopResult: {
      findMany: async ({ where }: any) => results.filter(r => r.brandRunId === where.brandRunId
        && (!where.outcome || r.outcome === where.outcome)),
      update: async ({ where, data }: any) => {
        const row = results.find(r => r.brandRunId === where.brandRunId_shopId.brandRunId
          && r.shopId === where.brandRunId_shopId.shopId && r.outcome === where.outcome);
        assert.ok(row);
        return Object.assign(row, data);
      },
      createMany: async ({ data }: { data: typeof results }) => { results.push(...data); },
    },
    autoOpenExecution: {
      updateMany: async ({ where, data }: any) => {
        if (where.id !== execution.id || !matchesStatus(where, execution.status)) return { count: 0 };
        Object.assign(execution, data);
        return { count: 1 };
      },
      update: async ({ where, data }: any) => {
        assert.equal(where.id, execution.id);
        Object.assign(execution, data);
        return execution;
      },
      findUnique: async ({ where, include }: any) => {
        if (where.id !== execution.id) return null;
        if (include?.pool?.include?.brands) {
          return {
            ...execution,
            pool: {
              ...execution.pool,
              brands: [{ brand: { id: 'brand-1', brandName: 'Test Brand', deletedAt: null } }],
            },
          };
        }
        if (include?.brandRuns) return { ...execution, brandRuns: [...brandRuns] };
        return { ...execution };
      },
    },
    autoOpenBrandExecution: {
      createMany: async ({ data }: any) => {
        data.forEach((item: any) => brandRuns.push({
          id: `run-${item.brandId}`,
          ...item,
          status: AutoOpenStatus.pending,
          totalShops: 0, shopsProcessed: 0, shopsOpened: 0, shopsWouldOpen: 0,
          shopsSkippedEmergency: 0, shopsFailed: 0, errorMessage: null, shopErrors: [],
          createdAt: new Date('2026-08-19T00:00:00Z'),
        }));
        return { count: data.length };
      },
      findMany: async ({ where }: any) => brandRuns
        .filter(run => run.executionId === where.executionId && run.status === where.status)
        .map(run => ({ id: run.id })),
      findUnique: async ({ where }: any) => brandRuns.find(run => run.id === where.id) ?? null,
      updateMany: async ({ where, data }: any) => {
        const run = brandRuns.find(item => item.id === where.id && item.executionId === where.executionId);
        if (!run || !matchesStatus(where, run.status)) return { count: 0 };
        Object.assign(run, data);
        return { count: 1 };
      },
      update: async ({ where, data }: any) => {
        const run = brandRuns.find(item => item.id === where.id);
        assert.ok(run);
        Object.assign(run, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
        return run;
      },
    },
    brand: {
      findFirst: async () => ({
        id: 'brand-1', brandName: 'Test Brand',
        application: { appId: 'app-1', appSecret: encrypt('secret', encryptionKey), deletedAt: null },
        shops: [{ id: 'shop-uuid-1', shopId: '5700000000000000001', appShopId: 'shop-external-1' }],
      }),
    },
    storeEmergency: {
      findMany: async () => [],
      findFirst: async () => dynamicEmergency ? { id: 'emergency-1' } : null,
    },
    $transaction: async (operations: Array<Promise<unknown>>) => Promise.all(operations),
  };
  const config = { get: (key: string) => key === 'APP_SECRET_ENCRYPTION_KEY'
    ? encryptionKey : key === 'AUTO_OPEN_REMOTE_WRITE_ENABLED' && serverWritesEnabled ? 'true' : '' };
  const webhooks = {
    sendToWebhook: async (targetWebhookId: string, payload: any) => {
      notifications.push({ webhookId: targetWebhookId, payload });
    },
  };
  const queue = { addBulk: async (jobs: typeof queued) => { queued.push(...jobs); } };
  const checks: Array<{ name: string; data: { executionId: string }; opts: { jobId: string } }> = [];
  const verificationQueue = {
    add: async (name: string, data: { executionId: string }, opts: { jobId: string }) => {
      if (!checks.some(j => j.opts.jobId === opts.jobId)) checks.push({ name, data, opts });
    },
  };
  const processor = new AutoOpenProcessor(
      prisma as never,
      config as never,
      webhooks as never,
      queue as never,
      new AutoOpenSelectionService(prisma as never),
      {
        crProtectedShops: async () => new Set<string>(crProtected ? ['shop-uuid-1'] : []),
        withOpeningPermit: async ({ execute }: { execute: () => Promise<unknown> }) => {
          if (guardCr) throw crClosureConflict(new Date(Date.now() + 3600_000));
          if (guardEmergency) {
            throw { getResponse: () => ({ code: 'EMERGENCY_CONFLICT' }) };
          }
          return execute();
        },
      } as never,
      verificationQueue as never,
    );
  return {
    processor, config, checks, verifier: new AutoOpenVerificationProcessor(prisma as never, config as never, processor),
    execution, brandRuns, queued, notifications, results,
  };
}

function successfulDidiFetch(calls: Array<{ url: string; method: string }>) {
  return async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET' });
    if (url.includes('/authtoken/refresh')) {
      return new Response(JSON.stringify({ errno: 0, data: { refresh_token: 'refresh' } }), { status: 200 });
    }
    if (url.includes('/authtoken/get')) {
      return new Response(JSON.stringify({ errno: 0, data: { auth_token: 'token' } }), { status: 200 });
    }
    if (url.includes('/shop/detail')) {
      return Response.json({ errno: 0, data: {
        shop_id: '5700000000000000001', app_shop_id: 'shop-external-1', biz_status: 1,
      } });
    }
    if (url.includes('/shop/setStatus')) {
      return new Response(JSON.stringify({ errno: 0 }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
}

async function prepareAndRunBrand(value: ReturnType<typeof fixture>) {
  await value.processor.process({ name: 'prepare-pool', data: { executionId: 'execution-1' } } as never);
  assert.equal(value.queued.length, 1);
  await value.processor.process({ name: 'run-brand', data: value.queued[0].data } as never);
  assert.equal(value.checks.length, value.results.some(r => r.outcome === 'pending') ? 1 : 0);
  for (const job of value.checks) await value.verifier.process(job as never);
}

test('dry-run segments work by brand, checkpoints progress, and never calls DiDi', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(true, false);
  await prepareAndRunBrand(value);
  assert.equal(calls.length, 0);
  assert.equal(value.results[0].outcome, 'simulation');
  assert.equal(value.execution.status, AutoOpenStatus.done);
  assert.equal(value.execution.progressPercent, 100);
  assert.equal(value.execution.shopsWouldOpen, 1);
  assert.equal(value.execution.shopsOpened, 0);
  assert.equal(value.brandRuns[0].status, AutoOpenStatus.done);
});

test('live execution opens once only with both remote-write gates enabled', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true);
  await prepareAndRunBrand(value);
  assert.equal(calls.filter(call => call.url.includes('/shop/setStatus')).length, 1);
  assert.equal(calls.filter(c => c.url.includes('/shop/detail') && c.method === 'GET').length, 1);
  assert.equal(value.results[0].outcome, 'opened');
  assert.equal(value.execution.shopsOpened, 1);
  assert.equal(value.execution.status, AutoOpenStatus.done);
});

test('a completed country execution sends exactly one detailed summary notification', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true, false, 'webhook-auto-open');
  await prepareAndRunBrand(value);

  assert.equal(value.notifications.length, 1);
  assert.equal(value.notifications[0].webhookId, 'webhook-auto-open');
  assert.match(value.notifications[0].payload.text, /Auto Open Stores · MX · LIVE/);
  assert.match(value.notifications[0].payload.attachments[0].text, /\*\*Modo:\*\* LIVE/);
  assert.match(value.notifications[0].payload.attachments[0].text, /\*\*Tiendas totales:\*\* 1/);
  assert.match(value.notifications[0].payload.attachments[0].text, /\*\*Abiertas:\*\* 1/);
  assert.match(value.notifications[0].payload.attachments[0].text, /\*\*ID de ejecución:\*\* execution-1/);
  assert.match(value.notifications[0].payload.attachments[1].text, /Test Brand/);
  assert.match(value.notifications[0].payload.attachments[1].text, /procesadas 1\/1/);
  assert.match(value.notifications[0].payload.attachments[1].text, /abiertas 1/);
});

test('country notification includes the result and recorded errors for each brand', () => {
  const payload = buildAutoOpenCountryNotification({
    executionId: 'execution-errors',
    poolName: 'KA Auto Open — Costa Rica',
    country: 'CR',
    dryRun: false,
    status: AutoOpenStatus.partial_success,
    totalBrands: 2,
    brandsCompleted: 2,
    brandsFailed: 1,
    totalShops: 20,
    shopsProcessed: 20,
    shopsOpened: 18,
    shopsWouldOpen: 20,
    shopsSkippedEmergency: 0,
    shopsFailed: 2,
    errorMessage: '1 brand(s) with errors; 2 store opening(s) failed',
    startedAt: new Date('2026-08-19T15:00:00.000Z'),
    finishedAt: new Date('2026-08-19T15:02:05.000Z'),
    frontendUrl: 'https://guaro.example.com/',
    brandRuns: [
      {
        brandName: 'Marca exitosa',
        status: AutoOpenStatus.done,
        totalShops: 0,
        shopsProcessed: 0,
        shopsOpened: 0,
        shopsWouldOpen: 0,
        shopsSkippedEmergency: 0,
        shopsFailed: 0,
        errorMessage: null,
        shopErrors: [],
      },
      {
        brandName: 'Marca con errores',
        status: AutoOpenStatus.partial_success,
        totalShops: 20,
        shopsProcessed: 20,
        shopsOpened: 18,
        shopsWouldOpen: 20,
        shopsSkippedEmergency: 0,
        shopsFailed: 2,
        errorMessage: '2 store opening(s) failed',
        shopErrors: [
          { shopId: '5700000000000000001', appShopId: 'app-1', error: 'line one\nline two' },
          { shopId: '5700000000000000002', appShopId: 'app-2', error: 'timeout' },
        ],
      },
    ],
  });
  assert.equal(payload.attachments.length, 3);
  assert.match(payload.attachments[0].text, /\*\*Estado:\*\* Completada con errores/);
  assert.match(payload.attachments[0].text, /\*\*Duración:\*\* 2 min 5 s/);
  assert.match(payload.attachments[0].text, /https:\/\/guaro\.example\.com\/integrations\/auto-open/);
  assert.match(payload.attachments[1].text, /Marca exitosa/);
  assert.match(payload.attachments[1].text, /Marca con errores/);
  assert.match(payload.attachments[1].text, /procesadas 20\/20/);
  assert.match(payload.attachments[2].text, /5700000000000000001 · app_shop_id app-1 · line one line two/);
  assert.match(payload.attachments[2].text, /5700000000000000002 · app_shop_id app-2 · timeout/);
});

test('live execution skips a shop when an emergency appears immediately before opening', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true, true);
  await prepareAndRunBrand(value);
  assert.equal(calls.filter(call => call.url.includes('/shop/setStatus')).length, 0);
  assert.equal(value.execution.shopsSkippedEmergency, 1);
  assert.equal(value.results[0].outcome, 'emergency');
  assert.equal(value.execution.shopsOpened, 0);
});

test('final opening permit closes the race when an emergency commits after the preview check', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true, false, null, true);

  await prepareAndRunBrand(value);

  assert.equal(calls.filter(call => call.url.includes('/shop/setStatus')).length, 0);
  assert.equal(value.execution.shopsSkippedEmergency, 1);
  assert.equal(value.execution.shopsFailed, 0);
});

test('partial_restored is not a live emergency for Auto Open', () => {
  assert.equal(LIVE_AUTO_OPEN_EMERGENCY_STATUSES.includes('partial_restored' as never), false);
  assert.equal(LIVE_AUTO_OPEN_EMERGENCY_STATUSES.includes('restore_failed' as never), false);
  assert.deepEqual([...LIVE_AUTO_OPEN_EMERGENCY_STATUSES], [
    'pending', 'running', 'offline', 'partial_success', 'restoring',
  ]);
});

test('live preparation fails closed when the server write gate is disabled', async () => {
  const value = fixture(false, false);
  await assert.rejects(
    value.processor.process({ name: 'prepare-pool', data: { executionId: 'execution-1' } } as never),
    /remote writes are disabled/,
  );
  assert.equal(value.execution.status, AutoOpenStatus.failed);
});

test('emergency protection separates full-brand and selected-store scopes', () => {
  const result = buildEmergencyProtection([
    { brandId: 'brand-all', mode: 'all_brand', targets: [] },
    { brandId: 'brand-list', mode: 'shop_list', targets: [{ shopId: 'shop-1' }, { shopId: 'shop-2' }] },
  ]);
  assert.equal(result.blockedBrands.has('brand-all'), true);
  assert.deepEqual([...result.blockedShopsByBrand.get('brand-list')!], ['shop-1', 'shop-2']);
});

test('Mexico local schedule is deterministic', () => {
  assert.equal(hourInTimezone(new Date('2026-08-18T15:00:00.000Z'), 'America/Mexico_City'), 9);
});

test('Auto Open capabilities expose the server LIVE gate without mutating configuration', () => {
  const disabled = new AutoOpenPoolsService(
    {} as never,
    {} as never,
    { get: () => undefined } as never,
    {} as never,
    {} as never,
  );
  assert.deepEqual(disabled.capabilities(), {
    dryRunAvailable: true,
    remoteWritesEnabled: false,
    liveModeAvailable: false,
    reason: 'Live Auto Open is disabled on this server. AUTO_OPEN_REMOTE_WRITE_ENABLED must be enabled after reviewing a dry-run.',
  });

  const enabled = new AutoOpenPoolsService(
    {} as never,
    {} as never,
    { get: (key: string) => key === 'AUTO_OPEN_REMOTE_WRITE_ENABLED' ? ' TRUE ' : undefined } as never,
    {} as never,
    {} as never,
  );
  assert.equal(enabled.capabilities().liveModeAvailable, true);
  assert.equal(enabled.capabilities().remoteWritesEnabled, true);
});

test('Auto Open excludes stores protected by CR in both dry-run and live, with a separate skip count', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  for (const dryRun of [true, false]) {
    const value = fixture(dryRun, true, false, null, false, true);
    await prepareAndRunBrand(value);
    assert.equal(value.execution.shopsSkippedCrClosure, 1);
    assert.equal(value.execution.shopsSkippedEmergency, 0);
    assert.equal(value.execution.shopsFailed, 0);
    assert.equal(value.execution.shopsWouldOpen, 0);
  }
  assert.equal(calls.length, 0);
});

test('final permit skips a CR closure committed after the initial Auto Open check', async t => {
  const originalFetch = global.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true, false, null, false, false, true);
  await prepareAndRunBrand(value);
  assert.equal(value.execution.shopsSkippedCrClosure, 1);
  assert.equal(value.execution.shopsFailed, 0);
  assert.equal(value.execution.shopsWouldOpen, 0);
  assert.equal(calls.filter(call => call.url.includes('/shop/setStatus')).length, 0);
});

for (const [reason, outcome, failed, unknown] of [
  ['biz_closed', 'closed', 1, 0],
  ['detail', 'unverified', 0, 1],
  ['unknown_status', 'unverified', 0, 1],
  ['identity', 'unverified', 0, 1],
  ['no_ack', 'unverified', 0, 1],
  ['auth', 'failed', 1, 0],
  ['request', 'failed', 1, 0],
] as const) {
  test('records safe evidence for ' + reason + ' without repeating the write', async t => {
    const original = global.fetch;
    t.after(() => { global.fetch = original; });
    const fetchOk = successfulDidiFetch([]);
    let writes = 0;
    let reads = 0;
    global.fetch = (async (input, init) => {
      const url = String(input);
      if (reason === 'auth') return Response.json({ errno: 10101, errmsg: 'sensitive-data' });
      if (url.includes('/shop/setStatus')) {
        writes++;
        if (reason === 'no_ack') throw Error('sensitive-data');
        if (reason === 'request') return Response.json({ errno: 42, errmsg: 'sensitive-data' });
      }
      if (url.includes('/shop/detail')) {
        reads++;
        if (reason === 'detail') return Response.json({ errno: 10005 });
        return Response.json({ errno: 0, data: {
          shopId: '5700000000000000001', appShopId: reason === 'identity' ? 'wrong' : 'shop-external-1',
          bizStatus: reason === 'unknown_status' ? false : 2,
        } });
      }
      return fetchOk(input, init);
    }) as typeof fetch;
    const value = fixture(false, true);
    await prepareAndRunBrand(value);
    assert.equal(value.execution.status, AutoOpenStatus.partial_success);
    assert.equal(value.execution.shopsOpened, 0);
    assert.equal(value.execution.shopsFailed, failed);
    assert.equal(value.execution.shopsUnverified, unknown);
    assert.equal(value.results.length, 1);
    assert.equal(value.results[0].outcome, outcome);
    assert.equal(value.results[0].reason, reason);
    assert.equal(writes, reason === 'auth' ? 0 : 1);
    assert.equal(reads, ['auth', 'request', 'no_ack'].includes(reason) ? 0 : 1);
    assert.doesNotMatch(JSON.stringify([value.results, value.execution]), /sensitive-data|auth_token/);
    if (reason === 'detail') assert.equal(value.results[0].code, '10005');
  });
}

test('all brands finish before detail, verification resumes without writes and notifies once', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  const calls: Array<{ url: string; method: string }> = [];
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true, false, 'webhook');
  const executionId = value.execution.id;
  await value.processor.process({ name: 'prepare-pool', data: { executionId } } as never);
  value.execution.totalBrands = 2;
  value.brandRuns.push({ ...value.brandRuns[0], id: 'run-2', brandId: 'brand-2' });
  await value.processor.process(value.queued[0] as never);
  await value.verifier.process({ data: { executionId } } as never);
  assert.equal(value.checks.length, 0);
  assert.equal(value.results[0].outcome, 'pending');
  assert.equal(value.execution.shopsPendingVerification, 1);
  await value.processor.process({ name: 'run-brand', data: { executionId, brandRunId: 'run-2' } } as never);
  assert.equal(calls.filter(c => c.url.includes('/shop/setStatus')).length, 2);
  assert.equal(calls.filter(c => c.url.includes('/shop/detail')).length, 0);
  assert.equal(value.execution.status, 'running');
  assert.equal(value.execution.shopsPendingVerification, 2);
  assert.equal(value.execution.shopsOpened, 0);
  assert.equal(value.notifications.length, 0);
  assert.deepEqual(value.checks.map(j => j.data), [{ executionId }]);
  value.checks.length = 0; // Redis lost the job. Periodic recovery must restore it.
  await value.processor.reconcileExecution(executionId);
  await value.processor.reconcileExecution(executionId);
  assert.equal(value.checks.length, 1);
  await value.verifier.process(value.checks[0] as never);
  await value.verifier.process(value.checks[0] as never);
  assert.equal(calls.filter(c => c.url.includes('/shop/setStatus')).length, 2);
  assert.equal(calls.filter(c => c.url.includes('/shop/detail')).length, 2);
  assert.equal(value.execution.shopsPendingVerification, 0);
  assert.equal(value.execution.shopsOpened, 2);
  assert.equal(value.execution.status, 'done');
  assert.equal(value.notifications.length, 1);
});

test('verification auth failure preserves the accepted write as unverified', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  global.fetch = successfulDidiFetch([]) as typeof fetch;
  const value = fixture(false, true);
  await value.processor.process({ name: 'prepare-pool', data: { executionId: value.execution.id } } as never);
  await value.processor.process(value.queued[0] as never);
  global.fetch = async () => Response.json({ errno: 42, errmsg: 'sensitive-data' });
  await value.verifier.process(value.checks[0] as never);
  assert.equal(value.results[0].reason, 'verify_auth');
  assert.equal(value.execution.shopsUnverified, 1);
  assert.equal(value.execution.shopsFailed, 0);
  assert.equal(value.execution.status, 'partial_success');
  assert.doesNotMatch(JSON.stringify(value.results), /sensitive-data/);
});

test('Auto Open does not contact the provider without a decryption key', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  const calls: Array<{ url: string; method: string }> = [];
  global.fetch = successfulDidiFetch(calls) as typeof fetch;
  const value = fixture(false, true);
  value.config.get = key => key === 'AUTO_OPEN_REMOTE_WRITE_ENABLED' ? 'true' : '';
  await prepareAndRunBrand(value);
  assert.equal(calls.length, 0);
  assert.equal(value.results[0].reason, 'auth');
  assert.equal(value.execution.shopsFailed, 1);
});
