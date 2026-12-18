import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BrandPromotionsService } from '../src/file-integrations/brand-promotions.service';
import { promotionSourceScope } from '../src/file-integrations/promotion-source-scope';
import { TargetedPromotionReaderService } from '../src/file-integrations/targeted-promotion-reader.service';
import { HandlerProcessor } from '../src/queue/handler.processor';

function fixture() {
  const sources = [
    { id: 'legacy', brandLinks: [] },
    { id: 'single', brandLinks: [{ brandId: 'A' }] },
    { id: 'AB', brandLinks: [{ brandId: 'A' }, { brandId: 'B' }] },
    { id: 'AC', brandLinks: [{ brandId: 'A' }, { brandId: 'C' }] },
  ].map(source => ({ ...source, linksUpdatedAt: null }));
  const shops = [
    { brandId: 'A', appShopId: '001' }, { brandId: 'A', appShopId: '2' },
    { brandId: 'B', appShopId: '001' }, { brandId: 'B', appShopId: '3' },
    { brandId: 'C', appShopId: '2' }, { brandId: 'C', appShopId: '1' },
  ];
  const rows: any[] = [];
  const counts: any[] = [];
  const prisma: any = {
    sftpApplication: { findMany: async ({ where, select }: any) => {
      if (!select.brandLinks && where.id?.in?.length === 0) return [];
      assert.equal(where.purpose, 'promotions');
      assert.equal(where.active, true);
      assert.equal(where.deletedAt, null);
      if (!select.brandLinks) return where.OR.map(({id}: any) => ({ id, name: id, fileIntegrationRules: [] }));
      assert.deepEqual(where.OR, [
        { brandLinks: { some: { brandId: 'A', brand: { deletedAt: null } } } },
        { brandLinks: { none: {} }, brandId: 'A', brand: { deletedAt: null } },
      ]);
      return sources.filter(s => !where.id || s.id === where.id);
    } },
    shop: { findMany: async ({ where }: any) => {
      if (where.OR) return [{ appShopId: '001' }];
      assert.equal(where.deletedAt, null);
      return shops.filter(s => where.brandId.in.includes(s.brandId) && (!where.appShopId || s.appShopId === where.appShopId));
    } },
    brand: { findFirst: async () => ({ id: 'A' }) },
    brandMenuCategory: { findMany: async () => [] },
    task: { findUnique: async () => ({ brand: { id: 'A' }, taskShops: [] }) },
    storePromotion: {
      findMany: async ({ where }: any) => { rows.push(where); return []; },
      aggregate: async ({ where }: any) => { counts.push(where); return { _max: { fetchedAt: null } }; },
      count: async ({ where }: any) => { counts.push(where); return 0; },
    },
  };
  return { prisma, rows, counts };
}

test('legacy and single accounts keep all their codes and shared accounts have independent scopes', async () => {
  const { prisma } = fixture();
  const { promotions, scopedIds } = await promotionSourceScope(prisma, 'A');
  assert.deepEqual([...scopedIds], ['AB', 'AC']);
  assert.deepEqual(promotions.OR?.map(row => [row.sftpApplicationId, row.shopExternalId]), [
    ['legacy', undefined], ['single', undefined], ['AB', { in: ['2'] }], ['AC', { in: ['001'] }],
  ]);
});

test('an edited account narrowed to one brand never returns old rows for other brands', async () => {
  const { prisma } = fixture();
  prisma.sftpApplication.findMany = async () => [
    { id: 'AB', brandLinks: [{ brandId: 'A' }], linksUpdatedAt: new Date() },
  ];
  const { promotions } = await promotionSourceScope(prisma, 'A');
  assert.deepEqual(promotions.OR?.[0].shopExternalId, { in: ['001', '2'] });
  const lookup = await promotionSourceScope(prisma, 'A', { shopExternalId: '3' });
  assert.deepEqual(lookup.promotions, { sftpApplicationId: { in: [] } });
  assert.deepEqual(lookup.applications, { id: { in: [] } });
});

test('empty, ambiguous and foreign shop matches cannot broaden an explicitly selected SFTP', async () => {
  const { prisma } = fixture();
  for (const shopExternalId of ['001', '3', '4']) {
    const scope = await promotionSourceScope(prisma, 'A', { shopExternalId, sftpApplicationId: 'AB' });
    assert.deepEqual(scope.applications, { id: { in: [] } });
    assert.deepEqual(scope.promotions, { sftpApplicationId: { in: [] } });
  }
});

test('promotion search and shop filters preserve source constraints on data and totals', async () => {
  const { prisma, rows, counts } = fixture();
  const { promotions } = await promotionSourceScope(prisma, 'A');
  await new BrandPromotionsService(prisma).list('A', { q: 'sku', activityType: '2', shopExternalId: '001' });
  assert.deepEqual(rows[0].AND, [promotions]);
  assert.equal(rows[0].shopExternalId, '001');
  assert.equal(rows[0].activityType, 2);
  assert.ok(rows[0].OR.some((item: any) => item.sku?.contains === 'sku'));
  assert.deepEqual(rows[1], promotions);
  assert.deepEqual(counts, [rows[0], promotions]);
});

test('both promotion exports respect per-source codes and shop export honors explicit source', async () => {
  const { prisma, rows } = fixture();
  const processor = new HandlerProcessor(null as any, prisma, { get: () => '' } as any, null as any, null as any, null as any);
  const ctx = await processor['buildContext']('step', 'task', [], true);
  await ctx.forEachBrandPromotionBatch(async () => {});
  await ctx.forEachStorePromotionBatch('001', async () => {}, 'AB');
  assert.deepEqual(rows[0], (await promotionSourceScope(prisma, 'A')).promotions);
  assert.deepEqual(rows[1], { shopExternalId: '001', AND: [{ sftpApplicationId: { in: [] } }] });
});

test('a targeted read never opens an ambiguous account or changes leading zeroes', async () => {
  const { prisma } = fixture();
  const opened: string[] = [];
  const sftp = {
    withClient: async (id: string, read: any) => {
      opened.push(id);
      const files = ['1', '001'].map((code, i) => ({
        type: '-', name: 'promocionesdidi_' + code + '_20261217080000.csv', modifyTime: 50 - i,
      }));
      return read({ list: async () => files, get: async () => '001|id|name|||2|upc|||||||1' }, '/test');
    },
    safeRemotePath: (_: string, name: string) => name,
  };
  const storage = { replace: async (...args: any[]) => args[4].length };
  const reader = new TargetedPromotionReaderService(prisma, sftp as any, storage as any);
  const result = await reader.refreshSelectedStore('A', '001');
  assert.deepEqual(opened.slice(0, 3), ['legacy', 'single', 'AC']);
  assert.equal(opened.includes('AB'), false);
  assert.match(result.sourceFile, /_001_/);
  assert.equal(result.rowsStored, 1);
});
