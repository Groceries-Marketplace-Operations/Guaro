import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { CatalogModule } from '../catalog/catalog.module';
import { BrandStoreFetchController, BrandStoreFetchProcessor, BRAND_STORE_FETCH } from './brand-store-fetch';
import { BrandsController } from './brands.controller';
import { BrandsService } from './brands.service';

@Module({
  imports: [CatalogModule, BullModule.registerQueue({ name: BRAND_STORE_FETCH })],
  controllers: [BrandsController, BrandStoreFetchController],
  providers: [BrandsService, BrandStoreFetchProcessor],
})
export class BrandsModule {}
