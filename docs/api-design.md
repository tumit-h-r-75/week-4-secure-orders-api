# API design (written before the code)

> Week 3 document, kept as it was written. Changed in week 4: every route except
> register/login/refresh/logout, `/health` and reading products needs a Bearer token;
> `POST /v1/users` is gone (sign up is `POST /v1/auth/register`); `POST /v1/orders` no
> longer takes `customerId` (the customer comes from the token); users and reports are
> admin only. See the "Who can do what" table in the README.

Shop API for the Week 3 build. Everything lives under `/v1`. URLs name resources
(nouns), the HTTP method says what happens.

## Rules I followed

- Plural nouns: `/users`, `/products`, `/orders`. No verbs in the path (`/createOrder` is wrong).
- Nesting only one level deep: `/orders/42/items` is fine, but a customer's orders are
  `/orders?customerId=5`, not `/users/5/orders/42/items`.
- `201` + the new resource after a create, `204` with no body after a delete,
  `404` when it does not exist, `409` for a duplicate or a conflict with current data,
  `422` when the body or query fails validation.
- `PUT` and `DELETE` are idempotent: calling them twice leaves the same final state.
  `POST /orders` is not, so it accepts an `Idempotency-Key` header. Same key again = the
  first order is returned, no second order and no second stock decrease.
- One error shape for everything:

```json
{
  "statusCode": 422,
  "error": "Unprocessable Entity",
  "message": "Validation failed",
  "details": [{ "field": "items.0.quantity", "errors": ["quantity must not be less than 1"] }]
}
```

`details` only appears for validation errors, so the frontend can show the message under
the right input.

## Users

| Method | Path | Body / query | Success | Errors |
| --- | --- | --- | --- | --- |
| POST | /v1/users | `{ email, name, phone?, address? }` | 201 user | 409 email taken, 422 |
| GET | /v1/users | `?page&limit` | 200 `{ items, page, limit, total, hasNext }` | 422 bad query |
| GET | /v1/users/:id | | 200 user with profile | 404 |
| DELETE | /v1/users/:id | | 204 (soft delete) | 404 |

## Products

| Method | Path | Body / query | Success | Errors |
| --- | --- | --- | --- | --- |
| POST | /v1/products | `{ sku, name, description?, priceCents, stock, categoryIds? }` | 201 product | 409 sku taken, 422 |
| GET | /v1/products | `?page&limit&category=slug&search=` | 200 page of products | 422 |
| GET | /v1/products/:id | | 200 product | 404 |
| PATCH | /v1/products/:id | any of `{ name, description, priceCents, stock }` | 200 product | 404, 422 |
| DELETE | /v1/products/:id | | 204 (soft delete) | 404 |

## Orders

| Method | Path | Body / query | Success | Errors |
| --- | --- | --- | --- | --- |
| POST | /v1/orders | header `Idempotency-Key?`, `{ customerId, items: [{ productId, quantity }] }` | 201 order with items | 404 customer/product, 409 not enough stock, 422 |
| GET | /v1/orders | `?page&limit&status&customerId&from&to&sort=-createdAt` or `?cursor&limit` | 200 page of orders | 422 |
| GET | /v1/orders/:id | | 200 order with items | 404 |
| GET | /v1/orders/:id/items | | 200 list of order items | 404 |
| PATCH | /v1/orders/:id/status | `{ status }` | 200 order | 404, 409 not allowed (e.g. SHIPPED -> PENDING), 422 |

Order status flow: `PENDING -> PAID -> SHIPPED`, and `PENDING` or `PAID` can go to
`CANCELLED`. Cancelling puts the stock back in the same transaction.

### Example: create an order

```http
POST /v1/orders
Idempotency-Key: 6f1c2a8e-order-1
Content-Type: application/json

{ "customerId": 5, "items": [{ "productId": 3, "quantity": 2 }, { "productId": 9, "quantity": 1 }] }
```

```http
201 Created
{
  "id": 1001, "customerId": 5, "status": "PENDING", "totalCents": 137000,
  "items": [
    { "productId": 3, "productName": "Black cotton T-shirt (M)", "quantity": 2, "unitPriceCents": 45000, "lineTotalCents": 90000 },
    { "productId": 9, "productName": "Canvas tote bag", "quantity": 1, "unitPriceCents": 47000, "lineTotalCents": 47000 }
  ],
  "createdAt": "2026-12-17T09:30:00.000Z"
}
```

## Reports (raw SQL through `$queryRaw`)

| Method | Path | Query | Success |
| --- | --- | --- | --- |
| GET | /v1/reports/monthly-revenue | `?year=2026` | 200 `[{ month, orders, revenueCents }]` |
| GET | /v1/reports/top-customers | `?limit=5` | 200 `[{ customerId, name, orders, spentCents }]` |

## Not versioned

`GET /health` (checks the database too) and `GET /docs` (Swagger UI).
