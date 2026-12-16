import { BadRequestException } from '@nestjs/common';
import type * as ExcelJS from 'exceljs';
import {
  openHoursWorkbook, HOURS_SHOP_LIMIT, HoursBrand, HoursShop, ParsedSchedule, ScheduleTarget,
  invalidShop, normalizeHours, resolveBrands, scheduleScopes,
} from './special-hours';

export const WEEKDAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const HEADER = 7;
const SHEET = 'Weekly hours';
const MERCHANT_SHEET = 'Weekly stores';
const empty = (value:unknown) => value == null || (typeof value==='string' && !value.trim());
const dayColumn = (merchant:boolean|undefined, index:number) => String.fromCharCode((merchant?68:70)+index);

export type WeeklyRow = ScheduleTarget & {days:string[]; ranged?:boolean; sourceRows?:number[]};
export type WeekDay = {hours:string;sourceRow:number;source:'brand'|'shop'|'exception'};
export type WeeklyGroup = {weekly:true;brand:HoursBrand;shops:(HoursShop & {week:WeekDay[]})[]};
export type WeeklyParsed = ParsedSchedule<WeeklyRow> & {weekly:true};

export async function readWeekly(content:Buffer):Promise<WeeklyParsed> {
  return readWeeklyWorkbook(await openHoursWorkbook(content));
}

export function readWeeklyWorkbook(book:ExcelJS.Workbook):WeeklyParsed {
  const merchant=!!book.getWorksheet(MERCHANT_SHEET);
  const title=merchant?MERCHANT_SHEET:SHEET;
  const sheet=book.getWorksheet(title);
  const columns=[...(merchant?['Store Name','Shop ID']:['Brand Name','Brand ID','Shop ID','Store Name']),...WEEKDAYS];
  if (!sheet || sheet.state!=='visible' || book.worksheets.some(s=>![title,'Examples','Completed example'].includes(s.name))) {
    throw new BadRequestException('Use one permanent hours template. Keep the Weekly hours or Weekly stores sheet. Upload specific dates in Special hours.');
  }
  if (sheet.rowCount>HOURS_SHOP_LIMIT+HEADER || sheet.columnCount>256) throw new BadRequestException('Use up to 20,000 weekly rows.');
  if (columns.some((v,i)=>String(sheet.getCell(HEADER,2+i).value).trim().toLowerCase()!==v.toLowerCase())) {
    throw new BadRequestException('Keep the original headers in row 7, including Monday through Sunday.');
  }
  const rows:WeeklyRow[]=[];
  const issues:WeeklyParsed['issues']=[];
  const issue=(cell:ExcelJS.Cell,message:string)=>issues.push({cell:cell.address,message});
  const text=(cell:ExcelJS.Cell):string=>{
    const v=cell.value;
    if (empty(v)) return '';
    if (typeof v!=='string' || v.length>350) {
      issue(cell,'Use plain text. Keep all ID digits and avoid formulas.');
      return '';
    }
    return v.trim();
  };
  const merchantName=merchant?text(sheet.getCell('C5')):'';
  const merchantId=merchant?text(sheet.getCell('G5')):'';
  if (merchant && !/^\d+$/.test(merchantId)) issue(sheet.getCell('G5'),'Keep the Brand ID from your merchant file.');
  const firstDay=merchant?4:6;
  let ignored=0;
  sheet.eachRow((row,i)=>{
    if (i<HEADER) return;
    const before=issues.length;
    let populated=false;
    row.eachCell((c,col)=>{
      if (empty(c.value)) return;
      populated=true;
      if (col<2 || col>firstDay+6) issue(c,'Keep the original weekly columns.');
    });
    if (!populated || i===HEADER) return;
    const days=WEEKDAYS.map((_,d)=>{
      const cell=row.getCell(firstDay+d);
      const value=text(cell);
      if (!value) return '';
      if (/^open 24 hours$/i.test(value)) return '00:00-24:00';
      try {return normalizeHours(value);}
      catch {
        issue(cell,'Use Closed, Open 24 hours or 08:00-13:00,15:00-20:00. Shifts cannot overlap or cross midnight.');
        return '';
      }
    });
    if (!days.some(Boolean)) {
      if (before===issues.length) ignored++;
      return;
    }
    const brand=merchant?merchantName:text(row.getCell(2));
    const brandId=merchant?merchantId:text(row.getCell(3));
    const storeCell=row.getCell(merchant?3:4);
    const shopId=text(storeCell).replace(/^all$/i,'ALL');
    const name=text(row.getCell(merchant?2:5));
    if (!merchant && brandId && !/^\d+$/.test(brandId)) issue(row.getCell(3),'Enter the full Brand ID as text.');
    if (!merchant && shopId==='ALL') {
      if (!brand && !brandId) issue(row.getCell(2),'Use a Brand Name or Brand ID with ALL.');
      if (name) issue(row.getCell(5),'Leave Store Name blank when using ALL.');
    } else if (!/^\d{19}$/.test(shopId)) {
      issue(storeCell,merchant?'Use the original 19-digit Shop ID for this store.':'Enter a 19-digit Shop ID or ALL for the whole brand.');
    }
    if (before===issues.length) rows.push({row:i,merchant,brand,brandId,shopId,name,days});
  });
  if (!rows.length && !issues.length) issues.push({cell:dayColumn(merchant,0)+'8',message:'Enter a weekly schedule for at least one store or brand.'});
  return {weekly:true,merchant,rows,ignored,issues};
}

