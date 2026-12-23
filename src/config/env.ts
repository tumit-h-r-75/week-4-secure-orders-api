import { z } from 'zod';

/**
 * Every setting the API reads from the environment, checked once at startup.
 * A missing or weak secret stops the app before it serves a single request,
 * instead of failing later on the first login.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3400),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  // bcryptjs is plain JS: cost 10 is ~145 ms here, cost 12 was ~610 ms
  // (see practice/day1-hashing). Below 10 is too cheap to guess against.
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(10),
  // HS256 key. 32+ characters, e.g. `node -e "console.log(crypto.randomBytes(48).toString('base64url'))"`
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'must be at least 32 characters')
    .refine((v) => !/change.?me|secret|example/i.test(v), {
      message: 'still the placeholder from .env.example',
    }),
  // short on purpose: a stolen access token works until it expires
  JWT_ACCESS_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(3600)
    .default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${problems}`);
  }
  cached = parsed.data;
  return cached;
}

/** Tests only: check an object without touching the cached value. */
export function parseEnv(source: Record<string, string | undefined>) {
  return envSchema.safeParse(source);
}
