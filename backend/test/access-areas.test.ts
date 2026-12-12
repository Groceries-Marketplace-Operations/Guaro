import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AccountRole } from '@prisma/client';
import { AccessControlService } from '../src/access-control/access-control.service';
import { PermissionAccessService } from '../src/access-control/permission-access.service';
import { ALL_PERMISSION_KEYS } from '../src/access-control/permission-catalog';
import type { PrismaService } from '../src/prisma/prisma.service';

test('every catalog permission has an area, including grants that allow only actions', async () => {
  const db = {
    account: { findMany: async () => [
      { id: 'local-admin', roles: [AccountRole.admin], sectionId: null },
      { id: 'local-bpo', roles: [AccountRole.bpo], sectionId: null },
    ] },
    rolePermission: { findMany: async () => [{ role: AccountRole.bpo, permission: 'brands.update' }] },
    roleSectionPermissionOverride: { findMany: async () => [] },
    accountPermissionOverride: { findMany: async () => [] },
  } as unknown as PrismaService;
  const service = new AccessControlService(db, new PermissionAccessService(db));
  const { areas } = await service.areaAccess();
  assert.deepEqual(areas.flatMap(area => area.permissions.map(item => item.key)).sort(), [...ALL_PERMISSION_KEYS].sort());
  const brandMember = areas.find(area => area.key === 'brands')?.members.find(m => m.account.id === 'local-bpo');
  assert.deepEqual(brandMember?.permissions, ['brands.update']);
  const admin = areas.find(area => area.key === 'taskTypes')?.members.find(m => m.account.id === 'local-admin');
  assert.deepEqual(admin?.permissions, ['task_types.manage']);
  assert.equal(admin?.immutable, true);
});
