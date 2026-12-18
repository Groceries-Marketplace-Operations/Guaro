import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taskPreview, missingViews, accessError } from '../src/pages/admin/accessInsights.ts';

const direct = 'tasks.create_business_hours';
const hours = { name: 'Hours', sectionId: 'ops', businessHours: true };
const store = { name: 'Stores', sectionId: 'ops', businessHours: false };
const menu = { name: 'Menu', sectionId: 'catalog', businessHours: false };
const directory = { creationTypes: [hours, store, menu], sections: [] };

test('preview isolates the direct pilot from unrelated or read-only sections', () => {
  assert.deepEqual(taskPreview(directory, [direct,'tasks.view'], ['ops']).enabled, [hours]);
  assert.deepEqual(taskPreview(directory, ['tasks.view'], ['ops']).enabled, []);
  assert.deepEqual(taskPreview(directory, ['tasks.create_all_sections'], []).enabled, []);
  assert.deepEqual(taskPreview(directory, [direct, 'tasks.create'], ['catalog']).enabled, [hours, menu]);
  assert.equal(taskPreview({ ...directory, creationTypes: [menu] }, [direct], []).pilot, false);
});

test('section rights and direct rights are additive and do not duplicate the same task', () => {
  assert.deepEqual(taskPreview(directory, ['tasks.create', direct], ['ops']).enabled, [hours, store]);
  assert.equal(taskPreview(directory, ['tasks.create'], ['ops']).pilot, true);
  assert.deepEqual(taskPreview(directory, ['tasks.create', 'tasks.create_all_sections'], []).enabled, [hours, store, menu]);
});

test('dependency suggestions do not grant anything or require general task creation for hours', () => {
  const catalog = ['tasks.create','brands.view','sftp_applications.manage','integrations.auto_turn_off'].map(key => ({key,label:key}));
  const picks = Object.freeze([direct, 'brands.update', 'brands.delete', 'sftp_applications.test', 'integrations.auto_turn_off.execute']);
  assert.deepEqual(missingViews(picks, catalog), catalog.slice(1));
  assert.deepEqual(missingViews([...picks, ...catalog.map(c => c.key)], catalog), []);
  assert.deepEqual(missingViews(['tasks.create_all_sections'], catalog), [catalog[0]]);
  assert.equal(accessError({response:{data:{message:['A','B']}}},'unknown'),'A · B');
});
