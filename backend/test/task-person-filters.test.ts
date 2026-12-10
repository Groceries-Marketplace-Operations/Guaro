import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AccountRole, ExecutionType, StepStatus } from '@prisma/client';
import { TasksService } from '../src/tasks/tasks.service';

test('brand, creator and current assignee filters intersect the existing BPO task scope', async () => {
  let listWhere: unknown;
  let countWhere: unknown;
  const service = new TasksService({
    task: {
      findMany: async ({ where }: { where: unknown }) => { listWhere = where; return []; },
      count: async ({ where }: { where: unknown }) => { countWhere = where; return 0; },
    },
  } as never, {} as never, {} as never,
  { accessibleSectionIds: async () => ['bpo-section'] } as never);
  await service.findAll([AccountRole.bpo], 'bpo-viewer', 'bpo-section',
    { brandId: 'brand-a', createdById: 'creator-a', assignedToId: 'assignee-b' });
  assert.deepEqual(listWhere, countWhere);
  assert.deepEqual(listWhere, { AND: [
    { deletedAt: null },
    { OR: [
      { stepInstances: { some: { assignedToId: 'bpo-viewer' } } },
      { createdById: 'bpo-viewer' },
    ] },
    { brandId: 'brand-a' },
    { createdById: 'creator-a' },
    { stepInstances: { some: {
      assignedToId: 'assignee-b',
      status: { in: [StepStatus.pending, StepStatus.in_progress, StepStatus.blocked] },
      stepDefinition: { executionType: { not: ExecutionType.automatic } },
    } } },
  ] });
});

test('assignee and creator filter options only reveal people attached to visible tasks', async () => {
  const queries: any[] = [];
  const service = new TasksService({
    section: { findMany: async () => [] },
    taskType: { findMany: async () => [] },
    brand: { findMany: async () => [] },
    formValue: { findMany: async () => [] },
    account: { findMany: async (query: any) => {
      queries.push(query);
      return [{ id: queries.length === 1 ? 'assigned-person' : 'creator-person', name: 'Test', email: 'test@example.test' }];
    } },
  } as never, {} as never, {} as never,
  { accessibleSectionIds: async () => ['my-section'] } as never);
  const result = await service.filterOptions([AccountRole.user], 'viewer', 'my-section');
  const scope = { AND: [
    { deletedAt: null },
    { taskType: { sectionId: { in: ['my-section'] } } },
    { createdById: 'viewer' },
  ] };
  assert.deepEqual(queries[0].where.assignedSteps.some.task, scope);
  assert.deepEqual(queries[0].where.assignedSteps.some.status.in,
    [StepStatus.pending, StepStatus.in_progress, StepStatus.blocked]);
  assert.deepEqual(queries[1].where.createdTasks.some, scope);
  assert.equal(result.assignees[0].id, 'assigned-person');
  assert.equal(result.creators[0].id, 'creator-person');
  assert.deepEqual(result.brands, []);
});
