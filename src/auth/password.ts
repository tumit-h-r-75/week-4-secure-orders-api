import bcrypt from 'bcryptjs';

/**
 * Hash for users that don't exist. Login compares against it anyway, so
 * "unknown email" takes as long as "wrong password" and the response time
 * doesn't tell an attacker which emails have accounts.
 */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export function hashPassword(plain: string, rounds: number) {
  return bcrypt.hash(plain, rounds);
}

export function verifyPassword(plain: string, hash: string | undefined) {
  return bcrypt.compare(plain, hash ?? DUMMY_HASH);
}
