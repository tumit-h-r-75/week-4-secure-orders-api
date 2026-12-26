import {
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { env } from '../config/env.js';
import type { UserResponseDto } from '../users/dto/user-response.dto.js';
import { UsersService } from '../users/users.service.js';
import type { AccessTokenPayload } from './auth-user.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { TokenResponseDto } from './dto/token-response.dto.js';
import { hashPassword, verifyPassword } from './password.js';
import { RefreshTokensService } from './refresh-tokens.service.js';

export interface LoginResult {
  body: TokenResponseDto;
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly refreshTokens: RefreshTokensService,
  ) {}

  async register(dto: RegisterDto): Promise<UserResponseDto> {
    // @Length counts characters, bcrypt counts bytes ("পাসওয়ার্ড" is 3 bytes a letter)
    if (Buffer.byteLength(dto.password) > 72) {
      throw new UnprocessableEntityException({
        message: 'Validation failed',
        details: [
          { field: 'password', errors: ['password is longer than 72 bytes'] },
        ],
      });
    }
    const passwordHash = await hashPassword(dto.password, env().BCRYPT_ROUNDS);
    // role is not taken from the body: everyone who signs up is a CUSTOMER
    return this.users.create(
      { email: dto.email.toLowerCase(), name: dto.name },
      passwordHash,
    );
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const user = await this.validate(dto);
    const refresh = await this.refreshTokens.issue(user.id);
    return this.result(user, refresh.token, refresh.expiresAt);
  }

  async refresh(token: string | undefined): Promise<LoginResult> {
    const next = await this.refreshTokens.rotate(token);
    // role is read again from the database, so a role change shows up on
    // the next refresh instead of living on in old tokens
    const user = await this.users.findActive(next.userId);
    if (!user) {
      await this.refreshTokens.revoke(next.token);
      throw new UnauthorizedException('User no longer exists');
    }
    return this.result(user, next.token, next.expiresAt);
  }

  logout(token: string | undefined) {
    return this.refreshTokens.revoke(token);
  }

  /** Same 401 for "no such email" and "wrong password". */
  private async validate(dto: LoginDto): Promise<UserResponseDto> {
    const user = await this.users.findForLogin(dto.email);
    const ok = await verifyPassword(
      dto.password,
      user?.passwordHash,
      env().BCRYPT_ROUNDS,
    );
    if (!user || !ok)
      throw new UnauthorizedException('Wrong email or password');
    const { passwordHash: _, ...safe } = user;
    return safe;
  }

  private async result(
    user: UserResponseDto,
    refreshToken: string,
    refreshExpiresAt: Date,
  ): Promise<LoginResult> {
    const payload: AccessTokenPayload = {
      sub: String(user.id),
      role: user.role,
    };
    const expiresIn = env().JWT_ACCESS_TTL_SECONDS;
    const accessToken = await this.jwt.signAsync(payload, { expiresIn });
    return {
      body: { accessToken, tokenType: 'Bearer', expiresIn, user },
      refreshToken,
      refreshExpiresAt,
    };
  }
}
