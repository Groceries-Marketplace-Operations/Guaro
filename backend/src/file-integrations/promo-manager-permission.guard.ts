import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PermissionAccessService } from '../access-control/permission-access.service';
import { JwtUser } from '../auth/types/jwt-user.interface';

@Injectable()
export class PromoManagerPermissionGuard implements CanActivate {
  constructor(private readonly access: PermissionAccessService) {}

  canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<{ user: JwtUser }>();
    return this.access.can(user, ['integrations.promotion_api.execute']);
  }
}
