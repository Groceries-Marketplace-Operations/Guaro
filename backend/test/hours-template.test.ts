import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as ExcelJS from 'exceljs';
import { parseBusinessHours } from '../src/tasks/business-hours';
import { buildHoursTemplate, formatHoursExample } from '../src/tasks/hours-template';
import { openHoursWorkbook } from '../src/tasks/special-hours';

const brand = { brandId: '1000000000000000001', brandName: 'North Market', shopId: 'ALL' };
const store = { ...brand, shopId: '5700000000000000001', storeName: 'Central' };
const parse = async (book: ExcelJS.Workbook) =>
  parseBusinessHours(Buffer.from(await book.xlsx.writeBuffer()), '2026-12-15');

test('one blank pilot workbook accepts only the input sheet and the complete header set', async () => {
  const book = await openHoursWorkbook(await buildHoursTemplate());
  assert.deepEqual(book.worksheets.map(s => s.name), ['Hours', 'Examples', 'Completed example']);
  const [input, , example] = book.worksheets;
  assert.match(String(book.getWorksheet('Examples')!.getCell('C93').value), /Integrated or Online/);
  for (const sheet of book.worksheets) {
    assert.deepEqual(Array.from({ length: 8 }, (_, i) => sheet.getCell(7, i + 2).value), [
      'Brand Name', 'Brand ID', 'Shop ID', 'Store Name', 'Start Date or Weekday',
      'End Date or Weekday', 'Opening Hours', 'Additional Hours (Optional)',
    ]);
  }
  assert.equal(input.getRow(8).actualCellCount, 0);
  assert.equal((await parse(book)).parts.length, 0);
  for (let row = 8; row <= 19; row++) {
    for (let col = 2; col <= 9; col++) input.getCell(row, col).value = example.getCell(row, col).value;
  }
  assert.deepEqual((await parse(book)).issues, []);
  input.getCell('F7').value = 'From';
  await assert.rejects(parse(book), /eight headers/);
});

test('prefilled rows are inert until edited, preserve IDs and accept both periods in one workbook', async () => {
  const bytes = await buildHoursTemplate('both', [{ ...brand, storeName: 'Do not include' }, store]);
  const blank = await parseBusinessHours(bytes);
  assert.equal(blank.ignored, 4);
  assert.deepEqual(blank.parts, []);
  assert.match(blank.issues[0].message, /at least one change/);
  const book = await openHoursWorkbook(bytes);
  const sheet = book.worksheets[0];
  assert.equal(sheet.getCell('D8').value, 'ALL');
  assert.equal(sheet.getCell('E8').value, null);
  for (const row of [10, 11]) {
    assert.equal(sheet.getCell(row, 2).value, store.brandName);
    assert.equal(sheet.getCell(row, 3).value, store.brandId);
    assert.equal(sheet.getCell(row, 4).value, store.shopId);
    assert.equal(sheet.getCell(row, 5).value, store.storeName);
    for (const col of [3, 4]) assert.equal(sheet.getCell(row, col).numFmt, '@');
    for (const col of [6, 7, 8]) {
      const validation = sheet.getCell(row, col).dataValidation;
      assert.equal(validation.type, 'list');
      assert.notEqual(validation.showErrorMessage, true);
    }
  }
  assert.equal(sheet.getCell('F8').value, 'Monday');
  assert.equal(sheet.getCell('G8').value, 'Sunday');
  assert.equal(sheet.getCell('H8').value, 'No change');
  assert.equal(sheet.getCell('F9').value, null);
  sheet.getCell('H8').value = '08:15-12:45';
  sheet.getCell('I8').value = '14:00-21:00';
  sheet.getCell('F11').value = '2030-06-21';
  sheet.getCell('H11').value = 'Closed';
  const result = await parse(book);
  assert.deepEqual(result.issues, []);
  assert.equal(result.ignored, 2);
  const [week, date] = result.parts;
  assert.ok('weekly' in week && !('weekly' in date));
  assert.deepEqual(week.rows.map(r => r.days), [Array(7).fill('08:15-12:45,14:00-21:00')]);
  assert.deepEqual(date.rows.map(r => [r.row, r.shopId, r.start, r.end, r.hours]),
    [[11, store.shopId, '2030-06-21', '2030-06-21', 'CLOSED']]);
});

test('special and weekly starters share a layout and preserve names as plain text', async () => {
  for (const mode of ['weekly', 'special'] as const) {
    const bytes = await buildHoursTemplate(mode, [{ ...store, storeName: '=1+1' }]);
    const book = await openHoursWorkbook(bytes);
    const sheet = book.worksheets[0];
    assert.equal(sheet.getCell('E8').value, '=1+1');
    assert.equal(sheet.getCell('F8').value, mode === 'weekly' ? 'Monday' : null);
    assert.equal(sheet.getCell('H8').value, mode === 'weekly' ? 'No change' : null);
    assert.equal(sheet.getCell('D9').value, null);
    if (mode === 'special') sheet.getCell('F8').value = '2030-06-01';
    sheet.getCell('H8').value = 'Open 24 hours';
    const result = await parse(book);
    assert.deepEqual(result.issues, []);
    assert.equal(result.parts.length, 1);
    assert.equal('weekly' in result.parts[0], mode === 'weekly');
  }
});

test('larger selections keep cell formatting and the row limit includes both starter rows', async () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ ...store, shopId: '570000000000000' + String(i).padStart(4, '0') }));
  const book = await openHoursWorkbook(await buildHoursTemplate('both', rows));
  const sheet = book.worksheets[0];
  assert.equal(sheet.getCell('D2009').value, rows[1000].shopId);
  assert.equal(sheet.getCell('D2009').numFmt, '@');
  assert.equal(sheet.getCell('G2009').numFmt, 'yyyy-mm-dd');
  assert.equal(sheet.getCell('H2009').dataValidation.type, 'list');
  await assert.rejects(buildHoursTemplate('both', Array(10001).fill(store)), /20,000/);
});

test('downloaded pilot examples keep the same input rows, metadata and exact shop IDs', async () => {
  const example=await openHoursWorkbook(await buildHoursTemplate('weekly',[store]));
  example.getWorksheet('Examples')!.getCell('C93').value='Use an assigned brand with an active integration. Check the store status and your permissions.';
  const sheet=example.worksheets[0];
  sheet.getCell('B2').value='Verified sample';
  sheet.getCell('F7').value='From';
  sheet.getCell('H8').value='08:00-12:00';
  sheet.getCell('I8').value='13:00-18:00';
  const input=sheet.getRow(8).values;
  const formatted=await formatHoursExample(Buffer.from(await example.xlsx.writeBuffer()));
  const workbook=await openHoursWorkbook(formatted);
  const revised=workbook.worksheets[0];
  assert.match(String(workbook.getWorksheet('Examples')!.getCell('C93').value), /Integrated or Online/);
  assert.equal(revised.getCell('B2').value,'Verified sample');
  assert.equal(revised.getCell('F7').value,'Start Date or Weekday');
  assert.deepEqual(revised.getRow(8).values,input);
  assert.equal((await parseBusinessHours(formatted)).issues.length,0);
});
