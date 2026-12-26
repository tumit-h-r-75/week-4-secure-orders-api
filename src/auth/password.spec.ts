import { hashPassword, verifyPassword } from './password.js';

describe('password hashing', () => {
  it('never stores the password itself and salts every hash', async () => {
    const a = await hashPassword('my long passphrase', 10);
    const b = await hashPassword('my long passphrase', 10);
    expect(a).not.toContain('passphrase');
    expect(a).toMatch(/^\$2[aby]\$10\$/);
    expect(a).not.toBe(b);
  });

  it('accepts the right password and rejects others', async () => {
    const hash = await hashPassword('my long passphrase', 10);
    expect(await verifyPassword('my long passphrase', hash)).toBe(true);
    expect(await verifyPassword('my long passphrasE', hash)).toBe(false);
  });

  it('returns false (not an error) for users without a real hash', async () => {
    expect(await verifyPassword('anything', '!no-password')).toBe(false);
    expect(await verifyPassword('anything', undefined)).toBe(false);
  });

  it('does the bcrypt work even when there is no real hash', async () => {
    const timed = async (hash: string | undefined) => {
      const start = performance.now();
      await verifyPassword('anything', hash, 10);
      return performance.now() - start;
    };
    await timed(undefined); // first call builds the dummy hash
    const real = await timed(await hashPassword('something else', 10));
    const placeholder = await timed('!no-password');
    // used to be ~1 ms vs ~150 ms; now both pay for a cost-10 compare
    expect(placeholder).toBeGreaterThan(real / 3);
  });
});
