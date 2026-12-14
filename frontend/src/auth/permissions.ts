import type { Account } from '../types';

export const sftpProcessingReadPermissions = ['integrations.sftp_processing', 'integrations.sftp_filters'];
export const sftpProcessingConfigurePermissions = sftpProcessingReadPermissions.map(key => `${key}.configure`);
export const sftpProcessingExecutePermissions = sftpProcessingReadPermissions.map(key => `${key}.execute`);

export function hasPermission(account: Account | null, permission: string) {
  return Boolean(account?.roles.includes('super_admin') || account?.permissions?.includes(permission));
}

export function hasAnyPermission(account: Account | null, permissions: readonly string[]) {
  return permissions.some(permission => hasPermission(account, permission));
}
