# Week 4: Secure Orders API

Week 4 of my 12-week backend plan: **identity, permissions and keeping secrets out of Git**.

This repo starts as a copy of my [week 3 Orders API](https://github.com/tumit-h-r-75/week-3-orders-api)
(git history kept, so the first 12 commits are week 3). Week 4 puts it behind a real login:

- sign up / log in with **bcrypt** password hashes
- **JWT access tokens** (15 min, `Authorization: Bearer`) and **refresh tokens** in an
  HttpOnly cookie, **rotated on every refresh**, reuse of an old one revokes the whole login
- **logout** revokes on the server
- **customer / admin** roles mapped to permissions, plus **ownership checks**: a customer only
  sees and cancels their own orders
- secrets only in `.env`, checked at startup; all my repos scanned with gitleaks, the one
  real finding (DB password in `docker-compose.yml`) moved and rotated
- Swagger with the Bearer button, a run guide and a 10 minute demo

**Stack:** NestJS 12, TypeScript (strict), PostgreSQL 17, Prisma 7, `@nestjs/jwt`, `bcryptjs`,
`cookie-parser`, Zod (env check), class-validator, Swagger, Vitest + Supertest, Docker Compose,
gitleaks.

## Run it

Short version (full guide with troubleshooting: [docs/RUNNING.md](docs/RUNNING.md)):

```bash
npm install
cp .env.example .env        # then fill in POSTGRES_PASSWORD (also in DATABASE_URL), JWT_ACCESS_SECRET, SEED_PASSWORD
npm run db:up               # Postgres on localhost:5441
npm run db:deploy           # migrations
npm run db:seed             # demo data + 3 login accounts
npm run build && npm run start:prod
```

- Swagger: http://localhost:3400/docs (log in with `POST /v1/auth/login`, copy `accessToken`,
  click **Authorize**). Saved copy: [docs/openapi.json](docs/openapi.json)
- Demo accounts (password = `SEED_PASSWORD` from your `.env`): `customer@example.com`,
  `customer2@example.com`, `admin@example.com`

## Who can do what

| Route | Without token | Customer | Admin |
| --- | --- | --- | --- |
| `POST /v1/auth/register`, `/login`, `/refresh`, `/logout` | yes | yes | yes |
| `GET /v1/auth/me` | 401 | yes | yes |
| `GET /v1/products`, `GET /v1/products/:id` | yes | yes | yes |
| `POST/PATCH/DELETE /v1/products` | 401 | 403 | yes |
| `POST /v1/orders` | 401 | yes, for themselves (customer from the token) | 403 |
| `GET /v1/orders`, `/:id`, `/:id/items` | 401 | own orders only, others are 404 | all |
| `PATCH /v1/orders/:id/status` | 401 | only `CANCELLED`, own order, while `PENDING` | all moves |
| `/v1/users`, `/v1/reports/*` | 401 | 403 | yes |

Permissions per role: [src/auth/permissions.ts](src/auth/permissions.ts).

## How the login works

```
POST /v1/auth/login {email, password}
  -> bcrypt.compare with the stored hash (same 401 for unknown email and wrong password)
  <- body:   { accessToken (JWT, 15 min), tokenType: "Bearer", expiresIn: 900, user }
  <- cookie: refresh_token=<random 32 bytes>; HttpOnly; SameSite=Strict; Path=/v1/auth (7 days)
             (the database keeps only its SHA-256)

any API call: Authorization: Bearer <accessToken>
  -> JwtAuthGuard (global): signature + expiry, HS256 only -> req.user = {id, role}
  -> PermissionsGuard (global): @RequirePermissions(...) -> 403 if missing
  -> service: ownership (order.customerId === user.id unless admin) -> 404 if not yours

POST /v1/auth/refresh (cookie)
  -> token found, not revoked, not expired -> revoke it, issue a new one in the same family
  -> token already rotated before = it was copied -> revoke the whole family -> 401
POST /v1/auth/logout (cookie) -> revoke the family, clear the cookie
```

Code: [src/auth/](src/auth). Tests: [test/auth.e2e-spec.ts](test/auth.e2e-spec.ts),
[test/permissions.e2e-spec.ts](test/permissions.e2e-spec.ts).

## The week's questions

