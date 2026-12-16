import { BadRequestException } from '@nestjs/common';
import type * as ExcelJS from 'exceljs';
import {
  calendarDate, HOURS_SHOP_LIMIT, HoursRow, Issue, normalizeHours, openHoursWorkbook, Parsed,
  rangeError, readSpecialWorkbook, text, todayInMexico,
} from './special-hours';
import { readWeeklyWorkbook, WEEKDAYS, WeeklyParsed, WeeklyRow } from './weekly-hours';

export const BUSINESS_HOURS_HANDLER = 'schedule_update_business_hours';
export const HOURS_HEADER_ROW = 7;
const TARGET_HEADERS = ['Brand Name','Brand ID','Shop ID','Store Name'];
export const HOURS_HEADERS = [
  ...TARGET_HEADERS,'Start Date or Weekday','End Date or Weekday','Opening Hours','Additional Hours (Optional)',
];
const ORIGINAL_HEADERS = [...TARGET_HEADERS,'From','To','Hours','Second shift'];
const names = new Map<string,number>();
for (const [i,name] of [...WEEKDAYS,'lunes','martes','miércoles','jueves','viernes','sábado','domingo'].entries()) {
  const key=name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  names.set(key,i%7);
  names.set(key.slice(0,3),i%7);
}
function weekday(value:ExcelJS.CellValue) {
  if (typeof value!=='string') return undefined;
  return names.get(value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\.$/,''));
}
const empty=(v:unknown)=>v==null || (typeof v==='string' && !v.trim());
export type ScheduleRows=Parsed|WeeklyParsed;

// Only Hours is writable. The other two sheets are never inspected for requests.
export async function parseBusinessHours(buffer:Buffer,today=todayInMexico()) {
  const book=await openHoursWorkbook(buffer);
  const sheet=book.getWorksheet('Hours');
  // Files returned by merchants before the unified template remain readable.
  const oldWeek=book.getWorksheet('Weekly stores') || book.getWorksheet('Weekly hours');
  const oldDates=sheet && String(sheet.getCell('F7').value).trim().toLowerCase()==='start date' &&
    String(sheet.getCell('G7').value).trim().toLowerCase()==='end date' && empty(sheet.getCell('I7').value);
  if ((!sheet && (oldWeek || book.getWorksheet('Stores'))) || oldDates) {
    const old=oldWeek ? readWeeklyWorkbook(book) : readSpecialWorkbook(book,today);
    return {parts:[old] as ScheduleRows[],issues:[] as Issue[],ignored:old.ignored,merchant:!!old.merchant};
  }
  if (!sheet || book.worksheets.some(s=>!['Hours','Examples','Completed example'].includes(s.name)) ||
      sheet.state!=='visible' || ![HOURS_HEADERS,ORIGINAL_HEADERS].some(headers=>headers.every(
        (v,i)=>String(sheet.getCell(HOURS_HEADER_ROW,i+2).value).trim().toLowerCase()===v.toLowerCase(),
      ))) {
    throw new BadRequestException('Use the Hours sheet and keep the eight headers in row 7. Only Examples and Completed example may accompany it.');
  }
  if (sheet.rowCount>HOURS_HEADER_ROW+HOURS_SHOP_LIMIT || sheet.columnCount>256) {
    throw new BadRequestException('Use up to 20,000 rows in the original template.');
  }
  const issues:Issue[]=[];
  const dates:HoursRow[]=[];
  const weekly:WeeklyRow[]=[];
  let ignored=0;
  sheet.eachRow((row,index)=>{
    if (index<HOURS_HEADER_ROW) return;
    const before=issues.length;
    const reported=new Set<string>();
    const issue=(cell:ExcelJS.Cell,message:string)=>{
      if (reported.has(cell.address)) return;
      reported.add(cell.address);
      issues.push({cell:cell.address,message});
    };
    const field=(col:number)=>{
      const cell=row.getCell(col);
      try { return text(cell); }
      catch(error) {issue(cell,(error as Error).message);return '';}
    };
    let populated=false;
    row.eachCell((cell,col)=>{
      if (empty(cell.value)) return;
      populated=true;
      if (col<2 || col>9) issue(cell,'Keep all data in columns B through I.');
    });
    if (!populated || index===HOURS_HEADER_ROW) return;
    const first=field(8), second=field(9);
    const from=row.getCell(6), to=row.getCell(7);
    if ((!first && empty(from.value) && empty(to.value) && !second) || /^no change$/i.test(first)) {
      if (second) issue(row.getCell(9),'Remove the second shift if the store has no changes.');
      else if (issues.length===before) ignored++;
      return;
    }
    const brand=field(2),brandId=field(3),shopId=field(4).replace(/^all$/i,'ALL'),name=field(5);
    const target={row:index,brand,brandId,shopId,name};
    if (brandId && !/^\d+$/.test(brandId)) issue(row.getCell(3),'Enter the full Brand ID as text.');
    if (shopId==='ALL') {
      if (!brand && !brandId) issue(row.getCell(2),'Enter Brand Name or Brand ID when using ALL.');
      if (name) issue(row.getCell(5),'Leave Store Name empty for ALL.');
    } else if (!/^\d{19}$/.test(shopId)) {
      issue(row.getCell(4),'Use a 19-digit Shop ID as text, or ALL for every store in the brand.');
    }
    let hours='';
    try {
      hours=normalizeHours(first);
      if (second) {
        if (hours==='CLOSED' || hours==='00:00-24:00') throw new Error();
        hours=normalizeHours(hours+','+second);
      }
    } catch {
      if (!hours) issue(row.getCell(8),'Enter 08:00-18:00, Closed or Open 24 hours. Use No change to skip this row.');
      else issue(row.getCell(9),'Use a separate time range that does not overlap the first shift. Clear it for a closed or 24-hour day.');
    }
    const startDay=weekday(from.value);
    const endDay=empty(to.value)?startDay:weekday(to.value);
    if (startDay!==undefined || endDay!==undefined) {
      if (startDay===undefined || endDay===undefined) {
        issue(startDay===undefined?from:to,'Keep weekdays and calendar dates on separate rows.');
      } else if (endDay<startDay) {
        issue(to,'Enter weekdays in Monday-to-Sunday order. Split a range that crosses Sunday into two rows.');
      } else if (issues.length===before) {
        weekly.push({...target,ranged:true,days:WEEKDAYS.map((_,i)=>i>=startDay && i<=endDay?hours:'')});
      }
    } else {
      const parseDate=(cell:ExcelJS.Cell)=>{
        try { return calendarDate(cell.value); }
        catch {issue(cell,'Enter a weekday such as Monday, or a date such as 2030-06-01.');return '';}
      };
      const start=parseDate(from);
      const end=empty(to.value)?start:parseDate(to);
      if (start && end) {
        const msg=rangeError(start,end,today);
        if (msg) issue(start<today?from:to,msg);
      }
      if (issues.length===before) dates.push({...target,start,end,hours});
    }
  });
  const parts:ScheduleRows[]=[];
  if (weekly.length) parts.push({weekly:true,rows:weekly,ignored:0,issues:[]});
  if (dates.length) parts.push({rows:dates,ignored:0,issues:[]});
  if (!parts.length && !issues.length) issues.push({cell:'F8',message:'Enter at least one change on the Hours sheet.'});
  return {parts,issues,ignored,merchant:false};
}
