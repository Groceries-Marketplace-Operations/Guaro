import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AutoOpenStatus, Prisma } from '@prisma/client';
import { Job, Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import {
  BATCH_SIZE,
  COOLDOWN_BATCH_MS,
  getAuthToken,
  sleep,
} from '../queue/handlers/didi-food.util';
import { WebhookSenderService } from '../webhooks/webhook-sender.service';
import { OpeningEvidence, openingFailure, openingSecret, requestOpening } from './auto-open-verification';
import { AutoOpenSelectionService } from './auto-open-selection.service';
import { StoreOpeningGuardService } from './store-opening-guard.service';
import { isEmergencyConflict } from './store-emergency-status';
import { isCrClosureConflict } from './store-cr.util';

export { LIVE_AUTO_OPEN_EMERGENCY_STATUSES } from './auto-open-selection.service';

interface AutoOpenJobData {
  executionId: string;
  brandRunId?: string;
}

interface ShopError {
  shopId: string;
  appShopId: string;
  error: string;
}

interface CountryNotificationBrand {
  shopsUnverified?: number;
  shopsSkippedCrClosure?: number;
  brandName: string;
  status: AutoOpenStatus;
  totalShops: number;
  shopsProcessed: number;
  shopsOpened: number;
  shopsWouldOpen: number;
  shopsSkippedEmergency: number;
  shopsFailed: number;
  errorMessage: string | null;
  shopErrors: ShopError[];
}

interface CountryNotificationInput {
  shopsUnverified?: number;
  shopsSkippedCrClosure?: number;
  executionId: string;
  poolName: string;
  country: string;
  dryRun: boolean;
  status: AutoOpenStatus;
  totalBrands: number;
  brandsCompleted: number;
  brandsFailed: number;
  totalShops: number;
  shopsProcessed: number;
  shopsOpened: number;
  shopsWouldOpen: number;
  shopsSkippedEmergency: number;
  shopsFailed: number;
  errorMessage: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  frontendUrl: string;
  brandRuns: CountryNotificationBrand[];
}

function elapsedLabel(startedAt: Date | null, finishedAt: Date | null) {
  if (!startedAt || !finishedAt) return 'No disponible';
  const elapsedSeconds = Math.max(0, Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000));
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;
  return [hours ? `${hours} h` : null, minutes ? `${minutes} min` : null, `${seconds} s`].filter(Boolean).join(' ');
}

function oneLine(value: string, maxLength = 280) {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
}

const MAX_COUNTRY_NOTIFICATION_SHOP_ERRORS = 50;

function statusPresentation(status: AutoOpenStatus) {
  if (status === AutoOpenStatus.done) return { emoji: '✅', label: 'Completada' };
  if (status === AutoOpenStatus.partial_success) return { emoji: '⚠️', label: 'Completada con errores' };
  if (status === AutoOpenStatus.cancelled) return { emoji: '⏹️', label: 'Cancelada' };
  return { emoji: '❌', label: 'Fallida' };
}

