import {
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { env } from '../config/env.js';
import type { UserResponseDto } from '../users/dto/user-response.dto.js';
import { UsersService } from '../users/users.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { hashPassword, verifyPassword } from './password.js';

@Injectable()
export class AuthService {
  constructor(private readonly users: UsersService) {}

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

  /** Same 401 for "no such email" and "wrong password". */
  async validate(dto: LoginDto): Promise<UserResponseDto> {
    const user = await this.users.findForLogin(dto.email);
    const ok = await verifyPassword(dto.password, user?.passwordHash);
    if (!user || !ok)
      throw new UnauthorizedException('Wrong email or password');
    const { passwordHash: _, ...safe } = user;
    return safe;
  }
}
