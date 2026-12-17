import { AccountRole } from '@prisma/client';
import type { JwtUser } from '../auth/types/jwt-user.interface';

// Task access is checked before catalog queries and again on preview and confirmation.
// As with the classic tasks, the brand's OP need not be the uploader.
export const hoursBrandScope = {
  deletedAt: null,
  application: { is: { deletedAt: null } },
};

// Private example snapshots retain their separate download restrictions.
export function hoursExampleBrandScope(user: JwtUser) {
  const admin = user.roles.some(r => r === AccountRole.admin || r === AccountRole.super_admin);
  return {
    deletedAt: null,
    ...(!admin && { ownerId: user.id }),
  };
}
