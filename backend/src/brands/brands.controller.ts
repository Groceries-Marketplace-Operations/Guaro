import { Body, Controller, DefaultValuePipe, Delete, Get, Param, ParseBoolPipe, ParseEnumPipe, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AccountRole, AssignmentMode, Country, KaType, MenuIntegration, PaymentMode, PickingMode } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtUser } from '../auth/types/jwt-user.interface';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Permissions } from '../access-control/permissions.decorator';
import { BrandsService } from './brands.service';
import { AddRuleCandidateDto } from './dto/add-rule-candidate.dto';
import { CreateBrandDto } from './dto/create-brand.dto';
import { UpdateBrandDto } from './dto/update-brand.dto';

@Controller('brands')
@Permissions('brands.view')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BrandsController {
  constructor(private brandsService: BrandsService) {}

  // ── BrandAssignmentRules (rutas fijas ANTES de :id) ──────────────────────

  @Get('assignment-rules')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  findAllRules() {
    return this.brandsService.findAllRules();
  }

  @Patch('assignment-rules/:ruleId')
  @Permissions('brands.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  updateRule(@Param('ruleId') ruleId: string, @Body('modo') modo: AssignmentMode) {
    return this.brandsService.updateRule(ruleId, modo);
  }

  @Post('assignment-rules/:ruleId/candidates')
  @Permissions('brands.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  addRuleCandidate(@Param('ruleId') ruleId: string, @Body() dto: AddRuleCandidateDto) {
    return this.brandsService.addRuleCandidate(ruleId, dto);
  }

  @Delete('assignment-rules/:ruleId/candidates/:accountId')
  @Permissions('brands.update')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  removeRuleCandidate(@Param('ruleId') ruleId: string, @Param('accountId') accountId: string) {
    return this.brandsService.removeRuleCandidate(ruleId, accountId);
  }

  // ── Brands ────────────────────────────────────────────────────────────────

  @Get()
  @Roles(AccountRole.user, AccountRole.bpo, AccountRole.admin, AccountRole.super_admin, AccountRole.director)
  findAll(
    @CurrentUser() u: JwtUser,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
    @Query('q') q?: string,
    @Query('country') country?: Country,
    @Query('kaType') kaType?: KaType,
    @Query('menuIntegration') menuIntegration?: MenuIntegration,
    @Query('pickingMode') pickingMode?: PickingMode,
    @Query('paymentMode') paymentMode?: PaymentMode,
    @Query('myBrands', new DefaultValuePipe(false), ParseBoolPipe) myBrands?: boolean,
    @Query('application') application?: 'missing' | 'linked',
  ) {
    return this.brandsService.findAll(u.roles, u.id, { page, limit, q, country, kaType, menuIntegration, pickingMode, paymentMode, myBrands, application });
  }

  @Get('application-options')
  @Permissions('brands.create')
  createOptions(
    @Query('country', new ParseEnumPipe(Country)) country: Country,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('q') q?: string,
  ) {
    return this.brandsService.applicationOptions(country, page, limit, q);
  }

  @Get(':id')
  @Roles(AccountRole.user, AccountRole.bpo, AccountRole.admin, AccountRole.super_admin, AccountRole.director)
  findOne(@Param('id') id: string) {
    return this.brandsService.findOne(id);
  }

  @Post()
  @Permissions('brands.create')
  @Roles(AccountRole.bpo, AccountRole.admin, AccountRole.super_admin)
  create(@CurrentUser() u: JwtUser, @Body() dto: CreateBrandDto) {
    return this.brandsService.create(dto, u.id);
  }

  @Patch(':id')
  @Permissions('brands.update')
  @Roles(AccountRole.bpo, AccountRole.admin, AccountRole.super_admin)
  update(@Param('id') id: string, @CurrentUser() u: JwtUser, @Body() dto: UpdateBrandDto) {
    return this.brandsService.update(id, dto, u.id, u.roles);
  }

  @Delete(':id')
  @Permissions('brands.delete')
  @Roles(AccountRole.admin, AccountRole.super_admin)
  remove(@Param('id') id: string) {
    return this.brandsService.remove(id);
  }
}
