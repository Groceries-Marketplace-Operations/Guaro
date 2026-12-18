import { Body, Controller, DefaultValuePipe, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AccountRole } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Permissions } from '../access-control/permissions.decorator';
import { JwtUser } from '../auth/types/jwt-user.interface';
import { CreateSftpApplicationDto } from './dto/create-sftp-application.dto';
import { UpdateSftpApplicationDto } from './dto/update-sftp-application.dto';
import { RequireWriteAccess } from '../auth/guards/write-access.guard';
import { SftpApplicationsService } from './sftp-applications.service';

@Controller('sftp-applications')
@Permissions('sftp_applications.manage')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(AccountRole.admin, AccountRole.super_admin)
export class SftpApplicationsController {
  constructor(private readonly service: SftpApplicationsService) {}

  @Get()
  list(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('q') q?: string,
    @Query('purpose') purpose?: string,
  ) {
    return this.service.list({ page, limit, q, purpose });
  }

  @Get('brand-options')
  brandOptions(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('q') q?: string,
  ) {
    return this.service.brandOptions({ page, limit, q });
  }

  @Post()
  @RequireWriteAccess('sftp_applications.update')
  create(@Body() dto: CreateSftpApplicationDto, @CurrentUser() user: JwtUser) {
    return this.service.create(dto, user.id);
  }

  @Patch(':id')
  @RequireWriteAccess('sftp_applications.update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSftpApplicationDto, @CurrentUser() user: JwtUser) {
    return this.service.update(id, dto, user.id);
  }

  @Delete(':id')
  @RequireWriteAccess('sftp_applications.update')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }

  @Post(':id/test')
  @RequireWriteAccess('sftp_applications.test')
  test(@Param('id') id: string) {
    return this.service.testConnection(id);
  }
}
