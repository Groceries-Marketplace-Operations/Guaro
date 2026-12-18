import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AccountRole } from '@prisma/client';
import { JwtUser } from '../src/auth/types/jwt-user.interface';
import { BrandStoreFetchController, BrandStoreFetchProcessor } from '../src/brands/brand-store-fetch';

const user: JwtUser = {
  id: 'editor', email: 'editor@example.test', roles: [AccountRole.bpo],
  sectionId: null, adminModules: [], bpoPermissions: [],
};

function fixture(allowed = true) {
  const brand = {
    id: 'b', applicationId: 'a', country: 'MX', ownerId: user.id,
    application: { country: 'MX', deletedAt: null as Date | null },
  };
  const jobs: string[] = [];
  const queue = {
    getJob: async (id: string) => jobs.includes(id)
      ? { getState: async () => 'active', timestamp: 1000 } : undefined,
    add: async (_name: string, data: unknown, options: {jobId: string}) => {
      assert.deepEqual(data, { brandId: 'b', applicationId: 'a', requestedById: user.id });
      jobs.push(options.jobId);
    },
  };
  const permissions = {
    can: async (_user: JwtUser, keys: string[]) => {
      assert.deepEqual(keys, ['integrations.auto_stores_fetch.execute']);
      return allowed;
    },
  };
  const controller = new BrandStoreFetchController(
    { brand: { findFirst: async () => brand } } as never, permissions as never,
    {} as never, queue as never,
  );
  return { controller, brand, jobs, queue };
}

test('fetch and status require fetch permission and access to the brand', async () => {
  for (const allowed of [false, true]) {
    const { brand, controller, jobs } = fixture(allowed);
    if (allowed) brand.ownerId = 'another-owner';
    await assert.rejects(controller.start('b', user, { applicationId: 'a' }), ForbiddenException);
    await assert.rejects(controller.status('b', user, 'a'), ForbiddenException);
    assert.equal(jobs.length, 0);
  }
});

test('stale, cross-country and deleted application links cannot start a fetch', async () => {
  const { controller, brand, jobs } = fixture();
  await assert.rejects(controller.start('b', user, { applicationId: 'old' }), ConflictException);
  brand.application.country = 'CO';
  await assert.rejects(controller.start('b', user, { applicationId: 'a' }), ConflictException);
  brand.application = { country: 'MX', deletedAt: new Date() };
  await assert.rejects(controller.start('b', user, { applicationId: 'a' }), ConflictException);
  assert.equal(jobs.length, 0);
});

test('repeated clicks reuse the active job for the same brand and application', async () => {
  const { controller, jobs } = fixture();
  assert.equal((await controller.status('b', user, 'a')).status, 'idle');
  for (let n = 0; n < 2; n++) {
    assert.equal((await controller.start('b', user, { applicationId: 'a' })).status, 'running');
  }
  assert.deepEqual(jobs, ['brand-b-app-a']);
});

test('a job finishing between the two queue reads does not show success without counts', async () => {
  const { controller, queue } = fixture();
  const result = { source: 'didi', totalShops: 2, created: 1, updated: 1, skipped: 0, detailFailures: 0 };
  let firstRead = true;
  queue.getJob = async () => {
    const job = { timestamp: 1000, getState: async () => 'completed', returnvalue: firstRead ? null : result };
    firstRead = false;
    return job;
  };
  assert.equal((await controller.status('b', user, 'a')).status, 'running');
  const completed = await controller.status('b', user, 'a');
  assert.equal(completed.status, 'completed');
  assert.deepEqual(completed.result, result);
});

test('processor keeps raw provider errors out of queue results', async () => {
  const processor = new BrandStoreFetchProcessor({
    fetchLinkedBrandStores: async () => { throw new Error('sensitive-provider-response'); },
  } as never);
  await assert.rejects(processor.process({ data: { brandId: 'b', applicationId: 'a' } } as never),
    (error: Error) => !error.message.includes('sensitive-provider-response') && /consulta/.test(error.message));
});