export function buildAutoOpenCountryNotification(input: CountryNotificationInput) {
  const mode = input.dryRun ? 'DRY RUN' : 'LIVE';
  const status = statusPresentation(input.status);
  const color = input.status === AutoOpenStatus.done
    ? '#00C853'
    : input.status === AutoOpenStatus.cancelled
      ? '#667085'
      : input.status === AutoOpenStatus.partial_success
        ? '#F79009'
        : '#D92D20';
  const detailUrl = `${input.frontendUrl.replace(/\/$/, '')}/integrations/auto-open`;
  const statusCounts = input.brandRuns.reduce((counts, run) => {
    counts[run.status] = (counts[run.status] ?? 0) + 1;
    return counts;
  }, {} as Partial<Record<AutoOpenStatus, number>>);
  const summaryLines = [
    `**Pool:** ${input.poolName}`,
    `**País:** ${input.country}`,
    `**Modo:** ${mode}`,
    `**Estado:** ${status.label}`,
    `**Marcas completadas:** ${input.brandsCompleted}/${input.totalBrands}`,
    `**Marcas con errores:** ${input.brandsFailed}`,
    `**Marcas exitosas / parciales / fallidas:** ${statusCounts.done ?? 0} / ${statusCounts.partial_success ?? 0} / ${(statusCounts.failed ?? 0) + (statusCounts.cancelled ?? 0)}`,
    `**Tiendas totales:** ${input.totalShops}`,
    `**Procesadas:** ${input.shopsProcessed}`,
    `**Candidatas para apertura:** ${input.shopsWouldOpen}`,
    `**Abiertas:** ${input.shopsOpened}`,
    `**Protegidas por emergencias:** ${input.shopsSkippedEmergency}`,
    `**Protegidas por cierre CR:** ${input.shopsSkippedCrClosure ?? 0}`,
    `**Sin confirmar:** ${input.shopsUnverified ?? 0}`,
    `**Fallidas:** ${input.shopsFailed}`,
    `**Inicio:** ${input.startedAt?.toISOString() ?? 'No disponible'}`,
    `**Fin:** ${input.finishedAt?.toISOString() ?? 'No disponible'}`,
    `**Duración:** ${elapsedLabel(input.startedAt, input.finishedAt)}`,
    `**ID de ejecución:** ${input.executionId}`,
    ...(input.errorMessage ? [`**Error general:** ${oneLine(input.errorMessage, 500)}`] : []),
    `**Detalle:** ${detailUrl}`,
  ];

  const brandLines = input.brandRuns.map((run, index) => {
    const presentation = statusPresentation(run.status);
    return `${index + 1}. ${presentation.emoji} **${run.brandName}** — ${presentation.label} · `
      + `procesadas ${run.shopsProcessed}/${run.totalShops} · `
      + `${input.dryRun ? 'abriría' : 'abiertas'} ${input.dryRun ? run.shopsWouldOpen : run.shopsOpened} · `
      + `emergencias ${run.shopsSkippedEmergency} · cierre CR ${run.shopsSkippedCrClosure ?? 0} · fallidas ${run.shopsFailed}`
      + (run.shopsUnverified ? ` · sin confirmar ${run.shopsUnverified}` : '')
      + (run.errorMessage ? ` · error: ${oneLine(run.errorMessage, 220)}` : '');
  });
  const recordedErrors = input.brandRuns.flatMap(run => run.shopErrors.map(error => ({
    brandName: run.brandName,
    ...error,
  })));
  const shopErrorLines = recordedErrors.slice(0, MAX_COUNTRY_NOTIFICATION_SHOP_ERRORS).map((error, index) => (
    `${index + 1}. **${error.brandName}** · shop_id ${error.shopId} · `
    + `app_shop_id ${error.appShopId} · ${oneLine(error.error)}`
  ));
  if (recordedErrors.length > shopErrorLines.length) {
    shopErrorLines.push(
      `… ${recordedErrors.length - shopErrorLines.length} errores registrados adicionales disponibles en el detalle de Auto Open.`,
    );
  }

  return {
    text: `${status.emoji} **Auto Open Stores · ${input.country} · ${mode}**`,
    attachments: [
      {
        title: `${input.poolName} · Resumen general`,
        text: summaryLines.join('\n'),
        color,
      },
      {
        title: `Detalle por marca (${input.brandRuns.length})`,
        text: brandLines.length ? brandLines.join('\n') : 'No hubo marcas para procesar.',
        color,
      },
      ...(shopErrorLines.length ? [{
        title: `Errores de tienda registrados (${Math.min(recordedErrors.length, MAX_COUNTRY_NOTIFICATION_SHOP_ERRORS)}/${input.shopsFailed})`,
        text: shopErrorLines.join('\n'),
        color: '#D92D20',
      }] : []),
    ],
  };
}

export interface BrandLog {
  shopsUnverified?: number;
  shopsSkippedCrClosure?: number;
  brandName: string;
  shopsProcessed: number;
  shopsOpened: number;
  shopsWouldOpen: number;
  shopsSkippedEmergency: number;
  shopsFailed: number;
  blockedByEmergency?: boolean;
  error?: string;
  shopErrors?: ShopError[];
}

export function serializedShopErrors(value: Prisma.JsonValue): ShopError[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const errors = value.filter((item): item is Prisma.JsonObject => (
    item !== null && !Array.isArray(item) && typeof item === 'object'
  )).flatMap(item => (
    typeof item.shopId === 'string'
    && typeof item.appShopId === 'string'
    && typeof item.error === 'string'
      ? [{ shopId: item.shopId, appShopId: item.appShopId, error: item.error }]
      : []
  ));
  return errors.length ? errors : undefined;
}

