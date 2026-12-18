import { applyDecorators, CanActivate, ExecutionContext, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccountRole } from '@prisma/client';
import { PermissionAccessService } from '../../access-control/permission-access.service';
import type { PermissionKey } from '../../access-control/permission-catalog';
import { ROLES_KEY } from '../decorators/roles.decorator';
import type { JwtUser } from '../types/jwt-user.interface';

const WRITE_ACCESS = Symbol('write-access');
interface WriteAccess { permission: PermissionKey; bpoAlternative?: PermissionKey }

// RolesGuard checks the controller's read permission. For these mutations the
// role restriction and the write grant must both hold in addition to read access.
@Injectable()
export class WriteAccessGuard implements CanActivate {
  constructor(private reflector: Reflector, private access: PermissionAccessService) {}

  async canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<{ user?: JwtUser }>();
    const roles = this.reflector.getAllAndOverride<AccountRole[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    const policy = this.reflector.get<WriteAccess>(WRITE_ACCESS, context.getHandler());
    if (!policy || !user || !roles?.some(role => user.roles.includes(role))) return false;
    const permissions = [policy.permission];
    if (policy.bpoAlternative && user.roles.includes(AccountRole.bpo) && !user.roles.includes(AccountRole.admin)) {
      permissions.push(policy.bpoAlternative);
    }
    return this.access.can(user, permissions);
  }
}

export function RequireWriteAccess(permission: PermissionKey, bpoAlternative?: PermissionKey) {
  return applyDecorators(SetMetadata(WRITE_ACCESS, { permission, bpoAlternative }), UseGuards(WriteAccessGuard));
}
