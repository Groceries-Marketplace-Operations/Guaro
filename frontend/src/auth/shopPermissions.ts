import type { Account } from '../types';
import { hasPermission } from './permissions';

export function canWriteShops(account: Account | null): boolean {
  if (!account || !hasPermission(account, 'brands.view')) return false;
  const admin = account.roles.includes('admin') || account.roles.includes('super_admin');
  if (admin) return hasPermission(account, 'brands.update');
  return account.roles.includes('bpo')
    && (hasPermission(account, 'brands.update') || hasPermission(account, 'brands.create'));
}
