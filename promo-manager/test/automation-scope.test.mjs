import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { rewritePromotionDates } from '../src/sftp-automation.mjs';
import { createPromoServer } from '../src/server.mjs';

const header = 'shopid|activityid|activityname|startdate|enddate|activitttype|skuid|discountamount|discountpercentage|mxn_n|mxn_m|bxgy_x|bxgy_y|activityaction';
const start = '2026-11-01 00:00:00';
const end = '2026-12-30 23:59:59';
const later = '2026-12-31 23:59:59';
const row2 = ['01','123','Oferta',start,end,'2','75001','','25','','','','','1'];
const row4 = ['01','456','Paquete',start,end,'4','75002','','','2','3','','','1'];
const options = { types: [2], endDate: later };

test('RFP admite ActivityDesc y conserva la vigencia de tipos no elegidos', () => {
  const rfp = 'Shopid|ActivityID|ActivityDesc|StartDate|EndDate|ActivityType|SKU|DiscountAmount|DiscountPercentage|BuyNum|GetNum|BXGY_X|BXGY_Y|ActivityAction';
  const source = [rfp, row2.join('|'), row4.join('|')].join('\r\n');
  const result = rewritePromotionDates(Buffer.from(source), 'rfp.csv', options);
  assert.equal(result.changedRows, 1);
  assert.equal(result.buffer.toString(), source.replace(end, later));
});
const swap = row => [row[5], ...row.slice(1, 3), row[4], row[3], row[0], ...row.slice(6)];

test('preserves untargeted records, BOM, CRLF and quoted fields with reordered CSV headers', () => {
  const target = swap(row2).join('|').replace('Oferta', '"Café|oferta"');
  const text = '\uFEFF' + [swap(header.split('|')).join('|'), swap(row4).join('|'), target].join('\r\n');
  const result = rewritePromotionDates(Buffer.from(text), 'f.csv', options);
  assert.equal(result.changedRows, 1);
  assert.equal(result.buffer.toString(), text.replace(target, target.replace(end, later)));
  assert.equal(rewritePromotionDates(result.buffer, 'f.csv', options).buffer, result.buffer);
  assert.throws(() => rewritePromotionDates(Buffer.from(text.replace('startdate', 'enddate')), 'f.csv', options), /encabezado/);
});

test('headerless CSV with a legacy encoding retains non-date bytes', () => {
  const text = [row2, row4].map(row => row.join('|')).join('\n').replace('Oferta','Promoción');
  const result = rewritePromotionDates(Buffer.from(text, 'latin1'), 'f.csv', { ...options, encoding: 'windows-1252' });
  assert.equal(result.buffer.toString('latin1'), text.replace(end, later));
});

for (const bookType of ['xls', 'xlsx']) {
  test(bookType + ' respects blank rows, headers and non-selected types', () => {
    const rows = [swap(header.split('|')), swap(row4), [], swap(row2)];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Promos');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: bookType === 'xls' ? 'biff8' : bookType });
    const result = rewritePromotionDates(buffer, 'f.' + bookType, options);
    const sheet = XLSX.read(result.buffer, { type: 'buffer' }).Sheets.Promos;
    assert.equal(result.changedRows, 1);
    assert.equal(sheet.D4.v, later);
    assert.equal(sheet.D2.v, end);
    assert.equal(sheet.D3, undefined);
    assert.equal(sheet.E4.v, start);
    assert.equal(rewritePromotionDates(result.buffer, 'f.' + bookType, options).buffer, result.buffer);
  });
}

test('latest chooses before size filtering, summary precedes truncation and unchanged files cannot execute', async t => {
  const auditRoot = await mkdtemp(path.join(tmpdir(), 'scope-test-'));
  t.after(() => rm(auditRoot, { force: true, recursive: true }));
  const files = ['01','01','02','03'].map((sourceShopId, i) => ({
    name: 'promo_' + i + '.csv', sourceShopId, modifiedAt: '2026-12-0' + (i + 1), loadable: i !== 1,
  }));
  const downloaded = [];
  const provider = {
    listPromotionAccounts: async () => [{ id: 'Fixture', name: 'Fixture', brandId: '42',
      stores: ['01','02','03'].map(appShopId => ({ shopId: '10' + appShopId, appShopId })) }],
    listFiles: async () => files,
    async download(name) {
      downloaded.push(name);
      const shop = files.find(f => f.name === name).sourceShopId;
      const row = shop === '02' ? row2 : row4;
      return { buffer: Buffer.from(header + '\n' + [shop, ...row.slice(1)].join('|')) };
    },
  };
  const handler = createPromoServer({ sorianaSftp: provider, auditRoot }).listeners('request')[0];
  async function api(route, body) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req, { headers: {}, url: '/api/' + route, method: body ? 'POST' : 'GET' });
    let result;
    await handler(req, { writeHead() {}, end(data) { result = JSON.parse(data); } });
    assert.ok(!result.error, result.error);
    return result;
  }
  const list = await api('sftp-files?accountId=Fixture&limit=1');
  assert.equal(list.files.length, 1);
  assert.deepEqual(list.summary, { matchedFiles: 4, latestStores: 3, latestLoadable: 2, latestUnavailable: 1 });
  const body = { accountId: 'Fixture', types: [2], writeSftp: true, updateDates: true, sendApi: false, endDate: end };
  const report = await api('sftp-automation/preview', body);
  assert.deepEqual(downloaded.sort(), ['promo_2.csv', 'promo_3.csv']);
  assert.equal(report.executable, false);
  assert.equal(report.summary.skippedFiles, 3, report.files.map(file => file.message).join(' | '));
  assert.equal(report.summary.filesToEdit, 0);
  const changed = await api('sftp-automation/preview', { ...body, endDate: later });
  assert.equal(changed.summary.filesToEdit, 1);
  assert.deepEqual(changed.files.filter(file => file.writeEligible).map(file => file.sourceShopId), ['02']);
});
