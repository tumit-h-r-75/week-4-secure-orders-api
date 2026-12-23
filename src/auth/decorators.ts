import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { AuthedRequest, AuthUser } from './auth-user.js';
import type { Permission } from './permissions.js';

export const IS_PUBLIC = 'isPublic';

/** Every route needs a valid access token unless it is marked @Public(). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const REQUIRED_PERMISSIONS = 'requiredPermissions';

/** @RequirePermissions('products:write'): checked by PermissionsGuard, 403 if missing. */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** The logged-in user from the access token: @CurrentUser() user: AuthUser */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => {
    const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    // only reachable on a route without @Public(), so the guard already set it
    if (!user) throw new Error('CurrentUser used on a public route');
    return user;
  },
);
