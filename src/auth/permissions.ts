import { Role } from '../generated/prisma/client.js';
import type { AuthUser } from './auth-user.js';

/**
 * Roles are coarse (customer / admin). Code asks about permissions instead,
 * so a new role later (say SUPPORT: may read every order but not refund)
 * is one new line here, not an if-statement hunt through every service.
 */
export type Permission =
  | 'orders:create'
  | 'orders:read:own'
  | 'orders:read:any'
  | 'orders:cancel:own'
  | 'orders:update-status' // PAID, SHIPPED, cancel anybody's order
  | 'products:write'
  | 'users:read'
  | 'users:delete'
  | 'reports:read';

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [Role.CUSTOMER]: ['orders:create', 'orders:read:own', 'orders:cancel:own'],
  [Role.ADMIN]: [
    'orders:read:own',
    'orders:read:any',
    'orders:update-status',
    'products:write',
    'users:read',
    'users:delete',
    'reports:read',
  ],
};

export function can(user: AuthUser, permission: Permission): boolean {
  return ROLE_PERMISSIONS[user.role].includes(permission);
}
