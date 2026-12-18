import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { AccountRole, FileIntegrationKind } from '@prisma/client';
import { FileIntegrationsController } from '../src/file-integrations/file-integrations.controller';
import { PermissionAccessService } from '../src/access-control/permission-access.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import type { JwtUser } from '../src/auth/types/jwt-user.interface';

const user = (role: AccountRole) => ({ id: 'user-id', roles: [role], sectionId: null }) as JwtUser;

test('promotion editors get only promotion account labels without SFTP administration rights', async () => {
  const kind = FileIntegrationKind.complex_promotion_reader;
  const grants = new Set(['integrations.promotions_sftp']);
  const db = {
    sftpApplication: { findMany: async (args: unknown) => {
      assert.deepEqual(args, {
        where: { deletedAt: null, purpose: 'promotions' },
        select: { id: true, name: true, active: true },
        orderBy: { name: 'asc' },
      });
      return [{ id: 'promo', name: 'Promotions', active: true }];
    } },
  };
  const controller = new FileIntegrationsController(
    {} as never, db as never,
    { can: async (_user: JwtUser, required: string[]) => required.some(key => grants.has(key)) } as never,
    {} as never, {} as never,
  );
  const editor = user(AccountRole.bpo);
  await assert.rejects(controller.sftpOptions(editor, kind), ForbiddenException);
  grants.add('integrations.promotions_sftp.configure');
  assert.deepEqual(await controller.sftpOptions(editor, kind), [{ id: 'promo', name: 'Promotions', active: true }]);
  await assert.rejects(controller.sftpOptions(editor), ForbiddenException);
  await assert.rejects(controller.sftpOptions(editor, 'other'), /Invalid SFTP options kind/);
});

test('SFTP processing remains administrator-only even if another role has a permission override', async () => {
  const permissions: string[][] = [];
  const controller = new FileIntegrationsController(
    { list: async () => [] } as never,
    {} as never,
    { can: async (_user: JwtUser, required: string[]) => { permissions.push(required); return true; } } as never,
    {} as never,
    {} as never,
  );

  await assert.rejects(controller.list(FileIntegrationKind.price_filter, user(AccountRole.bpo)), ForbiddenException);
  assert.equal(permissions.length, 0);
  assert.deepEqual(await controller.list(FileIntegrationKind.price_filter, user(AccountRole.admin)), []);
  assert.deepEqual(permissions, [['integrations.sftp_processing', 'integrations.sftp_filters']]);
});

test('processing-only access reads filter rules and history while enforcing the other section and action boundaries', async () => {
  const admin = user(AccountRole.admin);
  const rules = { filter: FileIntegrationKind.price_filter, stock: FileIntegrationKind.stock_transform };
  const controller = new FileIntegrationsController(
    { list: async () => ['filter'], executions: async () => ['history'] } as never,
    { fileIntegrationRule: {
      findFirst: async ({ where }: { where: { id: keyof typeof rules } }) => ({ kind: rules[where.id] }),
    } } as never,
    { can: async (_user: JwtUser, required: string[]) => required.includes('integrations.sftp_filters') } as never,
    {} as never,
    {} as never,
  );
  assert.deepEqual(await controller.list(FileIntegrationKind.price_filter, admin), ['filter']);
  assert.deepEqual(await controller.executions('filter', 1, admin), ['history']);
  await assert.rejects(controller.dictionary(admin), ForbiddenException);
  await assert.rejects(controller.stockEngine(admin), ForbiddenException);
  await assert.rejects(controller.stockItemsList(admin), ForbiddenException);
  await assert.rejects(controller.list(FileIntegrationKind.stock_transform, admin), ForbiddenException);
  await assert.rejects(controller.executions('stock', 1, admin), ForbiddenException);
  await assert.rejects(controller.sftpOptions(admin), ForbiddenException);
  await assert.rejects(controller.remove('filter', admin), ForbiddenException);
  await assert.rejects(controller.run('filter', admin), ForbiddenException);
  await assert.rejects(controller.stop('filter', admin), ForbiddenException);
});

