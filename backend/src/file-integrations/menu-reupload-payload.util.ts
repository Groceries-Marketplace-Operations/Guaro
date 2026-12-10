import { buildFlatGroceryUploads, isGroceryDestinationItemUploadable } from './grocery-destination-menu.util';

type JsonObject = Record<string, unknown>;
const PRESERVED_ITEM_FIELDS = ['app_external_id', 'sold_info_intl', 'head_img', 'item_tags', 'tax_info_list'] as const;

/** Same flat category rules as Cross Menu Copy, while retaining optional product data. */
export function prepareMenuReupload(menu: JsonObject) {
  const sourceItems = Array.isArray(menu.items) ? menu.items as JsonObject[] : [];
  const eligible = sourceItems.filter(isGroceryDestinationItemUploadable);
  if (!sourceItems.length || eligible.length !== sourceItems.length) {
    throw new Error(`Sobrescritura insegura: ${eligible.length}/${sourceItems.length} ítems tienen app_item_id y UPC`);
  }
  const uploads = buildFlatGroceryUploads(menu, eligible, undefined, true);
  if (uploads.length !== 1) throw new Error(`Se esperaba una sola solicitud, se generaron ${uploads.length}`);
  const upload = uploads[0];
  const byId = new Map(eligible.map(item => [String(item.app_item_id), item]));
  const ids = new Set<string>();
  upload.items = upload.items.map(projected => {
    const id = String(projected.app_item_id ?? '');
    const original = byId.get(id);
    if (!original || ids.has(id)) throw new Error(`app_item_id duplicado o ausente: ${id}`);
    ids.add(id);
    const item = { ...projected };
    for (const field of PRESERVED_ITEM_FIELDS) {
      if (original[field] !== undefined && original[field] !== null) item[field] = original[field];
    }
    if (item.head_img) {
      const url = new URL(String(item.head_img));
      if (url.protocol === 'http:' && url.hostname === 'img0.didiglobal.com') {
        url.protocol = 'https:';
        item.head_img = url.toString();
      }
      if (!String(item.head_img).startsWith('https://')) throw new Error(`Imagen no HTTPS en ${id}`);
    }
    if (!item.item_name || !Number.isSafeInteger(item.price) || (item.status !== 1 && item.status !== 2)) {
      throw new Error(`Campos obligatorios inválidos en ${id}`);
    }
    return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined && value !== null));
  });
  const referenced = upload.categories.flatMap(category => category.app_item_ids as string[]);
  if (ids.size !== sourceItems.length || referenced.length !== sourceItems.length
    || referenced.some(id => !ids.has(String(id)))) {
    throw new Error('Los ítems preparados no coinciden con las referencias de categorías');
  }
  return upload;
}
