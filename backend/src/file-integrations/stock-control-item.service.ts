import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { Country, FileIntegrationKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeOverrides, StockOverrideRule } from './stock-transform.util';
import { nextStockControlRun, normalizeStockRunTimes, STOCK_CONTROL_INTERVAL_MINUTES, STOCK_CONTROL_TIMEZONE } from './stock-schedule.util';

type ItemInput = {
  appShopId?: string;
  appShopIds?: string[];
  upc?: string;
  upcs?: string[];
  conditions?: StockOverrideRule[];
  active?: boolean;
};

type BulkInput = Omit<ItemInput, 'appShopId' | 'appShopIds'> & { shopIds?: string[] };

// Query values are untrusted: Express can supply repeated keys as arrays or objects.
// Keep this parser shared by the HTTP boundary and direct service callers.
export function parseStockPage(value: unknown = 1): number {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) {
    throw new BadRequestException('Invalid stock rule page');
  }
  const page = typeof value === 'number' ? value : Number(value);
  // Keep pagination offsets within Prisma's signed 32-bit range (50 rows/page).
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(2_147_483_647 / 50) + 1) {
    throw new BadRequestException('Invalid stock rule page');
  }
  return page;
}

export function parseStockListFilters(page: unknown = 1, search: unknown = '', status: unknown = 'all') {
  if (typeof search !== 'string' || search.length > 120
    || typeof status !== 'string' || !['all', 'active', 'paused'].includes(status)) {
    throw new BadRequestException('Invalid stock rule filter');
  }
  return { page: parseStockPage(page), search, status };
}

