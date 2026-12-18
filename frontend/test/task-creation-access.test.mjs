import assert from 'node:assert/strict';
import test from 'node:test';
import { canStartTask, canStartTaskType, fallbackHomePath, hasPermission } from '../src/auth/permissions.ts';

const account = (permissions, role = 'user') => ({ permissions, roles: [role] });
const pilot = { active: true, businessHours: true };
const general = { active: true, businessHours: false };

test('an isolated hours grant opens only the active pilot without granting task history', () => {
  const user = account(['tasks.create_business_hours']);
  assert.equal(fallbackHomePath(user), '/tasks/new');
  assert.equal(canStartTask(user), true);
  assert.equal(canStartTaskType(user, pilot), true);
  assert.equal(canStartTaskType(user, { ...pilot, active: false }), false);
  assert.equal(canStartTaskType(user, general), false);
  assert.equal(hasPermission(user, 'tasks.view'), false);
  assert.equal(hasPermission(user, 'tasks.create'), false);
});

test('read access and all-sections modifiers grant no creation by themselves', () => {
  const reader = account(['tasks.view', 'tasks.create_all_sections']);
  assert.equal(fallbackHomePath(reader), '/tasks');
  assert.equal(canStartTask(reader), false);
  assert.equal(canStartTaskType(reader, pilot), false);
  assert.equal(canStartTaskType(reader, general), false);
  assert.equal(canStartTask(null), false);
  assert.equal(fallbackHomePath(account([])), undefined);
});

test('directors can use explicit creation grants and the general catalog still supports the pilot', () => {
  const director = account(['tasks.create'], 'director');
  assert.equal(canStartTask(director), true);
  assert.equal(canStartTaskType(director, pilot), true);
  assert.equal(canStartTaskType(director, general), true);
  assert.equal(canStartTaskType(account([], 'super_admin'), general), true);
  assert.equal(canStartTask(account(['tasks.view'], 'director')), false);
});

test('standalone module grants have a valid landing page subject to role restrictions', () => {
  assert.equal(fallbackHomePath(account(['integrations.sftp_processing'], 'admin')), '/integrations/sftp-processing');
  assert.equal(fallbackHomePath(account(['integrations.sftp_filters'], 'admin')), '/integrations/sftp-processing');
  assert.equal(fallbackHomePath(account(['integrations.sftp_processing'])), undefined);
  assert.equal(fallbackHomePath(account(['integrations.promotion_api.execute'], 'admin')), '/integrations/promo-manager');
  assert.equal(fallbackHomePath(account(['integrations.promotion_api.execute'])), undefined);
  assert.equal(fallbackHomePath(account(['sftp_applications.manage'])), undefined);
  assert.equal(fallbackHomePath(account(['integrations.auto_turn_off'])), '/integrations/auto-turn-off');
  assert.equal(fallbackHomePath(account(['tasks.create_business_hours', 'brands.view'])), '/brands');
});
