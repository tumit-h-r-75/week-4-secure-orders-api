import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from './auth-user.js';
import { REQUIRED_PERMISSIONS } from './decorators.js';
import { can, type Permission } from './permissions.js';

/**
 * Runs after JwtAuthGuard. Routes with @RequirePermissions(...) need the
 * user's role to have all of them, otherwise 403: we know who you are (so
 * not 401), you just aren't allowed.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(
      REQUIRED_PERMISSIONS,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (!required?.length) return true;

    const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user) return false; // public route with a permission makes no sense
    const missing = required.filter((p) => !can(user, p));
    if (missing.length) {
      throw new ForbiddenException(`Missing permission: ${missing.join(', ')}`);
    }
    return true;
  }
}
