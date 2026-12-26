# Running the API

Tested on Windows 11 (Git Bash) with Node 24 and Docker Desktop, from a fresh clone.

## 1. Install

```bash
git clone https://github.com/tumit-h-r-75/week-4-secure-orders-api.git
cd week-4-secure-orders-api
npm install            # also runs `prisma generate` (the client goes to src/generated, not in Git)
```

## 2. Secrets: make your own `.env`

```bash
cp .env.example .env
```

Then change the placeholders. Random values:

```bash
node -e "console.log(crypto.randomBytes(18).toString('base64url'))"   # DB password
node -e "console.log(crypto.randomBytes(48).toString('base64url'))"   # JWT secret
```

| Variable | What to put |
| --- | --- |
| `POSTGRES_PASSWORD` | a random password; Docker creates the database user with it |
| `DATABASE_URL` | the same password in place of `change-me` |
| `JWT_ACCESS_SECRET` | 32+ random characters. The app refuses to start with the placeholder |
| `SEED_PASSWORD` | password for the demo accounts the seed creates (10+ characters) |
| `PORT` | 3400 by default |

`.env` is in `.gitignore`. Never commit it.

## 3. Database

```bash
npm run db:up          # Postgres 17 on localhost:5441
npm run db:deploy      # applies prisma/migrations
npm run db:seed        # 8 categories, 60 products, 200 customers, 1000 orders, 1 admin
```

## 4. Start

```bash
npm run build
npm run start:prod     # or: npm run start:dev (watch mode)
```

Check: `curl localhost:3400/health` -> `{"status":"ok","database":"up"}`.
Swagger: http://localhost:3400/docs.

## 5. Try it

```bash
bash scripts/demo/full-demo.sh       # the whole story, see docs/DEMO.md
npm test                             # unit tests
npm run test:e2e                     # e2e, uses the database from .env
npm run secrets:scan                 # gitleaks over this repo's history (Docker)
```

## Problems I hit (and the fix)

| Message | Cause | Fix |
| --- | --- | --- |
| `required variable POSTGRES_PASSWORD is missing a value` | no `.env`, or the variable is missing | step 2 |
| `Invalid environment variables: JWT_ACCESS_SECRET: still the placeholder` | `.env` copied but not edited | put a random value in it |
| `password authentication failed for user "orders"` after changing `POSTGRES_PASSWORD` | Postgres only reads it when the volume is first created | `ALTER USER` inside the container, see [secrets.md](secrets.md) (or `docker compose down -v` to start empty) |
| Seed: `Set SEED_PASSWORD (10+ characters) in .env first` | missing `SEED_PASSWORD` | add it |
| Login with a seeded customer other than the demo ones gives 401 | they have `!no-password` on purpose | use the 3 demo accounts |
| `EADDRINUSE :3400` | something else on the port | change `PORT` in `.env` |
| `service "postgres" has no container to start` | the container was removed (the data volume is still there) | `npm run db:up` creates it again with the same data |
| `'oxlint' is not recognized` / tests print nothing | `node_modules` is missing | `npm install` |
