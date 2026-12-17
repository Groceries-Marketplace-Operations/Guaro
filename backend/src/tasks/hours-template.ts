import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { join } from 'node:path';
import { HOURS_HEADER_ROW, HOURS_HEADERS } from './business-hours';
import { HOURS_SHOP_LIMIT } from './special-hours';
import { WEEKDAYS } from './weekly-hours';

const storeEligibility = 'Choose a brand with an active integration and a store marked Integrated or Online.';

export type HoursTemplateMode = 'weekly' | 'special' | 'both';
export type HoursTemplateTarget = {
  brandName: string;
  brandId: string;
  shopId: string;
  storeName?: string | null;
};

function formatHeaders(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(HOURS_HEADER_ROW);
  header.height = 26;
  const widths = [30, 25, 25, 34, 26, 26, 22, 31];
  HOURS_HEADERS.forEach((title, index) => {
    sheet.getColumn(index + 2).width = widths[index];
    const cell = header.getCell(index + 2);
    cell.value = title;
    cell.style = {
      font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } },
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: index < 4 ? 'FF233B50' : 'FF225E68' } },
      alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    };
  });
  sheet.views = sheet.views.map(view => ({ ...view, zoomScale: 80 }));
}

function addGuide(input: ExcelJS.Worksheet, examples: ExcelJS.Worksheet) {
  input.getCell('B2').value = 'Business hours   /   Complete this sheet only';
  const steps = [
    ['1   Choose stores', 'Use a 19-digit Shop ID for one store. For a whole brand, type ALL under Shop ID and enter the Brand Name or Brand ID.'],
    ['2   Set the period', 'Pick weekdays for regular hours or type dates as YYYY-MM-DD for special hours. Leave the end blank for one day. Copy a row for a different period.'],
    ['3   Enter local hours', 'Type hours such as 08:00-18:00 or choose Closed or Open 24 hours. Use Additional Hours for a second shift. No change skips the row.'],
    ['Before you upload', 'Regular hours replace the entire week. Special hours replace all shifts on the dates listed. Include every shift you want to keep.'],
  ];
  const label = input.getCell('B3').style;
  const text = input.getCell('C3').style;
  const warning = input.getCell('B6').style;
  steps.forEach(([title, detail], index) => {
    const row = input.getRow(index + 3);
    row.height = 20;
    row.getCell(2).style = index === 3 ? warning : label;
    row.getCell(2).value = title;
    row.getCell(3).style = index === 3 ? warning : text;
    row.getCell(3).value = detail;
  });

  examples.getCell('B9').value = 'Choose weekdays in columns F and G. The store opens twice on weekdays, has a shorter Saturday and closes on Sunday.';
  examples.getCell('B13').value = 'For one day, leave column G blank. Every weekly schedule needs at least one open day.';
  examples.getCell('B36').value = 'A blank end means one day. No change skips the last row. Choose Closed for an actual closure.';
  examples.getCell('B47').value = 'Enter the first shift under Opening Hours and the next under Additional Hours. Central takes a break from 13:00 to 15:00.';
  examples.getCell('B72').value = 'The period includes both dates. Use another row to change the hours, skip dates or schedule a separate weekend.';
  examples.getCell('C93').value = storeEligibility;
  examples.getCell('C95').value = 'The end must be on or after the start. Leave column G empty for one date or weekday.';
  examples.getCell('C100').value = 'Keep all eight headers in row 7. Enter changes on Hours only. Paste plain values and avoid formulas.';
  for (let col = 2; col <= 9; col++) examples.getCell(105, col).style = examples.getCell(86, col).style;
  examples.getRow(105).height = examples.getRow(86).height;
  examples.getCell('B105').value = '12   Using a prefilled workbook';
  examples.getCell('B106').style = examples.getCell('B9').style;
  examples.getCell('B106').value = 'For regular hours, adjust Monday through Sunday and replace No change. For special hours, fill in dates and hours on a separate row.';
  examples.getCell('B107').style = examples.getCell('B9').style;
  examples.getCell('B107').value = 'To start regular hours later, choose the date, time and time zone in Tequila. Dates in this workbook always mean special hours.';
}

