# Week 4 notes

Identity, permissions and secrets. Written while working, short answers in my own words.

## Day 1: passwords

- **Authentication** = who are you (email + password, token). **Authorization** = what are
  you allowed to do (role, owner of this order). 401 is about the first, 403 the second.
- A password is **hashed**, not encrypted. Encryption can be reversed by whoever has the key,
  so a leaked key + leaked table = every password. A hash can't be turned back; login hashes
  what the user typed and compares.
- bcrypt and not SHA-256: SHA-256 is made to be fast (~266,000 per second on one core of my
  laptop), bcrypt is slow on purpose and has a cost setting (cost 12 was ~1.6 per second).
  Every hash has its own random salt, so the same password gives a different hash each time
  (`practice/day1-hashing/output.txt`).
- I use `bcryptjs` (plain JS, no native build on Windows). It is slower than the native
  `bcrypt`: cost 12 took ~610 ms per login, so I set `BCRYPT_ROUNDS=10` (~145 ms).
- bcrypt only uses the first 72 bytes. The API refuses passwords over 72 bytes instead of
  cutting them silently. Bangla letters are 3 bytes each in UTF-8, so `@Length(10, 72)` is not
  enough, the service checks `Buffer.byteLength` too.
- Login answers the same 401 "Wrong email or password" for an unknown email and a wrong
  password, and runs bcrypt against a dummy hash when the email doesn't exist, so the
  response time doesn't give away which emails have accounts.
- `role` can't be sent on register (the validation pipe rejects unknown fields), everybody who
  signs up is a CUSTOMER.
- Checked in the database: only `$2b$10$...` is stored, the plain password is nowhere
  (`docs/proof/day1-auth.txt`).
- **Session vs token:** a session is a random id in a cookie, the data lives on the server, so
  logout = delete the row and it is gone at once. A JWT lives in the client and the server
  doesn't remember it, so "logout" can't take it back before it expires. That's why the
  access token will be short and the refresh token will be stored (hashed) on the server,
  so logout can revoke it.

### Problem: adding `password_hash NOT NULL` to a table with 200 users

`prisma migrate diff` generated `ADD COLUMN "password_hash" TEXT NOT NULL`. On the seeded
database it failed: `column "password_hash" of relation "users" contains null values`.
Worse, it was half applied: the `CREATE TYPE "Role"` before it had already run, so the next
try failed with `type "Role" already exists`.
Fix: dropped the leftover type on my dev database, `prisma migrate resolve --rolled-back`,
then changed the migration to add the column nullable, fill old rows with `!no-password`
(not a bcrypt hash, so no password matches it and those users must reset), then
`SET NOT NULL`.

## Day 2: JWT, access and refresh tokens

