import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { FileIntegrationKind } from '@prisma/client';
import { FileIntegrationsService } from '../src/file-integrations/file-integrations.service';

test('running stock cancellation retains running status until the worker has stopped its writes', async () => {
  const states: any[] = [{ status: 'pending' }, { status: 'running' }];
  const tx = {
    $queryRaw: async () => [],
    fileIntegrationExecution: { updateMany: async ({ where, data }: any) => {
      const rows = states.filter(row => row.status === where.status);
      rows.forEach(row => Object.assign(row, data));
      return { count: rows.length };
    } },
  };
  const service = new FileIntegrationsService({
    fileIntegrationRule: { findFirst: async () => ({ id: 'stock', kind: FileIntegrationKind.stock_transform }) },
    $transaction: async (action: (tx: any) => unknown) => action(tx),
  } as never, {} as never, {} as never);
  const result = await service.stop('stock');
  assert.equal((result as { stopping: boolean }).stopping, true);
  assert.equal(states[0].status, 'cancelled');
  assert.equal(states[1].status, 'running');
  assert.equal(states[1].cancelRequested, true);
  assert.equal(states[1].finishedAt, undefined);
});

test('generic rule CRUD cannot bypass stock item ownership, conflict and execution guards', async () => {
  let writes = 0;
  const service = new FileIntegrationsService({
    fileIntegrationRule: {
      findFirst: async () => ({ id: 'stock', kind: FileIntegrationKind.stock_transform }),
      update: async () => { writes++; },
      create: async () => { writes++; },
    },
  } as never, {} as never, {} as never);
  const dto: any = { kind: FileIntegrationKind.stock_transform };
  await assert.rejects(service.create(dto, 'actor'), /Control de stock/);
  await assert.rejects(service.update('stock', dto, 'actor'), /Control de stock/);
  await assert.rejects(service.remove('stock'), /Control de stock/);
  assert.equal(writes, 0);
});
