// Runs against the real database from .env (start it with `npm run db:up`
// and seed it first). Creates its own products so it doesn't depend on seed data.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, createUser, login } from './helpers.js';

describe('Orders (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let customerId: number;
  let productA: number;
  let productB: number;
  let token: string;
  const run = Date.now().toString(36).toUpperCase();

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    const user = await createUser(prisma, `e2e-${run}@example.com`);
    ({ token } = await login(app, user.email));
    const a = await prisma.product.create({
      data: {
        sku: `E2E-A-${run}`,
        name: 'E2E product A',
        priceCents: 1000,
        stock: 5,
      },
    });
    const b = await prisma.product.create({
      data: {
        sku: `E2E-B-${run}`,
        name: 'E2E product B',
        priceCents: 2500,
        stock: 1,
      },
    });
    customerId = user.id;
    productA = a.id;
    productB = b.id;
  });

  afterAll(async () => {
    // If beforeAll failed, customerId is undefined, and Prisma reads
    // { customerId: undefined } as "no filter": this once deleted every
    // order in my dev database. So only clean up what was really created.
    if (customerId === undefined) {
      await app?.close();
      return;
    }
    await prisma.order.deleteMany({ where: { customerId } });
    await prisma.product.deleteMany({
      where: { id: { in: [productA, productB] } },
    });
    await prisma.user.delete({ where: { id: customerId } }); // cascades to refresh_tokens
    await app.close();
  });

  const stockOf = async (id: number) =>
    (await prisma.product.findUniqueOrThrow({ where: { id } })).stock;

  it('creates an order, stores the price and lowers stock', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ items: [{ productId: productA, quantity: 2 }] })
      .expect(201);

    expect(res.body.totalCents).toBe(2000);
    expect(res.body.items[0]).toMatchObject({
      unitPriceCents: 1000,
      quantity: 2,
    });
    expect(await stockOf(productA)).toBe(3);
  });

  it('rolls back the whole order when one product is short', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        items: [
          { productId: productA, quantity: 1 },
          { productId: productB, quantity: 2 },
        ],
      })
      .expect(409);

    expect(res.body).toEqual({
      statusCode: 409,
      error: 'Conflict',
      message: `Not enough stock for product ${productB}`,
    });
    expect(await stockOf(productA)).toBe(3); // untouched
    expect(await stockOf(productB)).toBe(1);
  });

  it('returns the same order for a repeated Idempotency-Key', async () => {
    const body = { items: [{ productId: productA, quantity: 1 }] };
    const key = `e2e-key-${run}`;
    const first = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const second = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);

    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.id).toBe(first.body.id);
    expect(await stockOf(productA)).toBe(2); // lowered once, not twice
  });

  it('answers 422 with the failing fields', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ items: [{ productId: productA, quantity: 0 }] })
      .expect(422);

    expect(res.body.details).toEqual([
      {
        field: 'items.0.quantity',
        errors: ['quantity must not be less than 1'],
      },
    ]);
  });

  it('caps the page size and rejects unknown sort fields', async () => {
    const res = await request(app.getHttpServer())
      .get('/v1/orders?limit=500&sort=password')
      .set('Authorization', `Bearer ${token}`)
      .expect(422);

    expect(
      res.body.details.map((d: { field: string }) => d.field).sort(),
    ).toEqual(['limit', 'sort']);
  });
});
