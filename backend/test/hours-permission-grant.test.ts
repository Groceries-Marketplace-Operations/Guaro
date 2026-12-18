import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AccountRole } from '@prisma/client';
import { AccessControlService } from '../src/access-control/access-control.service';
import { PERMISSION_CATALOG } from '../src/access-control/permission-catalog';
import { BUSINESS_HOURS_PERMISSION as pilot } from '../src/tasks/task-type-access';

test('the pilot can be granted by itself without affecting the other areas or the section scope', async () => {
  const service = new AccessControlService({} as never, {} as never);
  const other = { permission: 'brands.update', allowed: true };
  const profile = {
    account: { roles: [AccountRole.director] }, immutable: false,
    inheritedPermissions: ['tasks.view', 'brands.view'], permissionOverrides: [other],
    customSectionAccess: true, sectionIds: ['section-a'],
  };
  service.accountProfile = async () => profile as never;
  let saved: unknown;
  service.updateAccountProfile = async (id, input, actor) => {
    assert.equal(id, 'director'); assert.equal(actor, 'root');
    saved = input;
    return profile as never;
  };
  await assert.rejects(service.updateAreaAccess('tasks', 'director', ['brands.update'], 'root'), /outside/);
  assert.equal(saved, undefined);
  await service.updateAreaAccess('tasks', 'director', [pilot], 'root');
  assert.deepEqual(saved, {
    permissionOverrides: [other, { permission: 'tasks.view', allowed: false }, { permission: pilot, allowed: true }],
    customSectionAccess: true, sectionIds: ['section-a'],
  });
});

test('direct hours access is available to all editable roles, privileged tools stay admin-only', () => {
  const roles = (key: string) => PERMISSION_CATALOG.find(p => p.key === key)?.allowedRoles;
  assert.deepEqual(new Set(roles(pilot)), new Set(['director','bpo','admin','user']));
  for (const key of ['task_types.manage','sftp_applications.manage','sftp_applications.update','sftp_applications.test']) {
    assert.deepEqual(roles(key), [AccountRole.admin]);
  }
});