- A JWT is `header.payload.signature`, each part base64url. The payload is **readable by
  anyone** (it's not encrypted), the signature only proves nobody changed it. I built one by
  hand with `createHmac` and `@nestjs/jwt` accepted it; changing `role` to `ADMIN` without
  the secret gave `invalid signature`, and an `alg: none` token was rejected
  (`practice/day2-jwt/output.txt`). The guard also passes `algorithms: ['HS256']` so the
  token can't choose its own algorithm.
- **Access token**: JWT, 15 minutes, sent as `Authorization: Bearer ...`. The guard checks it
  without a database call. The downside: it can't be taken back, it works until it expires,
  even after logout. That's why it's short.
- **Refresh token**: a random 32-byte string (not a JWT), 7 days, in an **HttpOnly cookie**
  with `SameSite=Strict` and `Path=/v1/auth`. The database stores only its SHA-256.
  SHA-256 is OK here (unlike passwords) because a random 32-byte value can't be guessed.
- **Rotation**: every refresh revokes the old token and gives a new one in the same family.
  If an old (already rotated) token comes back, two people have it, so the whole family is
  revoked and the real user has to log in again. Logout revokes the family on the server, so
  a copied cookie stops working too (`docs/proof/day2-tokens.txt`, steps 7-9).
  Two refreshes racing with the same token: the revoke is `updateMany where revokedAt is
  null`, so only one can win, the other is treated like a reuse.
- **Where to keep tokens in a browser**: not `localStorage`. Any script on the page can read
  it, so one XSS bug (or a bad npm package in the frontend) sends the token away. An HttpOnly
  cookie can't be read by JavaScript at all. The access token lives in memory (a variable)
  and is fetched again with `/refresh` after a page reload.
- The role is read from the database again on every refresh, so changing someone's role takes
  effect within 15 minutes, not after 7 days.
- Every route needs a token now (global `APP_GUARD`), except the ones marked `@Public()`:
  register, login, refresh, logout, health and reading products. Safer default: a new route
  I forget to mark is closed, not open.

### Problems

- The orders e2e test couldn't log in (401). The test user was created with an upper-case
  email (`e2e-MJ...@example.com`) straight through Prisma, but login lowercases the email
  before looking it up. Register lowercases too, so real users were fine; the test helper
  now lowercases like register does.
- First version answered "already used" for a token revoked by logout and logged it as a
  reuse attack. Split it: `replacedById` set = rotated before = reuse; revoked without a
  replacement = logout or family revoke, plain "revoked".

## Day 3: roles and "is this yours?"

- Two roles in the database: `CUSTOMER` (default) and `ADMIN` (only made by the seed, nobody
  can register as one).
- Instead of `@Roles('admin')` on every route I went one step further: a small map from role
  to **permissions** (`src/auth/permissions.ts`) and `@RequirePermissions('products:write')`
  on routes. A global `PermissionsGuard` runs after the JWT guard. A new role later
  (e.g. support staff who can read all orders but not change them) is one line in the map.
- **401 vs 403**: 401 = I don't know who you are (no token, bad token, expired token).
  403 = I know who you are, you're just not allowed (customer calling `/v1/users`).
- A role check alone is not enough: every customer has `orders:read:own`, so the **service**
  checks that the order's `customerId` is the caller's id. That check can't live in a guard,
  the guard doesn't have the order.
- Someone else's order answers **404, not 403**. A 403 says "order 304 exists, just not
  yours", so a customer could count our orders by trying ids. GitHub does the same for
  private repos.
- `customerId` is gone from the create-order body; the customer comes from the token. Before
  this, any logged-in user could have ordered in someone else's name. Sending it now is a 422.
- On `GET /v1/orders` a customer's `?customerId=` is ignored, they always get their own.
- Customers may only cancel, only their own order, only while it's `PENDING`. `PAID`/`SHIPPED`
  are admin only (403), cancelling a paid order needs an admin (refunds).
- Products: reading is public, writing needs `products:write`. Users and reports: admin only.
- Output of the check with two customers and the admin: `docs/proof/day3-permissions.txt`.

### Problem: a failed test deleted every order in my database

After the Day 2 login bug, the orders e2e `beforeAll` failed before `customerId` was set.
`afterAll` still ran `prisma.order.deleteMany({ where: { customerId } })` with
`customerId = undefined`, and Prisma treats an `undefined` field as "no filter", so it deleted
all 1000 seeded orders. I only noticed on Day 3 when customer 2 had no orders in the demo.
Reseeded, and the cleanup now returns early when setup didn't finish. Lesson: never let
`undefined` reach a `deleteMany` / `updateMany` filter. The same bug was in my week 3 test.

## Day 4: secrets

- Scanned all 4 repos (full history) with gitleaks, plus a grep for things gitleaks misses.
  Results and what I did: `docs/secrets.md`, raw output `docs/proof/day4-secret-scan.txt`.
- Real finding: `POSTGRES_PASSWORD: orders` hard-coded in `docker-compose.yml` since week 3.
  Now compose reads it from `.env` (`${POSTGRES_PASSWORD:?...}`), and I rotated it.
- False positives: test-only API key in week 2, shortened tokens / a practice JWT / a fake test
  secret here. Checked each by hand; the week 4 ones are in `.gitleaksignore` with a reason.
- `npm run secrets:scan` runs the scan again before a push.
- Leaked secret = rotate first, clean history second. Deleting the commit doesn't un-leak it.

### Problem: new DB password in `.env`, app can't connect

After moving the password to `.env` with a new value, every connection failed with
`password authentication failed for user "orders"`. The official Postgres image only uses
`POSTGRES_PASSWORD` when it creates the data volume; mine already existed, so the old password
was still active. Fixed with `ALTER USER orders WITH PASSWORD ...` inside the container.
`scripts/db-login-check.ts` shows the new password working and the old one refused.

## Google OAuth and TOTP (optional)

Not built this week. Notes on the code flow, account linking and TOTP + recovery codes:
`docs/oauth-notes.md`.

## Day 5: putting it together

- Swagger has a Bearer "Authorize" button and documents the refresh cookie; exported to
  `docs/openapi.json`.
- Wrote `docs/RUNNING.md` and checked it from a fresh clone: without `.env`, `docker compose`
  stops with `required variable POSTGRES_PASSWORD is missing a value`; with the copied
  `.env.example`, the app stops with `JWT_ACCESS_SECRET: still the placeholder`. With a real
  `.env` it started and `/health` answered.
- `scripts/demo/full-demo.sh` + `docs/DEMO.md`: the 10 minute demo, output in
  `docs/proof/full-demo.txt`.
- (Done on Day 3 together with the ownership change) the week 3 transaction demo now logs
  in as the seeded customer first, because orders need a token and the body has no
  `customerId`.
- Final check: 11 unit tests, 23 e2e tests, lint and build pass.

## Still not fully clear to me

- A stolen access token still works for up to 15 minutes after logout. A deny-list (Redis
  with the token's `jti` until it expires) would fix it, but then every request hits Redis
  and the "no database call" advantage is gone. Not sure when it's worth it.
- Refresh with two browser tabs: if both refresh at the same moment with the same cookie, one
  of them is treated like a reuse and the login is revoked. Real apps seem to allow a short
  grace period; I haven't built that.
- How OAuth account linking should behave when the Google email isn't verified (I only wrote
  notes).

## Found while reviewing the week

### Accounts without a password answered much faster

I timed failed logins (`scripts/demo/login-timing.sh`, 20 tries each): wrong password ~189 ms,
unknown email ~158 ms, but a seeded account with `!no-password` only **9 ms**.
`bcrypt.compare` gives up at once when the stored value isn't a bcrypt hash, so the dummy
hash trick I added on Day 1 didn't cover these accounts, and an attacker could tell they
exist. Now anything that isn't a real bcrypt hash is compared against a dummy hash too
(made with the same cost as new passwords): 163 / 155 / 145 ms
(`docs/proof/login-timing.txt`). Lesson: measure the thing, don't assume it.

### A new proof file tripped my own secret scan

`docs/proof/full-demo.txt` (Day 5) has the same shortened access token as the Day 2 file, so
`npm run secrets:scan` reported 1 leak again. Checked it, it's only the JWT header, and added
it to `.gitleaksignore`. The scan only helps if I run it after every commit, not once.