**Why hash a password and not encrypt it?**
Encryption can be undone by whoever has the key, so a stolen database plus a stolen key means
every password. A hash can't be turned back: login hashes what the user typed and compares.
And it has to be a *slow* hash with a salt (bcrypt): on my laptop SHA-256 does ~266,000
guesses a second on one core, bcrypt cost 12 about 1.6
([practice/day1-hashing/output.txt](practice/day1-hashing/output.txt)).

**401 or 403?**
401 = the server doesn't know who you are (no token, broken token, expired token).
403 = it knows who you are and you're not allowed (a customer calling `/v1/users`).
For someone else's order I answer 404, so customers can't find out which order ids exist.

**Where should the refresh token live, and why not localStorage?**
In an HttpOnly cookie (here also `SameSite=Strict`, `Path=/v1/auth`, `Secure` in production),
and on the server as a hash so it can be revoked. Any JavaScript on the page can read
localStorage, so one XSS bug or a bad frontend package steals a 7-day token. JavaScript can't
read an HttpOnly cookie. The short access token is kept in memory.

**A secret got pushed to Git. What now?**
Rotate it immediately (new key / new password), it counts as leaked the moment it's pushed.
Check the logs for use of the old one. Only then remove it from the code and history and add a
scan (`npm run secrets:scan`) so it doesn't happen again. Details:
[docs/secrets.md](docs/secrets.md).

## Proof (outputs from my machine)

| What | File |
| --- | --- |
| bcrypt: salts, cost timings, SHA-256 comparison, 72-byte limit | [practice/day1-hashing/output.txt](practice/day1-hashing/output.txt) |
| Sign up / login, what the users table stores | [docs/proof/day1-auth.txt](docs/proof/day1-auth.txt) |
| A JWT built by hand, forged role / `alg: none` / expired rejected | [practice/day2-jwt/output.txt](practice/day2-jwt/output.txt) |
| Refresh rotation, reuse detection, logout | [docs/proof/day2-tokens.txt](docs/proof/day2-tokens.txt) |
| Two customers and an admin: 401 / 403 / 404 cases | [docs/proof/day3-permissions.txt](docs/proof/day3-permissions.txt) |
| gitleaks over all 4 repos, DB password rotation check | [docs/proof/day4-secret-scan.txt](docs/proof/day4-secret-scan.txt) |
| The whole demo in one run | [docs/proof/full-demo.txt](docs/proof/full-demo.txt) |
| Failed logins take the same time (no way to tell which emails exist) | [docs/proof/login-timing.txt](docs/proof/login-timing.txt) |

Tests: 12 unit (`npm test`), 23 e2e against the local database (`npm run test:e2e`).

## Docs

- [docs/RUNNING.md](docs/RUNNING.md): from clone to running, plus problems I hit
- [docs/DEMO.md](docs/DEMO.md): the 10 minute demo, what to show and say
- [docs/week4-notes.md](docs/week4-notes.md): my notes for each day, with the problems
- [docs/secrets.md](docs/secrets.md): scan results, rotation, what to do after a leak
- [docs/oauth-notes.md](docs/oauth-notes.md): Google login and TOTP 2FA (notes only, not built)
- Week 3 docs are still here: [docs/api-design.md](docs/api-design.md), [docs/schema.md](docs/schema.md),
  [docs/notes.md](docs/notes.md), [docs/proof/explain.md](docs/proof/explain.md)

## Project structure

```
src/
  auth/        register/login/refresh/logout/me, JWT guard, permissions guard, refresh tokens
  config/      env.ts: every setting checked with Zod at startup
  common/      error filter, validation pipe, pagination helpers
  users/  products/  orders/  reports/  health/  prisma/
prisma/        schema.prisma, migrations/ (week 4: 20261217120000_add_auth), seed.ts
practice/      day 1 hashing, day 2 JWT experiments
scripts/       demo/ (day 1-3 checks, full demo), secret-scan.mjs, db-login-check.ts
docs/          notes, run guide, demo, proof outputs
test/          e2e tests (auth, permissions, orders) + helpers
```

## Not done

- Google OAuth and TOTP 2FA for admins (optional this week): notes only.
- Rate limiting on `/v1/auth/login` (brute force). Planned with Redis later.
- Old refresh token rows (expired or revoked) are never deleted; needs a scheduled cleanup.
- No password reset / email verification flow; old seeded users have `!no-password`.
- The CI workflow from week 2 still isn't pushed (my GitHub token lacks the `workflow` scope).
