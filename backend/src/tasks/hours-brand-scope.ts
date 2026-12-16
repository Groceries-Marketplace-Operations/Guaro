import { AccountRole } from '@prisma/client';
import type { JwtUser } from '../auth/types/jwt-user.interface';

// Use the same visibility for template generation, examples and import.
export function hoursBrandScope(user: JwtUser, requireIntegration = true) {
  const admin = user.roles.some(r => r === AccountRole.admin || r === AccountRole.super_admin);
  return {
    deletedAt: null,
    ...(!admin && { ownerId: user.id }),
    ...(requireIntegration && { application: { is: { deletedAt: null } } }),
  };
}
