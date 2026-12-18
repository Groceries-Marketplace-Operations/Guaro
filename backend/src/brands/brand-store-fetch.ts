import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  Body, ConflictException, Controller, DefaultValuePipe, ForbiddenException, Get, NotFoundException,
  Param, ParseIntPipe, ParseUUIDPipe, Post, Query, UseGuards,
} from '@nestjs/common';
import { AccountRole } from '@prisma/client';
import { BrandsService } from './brands.service';
import { Job, Queue } from 'bullmq';
import { IsUUID } from 'class-validator';
import { PermissionAccessService } from '../access-control/permission-access.service';
import { Permissions } from '../access-control/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtUser } from '../auth/types/jwt-user.interface';
import { CatalogSyncService } from '../catalog/catalog-sync.service';
import { PrismaService } from '../prisma/prisma.service';

export const BRAND_STORE_FETCH = 'brand-store-fetch';
class FetchRequest {
  @IsUUID() applicationId: string;
}
interface FetchInput { brandId: string; applicationId: string; requestedById: string }
type FetchResult = Awaited<ReturnType<CatalogSyncService['fetchLinkedBrandStores']>>;
type FetchJob = Job<FetchInput, FetchResult>;

@Processor(BRAND_STORE_FETCH, { concurrency: 2 })
export class BrandStoreFetchProcessor extends WorkerHost {
  constructor(private readonly catalog: CatalogSyncService) { super(); }

  async process(job: FetchJob) {
    const { brandId, applicationId } = job.data;
    try {
      return await this.catalog.fetchLinkedBrandStores(brandId, applicationId);
    } catch {
      // Third-party responses can contain credentials. Do not persist them in Redis.
      throw new Error('No se pudo completar la consulta de tiendas. Revisa el vínculo de la aplicación e inténtalo de nuevo.');
    }
  }
}

@Controller('brands')
@Permissions('brands.update')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BrandStoreFetchController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionAccessService,
    private readonly brands: BrandsService,
    @InjectQueue(BRAND_STORE_FETCH) private readonly queue: Queue<FetchInput, FetchResult>,
  ) {}

  private async editableBrand(brandId: string, user: JwtUser) {
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
      select: { id: true, ownerId: true, country: true, applicationId: true,
        application: { select: { country: true, deletedAt: true } } },
    });
    if (!brand) throw new NotFoundException('Marca no encontrada.');
    if (user.roles.includes(AccountRole.bpo) && !user.roles.includes(AccountRole.admin)
        && !user.roles.includes(AccountRole.super_admin) && brand.ownerId !== user.id) {
      throw new ForbiddenException('Solo puedes modificar las marcas que tienes asignadas.');
    }
    return brand;
  }

  @Get(':id/application-options')
  async options(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtUser,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('q') search?: string) {
    const brand = await this.editableBrand(id, user);
    return this.brands.applicationOptions(brand.country, page, limit, search);
  }

  private async validateLink(id: string, applicationId: string, user: JwtUser) {
    if (!await this.permissions.can(user, ['integrations.auto_stores_fetch.execute'])) {
      throw new ForbiddenException('Se requiere el permiso de ejecutar Stores Fetch.');
    }
    const brand = await this.editableBrand(id, user);
    if (!brand.application || brand.application.deletedAt || brand.application.country !== brand.country
        || brand.applicationId !== applicationId) {
      throw new ConflictException('La aplicación vinculada cambió. Actualiza la marca antes de traer sus tiendas.');
    }
    return `brand-${brand.id}-app-${brand.applicationId}`;
  }

  private async view(job: FetchJob | undefined, applicationId: string) {
    if (!job) return { status: 'idle', applicationId };
    const state = await job.getState();
    const updatedAt = new Date(job.finishedOn ?? job.processedOn ?? job.timestamp).toISOString();
    // getState() reads Redis again. A worker may have finished after getJob()
    // loaded the snapshot, so keep polling until its counts are available.
    if (state === 'completed' && job.returnvalue == null) return { status: 'running', applicationId, updatedAt };
    if (state === 'completed') return { status: 'completed', applicationId, updatedAt, result: job.returnvalue };
    if (state === 'failed') return { status: 'failed', applicationId, updatedAt, error: 'No se pudieron consultar las tiendas. Puedes volver a intentarlo.' };
    return { status: state === 'active' ? 'running' : state === 'unknown' ? 'idle' : 'queued', applicationId, updatedAt };
  }

  @Get(':id/fetch-stores')
  async status(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtUser,
    @Query('applicationId', ParseUUIDPipe) applicationId: string) {
    const jobId = await this.validateLink(id, applicationId, user);
    return this.view(await this.queue.getJob(jobId), applicationId);
  }

  @Post(':id/fetch-stores')
  async start(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtUser, @Body() body: FetchRequest) {
    const applicationId = body.applicationId;
    const jobId = await this.validateLink(id, applicationId, user);
    const previous = await this.queue.getJob(jobId);
    if (previous) {
      const state = await previous.getState();
      if (state !== 'completed' && state !== 'failed') return this.view(previous, applicationId);
      await previous.remove();
    }
    await this.queue.add('fetch-stores', { brandId: id, applicationId, requestedById: user.id }, {
      jobId, attempts: 1, removeOnComplete: { age: 86400, count: 2000 }, removeOnFail: { age: 86400, count: 2000 },
    });
    return this.view(await this.queue.getJob(jobId), applicationId);
  }
}