const TERMINAL_BRAND_STATUSES: AutoOpenStatus[] = [
  AutoOpenStatus.done,
  AutoOpenStatus.partial_success,
  AutoOpenStatus.failed,
  AutoOpenStatus.cancelled,
];
export const MAX_RECORDED_SHOP_ERRORS = 20;

export function buildEmergencyProtection(emergencies: Array<{
  brandId: string;
  mode: string;
  targets: Array<{ shopId: string }>;
}>) {
  const blockedBrands = new Set(
    emergencies.filter(emergency => emergency.mode === 'all_brand').map(emergency => emergency.brandId),
  );
  const blockedShopsByBrand = new Map<string, Set<string>>();
  for (const emergency of emergencies.filter(emergency => emergency.mode === 'shop_list')) {
    const blocked = blockedShopsByBrand.get(emergency.brandId) ?? new Set<string>();
    emergency.targets.forEach(target => blocked.add(target.shopId));
    blockedShopsByBrand.set(emergency.brandId, blocked);
  }
  return { blockedBrands, blockedShopsByBrand };
}

@Injectable()
@Processor('auto-open', { concurrency: 3 })
export class AutoOpenProcessor extends WorkerHost {
  private readonly logger = new Logger(AutoOpenProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly webhooks: WebhookSenderService,
    @InjectQueue('auto-open') private readonly queue: Queue,
    private readonly selection: AutoOpenSelectionService,
    private readonly openingGuard: StoreOpeningGuardService,
    @InjectQueue('auto-open-verification') private readonly verificationQueue: Queue,
  ) {
    super();
  }

  async process(job: Job<AutoOpenJobData>): Promise<void> {
    if (job.name === 'run-brand' && job.data.brandRunId) {
      await this.processBrand(job.data.executionId, job.data.brandRunId);
      return;
    }
    await this.prepareExecution(job.data.executionId);
  }

  private async enqueueVerification(executionId: string) {
    try {
      await this.verificationQueue.add('verify-pool', { executionId }, {
        jobId: 'auto-open-verify-' + executionId,
        delay: 500, attempts: 3, backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true, removeOnFail: true,
      });
    } catch {
      // The periodic recovery service reconciles running executions from durable checkpoints.
      this.logger.warn('Auto Open verification will be requeued by recovery for ' + executionId);
    }
  }

