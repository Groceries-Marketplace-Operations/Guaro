import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { prepareMenuReupload } from '../src/file-integrations/menu-reupload-payload.util';
import { buildFlatGroceryUploads } from '../src/file-integrations/grocery-destination-menu.util';

const menu = () => ({
  menus: [{ app_menu_id: 'm', menu_name: 'Menu', app_category_ids: ['old'] }],
  categories: [{ app_category_id: 'old', category_name: 'Custom', app_item_ids: ['item-a', 'item-b'] }],
  items: [
    { app_item_id: 'item-a', upc: '00012345', item_name: 'Product A', price: 1500, status: 2,
      app_external_id: 'external-a', head_img: 'http://img0.didiglobal.com/a.png' },
    { app_item_id: 'item-b', upc: '00023456', item_name: 'Product B', price: 2200, status: 1 },
  ],
});

test('same-store menu reupload keeps items, prices and statuses using Cross Copy categories', () => {
  const source = menu();
  const result = prepareMenuReupload(source);
  const crossCopy = buildFlatGroceryUploads(source, source.items, undefined, true)[0];
  assert.deepEqual(result.categories, crossCopy.categories);
  assert.deepEqual(result.items.map(item => [item.app_item_id, item.upc, item.price, item.status]),
    [['item-a', '00012345', 1500, 2], ['item-b', '00023456', 2200, 1]]);
  assert.equal(result.items[0].app_external_id, 'external-a');
  assert.equal(result.items[0].head_img, 'https://img0.didiglobal.com/a.png');
  assert.equal(source.items[0].head_img, 'http://img0.didiglobal.com/a.png');
});

test('menu reupload rejects incomplete or duplicate items before destructive merge policy 1', () => {
  const incomplete = menu();
  incomplete.items[1].upc = '';
  assert.throws(() => prepareMenuReupload(incomplete), /Sobrescritura insegura/);
  const duplicate = menu();
  duplicate.items[1].app_item_id = duplicate.items[0].app_item_id;
  assert.throws(() => prepareMenuReupload(duplicate), /duplicado/);
  const invalidPrice = menu();
  invalidPrice.items[0].price = 1.25;
  assert.throws(() => prepareMenuReupload(invalidPrice), /Campos obligatorios/);
});