test('processing managers can operate filters without access to stock, dictionary or promotions', async () => {
  const admin = user(AccountRole.admin);
  const kinds = { filter: FileIntegrationKind.price_filter, stock: FileIntegrationKind.stock_transform,
    promo: FileIntegrationKind.complex_promotion_reader };
  const db = {
    rolePermission: { findMany: async () => [] },
    accountPermissionOverride: { findMany: async () => ['', '.configure', '.execute'].flatMap(suffix => [
      { permission: 'integrations.sftp_processing' + suffix, allowed: false },
      { permission: 'integrations.sftp_filters' + suffix, allowed: true },
    ]) },
    fileIntegrationRule: { findFirst: async ({ where }: { where: { id: keyof typeof kinds } }) => ({ kind: kinds[where.id] }) },
    sftpApplication: { findMany: async () => [{ id: 'sftp' }] },
  } as unknown as PrismaService;
  const actions: string[] = [];
  const service = {
    create: async () => actions.push('create'), update: async () => actions.push('update'),
    run: async () => actions.push('run'), stop: async () => actions.push('stop'),
    remove: async () => actions.push('remove'), list: async () => actions.push('list'),
  };
  const controller = new FileIntegrationsController(service as never, db, new PermissionAccessService(db), {} as never, {} as never);
  const filter = { kind: kinds.filter, name: 'Filter', sftpApplicationId: 'sftp' };
  assert.deepEqual(await controller.sftpOptions(admin), [{ id: 'sftp' }]);
  await controller.list(kinds.filter, admin);
  await controller.create(filter, admin);
  await controller.update('filter', { ...filter, active: false }, admin);
  await controller.run('filter', admin);
  await controller.stop('filter', admin);
  await controller.remove('filter', admin);

  for (const id of ['stock', 'promo'] as const) {
    const other = { ...filter, kind: kinds[id] };
    await assert.rejects(controller.list(other.kind, admin), ForbiddenException);
    await assert.rejects(controller.create(other, admin), ForbiddenException);
    await assert.rejects(controller.update(id, filter, admin), ForbiddenException);
    await assert.rejects(controller.update('filter', other, admin), ForbiddenException);
    await assert.rejects(controller.remove(id, admin), ForbiddenException);
    await assert.rejects(controller.run(id, admin), ForbiddenException);
    await assert.rejects(controller.stop(id, admin), ForbiddenException);
  }
  await assert.rejects(controller.dictionary(admin), ForbiddenException);
  await assert.rejects(controller.stockItemsList(admin), ForbiddenException);
  await assert.rejects(controller.setStockEngine(admin, { enabled: true }), ForbiddenException);
  await assert.rejects(controller.createStockItem(admin, {}), ForbiddenException);
  await assert.rejects(controller.run('filter', user(AccountRole.bpo)), ForbiddenException);
  assert.deepEqual(actions, ['list', 'create', 'update', 'run', 'stop', 'remove']);
});

test('SFTP account options use the processing permission and expose no credentials', async () => {
  const permissions: string[][] = [];
  const expected = [{ id: 'sftp-id', name: 'Cencosud', host: 'example.test', active: false }];
  const controller = new FileIntegrationsController(
    {} as never,
    { sftpApplication: { findMany: async (query: { select: Record<string, boolean> }) => {
      assert.deepEqual(query.select, { id: true, name: true, host: true, active: true });
      return expected;
    } } } as never,
    { can: async (_user: JwtUser, required: string[]) => { permissions.push(required); return true; } } as never,
    {} as never,
    {} as never,
  );

  await assert.rejects(controller.sftpOptions(user(AccountRole.bpo)), ForbiddenException);
  assert.deepEqual(await controller.sftpOptions(user(AccountRole.admin)), expected);
  assert.deepEqual(permissions, [['integrations.sftp_processing.configure', 'integrations.sftp_filters.configure']]);
});
