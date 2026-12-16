import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { BrandMenuController } from './brand-menu.controller';
import { CatalogSyncService } from './catalog-sync.service';
import { BrandMenuCategoryService } from './brand-menu-category.service';
import { CatalogHealthController } from './health/catalog-health.controller';
import { CatalogHealthService } from './health/catalog-health.service';

@Module({
  imports: [PrismaModule, ConfigModule],
  controllers: [BrandMenuController, CatalogHealthController],
  providers: [CatalogSyncService, BrandMenuCategoryService, CatalogHealthService],
  exports: [CatalogSyncService, BrandMenuCategoryService],
})
export class CatalogModule {}
