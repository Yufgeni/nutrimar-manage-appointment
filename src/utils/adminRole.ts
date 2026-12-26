import type { UserRole } from '../types';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function resolveUserRoleFromConfig(
  userEmail: string,
  configuredAdminEmail: string | null | undefined
): UserRole {
  const normalizedUser = normalizeEmail(userEmail || '');
  const normalizedAdmin = normalizeEmail(configuredAdminEmail || '');
  if (!normalizedUser || !normalizedAdmin) {
    return 'patient';
  }
  return normalizedUser === normalizedAdmin ? 'admin' : 'patient';
}
