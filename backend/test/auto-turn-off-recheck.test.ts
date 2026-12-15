import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { RejectionPolicyDto, rejectionMinutes } from '../src/integrations/auto-turn-off-rejection-policy';
import { resolveShopStockCandidates, urgentStockRun } from '../src/integrations/auto-turn-off-api.util';
import { AutoTurnOffService } from '../src/integrations/auto-turn-off.service';
import { AutoTurnOffShopProcessor } from '../src/integrations/auto-turn-off-shop.processor';

const now = Date.parse('2026-12-15T01:00:00Z');
const item = { upc: '00750', appItemId: 'a' };
const rejected = { ...item, available: false, lastSeenAt: new Date(now - 3 * 60_000 + 1) };
const shop = '5764608220434533992';

test('a store rejection expires at exactly three minutes by default, even on old records', () => {
  assert.deepEqual(resolveShopStockCandidates([item], [rejected], [item.upc], { now }).unavailableUpcs, [item.upc]);
  assert.deepEqual(resolveShopStockCandidates([item], [rejected], [item.upc], { now: now + 1 }).candidates, [item]);
  assert.deepEqual(resolveShopStockCandidates([], [rejected], [item.upc], { now: now + 1 }).missingUpcs, [item.upc]);
});

test('a fresh shutdown or manual retry probes valid brand IDs without inventing an ID from the UPC', () => {
  for (const options of [{ ruleCreatedAt: new Date(now) }, { retryNow: true }]) {
    assert.deepEqual(resolveShopStockCandidates([item], [rejected], [item.upc], { now, ...options }).candidates, [item]);
  }
  const known = { ...item, appItemId: 'verified', available: true, lastSeenAt: new Date(0) };
  assert.deepEqual(resolveShopStockCandidates([item], [known], [item.upc], { now, retryNow: true }).candidates, [known]);
  assert.equal(urgentStockRun('manual', 0), true);
  assert.equal(urgentStockRun('immediate', 0), true);
  assert.equal(urgentStockRun('scheduled', 0), false);
  assert.equal(urgentStockRun('manual', 1), false);
});

test('a shorter window re-evaluates historical rejections without deleting product data', async () => {
  const minutes = await rejectionMinutes({ get: async () => '1' });
  assert.equal(minutes, 1);
  assert.deepEqual(resolveShopStockCandidates([item], [rejected], [item.upc], { now, minutes }).candidates, [item]);
  assert.equal(await rejectionMinutes({ get: async () => null }), 3);
  assert.equal(await rejectionMinutes({ get: async () => 'invalid' }), 3);
  for (const value of [-1, 0, 0.5, 1441, null]) {
    assert.ok(validateSync(plainToInstance(RejectionPolicyDto, { minutes: value })).length);
  }
});

test('only a current super admin can access or change the shared rejection window', async () => {
  let value: string | null = null;
  const store = { get: async () => value, set: async (_key: string, next: string) => { value = next; } };
  let current = false;
  const db = { account: { findFirst: async () => current ? { id: 'op' } : null } };
  const service = new AutoTurnOffService(db as never, {} as never, {} as never, {} as never, { client: store } as never);
  const admin = { id: 'op', roles: ['admin'] } as never;
  const root = { id: 'op', roles: ['super_admin'] } as never;
  await assert.rejects(service.setRejectionPolicy(root, { minutes: 9 }), /Super administrator/);
  current = true;
  await assert.rejects(service.getRejectionPolicy(admin), /Super administrator/);
  await assert.rejects(service.setRejectionPolicy(admin, { minutes: 9 }), /Super administrator/);
  assert.deepEqual(await service.getRejectionPolicy(root), { minutes: 3 });
  await service.setRejectionPolicy(root, { minutes: 8 });
  assert.deepEqual(await service.getRejectionPolicy(root), { minutes: 8 });
});

const input = {
  name: 'Friks', shopIds: [shop], upcs: [item.upc], stockEndpoint: 'setstockSync' as const,
  startsAt: new Date(Date.now() - 3600000).toISOString(), brandId: 'brand', intervalMinutes: 10,
};

function fixture() {
  const queued: string[] = [];
  const db = {
    autoTurnOffPool: { findUnique: async () => ({ country: 'MX', active: true }) },
    account: { findMany: async () => [{ id: 'owner', name: 'OP', roles: ['super_admin'], deletedAt: null }] },
    brand: { findFirst: async () => ({ country: 'MX' }) },
    autoTurnOffRule: {
      create: async ({ data }: any) => ({ ...data, id: 'shutdown' }),
      findFirst: async () => ({ name: 'Protected', shopIds: [shop], upcs: [item.upc] }),
    },
  };
  const service = new AutoTurnOffService(db as never, {} as never, {} as never, {} as never, {} as never);
  service.enqueueExecution = async (_pool, _rule, trigger) => { queued.push(trigger); return {} as never; };
  return { service, queued };
}

test('interval shutdown starts immediately and respects scheduled starts, daily times and inactive rules', async () => {
  const { service, queued } = fixture();
  await service.createRule('pool', input, 'owner');
  await service.createRule('pool', { ...input, active: false }, 'owner');
  await service.createRule('pool', { ...input, startsAt: new Date(Date.now() + 3600000).toISOString() }, 'owner');
  await service.createRule('pool', { ...input, scheduleMode: 'daily_times', executionTimes: ['01:00'] }, 'owner');
  assert.deepEqual(queued, ['immediate']);
});

test('rejects an overlapping positive-stock rule on either endpoint', async () => {
  const { service } = fixture();
  for (const stockEndpoint of ['setstockSync', 'setStock'] as const) {
    await assert.rejects(service.createRule('pool', { ...input, stockEndpoint, stockValue: 1 }, 'owner'), /Stock 0 takes priority/);
  }
});

test('a pending positive-stock job checks shutdowns under the lease and excludes only conflicting UPCs', async t => {
  const other = { upc: '00999', appItemId: 'b' };
  const db = {
    brandItem: { findMany: async () => [item, other] },
    brandShopItem: { findMany: async () => [] },
    autoTurnOffRule: { findMany: async ({ where }: any) => {
      assert.equal(where.shopIds.has, shop);
      assert.equal(where.stockValue, 0);
      return [{ upcs: [item.upc] }];
    } },
  };
  const redis = { defineCommand() {}, runCommand: async () => 0 };
  const processor = new AutoTurnOffShopProcessor(db as never, {} as never, {} as never, {} as never, { client: redis } as never);
  let result: any;
  const tools = processor as any;
  tools.advanceStep = tools.ensureActive = tools.persistShopItemKnowledge = async () => {};
  tools.finishShop = async (_id: string, value: any) => { result = value; };
  const send = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init.body)).stock_list, [{ app_item_id: 'b', stock: 1 }]);
    return new Response(JSON.stringify({ errno: 0, data: { success: ['b'], failed: [] } }));
  });
  const rule = { brand: { application: { appId: 'app' } }, stockValue: 1, stockEndpoint: 'setstockSync', upcs: [item.upc, other.upc] };
  const target = { shopId: shop, appShopId: 'app-shop', execution: { trigger: 'scheduled', rule } };
  await tools.processLocalPhase(target, 'mock-token', async () => {});
  assert.equal(result.itemsSucceeded, 1);
  assert.equal(result.failedItems[0].upc, item.upc);
  rule.upcs = [item.upc];
  await tools.processLocalPhase(target, 'mock-token', async () => {});
  assert.equal(send.mock.callCount(), 1);
  assert.equal(result.itemsSucceeded, 0);
  assert.match(result.error, /protected/);
});
