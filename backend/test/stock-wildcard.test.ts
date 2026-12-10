import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { StockControlItemService } from '../src/file-integrations/stock-control-item.service';
import { normalizeStockTargets, transformSorianaStock } from '../src/file-integrations/stock-transform.util';

const rule = [{ operator: 'gt' as const, value: 2, setTo: 0 }];

test('all-UPC scope changes every matching product only in selected Soriana stores', () => {
  const source = 'app_shop_id|upc|name|price|x|stock\n10|111||||3\n10|222||||2\n11|333||||9\n12|444||||8\n';
  const targets = [
    { appShopId: '10', upc: '*', overrides: rule },
    { appShopId: '11', upc: '*', overrides: rule },
  ];
  const result = transformSorianaStock(source, [], targets);
  assert.equal(result.output, 'app_shop_id|upc|name|price|x|stock\n10|111||||0\n10|222||||2\n11|333||||0\n12|444||||8\n');
  assert.equal(result.rowsTargeted, 3);
  assert.equal(result.rowsChanged, 2);
  assert.equal(result.missingTargetCount, 0);
  assert.equal(JSON.stringify(result.outputSnapshot), '{}');
  assert.equal(JSON.stringify(result.inputSnapshot), '{}');
  const second = transformSorianaStock(result.output.replace('12|444||||8', '12|444||||7'), [], targets, 5, result.outputSnapshot);
  assert.equal(second.rowsChanged, 0);
  assert.equal(second.output.includes('10|111||||0'), true);
});

test('all-UPC scope cannot overlap a specific UPC in the same store', () => {
  assert.throws(() => normalizeStockTargets([
    { appShopId: '10', upc: '*', overrides: rule },
    { appShopId: '10', upc: '111', overrides: rule },
  ]), /Do not mix all UPCs/);
});

test('all-UPC scope rejects reductions that would require large histories', () => {
  assert.throws(() => normalizeStockTargets([{ appShopId: '10', upc: '*', overrides: [
    { operator: 'any', value: 0, action: 'subtract', setTo: 1 },
  ] }]), /supports only setting stock/);
});

test('rule validation detects wildcard conflicts in both directions', async () => {
  const check = async (existingUpc: string, requestedUpc: string) => {
    const service = new StockControlItemService({
      stockControlItemRule: { findMany: async () => [{ appShopId: '10', upc: existingUpc, groupId: 'old' }] },
    } as never, {} as never);
    return service.check({ appShopIds: ['10'], upcs: [requestedUpc], conditions: rule });
  };
  assert.equal((await check('111', '*')).conflictCount, 1);
  assert.equal((await check('*', '111')).conflictCount, 1);
  assert.equal((await check('111', '222')).conflictCount, 0);
});
