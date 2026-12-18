import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, ConflictException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../src/access-control/permissions.decorator';
import { WriteAccessGuard } from '../src/auth/guards/write-access.guard';
import { PrismaService } from '../src/prisma/prisma.service';
import { UpdateSftpApplicationDto } from '../src/sftp-applications/dto/update-sftp-application.dto';
import { SftpApplicationsController } from '../src/sftp-applications/sftp-applications.controller';
import { SftpApplicationsService } from '../src/sftp-applications/sftp-applications.service';

const first = 'f200643f-b7ea-4064-b9db-533a7d80ae61';
const second = '5696781c-eaa2-4aaa-9928-28dd921b8796';
const third = 'c06f6fa0-57f8-4989-af8e-212cd014f38f';
const sftp = 'd5cf1820-c547-4562-89b0-535192a23e90';
const editor = '7d108747-0c56-4561-8277-63f07b695928';
const revision = '2026-12-01T08:10:30.123Z';
const app = { id: 'a', appName: 'MX_Example', deletedAt: null };
const catalog = [
  { id: first, brandId: '5764608570000000123', brandName: 'Farmacia', application: app, _count: { shops: 10 } },
  { id: second, brandId: '5764608570000000124', brandName: 'Farmacia 2', application: app, _count: { shops: 5 } },
  { id: third, brandId: '5764608570000000125', brandName: 'Otra', application: { ...app, id: 'b' }, _count: { shops: 1 } },
];

function fixture(previous: string[] = [first]) {
  const writes: Record<string, any>[] = [];
  const record = {
    id: sftp, purpose: 'promotions', updatedAt: new Date(revision),
    brandLinks: catalog.filter(b => previous.includes(b.id)).map(brand => ({ brand })),
    linksUpdatedBy: { name: 'Operator' },
  };
  const save = ({ data }: any) => {
    writes.push(data);
    return record;
  };
  const db = {
    $transaction: (fn: (tx: unknown) => unknown) => fn(db),
    $queryRaw: async () => [{ id: sftp, count: 2 }],
    sftpApplication: {
      findFirst: async () => ({ ...record, brandLinks: previous.map(brandId => ({ brandId })) }),
      findMany: async ({ where, select }: any) => {
        assert.equal(where.purpose, 'promotions');
        assert.equal(where.OR[3].brandLinks.some.brand.OR[1].brandId.contains, '576460');
        assert.equal(select.password, undefined);
        return [record];
      },
      count: async () => 1,
      create: save, update: save,
    },
    brand: {
      findMany: async ({ where, select }: any) => {
        assert.equal(where.deletedAt, null);
        assert.equal(select.application.select.appSecret, undefined);
        return catalog.filter(b => !where.id || where.id.in.includes(b.id));
      },
      count: async () => catalog.length,
    },
  };
  const service = new SftpApplicationsService(db as unknown as PrismaService, new ConfigService({ APP_SECRET_ENCRYPTION_KEY: '52'.repeat(32) }));
  return { service, writes };
}

test('validates distinct UUIDs and explicit purpose, preserving empty selection and partial edits', async () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const validate = (input: unknown) => pipe.transform(input, { type: 'body', metatype: UpdateSftpApplicationDto });
  for (const input of [{ brandIds: [first, first.toUpperCase()] }, { brandIds: ['123'] }, { brandIds: null },
    { brandIds: first }, { purpose: 'api' }, { linksUpdatedById: 'spoofed' }]) {
    await assert.rejects(validate(input), BadRequestException);
  }
  await validate({ brandIds: [], purpose: 'catalog', expectedUpdatedAt: revision });
  await validate({ active: false });
  await validate({ brandId: first });
});

