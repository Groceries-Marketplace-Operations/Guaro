const test = require('node:test');
const assert = require('node:assert/strict');
const { profile, nameParts, frequency, inspect } = require('./map-sftp-dictionary.cjs');
const parse = (value, name) => profile(Buffer.from(value), Buffer.byteLength(value), name);
const prices =
  'app_shop_id|upc|sales_price|price_without_discount|reference_price|stock\n10|0123456789012|3|4|4|8\n';
test('identifies a standard by column order, and a custom or inconclusive layout independently of the extension', () => {
  assert.equal(parse(prices, 'preciosdidi.csv').format, 'didi_standard');
  assert.equal(
    parse(prices.replace('upc|sales_price', 'sales_price|upc'), 'preciosdidi.csv').format,
    'custom',
  );
  assert.equal(parse(prices.replaceAll('|', ';'), 'preciosdidi.csv').format, 'custom');
  assert.equal(parse('10|abcdef|x|x|x|3', 'preciosdidi.csv').format, 'unverified');
  assert.equal(parse('10|0123456789012|3|4|4|8', 'preciosdidi.csv').hasHeader, false);
  assert.equal(parse('', 'empty.csv').columns.length, 0);
});
test('uses the actual separators inside multiline quoted fields, and recognizes whole-line wrappers after a preamble', () => {
  assert.equal(parse('SKU;DESCRIPTION;STOCK\n123;"a,b|c\nwith newline";4', 'inventory.csv').delimiter, ';');
  const wrapped = parse('datos\n"10|0123456789012|3|4|4|8"\n"10|0123456789012|3|4|4|8"\n', 'preciosdidi.csv');
  assert.equal(wrapped.format, 'custom');
  assert.equal(wrapped.columns.length, 6);
});
test('keeps dates, stores and batches separate from different families', () => {
  assert.deepEqual(nameParts('preciosdidi_suc_08_20261211_3.csv'), {
    pattern: 'preciosdidi_suc_{tienda}_{fecha}_{lote}.csv',
    shop: '08',
  });
  assert.equal(
    nameParts('DJ_PVP_DIDI_11122026_120000_E01.csv').pattern,
    'DJ_PVP_DIDI_{fecha}_{hora}_{tienda}.csv',
  );
  const day = 86400000,
    now = Date.UTC(2026, 11, 11);
  const files = [0, 1].flatMap((s) =>
    [0, 1, 2].map((i) => ({ shop: String(s), modifyTime: now + i * day + s * 60000 })),
  );
  assert.equal(frequency(files, 'UTC').medianMinutes, 1440);
  assert.equal(frequency(files.slice(0, 1), 'UTC').medianMinutes, null);
});
test('lists nested operating folders, ignores hidden backups and retains two layouts in the same file family', async () => {
  const data = {
    '/upload/prod/preciosdidi_suc_3_20261210_1.csv': prices,
    '/upload/prod/preciosdidi_suc_4_20261211_2.csv': 'sku;stock\n111;8\n',
  };
  const client = {
    list: async (dir) =>
      dir === '/upload'
        ? [
            { name: 'prod', type: 'd' },
            { name: '.tequila-backup', type: 'd' },
          ]
        : Object.entries(data).map(([name, v], i) => ({
            name: name.split('/').at(-1),
            type: '-',
            size: v.length,
            modifyTime: Date.UTC(2026, 11, 10 + i),
          })),
    sftp: {
      open: (p, flags, cb) => {
        assert.equal(flags, 'r');
        cb(null, p);
      },
      read: (p, buf, off, len, pos, cb) => cb(null, Buffer.from(data[p]).copy(buf, off, pos, pos + len)),
      close: (_h, cb) => cb(null),
    },
  };
  const out = await inspect(client, '/upload', 'UTC');
  assert.deepEqual(out.directories, ['.', 'prod']);
  assert.equal(out.families.length, 1);
  assert.equal(out.families[0].count, 2);
  assert.deepEqual(out.families[0].variants.map((v) => v.format).sort(), ['custom', 'didi_standard']);
});

const yzaHeader = 'ShopId|activityId|activityDesc|startDate|endDate|activityType|sku|discountAmount|discountPercentage|MxN_N|MxN_M|BXGY_X|BXGY_Y|activityActionType';
const yzaRow = '001|P001|Oferta|2026-12-01|2026-12-15|2|0070012345678||10|||||1';
test('recognizes YZAPromoProd promotions by ordered structure with or without a header', () => {
  const data = yzaHeader + '\n' + yzaRow;
  assert.equal(parse(data, 'export.csv').format, 'didi_promotions');
  const headerless = parse(yzaRow, 'promocionesdidi_001_20261211.csv');
  assert.equal(headerless.format, 'didi_promotions');
  assert.equal(parse(yzaRow, 'export_001.csv').format, 'didi_promotions');
  assert.deepEqual(headerless.columns.map(c => c.name), yzaHeader.split('|'));
  const aliases = 'shopid|activityid|activityname|startdate|enddate|activitttype|skuid|discountamount|discountpercentage|buynum|getnum|bxgy_x|final_discounted_price|activityaction';
  assert.equal(parse(aliases + '\n' + yzaRow, 'promocionesdidi.csv').format, 'didi_promotions');
  assert.equal(parse(data.replace('activityId|activityDesc','activityDesc|activityId'), 'promocionesdidi.csv').format, 'custom');
  assert.equal(parse(data.replaceAll('|',';'), 'promocionesdidi.csv').format, 'custom');
  assert.equal(parse(yzaRow.slice(0,-1)+'x','promocionesdidi.csv').format, 'unverified');
});
