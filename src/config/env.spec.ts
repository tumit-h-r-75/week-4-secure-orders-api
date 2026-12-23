import { parseEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5441/db',
  JWT_ACCESS_SECRET: 'Xk3v9Qm2Lp7Rt5Wz8Yb1Nc4Hd6Jf0Gs2Ae',
};

const failingFields = (source: Record<string, string | undefined>) => {
  const result = parseEnv(source);
  return result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
};

describe('env', () => {
  it('fills in the defaults', () => {
    const result = parseEnv(base);
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      PORT: 3400,
      BCRYPT_ROUNDS: 10,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 7,
    });
  });

  it('refuses to start without a JWT secret', () => {
    expect(failingFields({ ...base, JWT_ACCESS_SECRET: undefined })).toEqual([
      'JWT_ACCESS_SECRET',
    ]);
  });

  it('refuses a short secret or the placeholder from .env.example', () => {
    expect(failingFields({ ...base, JWT_ACCESS_SECRET: 'short' })).toContain(
      'JWT_ACCESS_SECRET',
    );
    expect(
      failingFields({
        ...base,
        JWT_ACCESS_SECRET: 'change-me-to-a-long-random-string-xxxxxxxx',
      }),
    ).toContain('JWT_ACCESS_SECRET');
  });

  it('refuses a bcrypt cost that is too cheap', () => {
    expect(failingFields({ ...base, BCRYPT_ROUNDS: '4' })).toEqual([
      'BCRYPT_ROUNDS',
    ]);
  });
});