// ExcelJS expands each validation to individual cells on load. Set whole ranges
// on export to avoid duplicate, overlapping dropdowns when it packs cells again.
function addDropdowns(sheet: ExcelJS.Worksheet, first: number, last: number) {
  const { dataValidations } = sheet as ExcelJS.Worksheet & {
    dataValidations: { model: Record<string, ExcelJS.DataValidation> };
  };
  dataValidations.model = {
    [`F${first}:G${last}`]: {
      type: 'list', formulae: ['"' + WEEKDAYS.join(',') + '"'], allowBlank: true, showErrorMessage: false,
      showInputMessage: true, promptTitle: 'Weekday or date',
      prompt: 'Choose a weekday or type a date as YYYY-MM-DD. Leave the end empty for one day.',
    },
    [`H${first}:H${last}`]: sheet.getCell(first, 8).dataValidation,
  };
}

// Real examples have their own notes and dates. Keep those and the original
// data rows while displaying the same field names as the blank workbook.
export async function formatHoursExample(bytes:Buffer):Promise<Buffer> {
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(bytes).buffer);
  for (const sheet of book.worksheets) {
    formatHeaders(sheet);
    sheet.eachRow(row=>row.eachCell(cell=>{
      if (sheet.name==='Hours' && row.number>HOURS_HEADER_ROW) return;
      if (cell.type!==ExcelJS.ValueType.String || typeof cell.value!=='string') return;
      if (cell.value==='Second shift') cell.value='Additional Hours (Optional)';
      else if (sheet.name==='Examples' && cell.value.startsWith('Use an assigned brand with an active integration.')) {
        cell.value=storeEligibility;
      }
      else if (cell.value.includes('Leave To blank for one day.')) {
        cell.value=cell.value.replace('Leave To blank for one day.', 'Leave column G blank for one day.');
      } else if (cell.value.includes('in Hours and the later shift in Second shift')) {
        cell.value='Enter the first shift in column H and the second in column I. The time ranges must be separate.';
      }
    }));
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** The pilot uses one workbook. Mode only determines which starter rows to insert. */
export async function buildHoursTemplate(
  mode: HoursTemplateMode = 'both', targets: HoursTemplateTarget[] = [],
): Promise<Buffer> {
  if (!['weekly', 'special', 'both'].includes(mode)) throw new BadRequestException('Choose weekly, special or both.');
  const count = targets.length * (mode === 'both' ? 2 : 1);
  if (count > HOURS_SHOP_LIMIT) throw new BadRequestException('Split your selection into files of up to 20,000 rows.');

  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(join(__dirname, 'templates', 'business-hours.xlsx'));
  const input = book.getWorksheet('Hours')!;
  book.worksheets.forEach(formatHeaders);
  addGuide(input, book.getWorksheet('Examples')!);

  const first = HOURS_HEADER_ROW + 1;
  const styledEnd = input.rowCount;
  const last = Math.max(styledEnd, HOURS_HEADER_ROW + count);
  addDropdowns(input, first, last);

  let next = first;
  function insert(target: HoursTemplateTarget, weekly: boolean) {
    const row = input.getRow(next++);
    row.height = 24;
    if (row.number > styledEnd) {
      for (let col = 2; col <= 9; col++) row.getCell(col).style = input.getCell(first, col).style;
    }
    row.getCell(2).value = target.brandName;
    row.getCell(3).value = target.brandId;
    row.getCell(4).value = target.shopId;
    row.getCell(5).value = target.shopId === 'ALL' ? null : target.storeName ?? null;
    for (const col of [2, 5]) {
      const cell = row.getCell(col);
      cell.style = { ...cell.style, alignment: { ...cell.alignment, shrinkToFit: true } };
    }
    // Never preselect a real change. Dates and hours left empty are ignored by the parser.
    if (weekly) {
      row.getCell(6).value = WEEKDAYS[0];
      row.getCell(7).value = WEEKDAYS[6];
      row.getCell(8).value = 'No change';
    }
  }
  for (const target of targets) {
    if (mode !== 'special') insert(target, true);
    if (mode !== 'weekly') insert(target, false);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
