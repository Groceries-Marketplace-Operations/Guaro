// Test fixtures for workbooks distributed before the single Hours template.
import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DateRange, HOURS_SHOP_LIMIT } from '../../src/tasks/special-hours';

const HEADER = 7;
const SHEET = 'Weekly hours';
const MERCHANT_SHEET = 'Weekly stores';

export async function merchantTemplate(
  brand:{brandId:string;brandName:string},shops:{shopId:string;name:string|null}[],period?:DateRange,
) {
  if (!shops.length) throw new BadRequestException('There are no eligible stores in this brand.');
  if (shops.length>HOURS_SHOP_LIMIT) throw new BadRequestException('This brand exceeds the 20,000 store limit.');
  const bytes=await readFile(join(__dirname,'templates','merchant-hours.xlsx'));
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(bytes).buffer);
  const sheet=book.getWorksheet('Stores')!;
  sheet.views=[{state:'frozen',xSplit:3,ySplit:HEADER,showGridLines:false}];
  sheet.getCell('C5').value=brand.brandName;
  sheet.getCell('G5').value=brand.brandId;
  shops.forEach((shop,i)=>{
    const row=sheet.getRow(HEADER+1+i);
    if (i>=2000) for(let c=2;c<=10;c++) row.getCell(c).style=sheet.getRow(8).getCell(c).style;
    row.getCell(2).value=shop.name;
    row.getCell(3).value=shop.shopId;
    if (period) {
      row.getCell(4).value=new Date(period.start+'T00:00:00Z');
      if(period.start!==period.end) row.getCell(5).value=new Date(period.end+'T00:00:00Z');
    }
    row.getCell(6).dataValidation={type:'list',allowBlank:true,formulae:['"Special hours,Closed,Open 24 hours,No change"'],
      showErrorMessage:true,error:'Choose one of the four options.'};
  });
  sheet.autoFilter={from:{row:HEADER,column:2},to:{row:HEADER+shops.length,column:10}};
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function hoursTemplate(
  range?:DateRange,
  shops?:{shopId:string; name:string|null; brand:{brandId:string;brandName:string}}[],
) {
  const original = await readFile(join(__dirname,'templates','horarios.xlsx'));
  if (!shops && !range) return original;
  if (shops && !shops.length) throw new BadRequestException('No eligible stores are assigned to you. Try the blank template.');
  if (shops && shops.length>HOURS_SHOP_LIMIT) throw new BadRequestException('Use the blank template for smaller groups of stores.');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(original).buffer);
  const sheet = workbook.getWorksheet('Hours')!;
  sheet.views = [{state:'frozen',xSplit:4,ySplit:HEADER,showGridLines:false}];
  const length=shops?.length ?? 1;
  for (let i=0;i<length;i++) {
    const row = sheet.getRow(HEADER+1+i);
    if (i>=5000) for (let col=2;col<=8;col++) row.getCell(col).style=sheet.getRow(8).getCell(col).style;
    const shop = shops?.[i];
    if (shop) {
      row.getCell(2).value = shop.brand.brandName;
      row.getCell(3).value = shop.brand.brandId;
      row.getCell(4).value = shop.shopId;
      row.getCell(5).value = shop.name;
    }
    if (range) {
      row.getCell(6).value = new Date(range.start+'T00:00:00Z');
      if (range.end!==range.start) row.getCell(7).value = new Date(range.end+'T00:00:00Z');
    }
  }
  if (shops) sheet.autoFilter={from:{row:HEADER,column:2},to:{row:HEADER+length,column:8}};
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

type BrandRef = {brandId:string;brandName:string};
type StoreRef = {shopId:string;name:string|null;brand:BrandRef};

export async function weeklyTemplate(shops?:StoreRef[],merchantBrand?:BrandRef) {
  if (shops && !shops.length) throw new BadRequestException('No eligible stores. Try the blank template or select another brand.');
  if (shops && shops.length>HOURS_SHOP_LIMIT) throw new BadRequestException('Use the blank template for groups of up to 20,000 stores.');
  const original=await readFile(join(__dirname,'templates',merchantBrand?'merchant-weekly-hours.xlsx':'weekly-hours.xlsx'));
  if (!shops) return original;
  const book=new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(original).buffer);
  const sheet=book.getWorksheet(merchantBrand?MERCHANT_SHEET:SHEET)!;
  const last=merchantBrand?10:12;
  sheet.views=[{state:'frozen',xSplit:last-7,ySplit:HEADER,showGridLines:false}];
  if (merchantBrand) {
    sheet.getCell('C5').value=merchantBrand.brandName;
    sheet.getCell('G5').value=merchantBrand.brandId;
  }
  shops.forEach((shop,i)=>{
    const row=sheet.getRow(HEADER+1+i);
    if (i>=2000) for (let j=2;j<=last;j++) {
      const sample=sheet.getRow(8).getCell(j);
      row.getCell(j).style=sample.style;
      if (sample.dataValidation) row.getCell(j).dataValidation=sample.dataValidation;
    }
    const ids=merchantBrand?[shop.name,shop.shopId]:[shop.brand.brandName,shop.brand.brandId,shop.shopId,shop.name];
    ids.forEach((value,j)=>{row.getCell(2+j).value=value;});
  });
  sheet.autoFilter={from:{row:HEADER,column:2},to:{row:HEADER+shops.length,column:last}};
  return Buffer.from(await book.xlsx.writeBuffer());
}