test('changing brand links requires write permission, listing requires view permission', () => {
  const reflector = new Reflector();
  for (const fn of ['list', 'brandOptions', 'create', 'update', 'remove'] as const) {
    const handler = SftpApplicationsController.prototype[fn];
    const view = reflector.getAllAndOverride(PERMISSIONS_KEY, [handler, SftpApplicationsController]);
    assert.deepEqual(view, ['sftp_applications.manage']);
    const guards = Reflect.getMetadata(GUARDS_METADATA, handler) ?? [];
    assert.equal(guards.includes(WriteAccessGuard), fn !== 'list' && fn !== 'brandOptions');
  }
});

test('one brand may belong to independent catalog and shared promotion SFTPs without touching the API', async () => {
  const { service, writes } = fixture();
  const connection = { host: 'test.invalid', username: 'operator', password: 'example', port: 22 };
  await service.create({ ...connection, name: 'Normal', brandId: first }, editor);
  await service.create({ ...connection, name: 'Promo', purpose: 'promotions', brandIds: [first, second] }, editor);
  assert.equal(writes[0].purpose, 'catalog');
  assert.equal(writes[0].brandId, first);
  assert.equal(writes[1].brandId, null);
  assert.equal(writes[1].linksUpdatedById, editor);
  assert.deepEqual(writes[1].brandLinks.create, [{ brandId: first }, { brandId: second }]);
  assert.notEqual(writes[1].password, connection.password);
  assert.equal(writes[1].applicationId, undefined);
});

test('rejects unknown brands, mixed promotion apps, conflicting legacy input and stale edits before writing', async () => {
  const { service, writes } = fixture([first, second]);
  await assert.rejects(service.update(sftp, { brandIds: [editor] }, editor), BadRequestException);
  await assert.rejects(service.update(sftp, { brandIds: [first, third] }, editor), BadRequestException);
  await assert.rejects(service.update(sftp, { brandId: first, brandIds: [first] }, editor), BadRequestException);
  await assert.rejects(service.update(sftp, { brandId: null }, editor), ConflictException);
  await assert.rejects(service.update(sftp, { expectedUpdatedAt: '2025-01-01', brandIds: [] }, editor), ConflictException);
  assert.equal(writes.length, 0);
  await service.update(sftp, { purpose: 'catalog', brandIds: [first, third] }, editor);
  assert.equal(writes[0].purpose, 'catalog');
});

test('reordering and editing credentials preserve link audit, replacing and clearing links updates it', async () => {
  const { service, writes } = fixture([first, second]);
  await service.update(sftp, { rootPath: '/updated' }, editor);
  await service.update(sftp, { brandIds: [second, first] }, editor);
  for (const write of writes) {
    assert.equal(write.brandLinks, undefined);
    assert.equal(write.linksUpdatedById, undefined);
    assert.equal(write.linksUpdatedAt, undefined);
  }
  await service.update(sftp, { brandIds: [second], expectedUpdatedAt: revision }, editor);
  assert.equal(writes[2].brandId, second);
  assert.equal(writes[2].linksUpdatedById, editor);
  assert.ok(writes[2].linksUpdatedAt instanceof Date);
  await service.update(sftp, { brandIds: [] }, editor);
  assert.equal(writes[3].brandId, null);
  assert.deepEqual(writes[3].brandLinks.create, []);
});

test('account and brand selectors expose commercial IDs as strings, active store counts and ambiguity warnings', async () => {
  const { service } = fixture([first, second]);
  const page = await service.list({ purpose: 'promotions', q: '576460' });
  assert.equal(page.data[0].storeCount, 15);
  assert.equal(page.data[0].ambiguousShopCount, 2);
  assert.equal(page.data[0].updatedByName, 'Operator');
  const options = await service.brandOptions({ limit: 999 });
  assert.equal(options.limit, 100);
  assert.equal(options.data[0].brandId, '5764608570000000123');
  assert.equal(options.data[0].applicationName, 'MX_Example');
  assert.equal('application' in options.data[0], false);
  assert.deepEqual(page.data[0].brands, options.data.slice(0, 2));
});
