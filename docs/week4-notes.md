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
