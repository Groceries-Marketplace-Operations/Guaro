import { Body, Controller, DefaultValuePipe, Delete, Get, Header, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AccountRole, Country } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtUser } from '../auth/types/jwt-user.interface';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Permissions } from '../access-control/permissions.decorator';
import { ApplicationsService } from './applications.service';
import { CreateApplicationDto } from './dto/create-application.dto';
import { UpdateApplicationDto } from './dto/update-application.dto';
import { UpdateOrderWebhookSettingsDto } from './dto/update-order-webhook-settings.dto';
import { UpdateOrderWebhookFinanceDto } from './dto/update-order-webhook-finance.dto';
import { UpdateOrderWebhookForwardingDto } from './dto/update-order-webhook-forwarding.dto';

@Controller('applications')
@Permissions('applications.manage')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ApplicationsController {
  constructor(private applicationsService: ApplicationsService) {}

  @Get()
  @Roles(AccountRole.bpo, AccountRole.admin, AccountRole.super_admin)
  findAll(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('q') q?: string,
    @Query('country') country?: Country,
  ) {
    return this.applicationsService.findAll({ page, limit, q, country });
  }

  @Get(':id')
  @Roles(AccountRole.bpo, AccountRole.admin, AccountRole.super_admin)
  findOne(@Param('id') id: string) {
    return this.applicationsService.findOne(id);
  }

  @Post()
  @Permissions('applications.create')
  @Roles(AccountRole.bpo, AccountRole.admin, AccountRole.super_admin)
  create(@CurrentUser() u: JwtUser, @Body() dto: CreateApplicationDto) {
    return this.applicationsService.create(dto, u.id);
  }

  @Get(':id/order-webhook')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  getOrderWebhook(@Param('id') id: string) {
    return this.applicationsService.getOrderWebhook(id);
  }

  @Post(':id/order-webhook')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  createOrderWebhook(@Param('id') id: string) {
    return this.applicationsService.createOrderWebhook(id);
  }

  @Post(':id/order-webhook/rotate')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  rotateOrderWebhook(@Param('id') id: string) {
    return this.applicationsService.rotateOrderWebhook(id);
  }

  @Delete(':id/order-webhook')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  disableOrderWebhook(@Param('id') id: string) {
    return this.applicationsService.disableOrderWebhook(id);
  }

  @Patch(':id/order-webhook')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  updateOrderWebhookSettings(
    @Param('id') id: string,
    @Body() dto: UpdateOrderWebhookSettingsDto,
  ) {
    return this.applicationsService.updateOrderWebhookSettings(id, dto);
  }
  @Patch(':id/order-webhook/finance')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  updateOrderWebhookFinance(
    @Param('id') id: string,
    @Body() dto: UpdateOrderWebhookFinanceDto,
  ) {
    return this.applicationsService.updateOrderWebhookFinance(id, dto);
  }

  @Patch(':id/order-webhook/forwarding')
  @Header('Cache-Control', 'no-store')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  updateOrderWebhookForwarding(
    @Param('id') id: string,
    @Body() dto: UpdateOrderWebhookForwardingDto,
  ) {
    return this.applicationsService.updateOrderWebhookForwarding(id, dto);
  }

  @Patch(':id')
  @Permissions('applications.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  update(@Param('id') id: string, @Body() dto: UpdateApplicationDto) {
    return this.applicationsService.update(id, dto);
  }

  @Delete(':id')
  @Permissions('applications.delete')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  remove(@Param('id') id: string) {
    return this.applicationsService.remove(id);
  }
}
