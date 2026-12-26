import bcrypt from 'bcryptjs';

const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$.{53}$/;

/**
 * Hashes for users that can't log in. Login compares against one anyway, so
 * "unknown email" and "account without a password" take as long as "wrong
 * password", and the response time doesn't tell an attacker which emails have
 * accounts. Made once per cost, with the same cost new passwords get.
 */
const dummyHashes = new Map<number, string>();
function dummyHash(rounds: number) {
  let hash = dummyHashes.get(rounds);
  if (!hash) {
    hash = bcrypt.hashSync('not-a-real-password', rounds);
    dummyHashes.set(rounds, hash);
  }
  return hash;
}

export function hashPassword(plain: string, rounds: number) {
  return bcrypt.hash(plain, rounds);
}

/**
 * false for a wrong password, a missing user (hash undefined) and a stored
 * value that isn't a bcrypt hash (the seeded "!no-password" users). The last
 * two still do the bcrypt work: bcrypt.compare with "!no-password" returns in
 * ~1 ms, which made those accounts easy to spot (9 ms vs ~160 ms per login).
 */
export async function verifyPassword(
  plain: string,
  hash: string | undefined,
  rounds = 10,
): Promise<boolean> {
  if (hash && BCRYPT_HASH.test(hash)) return bcrypt.compare(plain, hash);
  await bcrypt.compare(plain, dummyHash(rounds)); // same work, result ignored
  return false;
}
