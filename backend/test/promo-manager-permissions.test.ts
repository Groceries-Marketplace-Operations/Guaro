import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { AccountRole } from '@prisma/client';
import { PermissionAccessService } from '../src/access-control/permission-access.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { PromoManagerAccessController } from '../src/file-integrations/promo-manager-access.controller';
import { PromoManagerPermissionGuard } from '../src/file-integrations/promo-manager-permission.guard';
import { PromoManagerProxyController } from '../src/file-integrations/promo-manager-proxy.controller';

for (const [controller, handler] of [
  [PromoManagerAccessController, PromoManagerAccessController.prototype.access],
  [PromoManagerProxyController, PromoManagerProxyController.prototype.proxy],
] as const) {
  test(controller.name + ' requires authentication, administrator role and permission to send promotions', async () => {
    assert.deepEqual(Reflect.getMetadata(GUARDS_METADATA, controller), [JwtAuthGuard, RolesGuard, PromoManagerPermissionGuard]);
    for (const role of [AccountRole.bpo, AccountRole.admin, AccountRole.super_admin]) {
      for (const granted of [false, true]) {
        const access = { can: async (_user: unknown, keys: string[]) => {
          assert.deepEqual(keys, ['integrations.promotion_api.execute']);
          return role === AccountRole.super_admin || granted;
        } } as PermissionAccessService;
        const context = {
          getClass: () => controller,
          getHandler: () => handler,
          switchToHttp: () => ({ getRequest: () => ({ user: { roles: [role] } }) }),
        } as unknown as ExecutionContext;
        const allowed = await new RolesGuard(new Reflector(), access).canActivate(context)
          && await new PromoManagerPermissionGuard(access).canActivate(context);
        assert.equal(allowed, role === AccountRole.super_admin || (role === AccountRole.admin && granted));
      }
    }
  });
}
