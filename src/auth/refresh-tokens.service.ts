import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/**
 * Refresh tokens are random strings, not JWTs. The database keeps only their
 * SHA-256 (a random 32-byte token can't be guessed, so a fast hash is fine
 * here, unlike passwords). A leaked table gives nobody a usable token.
 *
 * Rotation: each refresh token works once. Using it revokes it and gives a
 * new one in the same family. If an already used token shows up again, two
 * parties have it (it was stolen), so the whole family is revoked and both
 * have to log in again.
 */
@Injectable()
export class RefreshTokensService {
  private readonly logger = new Logger(RefreshTokensService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** New login = new family. */
  async issue(userId: number, familyId: string = randomUUID()) {
    const token = randomBytes(32).toString('base64url');
    const row = await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: sha256(token),
        expiresAt: new Date(
          Date.now() + env().REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
        ),
      },
    });
    return { token, id: row.id, expiresAt: row.expiresAt };
  }

  /** Swap a refresh token for a new one. Returns the user it belongs to. */
  async rotate(token: string | undefined) {
    if (!token) throw new UnauthorizedException('Missing refresh token');
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!current) throw new UnauthorizedException('Invalid refresh token');

    if (current.revokedAt) {
      // replacedById set = it was rotated before, so this is a second use
      if (current.replacedById !== null) {
        await this.revokeFamily(current.familyId);
        this.logger.warn(
          `Refresh token reuse for user ${current.userId}, family ${current.familyId} revoked`,
        );
        throw new UnauthorizedException('Refresh token was already used');
      }
      // revoked by logout or by a reuse in its family
      throw new UnauthorizedException('Refresh token was revoked');
    }
    if (current.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    const next = await this.issue(current.userId, current.familyId);
    // "revoke only if nobody revoked it yet": two refreshes racing with the
    // same token can't both win, the loser is treated like a reuse
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: current.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: next.id },
    });
    if (count === 0) {
      await this.revokeFamily(current.familyId);
      throw new UnauthorizedException('Refresh token was already used');
    }
    return { userId: current.userId, ...next };
  }

  /** Logout: kill every token of this login (other devices keep theirs). */
  async revoke(token: string | undefined) {
    if (!token) return;
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(token) },
      select: { familyId: true },
    });
    if (row) await this.revokeFamily(row.familyId);
  }

  private revokeFamily(familyId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