  async reconcileExecution(executionId: string): Promise<void> {
    const execution = await this.prisma.autoOpenExecution.findUnique({
      where: { id: executionId },
      include: {
        pool: { select: { id: true, name: true, country: true, webhookId: true } },
        brandRuns: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!execution || execution.status !== AutoOpenStatus.running) return;

    const completed = execution.brandRuns.filter(run => TERMINAL_BRAND_STATUSES.includes(run.status)).length;
    const brandsFailed = execution.brandRuns.filter(run => run.status !== AutoOpenStatus.done && TERMINAL_BRAND_STATUSES.includes(run.status)).length;
    const totalShops = execution.brandRuns.reduce((total, run) => total + run.totalShops, 0);
    const shopsProcessed = execution.brandRuns.reduce((total, run) => total + run.shopsProcessed, 0);
    const shopsOpened = execution.brandRuns.reduce((total, run) => total + run.shopsOpened, 0);
    const shopsWouldOpen = execution.brandRuns.reduce((total, run) => total + run.shopsWouldOpen, 0);
    const shopsSkippedEmergency = execution.brandRuns.reduce((total, run) => total + run.shopsSkippedEmergency, 0);
    const shopsSkippedCrClosure = execution.brandRuns.reduce((total, run) => total + (run.shopsSkippedCrClosure ?? 0), 0);
    const shopsFailed = execution.brandRuns.reduce((total, run) => total + run.shopsFailed, 0);
    const shopsUnverified = execution.brandRuns.reduce((n, run) => n + (run.shopsUnverified ?? 0), 0);
    const shopsPendingVerification = execution.brandRuns.reduce((n, run) => n + (run.shopsPendingVerification ?? 0), 0);
    const allComplete = execution.totalBrands === completed && completed === execution.brandRuns.length;
    const verify = allComplete && shopsPendingVerification > 0;
    const finished = allComplete && !verify;
    // Once the barrier is crossed only the read worker may advance the counters.
    if (execution.verificationStartedAt && !finished) {
      if (verify) await this.enqueueVerification(executionId);
      return;
    }
    const progressPercent = finished ? 100
      : Math.floor((completed / Math.max(1, execution.totalBrands)) * (execution.dryRun ? 100 : 50));
    const logs = {
      mode: execution.dryRun ? 'dry_run' : 'live',
      brands: execution.brandRuns.map(run => ({
        brandName: run.brandName,
        shopsProcessed: run.shopsProcessed,
        shopsOpened: run.shopsOpened,
        shopsWouldOpen: run.shopsWouldOpen,
        shopsSkippedEmergency: run.shopsSkippedEmergency,
        shopsSkippedCrClosure: run.shopsSkippedCrClosure ?? 0,
        shopsFailed: run.shopsFailed,
        shopsUnverified: run.shopsUnverified ?? 0,
        ...(run.errorMessage ? { error: run.errorMessage } : {}),
        ...(serializedShopErrors(run.shopErrors) ? { shopErrors: serializedShopErrors(run.shopErrors) } : {}),
      })),
    } satisfies { mode: string; brands: BrandLog[] };

    const finalStatus = brandsFailed > 0 || shopsFailed > 0 || shopsUnverified > 0
      ? AutoOpenStatus.partial_success
      : AutoOpenStatus.done;
    const finishedAt = finished ? new Date() : null;
    const errorMessage = brandsFailed || shopsFailed || shopsUnverified
      ? `${brandsFailed} brand(s) with errors; ${shopsFailed} store opening(s) failed; ${shopsUnverified} unverified`
      : null;
    const updated = await this.prisma.autoOpenExecution.updateMany({
      where: {
        id: executionId, status: AutoOpenStatus.running,
        verificationStartedAt: execution.verificationStartedAt ?? null,
      },
      data: {
        ...(verify ? { verificationStartedAt: new Date(), currentBrand: null } : {}),
        shopsPendingVerification,
        brandsCompleted: completed,
        brandsFailed,
        totalShops,
        shopsOpened,
        shopsWouldOpen,
        shopsSkippedEmergency,
        shopsSkippedCrClosure,
        shopsFailed,
        shopsUnverified,
        progressPercent,
        heartbeatAt: new Date(),
        logs: logs as unknown as Prisma.InputJsonValue,
        ...(finished ? {
          status: finalStatus,
          finishedAt,
          currentBrand: null,
          errorMessage,
        } : {}),
      },
    });
    if (!updated.count) return;
    if (verify) await this.enqueueVerification(executionId);
    if (!finished) return;

    if (execution.pool.webhookId) {
      await this.webhooks.sendToWebhook(
        execution.pool.webhookId,
        buildAutoOpenCountryNotification({
          executionId: execution.id,
          poolName: execution.pool.name,
          country: execution.pool.country,
          dryRun: execution.dryRun,
          status: finalStatus,
          totalBrands: execution.totalBrands,
          brandsCompleted: completed,
          brandsFailed,
          totalShops,
          shopsProcessed,
          shopsOpened,
          shopsWouldOpen,
          shopsSkippedEmergency,
          shopsSkippedCrClosure,
          shopsFailed,
          shopsUnverified,
          errorMessage,
          startedAt: execution.startedAt,
          finishedAt,
          frontendUrl: this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:5173',
          brandRuns: execution.brandRuns.map(run => ({
            brandName: run.brandName,
            status: run.status,
            totalShops: run.totalShops,
            shopsProcessed: run.shopsProcessed,
            shopsOpened: run.shopsOpened,
            shopsWouldOpen: run.shopsWouldOpen,
            shopsSkippedEmergency: run.shopsSkippedEmergency,
            shopsSkippedCrClosure: run.shopsSkippedCrClosure ?? 0,
            shopsFailed: run.shopsFailed,
            shopsUnverified: run.shopsUnverified ?? 0,
            errorMessage: run.errorMessage,
            shopErrors: serializedShopErrors(run.shopErrors) ?? [],
          })),
        }),
      ).catch(error => {
        this.logger.error(`Auto Open country notification failed for ${executionId}: ${(error as Error).message}`);
      });
    }
    this.logger.log(
      `Auto Open ${executionId} ${execution.dryRun ? 'dry-run' : 'live'} finished: `
      + `${completed}/${execution.totalBrands} brands, ${shopsOpened} opened, ${shopsFailed} failed, `
      + `${shopsSkippedEmergency} protected by emergency, ${shopsSkippedCrClosure} protected by CR`,
    );
  }

  private async prepareExecution(executionId: string): Promise<void> {
    const claimed = await this.prisma.autoOpenExecution.updateMany({
      where: { id: executionId, status: AutoOpenStatus.pending },
      data: {
        status: AutoOpenStatus.running,
        startedAt: new Date(),
        heartbeatAt: new Date(),
        errorMessage: null,
      },
    });
    if (!claimed.count) {
      const existing = await this.prisma.autoOpenExecution.findUnique({
        where: { id: executionId },
        select: { status: true },
      });
      if (existing?.status === AutoOpenStatus.running) await this.enqueuePendingBrandRuns(executionId);
      return;
    }

    try {
      const execution = await this.prisma.autoOpenExecution.findUnique({
        where: { id: executionId },
        include: {
          pool: {
            include: {
              brands: {
                include: { brand: { select: { id: true, brandName: true, deletedAt: true } } },
                orderBy: { brand: { brandName: 'asc' } },
              },
            },
          },
        },
      });
      if (!execution) throw new Error(`Execution ${executionId} not found`);
      this.assertRemoteWriteGates(execution.dryRun, execution.remoteWritesEnabled);

      const brands = execution.pool.brands.filter(item => !item.brand.deletedAt).map(item => item.brand);
      await this.prisma.$transaction([
        this.prisma.autoOpenBrandExecution.createMany({
          data: brands.map(brand => ({ executionId, brandId: brand.id, brandName: brand.brandName })),
          skipDuplicates: true,
        }),
        this.prisma.autoOpenExecution.update({
          where: { id: executionId },
          data: {
            totalBrands: brands.length,
            brandsCompleted: 0,
            brandsFailed: 0,
            progressPercent: brands.length ? 0 : 100,
            heartbeatAt: new Date(),
            ...(brands.length ? {} : {
              status: AutoOpenStatus.done,
              finishedAt: new Date(),
              logs: { mode: execution.dryRun ? 'dry_run' : 'live', brands: [] },
            }),
          },
        }),
      ]);
      if (brands.length) await this.enqueuePendingBrandRuns(executionId);
    } catch (error) {
      const message = (error as Error).message;
      await this.prisma.autoOpenExecution.updateMany({
        where: { id: executionId, status: AutoOpenStatus.running },
        data: {
          status: AutoOpenStatus.failed,
          finishedAt: new Date(),
          heartbeatAt: new Date(),
          errorMessage: message,
          logs: { error: message },
        },
      });
      this.logger.error(`Auto Open execution ${executionId} could not be prepared: ${message}`);
      throw error;
    }
  }

  private async enqueuePendingBrandRuns(executionId: string) {
    const runs = await this.prisma.autoOpenBrandExecution.findMany({
      where: { executionId, status: AutoOpenStatus.pending },
      select: { id: true },
    });
    if (!runs.length) {
      await this.reconcileExecution(executionId);
      return;
    }
    await this.queue.addBulk(runs.map(run => ({
      name: 'run-brand',
      data: { executionId, brandRunId: run.id },
      opts: {
        jobId: `auto-open-brand-${run.id}`,
        attempts: 1,
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    })));
  }

  private async processBrand(executionId: string, brandRunId: string): Promise<void> {
    const claimed = await this.prisma.autoOpenBrandExecution.updateMany({
      where: { id: brandRunId, executionId, status: AutoOpenStatus.pending },
      data: { status: AutoOpenStatus.running, startedAt: new Date(), finishedAt: null, errorMessage: null },
    });
    if (!claimed.count) return;

    try {
      const execution = await this.prisma.autoOpenExecution.findUnique({
        where: { id: executionId },
        select: { id: true, status: true, dryRun: true, remoteWritesEnabled: true },
      });
      const brandRun = await this.prisma.autoOpenBrandExecution.findUnique({
        where: { id: brandRunId },
        select: { brandId: true, brandName: true, shopErrors: true },
      });
      if (!execution || execution.status !== AutoOpenStatus.running || !brandRun) {
        await this.prisma.autoOpenBrandExecution.updateMany({
          where: { id: brandRunId, executionId, status: AutoOpenStatus.running },
          data: {
            status: AutoOpenStatus.cancelled,
            finishedAt: new Date(),
            errorMessage: 'Parent execution is no longer active',
          },
        });
        return;
      }
      this.assertRemoteWriteGates(execution.dryRun, execution.remoteWritesEnabled);

      const brand = await this.prisma.brand.findFirst({
        where: { id: brandRun.brandId, deletedAt: null },
        select: {
          id: true,
          brandName: true,
          application: { select: { appId: true, appSecret: true, deletedAt: true } },
          shops: {
            where: { deletedAt: null },
            select: { id: true, shopId: true, appShopId: true, name: true },
            orderBy: [{ shopId: 'asc' }, { id: 'asc' }],
          },
        },
      });
      if (!brand) {
        await this.finishBrand(executionId, brandRunId, AutoOpenStatus.failed, {
          totalShops: 0, shopsProcessed: 0, shopsOpened: 0, shopsWouldOpen: 0,
          shopsSkippedEmergency: 0, shopsFailed: 0, errorMessage: 'Brand is no longer active', shopErrors: [],
        });
        return;
      }
      const previous = await this.prisma.autoOpenShopResult.findMany({
        where: { brandRunId }, select: { shopId: true, outcome: true },
      });
      const completed = new Set(previous.map(row => row.shopId));
      const remaining = brand.shops.filter(s => !completed.has(s.shopId));
      const totalShops = previous.length + remaining.length;
      const metrics = {
        shopsPendingVerification: 0, shopsProcessed: 0, shopsOpened: 0, shopsWouldOpen: 0, shopsFailed: 0,
        shopsSkippedEmergency: 0, shopsSkippedCrClosure: 0, shopsUnverified: 0,
        shopErrors: serializedShopErrors(brandRun.shopErrors) ?? [],
      };
      const count = (outcome: string) => {
        if (outcome === 'emergency') { metrics.shopsSkippedEmergency++; return; }
        if (outcome === 'cr') { metrics.shopsSkippedCrClosure++; return; }
        if (outcome === 'configuration') { metrics.shopsFailed++; return; }
        metrics.shopsProcessed++;
        metrics.shopsWouldOpen++;
        if (outcome === 'pending') metrics.shopsPendingVerification++;
        else if (outcome === 'opened') metrics.shopsOpened++;
        else if (outcome === 'unverified') metrics.shopsUnverified++;
        else if (outcome !== 'simulation') metrics.shopsFailed++;
      };
      previous.forEach(row => count(row.outcome));
      const app = brand.application && !brand.application.deletedAt ? brand.application : null;
      const key = this.config.get<string>('APP_SECRET_ENCRYPTION_KEY') ?? '';
      const secret = app && !execution.dryRun ? openingSecret(app.appSecret, key) : null;

      await this.prisma.autoOpenBrandExecution.update({
        where: { id: brandRunId }, data: { totalShops, shopsUnverified: metrics.shopsUnverified },
      });
      type Shop = typeof brand.shops[number];
      for (let index = 0; index < remaining.length; index += BATCH_SIZE) {
        const batch = remaining.slice(index, index + BATCH_SIZE);
        const results: Prisma.AutoOpenShopResultCreateManyInput[] = [];
        const record = (shop: Shop, evidence: OpeningEvidence) => {
          const { outcome, reason, code } = evidence;
          results.push({ brandRunId, shopId: shop.shopId, appShopId: shop.appShopId,
            shopName: shop.name, recordedAt: new Date(), outcome, reason, code });
          count(outcome);
          if (['failed', 'closed', 'configuration', 'unverified'].includes(outcome)
              && metrics.shopErrors.length < MAX_RECORDED_SHOP_ERRORS) {
            metrics.shopErrors.push({ shopId: shop.shopId, appShopId: shop.appShopId,
              error: reason + (code ? ' (' + code + ')' : '') });
          }
        };
        const protection = await this.selection.emergencyProtectionForBatch(
          brand.id, batch.map(shop => shop.id),
        );
        const crProtected = await this.openingGuard.crProtectedShops(batch.map(shop => shop.id));
        for (const shop of batch) {
          if (!app) {
            record(shop, { outcome: 'configuration', reason: 'configuration' });
            continue;
          }
          if (protection.blockAll || protection.blockedShopIds.has(shop.id)) {
            record(shop, { outcome: 'emergency', reason: 'emergency' });
            continue;
          }
          if (crProtected.has(shop.id)) {
            record(shop, { outcome: 'cr', reason: 'cr' });
            continue;
          }
          if (execution.dryRun) {
            record(shop, { outcome: 'simulation', reason: 'simulation' });
            continue;
          }
          if (!secret) {
            record(shop, { outcome: 'failed', reason: 'auth' });
            continue;
          }
          let stage: 'auth' | 'guard' | 'write' = 'auth';
          try {
            const token = await getAuthToken(app.appId, secret, shop.appShopId, AbortSignal.timeout(30_000));
            stage = 'guard';
            if (await this.selection.hasLiveEmergency(brand.id, shop.id)) {
              record(shop, { outcome: 'emergency', reason: 'emergency' });
              continue;
            }
            await this.openingGuard.withOpeningPermit({
              shopId: shop.id, operation: 'auto_open',
              execute: () => {
                stage = 'write';
                return requestOpening(token);
              },
            });
            record(shop, { outcome: 'pending', reason: 'pending' });
          } catch (error) {
            if (isCrClosureConflict(error)) {
              record(shop, { outcome: 'cr', reason: 'cr' });
              continue;
            }
            if (isEmergencyConflict(error)) {
              record(shop, { outcome: 'emergency', reason: 'emergency' });
              continue;
            }
            record(shop, openingFailure(error, stage));
          }
        }
        await this.checkpointBrand(executionId, brandRunId, brand.brandName, metrics, results);
        if (!execution.dryRun && app && index + BATCH_SIZE < remaining.length) await sleep(COOLDOWN_BATCH_MS);
      }

      const issues = metrics.shopsFailed + metrics.shopsUnverified;
      const status = !app ? AutoOpenStatus.failed : issues ? AutoOpenStatus.partial_success : AutoOpenStatus.done;
      await this.finishBrand(executionId, brandRunId, status, {
        totalShops, ...metrics,
        errorMessage: !app ? 'No active application linked' : issues
          ? metrics.shopsFailed + ' failed, ' + metrics.shopsUnverified + ' unverified' : null,
      });
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`Auto Open brand run ${brandRunId} failed: ${message}`);
      await this.finishBrand(executionId, brandRunId, AutoOpenStatus.failed, { errorMessage: message });
    }
  }

  private async checkpointBrand(
    executionId: string,
    brandRunId: string,
    brandName: string,
    metrics: {
      shopsPendingVerification: number;
      shopsUnverified: number;
      shopsSkippedCrClosure: number;
      shopsProcessed: number;
      shopsOpened: number;
      shopsWouldOpen: number;
      shopsSkippedEmergency: number;
      shopsFailed: number;
      shopErrors: ShopError[];
    },
    results: Prisma.AutoOpenShopResultCreateManyInput[],
  ) {
    await this.prisma.$transaction([
      this.prisma.autoOpenShopResult.createMany({ data: results }),
      this.prisma.autoOpenBrandExecution.update({
        where: { id: brandRunId },
        data: { ...metrics, shopErrors: metrics.shopErrors as unknown as Prisma.InputJsonValue },
      }),
      this.prisma.autoOpenExecution.updateMany({
        where: { id: executionId, status: AutoOpenStatus.running },
        data: { currentBrand: brandName, heartbeatAt: new Date() },
      }),
    ]);
  }

  private async finishBrand(
    executionId: string,
    brandRunId: string,
    status: AutoOpenStatus,
    data: Partial<{
      shopsPendingVerification: number;
      shopsUnverified: number;
      shopsSkippedCrClosure: number;
      totalShops: number;
      shopsProcessed: number;
      shopsOpened: number;
      shopsWouldOpen: number;
      shopsSkippedEmergency: number;
      shopsFailed: number;
      errorMessage: string | null;
      shopErrors: ShopError[];
    }>,
  ) {
    await this.prisma.autoOpenBrandExecution.update({
      where: { id: brandRunId },
      data: {
        ...data,
        shopErrors: undefined,
        status,
        finishedAt: new Date(),
        ...(data.shopErrors ? { shopErrors: data.shopErrors as unknown as Prisma.InputJsonValue } : {}),
      },
    });
    await this.reconcileExecution(executionId);
  }

  private assertRemoteWriteGates(dryRun: boolean, executionWritesEnabled: boolean) {
    const serverWritesEnabled = this.config.get<string>('AUTO_OPEN_REMOTE_WRITE_ENABLED')?.trim().toLowerCase() === 'true';
    if (!dryRun && (!executionWritesEnabled || !serverWritesEnabled)) {
      throw new Error('Live Auto Open was stopped because remote writes are disabled on this server');
    }
  }
}
