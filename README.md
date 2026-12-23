# Week 4: Secure Orders API

Week 4 of my 12-week backend plan: **login, permissions and keeping secrets out of Git**.
This repo starts as a copy of my week 3 Orders API (history kept); the week 4 work is
added on top. Work in progress, the rest of this file still describes week 3.

---

Week 3 of my 12-week backend plan: **clean REST design, PostgreSQL and Prisma**.

A small shop API: customers, products and orders. An order is created in **one transaction**
(order + items + stock decrease, all or nothing), lists are **paginated, filtered and sorted**,
routes are **versioned** (`/v1`), every error has **one shape**, and the API is documented
with **Swagger**. One slow query was made fast with an index, with `EXPLAIN ANALYZE` before
and after as proof.

**Stack:** NestJS 12, TypeScript (strict), PostgreSQL 17, Prisma 7 (with the `pg` driver
adapter), class-validator, Swagger, Vitest + Supertest, Docker Compose. MongoDB + Mongoose
for the comparison part.

## Run it

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env
npm run db:up               # Postgres on localhost:5441 (docker compose)
npx prisma migrate deploy   # creates the tables from prisma/migrations
npm run db:seed             # 200 customers, 60 products, 1000 orders (faker)
npm run start:dev
```

- API: http://localhost:3400/v1/orders
- Swagger UI: http://localhost:3400/docs (raw document: `/docs-json`, also saved in [docs/openapi.json](docs/openapi.json))
- Health: http://localhost:3400/health

```bash
curl -X POST localhost:3400/v1/orders \
  -H 'content-type: application/json' -H 'Idempotency-Key: my-first-order-1' \
  -d '{"customerId":5,"items":[{"productId":1,"quantity":2},{"productId":2,"quantity":1}]}'

curl 'localhost:3400/v1/orders?status=PAID&customerId=5&sort=-createdAt&page=1&limit=20'
curl 'localhost:3400/v1/orders?paginate=cursor&limit=20'
```

## Endpoints

| | |
| --- | --- |
| `POST /v1/users`, `GET /v1/users`, `GET /v1/users/:id`, `DELETE /v1/users/:id` | customers (soft delete) |
| `POST /v1/products`, `GET /v1/products?category=&search=`, `GET/PATCH/DELETE /v1/products/:id` | products |
| `POST /v1/orders` (with optional `Idempotency-Key`) | place an order in one transaction |
| `GET /v1/orders?page&limit&status&customerId&from&to&sort` or `?paginate=cursor&cursor=` | list orders |
| `GET /v1/orders/:id`, `GET /v1/orders/:id/items`, `PATCH /v1/orders/:id/status` | one order, its items, status flow (cancel puts stock back) |
| `GET /v1/reports/monthly-revenue?year=`, `GET /v1/reports/top-customers?limit=` | reports with `$queryRaw` |

Full route plan with inputs, outputs and status codes (written before the code):
[docs/api-design.md](docs/api-design.md).

Error shape, for every error:

```json
{ "statusCode": 422, "error": "Unprocessable Entity", "message": "Validation failed",
  "details": [{ "field": "items.0.quantity", "errors": ["quantity must not be less than 1"] }] }
