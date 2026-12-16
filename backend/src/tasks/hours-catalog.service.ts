import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, ShopStatus } from '@prisma/client';
import type { JwtUser } from '../auth/types/jwt-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { HOURS_SHOP_LIMIT, HOURS_FILE_LIMIT } from './special-hours';
import { hoursBrandScope } from './hours-brand-scope';
import { buildHoursTemplate, type HoursTemplateMode, type HoursTemplateTarget } from './hours-template';

const eligible = { deletedAt: null, status: { in: [ShopStatus.integrated, ShopStatus.online] } };
const unavailable = () => new BadRequestException('A brand or store is no longer available. Check the selection.');
const invalid = () => new BadRequestException('Check the selected brands and stores.');
const tooLarge = () => new BadRequestException('Split the selection into files of up to 20,000 rows.');
type Selection = {brandId: string; scope: 'all' | 'each' | 'selected'; shopIds: string[]};
const isId = (value:unknown): value is string => typeof value==='string' && /^\d{1,24}$/.test(value);

export function readHoursSelection(body: unknown) {
  if (!body || typeof body !== 'object') throw invalid();
  const { mode, selections } = body as {mode: HoursTemplateMode; selections: Selection[]};
  if (!['weekly','special','both'].includes(mode) || !Array.isArray(selections) || selections.length > HOURS_SHOP_LIMIT) throw invalid();
  const unique = new Set<string>();
  const limit = mode === 'both' ? HOURS_SHOP_LIMIT / 2 : HOURS_SHOP_LIMIT;
  let n = 0;
  for (const s of selections) {
    if (!s || !isId(s.brandId) || unique.has(s.brandId) || !['all','each','selected'].includes(s.scope) ||
        !Array.isArray(s.shopIds) || !!s.shopIds.length !== (s.scope === 'selected') ||
        s.shopIds.some(id => typeof id !== 'string' || !/^\d{19}$/.test(id)) ||
        new Set(s.shopIds).size !== s.shopIds.length) throw invalid();
    unique.add(s.brandId);
    n += s.shopIds.length || 1;
    if (n > limit) throw tooLarge();
  }
  return {mode, selections, limit};
}

@Injectable()
export class HoursCatalogService {
  constructor(private readonly db: PrismaService) {}

  async brands(user: JwtUser) {
    const list = await this.db.brand.findMany({
      where: { ...hoursBrandScope(user), shops: { some: eligible } },
      select: { brandId:true, brandName:true, country:true, _count:{ select:{ shops:{where:eligible} } } },
      orderBy: [{brandName:'asc'},{brandId:'asc'}],
    });
    return list.filter(b=>isId(b.brandId)).map(({_count,...brand})=>({...brand,count:_count.shops}));
  }

  async shops(user: JwtUser, brandId:string, search='', page='0') {
    if(!isId(brandId) || typeof search !== 'string' || search.length>120 || typeof page !== 'string' || !/^\d{1,5}$/.test(page)) throw invalid();
    const query = search.trim();
    const like = {contains:query,mode:Prisma.QueryMode.insensitive};
    const rows = await this.db.shop.findMany({
      where: {
        ...eligible,brand:{...hoursBrandScope(user),brandId},
        ...(query && {OR:[{name:like},{shopId:like},{city:like}]}),
      },
      orderBy:[{name:'asc'},{shopId:'asc'}],take:51,skip:Number(page)*50,
      select:{shopId:true,name:true,city:true},
    });
    return {rows:rows.slice(0,50),more:rows.length>50};
  }

  async template(user:JwtUser,body:unknown) {
    const {mode,selections,limit} = readHoursSelection(body);
    if (!selections.length) return buildHoursTemplate(mode);
    // Never put client-supplied labels in Excel. Recheck scope and identifiers on download.
    const brands = await this.db.brand.findMany({
      where:{...hoursBrandScope(user),brandId:{in:selections.map(s=>s.brandId)},shops:{some:eligible}},
      select:{id:true,brandId:true,brandName:true,_count:{select:{shops:{where:eligible}}}},
    });
    const catalog = new Map(brands.map(b=>[b.brandId,b]));
    const allRows:string[]=[], ids:string[]=[];
    let count=0;
    for(const s of selections){
      const brand=catalog.get(s.brandId);
      if(!brand) throw unavailable();
      if(s.scope==='each') allRows.push(brand.id);
      if(s.scope==='selected') ids.push(...s.shopIds);
      count+=s.scope==='each'?brand._count.shops:(s.shopIds.length||1);
    }
    if(count>limit) throw tooLarge();
    const shops=allRows.length||ids.length ? await this.db.shop.findMany({
      where:{...eligible,brand:{...hoursBrandScope(user),id:{in:brands.map(b=>b.id)}},
        OR:[{brandId:{in:allRows}},{shopId:{in:ids}}]},
      orderBy:[{name:'asc'},{shopId:'asc'}],take:limit+1,
      select:{brandId:true,shopId:true,name:true},
    }):[];
    const byBrand=new Map<string, typeof shops>();
    for(const shop of shops){
      const rows=byBrand.get(shop.brandId)??[];
      rows.push(shop); byBrand.set(shop.brandId,rows);
    }
    const targets:HoursTemplateTarget[]=[];
    for(const s of selections){
      const brand=catalog.get(s.brandId)!;
      const label={brandId:brand.brandId,brandName:brand.brandName};
      if(s.scope==='all'){targets.push({...label,shopId:'ALL'}); continue;}
      const rows=byBrand.get(brand.id)??[];
      const wanted=new Set(s.shopIds);
      if(rows.length !== (s.scope==='each'?brand._count.shops:wanted.size)) throw unavailable();
      for(const shop of rows){
        if(!/^\d{19}$/.test(shop.shopId) || (s.scope==='selected' && !wanted.has(shop.shopId)))throw unavailable();
        targets.push({...label,shopId:shop.shopId,storeName:shop.name});
      }
    }
    const bytes=await buildHoursTemplate(mode,targets);
    if(bytes.length>HOURS_FILE_LIMIT)throw tooLarge();
    return bytes;
  }
}