@Injectable()
export class StockControlItemService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async list(pageValue: unknown = 1, searchValue: unknown = '', statusValue: unknown = 'all') {
    const { page, search, status } = parseStockListFilters(pageValue, searchValue, statusValue);
    const term = search.trim();
    const matchingShops = term ? await this.prisma.shop.findMany({
      where: { deletedAt: null, brand: { deletedAt: null, country: Country.MX, OR: [
        { brandName: { contains: 'Soriana', mode: 'insensitive' } },
        { brandName: { contains: 'City Club', mode: 'insensitive' } },
      ] }, OR: [
        { shopId: { contains: term } }, { name: { contains: term, mode: 'insensitive' } },
      ] },
      select: { appShopId: true }, take: 2000,
    }) : [];
    const where: Prisma.StockControlItemRuleWhereInput = {
      deletedAt: null,
      ...(status === 'active' ? { active: true } : status === 'paused' ? { active: false } : {}),
      ...(term ? { OR: [
        { appShopId: { contains: term } }, { upc: { contains: term } },
        { responsible: { name: { contains: term, mode: 'insensitive' } } },
        { appShopId: { in: matchingShops.map(shop => shop.appShopId) } },
      ] } : {}),
    };
    const limit = 50;
    const [matchingGroups, totalProducts] = await Promise.all([
      this.prisma.stockControlItemRule.groupBy({ by: ['groupId'], where,
        _max: { updatedAt: true },
        orderBy: [{ _max: { updatedAt: 'desc' } }, { groupId: 'desc' }] }),
      this.prisma.stockControlItemRule.count({ where: { deletedAt: null } }),
    ]);
    const groupIds = matchingGroups.slice((page - 1) * limit, page * limit).map(group => group.groupId);
    const rows = groupIds.length ? await this.prisma.stockControlItemRule.findMany({
      where: { groupId: { in: groupIds }, deletedAt: null },
      include: { responsible: { select: { id: true, name: true, email: true } },
        updatedBy: { select: { id: true, name: true } } },
    }) : [];
    const byGroup = new Map<string, typeof rows>();
    for (const row of rows) {
      const members = byGroup.get(row.groupId) ?? [];
      members.push(row);
      byGroup.set(row.groupId, members);
    }
    const data = groupIds.map(id => this.presentGroup(byGroup.get(id) ?? [])).filter(Boolean);
    return { data, total: matchingGroups.length, totalProducts, page, limit };
  }

  async get(id: string) {
    const member = await this.prisma.stockControlItemRule.findFirst({
      where: { OR: [{ groupId: id }, { id }], deletedAt: null },
      select: { groupId: true },
    });
    if (!member) throw new NotFoundException('Stock rule not found');
    const rows = await this.prisma.stockControlItemRule.findMany({
      where: { groupId: member.groupId, deletedAt: null },
      include: { responsible: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true } },
        updatedBy: { select: { id: true, name: true } } },
    });
    return this.presentGroup(rows);
  }

  async create(input: ItemInput, actorId: string) {
    const { appShopIds, upcs, ...data } = this.validate(input);
    const groupId = await this.prisma.$transaction(async tx => {
      await this.lock(tx);
      const existing = await tx.stockControlItemRule.findMany({
        where: { appShopId: { in: appShopIds }, upc: { in: upcs } },
      });
      const occupied = await tx.stockControlItemRule.findMany({
        where: { appShopId: { in: appShopIds }, deletedAt: null },
        select: { appShopId: true, upc: true },
      });
      const requestedUpcs = new Set(upcs);
      const conflicts = occupied.filter(row => this.upcScopesConflict(requestedUpcs, row.upc));
      if (conflicts.length) throw new BadRequestException(this.conflictMessage(conflicts));
      const existingPairs = new Set(existing.map(row => this.pairKey(row.appShopId, row.upc)));
      const id = randomUUID();
      const newRows: Prisma.StockControlItemRuleCreateManyInput[] = [];
      for (const appShopId of appShopIds) {
        for (const upc of upcs) {
          if (!existingPairs.has(this.pairKey(appShopId, upc))) {
            newRows.push({ ...data, appShopId, upc, groupId: id,
              responsibleId: actorId, createdById: actorId, updatedById: actorId });
          }
        }
      }
      if (existing.length) await tx.stockControlItemRule.updateMany({
        where: { id: { in: existing.map(row => row.id) } },
        data: { ...data, groupId: id, deletedAt: null,
          responsibleId: actorId, updatedById: actorId },
      });
      if (newRows.length) await tx.stockControlItemRule.createMany({ data: newRows });
      await this.syncEngine(tx, actorId);
      return id;
    }, { timeout: 30_000 });
    return this.get(groupId);
  }

  async createBulk(input: BulkInput, actorId: string) {
    if (!Array.isArray(input.shopIds) || !input.shopIds.length || input.shopIds.length > 10_000) {
      throw new BadRequestException('Pega entre 1 y 1,000 shop_id de tiendas');
    }
    const shopIds = [...new Set(input.shopIds.map(id => typeof id === 'string' ? id.trim() : ''))];
    if (shopIds.length > 1000) throw new BadRequestException('Pega hasta 1,000 tiendas distintas por operación');
    if (shopIds.some(id => !/^\d{1,30}$/.test(id))) {
      throw new BadRequestException('Los shop_id deben contener solo números');
    }
    const { upcs, appShopIds: _validatedShopIds, ...data } = this.validate({ ...input, appShopId: '1' });
    if (shopIds.length * upcs.length > 10_000) {
      throw new BadRequestException('El lote no puede superar 10,000 pares de tienda y UPC');
    }
    return this.prisma.$transaction(async tx => {
      await this.lock(tx);
      const shops = await tx.shop.findMany({
        where: { shopId: { in: shopIds }, deletedAt: null,
          brand: { deletedAt: null, country: Country.MX, OR: [
            { brandName: { contains: 'Soriana', mode: 'insensitive' } },
            { brandName: { contains: 'City Club', mode: 'insensitive' } },
          ] } },
        select: { shopId: true, appShopId: true },
      });
      const found = new Set(shops.map(shop => shop.shopId));
      const missing = shopIds.filter(id => !found.has(id));
      if (missing.length) {
        throw new BadRequestException(`No se encontraron ${missing.length} shop_id de Soriana o City Club: ${missing.slice(0, 10).join(', ')}`);
      }
      const appShopIds = shops.map(shop => shop.appShopId);
      if (new Set(appShopIds).size !== appShopIds.length) {
        throw new BadRequestException('Hay tiendas con el mismo app_shop_id. Revisa esos IDs antes de crear reglas.');
      }
      const existing = await tx.stockControlItemRule.findMany({
        where: { appShopId: { in: appShopIds }, upc: { in: upcs } },
        select: { id: true, appShopId: true, upc: true, deletedAt: true },
      });
      const occupied = await tx.stockControlItemRule.findMany({
        where: { appShopId: { in: appShopIds }, deletedAt: null },
        select: { appShopId: true, upc: true },
      });
      const occupiedPairs = new Set(occupied.map(row => this.pairKey(row.appShopId, this.canonicalUpc(row.upc))));
      const byPair = new Map(existing.map(rule => [`${rule.appShopId}\0${rule.upc}`, rule]));
      let created = 0;
      let restored = 0;
      let skippedExisting = 0;
      const newRules: Prisma.StockControlItemRuleCreateManyInput[] = [];
      for (const shop of shops) {
        const prior = upcs.map(upc => byPair.get(`${shop.appShopId}\0${upc}`));
        if (upcs.includes('*') ? occupied.some(row => row.appShopId === shop.appShopId)
          : upcs.some(upc => occupiedPairs.has(this.pairKey(shop.appShopId, upc))
            || occupiedPairs.has(this.pairKey(shop.appShopId, '*')))) { skippedExisting++; continue; }
        const groupId = randomUUID();
        for (let index = 0; index < upcs.length; index++) {
          const upc = upcs[index];
          const old = prior[index];
          if (old) {
            await tx.stockControlItemRule.update({ where: { id: old.id }, data: {
              ...data, appShopId: shop.appShopId, upc, groupId, deletedAt: null,
              responsibleId: actorId, updatedById: actorId,
            } });
          } else {
            newRules.push({ ...data, appShopId: shop.appShopId, upc, groupId,
              responsibleId: actorId, createdById: actorId, updatedById: actorId });
          }
        }
        if (prior.some(Boolean)) restored++; else created++;
      }
      if (newRules.length) {
        await tx.stockControlItemRule.createMany({ data: newRules });
      }
      if (created || restored) await this.syncEngine(tx, actorId);
      return { requested: shopIds.length, created, restored, skippedExisting, productsPerRule: upcs.length };
    }, { timeout: 30_000 });
  }

  async update(id: string, input: ItemInput, actorId: string) {
    const { appShopIds, upcs, ...data } = this.validate(input);
    await this.prisma.$transaction(async tx => {
      await this.lock(tx);
      const current = await tx.stockControlItemRule.findMany({ where: { groupId: id, deletedAt: null } });
      if (!current.length) throw new NotFoundException('Stock rule not found');
      const existing = await tx.stockControlItemRule.findMany({
        where: { appShopId: { in: appShopIds }, upc: { in: upcs } },
      });
      const occupied = await tx.stockControlItemRule.findMany({
        where: { appShopId: { in: appShopIds }, deletedAt: null, groupId: { not: id } },
        select: { appShopId: true, upc: true },
      });
      const requestedUpcs = new Set(upcs);
      const conflicts = occupied.filter(row => this.upcScopesConflict(requestedUpcs, row.upc));
      if (conflicts.length) throw new BadRequestException(this.conflictMessage(conflicts));
      const desiredPairs = new Set(appShopIds.flatMap(appShopId => upcs.map(upc => this.pairKey(appShopId, upc))));
      const currentPairs = new Set(current.map(row => this.pairKey(row.appShopId, row.upc)));
      await tx.stockControlItemRule.updateMany({ where: { groupId: id, deletedAt: null },
        data: { ...data, updatedById: actorId } });
      const removedIds = current.filter(row => !desiredPairs.has(this.pairKey(row.appShopId, row.upc))).map(row => row.id);
      if (removedIds.length) await tx.stockControlItemRule.updateMany({ where: { id: { in: removedIds } },
        data: { deletedAt: new Date(), active: false, updatedById: actorId } });
      const priorByPair = new Map(existing.map(row => [this.pairKey(row.appShopId, row.upc), row]));
      const restoreIds: string[] = [];
      const newRows: Prisma.StockControlItemRuleCreateManyInput[] = [];
      for (const appShopId of appShopIds) {
        for (const upc of upcs) {
          const key = this.pairKey(appShopId, upc);
          if (currentPairs.has(key)) continue;
          const prior = priorByPair.get(key);
          if (prior) restoreIds.push(prior.id);
          else newRows.push({ ...data, appShopId, upc, groupId: id,
            responsibleId: current[0].responsibleId, createdById: actorId, updatedById: actorId });
        }
      }
      if (restoreIds.length) await tx.stockControlItemRule.updateMany({ where: { id: { in: restoreIds } },
        data: { ...data, groupId: id, deletedAt: null,
          responsibleId: current[0].responsibleId, updatedById: actorId } });
      if (newRows.length) await tx.stockControlItemRule.createMany({ data: newRows });
      await this.syncEngine(tx, actorId);
    }, { timeout: 30_000 });
    return this.get(id);
  }

  async check(input: ItemInput, groupId?: string) {
    const { appShopIds, upcs, conditions } = this.validate(input);
    if (groupId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(groupId)) {
      throw new BadRequestException('ID de regla inválido');
    }
    if (groupId && !await this.prisma.stockControlItemRule.count({ where: { groupId, deletedAt: null } })) {
      throw new NotFoundException('Stock rule not found');
    }
    const occupied = await this.prisma.stockControlItemRule.findMany({
      where: { appShopId: { in: appShopIds }, deletedAt: null,
        ...(groupId ? { groupId: { not: groupId } } : {}) },
      select: { appShopId: true, upc: true, groupId: true },
    });
    const requestedUpcs = new Set(upcs);
    const rows = occupied.filter(row => this.upcScopesConflict(requestedUpcs, row.upc));
    return { valid: rows.length === 0, shopCount: appShopIds.length,
      upcCount: upcs.length, targetCount: appShopIds.length * upcs.length,
      conditionCount: (conditions as unknown as StockOverrideRule[]).length,
      conflictCount: rows.length, conflicts: rows.slice(0, 20) };
  }

  async remove(id: string, actorId: string) {
    return this.prisma.$transaction(async tx => {
      await this.lock(tx);
      const current = await tx.stockControlItemRule.findFirst({ where: { groupId: id, deletedAt: null } });
      if (!current) throw new NotFoundException('Stock rule not found');
      await tx.stockControlItemRule.updateMany({ where: { groupId: id, deletedAt: null },
        data: { deletedAt: new Date(), active: false, updatedById: actorId } });
      await this.syncEngine(tx, actorId);
      return { deleted: true };
    });
  }

  async engine() {
    const rule = await this.prisma.fileIntegrationRule.findFirst({
      where: { kind: FileIntegrationKind.stock_transform, deletedAt: null },
      select: { id: true, active: true, lastRunAt: true, nextRunAt: true, intervalMinutes: true,
        stockRunTimes: true, timezone: true,
        sftpApplication: { select: { active: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return { id: rule?.id ?? null, enabled: Boolean(rule?.active), lastRunAt: rule?.lastRunAt ?? null,
      nextRunAt: rule?.nextRunAt ?? null, intervalMinutes: rule?.intervalMinutes ?? STOCK_CONTROL_INTERVAL_MINUTES,
      runTimes: rule?.stockRunTimes ?? [], timezone: rule?.timezone ?? STOCK_CONTROL_TIMEZONE,
      canEnable: Boolean(rule?.sftpApplication.active && this.config.get('FILE_INTEGRATIONS_REMOTE_WRITE_ENABLED', 'false') === 'true') };
  }

  async configureEngine(input: { enabled?: boolean; runTimes?: string[] }, actorId: string) {
    if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
      throw new BadRequestException('Indica si deseas activar o pausar el control de stock');
    }
    if (input.enabled === undefined && input.runTimes === undefined) {
      throw new BadRequestException('Indica el estado o los horarios del control de stock');
    }
    return this.prisma.$transaction(async tx => {
      await this.lock(tx);
      const engine = await tx.fileIntegrationRule.findFirst({
        where: { kind: FileIntegrationKind.stock_transform, deletedAt: null },
        include: { sftpApplication: { select: { active: true } } },
        orderBy: { createdAt: 'asc' },
      });
      if (!engine) throw new BadRequestException('Agrega primero una regla de stock');
      let runTimes: string[];
      try { runTimes = normalizeStockRunTimes(input.runTimes === undefined ? engine.stockRunTimes : input.runTimes); }
      catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Horarios inválidos'); }
      const enabled = input.enabled ?? engine.active;
      if (enabled) {
        if (!engine.sftpApplication.active || this.config.get('FILE_INTEGRATIONS_REMOTE_WRITE_ENABLED', 'false') !== 'true') {
          throw new BadRequestException('La ejecución remota no está habilitada en este ambiente');
        }
        if (!await tx.stockControlItemRule.count({ where: { active: true, deletedAt: null } })) {
          throw new BadRequestException('Activa primero una regla de producto');
        }
      }
      const nextRunAt = enabled
        ? nextStockControlRun(runTimes, STOCK_CONTROL_TIMEZONE, engine.intervalMinutes, new Date()) : null;
      await tx.fileIntegrationRule.update({ where: { id: engine.id }, data: {
        active: enabled, stockRunTimes: runTimes, timezone: STOCK_CONTROL_TIMEZONE, nextRunAt,
        lastConfigChangedAt: new Date(), lastConfigChangedById: actorId,
      } });
      return { enabled, runTimes, nextRunAt };
    });
  }

  private validate(input: ItemInput) {
    const rawShopIds = input.appShopIds ?? (input.appShopId ? [input.appShopId] : []);
    const rawUpcs = input.upcs ?? (input.upc ? [input.upc] : []);
    if (!Array.isArray(rawShopIds) || rawShopIds.length < 1 || rawShopIds.length > 1000
      || !Array.isArray(rawUpcs)
      || rawUpcs.length < 1 || rawUpcs.length > 500) {
      throw new BadRequestException('Indica entre 1 y 1,000 tiendas y entre 1 y 500 UPC');
    }
    const appShopIds = rawShopIds.map(value => typeof value === 'string' ? value.trim().replace(/^0+(?=\d)/, '') : '');
    if (appShopIds.some(value => !/^\d{1,30}$/.test(value)) || new Set(appShopIds).size !== appShopIds.length) {
      throw new BadRequestException('Los app_shop_id deben ser numéricos y no repetirse');
    }
    const upcs = rawUpcs.map(value => typeof value === 'string' ? this.canonicalUpc(value) : '');
    if (upcs.some(value => !/^[^\s|,;]{1,120}$/.test(value)) || new Set(upcs).size !== upcs.length) {
      throw new BadRequestException('Revisa los UPC: no deben estar vacíos, repetidos ni contener espacios o separadores');
    }
    if (upcs.includes('*') && upcs.length !== 1) {
      throw new BadRequestException('Todos los UPC no se puede combinar con códigos específicos en la misma regla');
    }
    if (appShopIds.length * upcs.length > 10_000) {
      throw new BadRequestException('La regla no puede superar 10,000 combinaciones de tienda y UPC');
    }
    let conditions: StockOverrideRule[];
    try { conditions = normalizeOverrides(input.conditions); }
    catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid stock conditions'); }
    if (!conditions.length) throw new BadRequestException('Agrega al menos una condición de stock');
    if (upcs.includes('*') && conditions.some(rule => rule.action === 'subtract' || rule.action === 'reduce_percent')) {
      throw new BadRequestException('Para todos los UPC usa solo Poner stock en; las reducciones requieren UPC específicos');
    }
    if (typeof input.active !== 'boolean' && input.active !== undefined) {
      throw new BadRequestException('El estado debe ser activo o en pausa');
    }
    return { appShopIds, upcs, conditions: conditions as unknown as Prisma.InputJsonValue,
      active: input.active ?? true };
  }

  private presentGroup<T extends { id: string; groupId: string; appShopId: string; upc: string; createdAt: Date; updatedAt: Date }>(rows: T[]) {
    if (!rows.length) throw new NotFoundException('Stock rule not found');
    const latest = rows.reduce((left, right) => left.updatedAt >= right.updatedAt ? left : right);
    const earliest = rows.reduce((left, right) => left.createdAt <= right.createdAt ? left : right);
    const appShopIds = [...new Set(rows.map(row => row.appShopId))]
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    const upcs = [...new Set(rows.map(row => row.upc))]
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    return { ...latest, id: latest.groupId, appShopId: appShopIds[0], appShopIds,
      upcs, targetCount: rows.length, createdAt: earliest.createdAt };
  }

  private upcScopesConflict(requestedUpcs: ReadonlySet<string>, existingUpc: string) {
    return requestedUpcs.has('*') || existingUpc === '*' || requestedUpcs.has(this.canonicalUpc(existingUpc));
  }

  private pairKey(appShopId: string, upc: string) { return `${appShopId}\0${upc}`; }

  private canonicalUpc(value: string) {
    const trimmed = value.trim();
    return /^\d+\.0+$/.test(trimmed) ? trimmed.replace(/\.0+$/, '') : trimmed;
  }

  private conflictMessage(rows: Array<{ appShopId: string; upc: string }>) {
    const examples = rows.slice(0, 8).map(row => `${row.appShopId} / ${row.upc}`).join(', ');
    return `${rows.length} combinación(es) tienda–UPC ya pertenecen a otra regla: ${examples}. Edítala o retira esos pares antes de guardar.`;
  }

  private async lock(tx: Prisma.TransactionClient) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(83164522)::text`;
    const active = await tx.fileIntegrationExecution.count({
      where: { rule: { kind: FileIntegrationKind.stock_transform, deletedAt: null },
        status: { in: ['pending', 'running'] } },
    });
    if (active) throw new BadRequestException('Espera a que termine o detén la ejecución de stock antes de cambiar sus reglas u horarios');
  }

  private async syncEngine(tx: Prisma.TransactionClient, actorId: string) {
    const items = await tx.stockControlItemRule.findMany({ where: { active: true, deletedAt: null },
      orderBy: [{ appShopId: 'asc' }, { upc: 'asc' }] });
    if (items.length > 10_000) throw new BadRequestException('Se admiten hasta 10,000 reglas activas de producto');
    const wildcardShops = new Set(items.filter(item => item.upc === '*').map(item => item.appShopId));
    if (items.some(item => item.upc !== '*' && wildcardShops.has(item.appShopId))) {
      throw new BadRequestException('Una tienda no puede tener a la vez todos los UPC y reglas por UPC específico');
    }
    const targetKeys = items.map(item => this.pairKey(item.appShopId, this.canonicalUpc(item.upc)));
    if (new Set(targetKeys).size !== targetKeys.length) {
      throw new BadRequestException('Hay reglas existentes con el mismo par tienda–UPC tras normalizar el código. Revísalas antes de activar nuevos cambios.');
    }
    const app = await tx.sftpApplication.findFirst({
      where: { deletedAt: null, name: { equals: 'Soriana', mode: 'insensitive' } },
      select: { id: true, active: true },
    });
    if (!app) throw new BadRequestException('No se encontró la cuenta Soriana');
    const targets = items.map(item => ({ appShopId: item.appShopId, upc: item.upc,
      overrides: item.conditions as unknown as StockOverrideRule[] })) as unknown as Prisma.InputJsonValue;
    const engine = await tx.fileIntegrationRule.findFirst({
      where: { kind: FileIntegrationKind.stock_transform, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (engine) {
      // Revisit unchanged files after a rule edit without forgetting previously adjusted UPCs.
      await tx.fileIntegrationFileState.updateMany({
        where: { ruleId: engine.id },
        data: { status: 'pending', attempts: 0, lastError: null, processingAt: null,
          processedAt: null, stockFingerprint: null },
      });
      await tx.fileIntegrationRule.update({ where: { id: engine.id }, data: {
        stockRules: [], stockTargets: targets,
        active: engine.active && items.length > 0 && app.active,
        nextRunAt: engine.active && items.length > 0 && app.active ? engine.nextRunAt : null,
        lastConfigChangedAt: new Date(), lastConfigChangedById: actorId,
      } });
      return;
    }
    await tx.fileIntegrationRule.create({ data: {
      name: 'Soriana · control de stock', kind: FileIntegrationKind.stock_transform,
      country: Country.MX, sftpApplicationId: app.id, active: false,
      intervalMinutes: STOCK_CONTROL_INTERVAL_MINUTES, stockRunTimes: [], timezone: STOCK_CONTROL_TIMEZONE,
      filePattern: 'preciosdidi*', sourceScope: 'all', delimiter: '|',
      stockColumn: 5, stockRules: [], stockTargets: targets, maxFilesPerRun: 250,
      createdById: actorId, responsibleId: actorId,
      lastConfigChangedById: actorId, lastConfigChangedAt: new Date(),
    } });
  }
}