```

## What I practiced, and where it is

| Topic | Where |
| --- | --- |
| REST naming, status codes, idempotency, flat routes | [docs/api-design.md](docs/api-design.md), `src/*/**.controller.ts` |
| One error format, field-level validation errors | [src/common/http-error.filter.ts](src/common/http-error.filter.ts), [src/common/validation.ts](src/common/validation.ts) |
| URI versioning `/v1` | [src/app.setup.ts](src/app.setup.ts) |
| Swagger / OpenAPI with examples | DTOs (`@ApiProperty`), controllers (`@ApiOperation`, `@ApiResponse`), [docs/openapi.json](docs/openapi.json) |
| Schema design: keys, 1-1 / 1-many / many-many, constraints, soft delete, price snapshot | [prisma/schema.prisma](prisma/schema.prisma), [docs/schema.md](docs/schema.md) |
| CHECK constraints Prisma can't express | [hand-written migration](prisma/migrations/20261217085459_add_check_constraints/migration.sql) |
| SQL: JOINs, GROUP BY/HAVING, subquery, CTE, window functions | [sql/reports.sql](sql/reports.sql), output in [docs/proof/reports-output.txt](docs/proof/reports-output.txt) |
| Prisma migrations, queries, `include` vs `select`, seeding | [prisma/migrations](prisma/migrations), [prisma/seed.ts](prisma/seed.ts) |
| `$queryRaw` with parameters (no SQL injection) | [src/reports/reports.service.ts](src/reports/reports.service.ts) |
| Transaction for order creation, race on the last item, deadlock-safe lock order | [src/orders/orders.service.ts](src/orders/orders.service.ts), [docs/proof/transaction-demo.txt](docs/proof/transaction-demo.txt) |
| Index + `EXPLAIN ANALYZE` before/after | [docs/proof/explain.md](docs/proof/explain.md) |
| N+1 found with query logging and fixed | [scripts/n-plus-one.ts](scripts/n-plus-one.ts), [docs/proof/n-plus-one.txt](docs/proof/n-plus-one.txt) |
| Offset vs cursor pagination, filters, safe sort list, max page size | [src/orders/dto/list-orders-query.dto.ts](src/orders/dto/list-orders-query.dto.ts), [docs/proof/explain.md](docs/proof/explain.md) |
| Connection pool size | `DB_POOL_MAX` in [.env.example](.env.example), [src/prisma/prisma.service.ts](src/prisma/prisma.service.ts) |
| MongoDB + Mongoose, embed vs reference | [mongo/](mongo), [docs/mongodb-vs-postgres.md](docs/mongodb-vs-postgres.md), [docs/proof/mongo-demo.txt](docs/proof/mongo-demo.txt) |
| My notes / self-check answers | [docs/notes.md](docs/notes.md) |

## Proof (outputs from my machine)

| What | Result |
| --- | --- |
| Index on `orders(customer_id, created_at)`, 101k rows | Seq Scan 10.0 ms -> Index Scan 0.95 ms ([explain.md](docs/proof/explain.md)) |
| Deep page: OFFSET vs cursor | 28.0 ms vs 0.08 ms |
| Orders list, 50 rows | naive 51 queries / ~230 ms -> `include` 2 queries / ~19 ms ([n-plus-one.txt](docs/proof/n-plus-one.txt)) |
| Order with one short product | 409, stock and order count unchanged ([transaction-demo.txt](docs/proof/transaction-demo.txt)) |
| 10 buyers, 3 left | 3 x 201, 7 x 409, stock 0, never negative |
| Same Idempotency-Key twice at once | one order, both responses return it |

## Other scripts

| Command | What it does |
| --- | --- |
| `npm run reports` | runs `sql/reports.sql` in the Postgres container |
| `npm run seed:big` | adds 100,000 orders for the index experiment (`npm run db:seed` resets) |
| `npm run explain` | `EXPLAIN ANALYZE` of the customer query and offset vs cursor |
| `npm run demo:transactions` | the transaction / race / idempotency demo (API must be running) |
| `npm run demo:n-plus-one` | counts queries for the naive and fixed orders list |
| `npm run demo:mongo` | MongoDB catalog demo (`docker compose up -d mongo` first) |
| `npm test` / `npm run test:e2e` | unit tests / e2e tests against the local database |
| `PRISMA_LOG_QUERIES=true npm run start:dev` | prints every SQL query the API runs |

## Project structure

```
src/
  common/      error filter, validation pipe, pagination helpers
  prisma/      PrismaService (one client, pg pool, optional query log)
  health/      GET /health (checks the database)
  users/  products/  orders/  reports/   one folder per feature: module, controller, service, dto/
prisma/        schema.prisma, migrations/, seed.ts
sql/           report queries, big seed, EXPLAIN script
scripts/       transaction and N+1 demos
mongo/         Mongoose models and demo
docs/          design notes and proof outputs
test/          e2e tests
```

## Not done yet

- Redis: only read about it, not used yet (planned for Week 8).
- Isolation levels: I used conditional updates instead of `SERIALIZABLE`; I want to try a
  serializable transaction and handle its retry error.
- Not deployed anywhere yet, runs locally with Docker.
