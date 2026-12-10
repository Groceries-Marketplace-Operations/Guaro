import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AccountRole } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Permissions } from '../access-control/permissions.decorator';
import { JwtUser } from '../auth/types/jwt-user.interface';
import { CreateMenuHandshakeDto } from './dto/create-menu-handshake.dto';
import { CreateMenuCopyDto } from './dto/create-menu-copy.dto';
import { MenuCopyService } from './menu-copy.service';
import { CreateMenuReuploadDto } from './dto/create-menu-reupload.dto';
import { MenuReuploadService } from './menu-reupload.service';

@Controller('integrations/menu-copy')
@Permissions('integrations.custom')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(AccountRole.admin, AccountRole.super_admin)
export class MenuCopyController {
  constructor(private readonly service: MenuCopyService, private readonly reupload: MenuReuploadService) {}

  @Post('reuploads/preview')
  previewReupload(@Body() dto: CreateMenuReuploadDto) {
    return this.reupload.preview(dto);
  }

  @Post('reuploads')
  @Permissions('integrations.custom.execute')
  createReupload(@Body() dto: CreateMenuReuploadDto, @CurrentUser() user: JwtUser) {
    return this.reupload.create(dto, user.id);
  }

  @Get('reuploads')
  listReuploads() {
    return this.reupload.list();
  }

  @Get('reuploads/:id')
  getReupload(@Param('id') id: string, @Query('page', new ParseIntPipe({ optional: true })) page?: number) {
    return this.reupload.detail(id, page);
  }

  @Post('reuploads/:id/stop')
  @Permissions('integrations.custom.execute')
  stopReupload(@Param('id') id: string) {
    return this.reupload.stop(id);
  }

  @Get('executions')
  list() {
    return this.service.list();
  }

  @Post('executions')
  @Permissions('integrations.custom.execute')
  create(@Body() dto: CreateMenuCopyDto, @CurrentUser() user: JwtUser) {
    return this.service.create(dto, user.id);
  }

  @Post('handshake')
  @Permissions('integrations.custom.execute')
  handshake(@Body() dto: CreateMenuHandshakeDto, @CurrentUser() user: JwtUser) {
    return this.service.createHandshake(dto, user.id);
  }

  @Post('executions/:id/retry')
  @Permissions('integrations.custom.execute')
  retry(@Param('id') id: string, @CurrentUser() user: JwtUser) {
    return this.service.retry(id, user.id);
  }

  @Post('executions/:id/stop')
  @Permissions('integrations.custom.execute')
  stop(@Param('id') id: string) {
    return this.service.stop(id);
  }
}