export function groupWeekly(parsed:ReturnType<typeof resolveBrands<WeeklyRow>>, shops:HoursShop[], ambiguous:Set<string>) {
  const {issues,byBrand,scopes,index}=scheduleScopes(parsed,shops);
  const groups:WeeklyGroup[]=[];
  let count=0;
  const checkRow=(row:WeeklyRow,base?:WeeklyRow)=>{
    const gap=row.days.findIndex((v,i)=>!v && !base?.days[i]);
    if (gap!==-1) {
      issues.push({cell:(row.ranged?'F':dayColumn(row.merchant,gap))+row.row,message:'Enter hours or Closed for '+WEEKDAYS[gap]+'. Each store needs a full week.'});
      return false;
    }
    if (row.days.every((value,i)=>(value || base?.days[i])==='CLOSED')) {
      issues.push({cell:(row.ranged?'H':dayColumn(row.merchant,0))+row.row,message:'At least one day must be open. A week cannot be entirely closed.'});
      return false;
    }
    return true;
  };
  // Combine disjoint weekday ranges only after resolving brand names and store IDs.
  const mergeWeek=(rows:WeeklyRow[])=>{
    const first=rows[0];
    if (rows.length<2) return first;
    if (!first.ranged) {
      issues.push({cell:(rows[1].merchant?'C':'D')+rows[1].row,message:'Duplicate weekly schedule. Combine changes with row '+first.row+'.'});
      return null;
    }
    const days=Array<string>(7).fill('');
    const sourceRows=Array<number>(7).fill(0);
    for (const row of rows) {
      for (const [i,value] of row.days.entries()) {
        if (!value) continue;
        if (sourceRows[i]) {
          issues.push({cell:'F'+row.row,message:WEEKDAYS[i]+' already has hours in row '+sourceRows[i]+'. Put both shifts on one row or adjust the days.'});
          return null;
        }
        days[i]=value;
        sourceRows[i]=row.row;
      }
    }
    return {...first,days,sourceRows};
  };
  for (const {brand,all,stores} of scopes.values()) {
    const base=mergeWeek(all);
    if (base===null || (base && !checkRow(base))) continue;
    const targets=base ? byBrand.get(brand.id)??[] : [...stores.keys()].map(id=>index.get(id)!);
    if (!targets.length && base) issues.push({cell:'D'+base.row,message:'No integrated or online stores belong to this brand.'});
    const group:WeeklyGroup={weekly:true,brand,shops:[]};
    for (const shop of targets) {
      const rules=stores.get(shop.shopId)??[];
      const specific=mergeWeek(rules);
      if (specific===null || (specific && !checkRow(specific,base))) continue;
      if (invalidShop(shop,ambiguous)) {
        issues.push({cell:(specific?.merchant?'C':'D')+(specific??base).row,message:'The integration for Shop ID '+shop.shopId+' is missing or ambiguous.'});
        continue;
      }
      if (++count>HOURS_SHOP_LIMIT) throw new BadRequestException('Split the workbook into batches of up to 20,000 stores.');
      const week=WEEKDAYS.map((_,i):WeekDay=>specific?.days[i]
        ? {hours:specific.days[i],source:base?'exception':'shop',sourceRow:specific.sourceRows?.[i]??specific.row}
        : {hours:base.days[i],source:'brand',sourceRow:base.sourceRows?.[i]??base.row});
      group.shops.push({...shop,week});
    }
    if (group.shops.length) groups.push(group);
  }
  return {groups,issues,ignored:parsed.ignored};
}
