import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { AccessTokenPayload, AuthedRequest } from './auth-user.js';
import { IS_PUBLIC } from './decorators.js';

/**
 * Global guard: reads "Authorization: Bearer <token>", checks the signature
 * and expiry, and sets req.user. No database call, the token is enough.
 * The price: a token keeps working until it expires (max 15 min) even after
 * logout, which is why it is short and the refresh token is kept on the server.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Missing access token');
    }

    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        algorithms: ['HS256'], // never let the token pick its own algorithm
      });
      req.user = { id: Number(payload.sub), role: payload.role };
      return true;
    } catch (err) {
      const expired = err instanceof Error && err.name === 'TokenExpiredError';
      throw new UnauthorizedException(
        expired ? 'Access token expired' : 'Invalid access token',
      );
    }
  }
}
