import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { AccountRole, Prisma } from '@prisma/client';
import { BrandsService } from '../src/brands/brands.service';

const active = { id: 'app-a', appName: 'A', appId: '5764608328793245902', country: 'MX', deletedAt: null };
const deleted = { ...active, id: 'app-b', deletedAt: new Date() };
const rows = [null, deleted, active].map((application, index) => ({
  id: String(index), applicationId: application?.id ?? null, application, deletedAt: null,
}));

function fixture() {
  const pages: Prisma.BrandFindManyArgs[] = [];
  const counts: Prisma.BrandCountArgs[] = [];
  const db = { brand: {
    findMany: async (args: Prisma.BrandFindManyArgs) => { pages.push(args); return rows; },
    count: async (args: Prisma.BrandCountArgs) => { counts.push(args); return 101; },
    findUnique: async ({ where }: { where: {id: string} }) => rows.find(b => b.id === where.id),
  } };
  return { service: new BrandsService(db as never), pages, counts };
}

test('missing API applications include unlinked and deleted links while retaining search, owner and paging', async () => {
  const { service, pages, counts } = fixture();
  const result = await service.findAll([AccountRole.bpo], 'owner', {
    page: 3, limit: 25, application: 'missing', country: 'MX', kaType: 'KA',
    menuIntegration: 'sftp', q: '5764608328793245902', myBrands: true,
  });
  const page = pages[0];
  assert.equal(result.total, 101);
  assert.equal(page.skip, 50);
  assert.equal(page.take, 25);
  assert.deepEqual(page.where, counts[0].where);
  const search = { contains: '5764608328793245902', mode: 'insensitive' };
  assert.deepEqual(page.where, {
    deletedAt: null, ownerId: 'owner', country: 'MX', kaType: 'KA', menuIntegration: 'sftp',
    OR: [{ brandName: search }, { brandId: search }],
    AND: [{ OR: [{ applicationId: null }, { application: { is: { deletedAt: { not: null } } } }] }],
  });
});

test('linked requires a nondeleted application, unset leaves old scope intact and invalid filters fail', async () => {
  const { service, pages, counts } = fixture();
  await service.findAll([AccountRole.admin], 'user', { application: 'linked' });
  assert.deepEqual(pages[0].where, { deletedAt: null, application: { is: { deletedAt: null } } });
  assert.deepEqual(counts[0].where, pages[0].where);
  await service.findAll([AccountRole.admin], 'user');
  assert.deepEqual(pages[1].where, { deletedAt: null });
  await assert.rejects(service.findAll([AccountRole.admin], 'user', { application: 'other' as never }), BadRequestException);
  assert.equal(pages.length, 2);
});

test('brand list and detail agree on deleted applications and preserve exact active App IDs', async () => {
  const { service } = fixture();
  const result = await service.findAll([AccountRole.admin], 'user');
  for (const brand of result.data) assert.deepEqual(await service.findOne(brand.id), brand);
  assert.deepEqual(result.data.map(b => b.applicationId), [null, null, active.id]);
  assert.deepEqual(result.data.map(b => b.application?.appId ?? null), [null, null, active.appId]);
});
