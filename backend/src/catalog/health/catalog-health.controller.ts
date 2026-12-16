import { Body, Controller, Delete, Get, Header, HttpCode, Post, Put, Res, UseGuards } from '@nestjs/common';
import { AccountRole } from '@prisma/client';
import type { Response } from 'express';
import { Permissions } from '../../access-control/permissions.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { JwtUser } from '../../auth/types/jwt-user.interface';
import { AuditCatalogDto, CatalogLocationsDto, SetLiteLlmKeyDto } from './catalog-health.dto';
import { CatalogHealthService } from './catalog-health.service';

@Controller('catalog-health')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(AccountRole.super_admin)
export class CatalogHealthController {
  constructor(private readonly service: CatalogHealthService) {}

  @Get('settings')
  @Header('Cache-Control', 'no-store')
  async settings(@CurrentUser() user: JwtUser) {
    await this.service.requireSuperAdmin(user.id);
    return this.service.settings();
  }

  @Put('settings')
  async save(@CurrentUser() user: JwtUser, @Body() dto: SetLiteLlmKeyDto) {
    await this.service.requireSuperAdmin(user.id);
    return this.service.save(dto.apiKey, user.id);
  }

  @Delete('settings')
  async remove(@CurrentUser() user: JwtUser) {
    await this.service.requireSuperAdmin(user.id);
    return this.service.remove();
  }

  @Post('settings/test')
  @HttpCode(200)
  async test(@CurrentUser() user: JwtUser) {
    await this.service.requireSuperAdmin(user.id);
    return this.service.test();
  }

  @Post('local-templates')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Permissions('brands.view')
  templates(@Body() dto: CatalogLocationsDto) {
    return this.service.localTemplates(dto.locations);
  }

  // Auditors can use the model without reading any shared credentials.
  @Get('status')
  @Permissions('brands.view')
  @Header('Cache-Control', 'no-store')
  status() {
    return this.service.status();
  }

  @Post('audit')
  @HttpCode(200)
  @Permissions('brands.view')
  async audit(@Body() batch: AuditCatalogDto, @Res({ passthrough: true }) response: Response) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    response.once('close', cancel);
    try { return await this.service.audit(batch, controller.signal); }
    finally { response.off('close', cancel); }
  }
}
