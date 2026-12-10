import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { CreateMenuReuploadDto } from './dto/create-menu-reupload.dto';

@Injectable()
export class MenuReuploadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectQueue('menu-reupload') private readonly queue: Queue,
  ) {}

  private async resolve(dto: CreateMenuReuploadDto) {
    const [brand, application] = await Promise.all([
      this.prisma.brand.findFirst({
        where: { id: dto.brandId, deletedAt: null },
        select: {
          id: true, brandName: true, country: true, applicationId: true,
          shops: { where: { deletedAt: null }, select: { shopId: true, appShopId: true, name: true } },
        },
      }),
      this.prisma.application.findFirst({
        where: { id: dto.applicationId, deletedAt: null },
        select: { id: true, appName: true, appId: true, country: true },
      }),
    ]);
    if (!brand) throw new BadRequestException('La marca no existe');
    if (!application) throw new BadRequestException('La aplicación no existe');
    if (brand.country !== application.country) throw new BadRequestException('La aplicación debe corresponder al país de la marca');

    const localById = new Map(brand.shops.map(shop => [shop.shopId, shop]));
    const requested = dto.mode === 'all_brand' ? [...localById.keys()] : [...new Set(dto.shopIds ?? [])];
    if (!requested.length) throw new BadRequestException('No hay tiendas para el alcance seleccionado');
    if (requested.length > 5000) throw new BadRequestException('El máximo por lote es 5,000 tiendas');
    const unknown = requested.filter(id => !localById.has(id));
    if (unknown.length) throw new BadRequestException(`Los siguientes shop_id no pertenecen a la marca: ${unknown.slice(0, 12).join(', ')}`);

    const inventory = await this.prisma.applicationShopInventory.findUnique({
      where: { applicationId: application.id },
      select: { shops: { where: { shopId: { in: requested } }, select: { shopId: true, appShopId: true } } },
    });
    const inventoryById = new Map(inventory?.shops.map(shop => [shop.shopId, shop.appShopId]) ?? []);
    const mapped = requested.map(shopId => ({
      shopId,
      name: localById.get(shopId)?.name ?? '',
      appShopId: inventoryById.get(shopId) ?? (brand.applicationId === application.id ? localById.get(shopId)?.appShopId : undefined),
    }));
    const missing = mapped.filter(shop => !shop.appShopId);
    return { brand, application, mapped, missing };
  }

  async preview(dto: CreateMenuReuploadDto) {
    const { brand, application, mapped, missing } = await this.resolve(dto);
    return {
      brand: { id: brand.id, name: brand.brandName },
      application,
      mode: dto.mode,
      totalShops: mapped.length,
      mappedShops: mapped.length - missing.length,
      unmappedShops: missing.length,
      unmappedSample: missing.slice(0, 15).map(shop => shop.shopId),
      remoteWriteEnabled: this.config.get<string>('FILE_INTEGRATIONS_REMOTE_WRITE_ENABLED') === 'true',
    };
  }

  async create(dto: CreateMenuReuploadDto, accountId: string) {
    const { brand, application, mapped, missing } = await this.resolve(dto);
    if (missing.length) {
      throw new BadRequestException(`${missing.length} tienda(s) no tienen app_shop_id en el inventario de la aplicación elegida: ${missing.slice(0, 12).map(shop => shop.shopId).join(', ')}`);
    }
    if (this.config.get<string>('FILE_INTEGRATIONS_REMOTE_WRITE_ENABLED') !== 'true') {
      throw new ServiceUnavailableException('Las subidas remotas están desactivadas en este ambiente local. La vista previa está disponible.');
    }
    const active = await this.prisma.menuReuploadBatch.findMany({
      where: { applicationId: application.id, status: { in: ['pending', 'running'] } },
      select: { id: true, shops: { where: { shopId: { in: mapped.map(shop => shop.shopId) } }, select: { shopId: true } } },
    });
    const overlapping = active.flatMap(batch => batch.shops.map(shop => shop.shopId));
    if (overlapping.length) throw new BadRequestException(`Ya existe una recarga activa para: ${overlapping.slice(0, 12).join(', ')}`);
    const batch = await this.prisma.menuReuploadBatch.create({
      data: {
        brandId: brand.id, applicationId: application.id, mode: dto.mode,
        totalShops: mapped.length, createdById: accountId,
        shops: { create: mapped.map(shop => ({ shopId: shop.shopId, appShopId: shop.appShopId! })) },
      },
      select: { id: true, totalShops: true, status: true },
    });
    try {
      await this.queue.add('reupload-menu-batch', { batchId: batch.id }, {
        jobId: batch.id, attempts: 1, removeOnComplete: 50, removeOnFail: 50,
      });
    } catch (error) {
      await this.prisma.menuReuploadBatch.update({ where: { id: batch.id }, data: {
        status: 'failed', phase: 'failed', errorMessage: (error as Error).message, finishedAt: new Date(),
      } });
      throw error;
    }
    return batch;
  }

  async list() {
    return this.prisma.menuReuploadBatch.findMany({
      orderBy: { createdAt: 'desc' }, take: 50,
      include: {
        brand: { select: { brandName: true } },
        application: { select: { appName: true, appId: true } },
      },
    });
  }

  async detail(id: string, page = 1) {
    const batch = await this.prisma.menuReuploadBatch.findUnique({ where: { id } });
    if (!batch) throw new NotFoundException('Lote no encontrado');
    const safePage = Number.isInteger(page) ? Math.min(Math.max(page, 1), 100000) : 1;
    const shops = await this.prisma.menuReuploadShop.findMany({
      where: { batchId: id }, orderBy: { shopId: 'asc' }, skip: (safePage - 1) * 100, take: 100,
    });
    return { ...batch, shops, page: safePage, pageSize: 100 };
  }

  async stop(id: string) {
    const result = await this.prisma.menuReuploadBatch.updateMany({
      where: { id, status: { in: ['pending', 'running'] } },
      data: { cancelRequested: true, status: 'cancelled', phase: 'cancelled', finishedAt: new Date() },
    });
    if (!result.count) throw new BadRequestException('Este lote no está activo');
    await this.prisma.menuReuploadShop.updateMany({
      where: { batchId: id, status: { in: ['pending', 'downloading'] } },
      data: { status: 'cancelled', finishedAt: new Date() },
    });
    return { stopped: true, note: 'Las tareas ya enviadas a DiDi no se pueden cancelar' };
  }
}
