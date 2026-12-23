import { Role } from '../generated/prisma/client.js';
import { can } from './permissions.js';

const customer = { id: 1, role: Role.CUSTOMER };
const admin = { id: 2, role: Role.ADMIN };

describe('permissions', () => {
  it('customers can order, read and cancel their own orders only', () => {
    expect(can(customer, 'orders:create')).toBe(true);
    expect(can(customer, 'orders:read:own')).toBe(true);
    expect(can(customer, 'orders:cancel:own')).toBe(true);
    expect(can(customer, 'orders:read:any')).toBe(false);
    expect(can(customer, 'orders:update-status')).toBe(false);
    expect(can(customer, 'products:write')).toBe(false);
  });

  it('admins run the shop but do not place orders', () => {
    expect(can(admin, 'orders:read:any')).toBe(true);
    expect(can(admin, 'orders:update-status')).toBe(true);
    expect(can(admin, 'reports:read')).toBe(true);
    expect(can(admin, 'orders:create')).toBe(false);
  });
});
