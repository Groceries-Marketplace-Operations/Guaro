import { Processor, WorkerHost, InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue } from 'bullmq';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { decrypt } from '../common/crypto.util';
import { downloadMenu } from '../integrations/auto-turn-off-api.util';
import { PrismaService } from '../prisma/prisma.service';
import { catalogMutationResourceKey, OperationalLeaseService, OperationalLeaseUnavailableError } from '../prisma/operational-lease.service';
import { getAuthToken, parseJsonKeepingIds } from '../queue/handlers/didi-food.util';
import { GroceryBatchSubmissionRejectedError, checkGroceryUploadTaskOnce, submitGroceryBatch } from './grocery-menu-upload.util';
import { prepareMenuReupload } from './menu-reupload-payload.util';

class ReuploadCancelledError extends Error {}

@Injectable()
@Processor('menu-reupload', { concurrency: 1 })
export class MenuReuploadProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(MenuReuploadProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly leases: OperationalLeaseService,
    @InjectQueue('menu-reupload') private readonly queue: Queue,
  ) { super(); }

  async onModuleInit() {
    if (this.config.get<string>('FILE_INTEGRATIONS_REMOTE_WRITE_ENABLED') !== 'true') return;
    const active = await this.prisma.menuReuploadBatch.findMany({
      where: { status: { in: ['pending', 'running'] }, cancelRequested: false }, select: { id: true },
    });
    for (const batch of active) {
      const existing = await this.queue.getJob(batch.id);
      const state = existing ? await existing.getState() : 'unknown';
      if (['waiting', 'active', 'delayed'].includes(state)) continue;
      await this.queue.add('resume-menu-reupload', { batchId: batch.id }, {
        jobId: `${batch.id}-resume-${Date.now()}`, attempts: 1, removeOnComplete: 50, removeOnFail: 50,
      });
    }
  }

  async process(job: Job<{ batchId: string }>) {
    const batchId = job.data.batchId;
    if (this.config.get<string>('FILE_INTEGRATIONS_REMOTE_WRITE_ENABLED') !== 'true') return;
    const batch = await this.prisma.menuReuploadBatch.findUnique({ where: { id: batchId } });
    if (!batch || batch.cancelRequested || !['pending', 'running'].includes(batch.status)) return;
    try {
      await this.leases.runExclusive({
        resourceKey: `menu-reupload-batch:${batchId}`,
        ownerKind: 'menu-reupload', ownerId: batchId,
        ttlMs: 5 * 60_000, heartbeatIntervalMs: 30_000,
        wait: false, ensureActive: () => this.ensureActive(batchId),
      }, async () => this.runBatch(batchId));
    } catch (error) {
      if (error instanceof ReuploadCancelledError) return;
      if (error instanceof OperationalLeaseUnavailableError) return;
      this.logger.error(`Menu reupload ${batchId}: ${(error as Error).message}`);
      await this.prisma.menuReuploadBatch.updateMany({
        where: { id: batchId, status: { in: ['pending', 'running'] } },
        data: { status: 'failed', phase: 'failed', errorMessage: (error as Error).message, finishedAt: new Date() },
      });
    }
  }

  private async runBatch(batchId: string) {
    await this.ensureActive(batchId);
    const batch = await this.prisma.menuReuploadBatch.findUniqueOrThrow({
      where: { id: batchId }, include: { shops: { orderBy: { shopId: 'asc' } } },
    });
    const app = await this.prisma.application.findUniqueOrThrow({ where: { id: batch.applicationId } });
    let secret: string;
    try {
      secret = decrypt(app.appSecret, this.config.getOrThrow<string>('APP_SECRET_ENCRYPTION_KEY'));
    } catch {
      throw new Error('No se pudieron descifrar las credenciales de la aplicación');
    }
    await this.prisma.menuReuploadBatch.update({ where: { id: batchId }, data: {
      status: 'running', phase: batch.phase === 'checking' ? 'checking' : 'submitting',
      startedAt: batch.startedAt ?? new Date(), errorMessage: null,
    } });
    const tokenFor = (appShopId: string) => getAuthToken(app.appId, secret, appShopId);
    if (batch.phase !== 'checking') {
      let cursor = 0;
      const worker = async () => {
        while (cursor < batch.shops.length) {
          await this.ensureActive(batchId);
          const shop = batch.shops[cursor++];
          await this.submitShop(batchId, app.id, shop.id, shop.shopId, shop.appShopId, tokenFor);
        }
      };
      await Promise.all([worker(), worker()]);
      await this.ensureActive(batchId);
      await this.prisma.menuReuploadBatch.update({ where: { id: batchId }, data: { phase: 'checking' } });
    }
    // The first status query starts only after every store has been submitted or skipped.
    const submitted = await this.prisma.menuReuploadShop.findMany({
      where: { batchId, status: 'submitted', uploadTaskId: { not: null } }, orderBy: { shopId: 'asc' },
    });
    for (const shop of submitted) {
      await this.ensureActive(batchId);
      try {
        const token = await tokenFor(shop.appShopId);
        const result = await checkGroceryUploadTaskOnce(token, shop.uploadTaskId!,
          () => tokenFor(shop.appShopId), app.id);
        if (!result.terminal) continue;
        const status = result.status === 2 ? 'failed' : result.failedItems.length || result.status === 5 ? 'partial_success' : 'done';
        const issueCount = result.failedItems.length;
        await this.prisma.$transaction([
          this.prisma.menuReuploadShop.update({ where: { id: shop.id }, data: {
            status, acceptedCount: status === 'failed' ? 0 : Math.max(0, shop.itemCount - issueCount),
            issueCount, issueSamples: result.failedItems.slice(0, 20).map(item => ({ appItemId: item.appItemId, reason: item.reason })),
            errorMessage: status === 'failed' ? 'DiDi reportó fallo en la tarea de carga' : null,
            finishedAt: new Date(),
          } }),
          this.prisma.menuReuploadBatch.update({ where: { id: batchId }, data: {
            checkedShops: { increment: 1 },
            ...(status === 'done' ? { doneShops: { increment: 1 } }
              : status === 'partial_success' ? { partialShops: { increment: 1 } }
                : { failedShops: { increment: 1 } }),
          } }),
        ]);
      } catch (error) {
        await this.prisma.menuReuploadShop.update({ where: { id: shop.id }, data: {
          errorMessage: `Consulta pendiente: ${(error as Error).message}`,
        } });
      }
    }
    await this.ensureActive(batchId);
    const remaining = await this.prisma.menuReuploadShop.count({ where: { batchId, status: 'submitted' } });
    if (remaining) {
      await this.queue.add('check-menu-reupload', { batchId }, {
        jobId: `${batchId}-check-${Date.now()}`, delay: 5 * 60_000,
        attempts: 1, removeOnComplete: 50, removeOnFail: 50,
      });
      return;
    }
    const current = await this.prisma.menuReuploadBatch.findUniqueOrThrow({ where: { id: batchId } });
    const status = current.failedShops === current.totalShops ? 'failed'
      : current.failedShops || current.partialShops ? 'partial_success' : 'done';
    await this.prisma.menuReuploadBatch.update({ where: { id: batchId }, data: {
      status, phase: 'completed', finishedAt: new Date(),
    } });
  }

  private async submitShop(
    batchId: string, applicationId: string, rowId: string, shopId: string, appShopId: string,
    tokenFor: (appShopId: string) => Promise<string>,
  ) {
    let row = await this.prisma.menuReuploadShop.findUniqueOrThrow({ where: { id: rowId } });
    if (row.uploadTaskId || ['failed', 'failed_download', 'failed_preparation', 'failed_submission', 'unknown_submission', 'done', 'partial_success'].includes(row.status)) return;
    if (row.status === 'submitting') {
      await this.failShop(batchId, rowId, 'unknown_submission', 'El proceso se interrumpió durante la solicitud de carga; no se reenviará automáticamente');
      return;
    }
    let stage = 'download';
    try {
      await this.prisma.menuReuploadShop.update({ where: { id: rowId }, data: {
        status: 'downloading', startedAt: row.startedAt ?? new Date(), errorMessage: null,
      } });
      const token = await tokenFor(appShopId);
      const downloaded = await downloadMenu(token, () => this.ensureActive(batchId),
        () => tokenFor(appShopId), {
          existingTaskId: row.exportTaskId ?? undefined,
          rateLimitKey: applicationId,
          onProgress: async progress => {
            if (progress.taskId && progress.taskId !== row.exportTaskId) {
              row = await this.prisma.menuReuploadShop.update({ where: { id: rowId }, data: { exportTaskId: progress.taskId } });
            }
          },
        });
      const archive = join(process.cwd(), 'uploads', 'menu-reuploads', batchId, `${shopId}.json.gz`);
      await mkdir(join(process.cwd(), 'uploads', 'menu-reuploads', batchId), { recursive: true });
      await writeFile(archive, gzipSync(downloaded.rawJson));
      stage = 'preparation';
      const upload = prepareMenuReupload(parseJsonKeepingIds(downloaded.rawJson) as Record<string, unknown>);
      await this.prisma.menuReuploadShop.update({ where: { id: rowId }, data: {
        exportTaskId: downloaded.taskId, originalPath: archive,
        itemCount: upload.items.length, categoryCount: upload.categories.length,
      } });
      await this.leases.runExclusive({
        resourceKey: catalogMutationResourceKey(applicationId, appShopId),
        ownerKind: 'menu-reupload', ownerId: rowId,
        ttlMs: 5 * 60_000, heartbeatIntervalMs: 30_000,
        wait: true, waitTimeoutMs: 15 * 60_000,
        ensureActive: () => this.ensureActive(batchId),
      }, async lease => {
        await lease.ensureActive();
        stage = 'submission';
        await this.prisma.menuReuploadShop.update({ where: { id: rowId }, data: { status: 'submitting' } });
        const submission = await submitGroceryBatch(token, upload, 'uploadGrocery', 1);
        if (!submission.referenceId) throw new Error('DiDi no devolvió taskID de carga');
        await this.prisma.$transaction([
          this.prisma.menuReuploadShop.update({ where: { id: rowId }, data: {
            status: 'submitted', uploadTaskId: submission.referenceId, errorMessage: null,
          } }),
          this.prisma.menuReuploadBatch.update({ where: { id: batchId }, data: { submittedShops: { increment: 1 } } }),
        ]);
        this.logger.log(`Menu reupload ${batchId}: ${shopId} submitted taskID=${submission.referenceId}`);
      });
    } catch (error) {
      if (error instanceof ReuploadCancelledError) throw error;
      const status = stage === 'submission'
        ? error instanceof GroceryBatchSubmissionRejectedError ? 'failed_submission' : 'unknown_submission'
        : stage === 'preparation' ? 'failed_preparation' : 'failed_download';
      await this.failShop(batchId, rowId, status, (error as Error).message);
    }
  }

  private async failShop(batchId: string, rowId: string, status: string, message: string) {
    await this.prisma.$transaction([
      this.prisma.menuReuploadShop.update({ where: { id: rowId }, data: {
        status, errorMessage: message, finishedAt: new Date(),
      } }),
      this.prisma.menuReuploadBatch.update({ where: { id: batchId }, data: { failedShops: { increment: 1 } } }),
    ]);
    this.logger.warn(`Menu reupload ${batchId}: ${rowId} ${status}: ${message}`);
  }

  private async ensureActive(batchId: string) {
    const batch = await this.prisma.menuReuploadBatch.findUnique({
      where: { id: batchId }, select: { status: true, cancelRequested: true },
    });
    if (!batch || batch.cancelRequested || !['pending', 'running'].includes(batch.status)) {
      throw new ReuploadCancelledError('Lote cancelado');
    }
  }
}
