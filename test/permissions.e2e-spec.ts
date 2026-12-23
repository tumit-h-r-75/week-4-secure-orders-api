// Roles and ownership. Runs against the real database from .env.
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Role } from '../src/generated/prisma/client.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, createUser, login } from './helpers.js';

describe('Roles and ownership (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = Date.now().toString(36);
  const emails = {
    alice: `alice-${run}@example.com`,
    bob: `bob-${run}@example.com`,
    admin: `admin-${run}@example.com`,
  };
  const tokens = { alice: '', bob: '', admin: '' };
  let productId: number;
  let aliceOrder: number;
  const http = () => request(app.getHttpServer());
  const as = (who: keyof typeof tokens) => `Bearer ${tokens[who]}`;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await createUser(prisma, emails.alice);
    await createUser(prisma, emails.bob);
    await createUser(prisma, emails.admin, Role.ADMIN);
    for (const who of ['alice', 'bob', 'admin'] as const) {
      tokens[who] = (await login(app, emails[who])).token;
    }
    productId = (
      await prisma.product.create({
        data: {
          sku: `PERM-${run}`,
          name: 'Perm test',
          priceCents: 500,
          stock: 50,
        },
      })
    ).id;
    const res = await http()
      .post('/v1/orders')
      .set('Authorization', as('alice'))
      .send({ items: [{ productId, quantity: 1 }] })
      .expect(201);
    aliceOrder = res.body.id;
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: Object.values(emails) } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    if (ids.length)
      await prisma.order.deleteMany({ where: { customerId: { in: ids } } });
    if (productId) await prisma.product.delete({ where: { id: productId } });
    if (ids.length)
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('takes the customer from the token, not the body', async () => {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: aliceOrder },
    });
    const alice = await prisma.user.findUniqueOrThrow({
      where: { email: emails.alice },
    });
    expect(order.customerId).toBe(alice.id);

    await http()
      .post('/v1/orders')
      .set('Authorization', as('bob'))
      .send({ customerId: alice.id, items: [{ productId, quantity: 1 }] })
      .expect(422);
  });

  it("hides another customer's order with a 404", async () => {
    await http()
      .get(`/v1/orders/${aliceOrder}`)
      .set('Authorization', as('bob'))
      .expect(404);
    await http()
      .get(`/v1/orders/${aliceOrder}/items`)
      .set('Authorization', as('bob'))
      .expect(404);
    await http()
      .get(`/v1/orders/${aliceOrder}`)
      .set('Authorization', as('alice'))
      .expect(200);
    await http()
      .get(`/v1/orders/${aliceOrder}`)
      .set('Authorization', as('admin'))
      .expect(200);
  });

  it('lists only your own orders, even with ?customerId of someone else', async () => {
    const alice = await prisma.user.findUniqueOrThrow({
      where: { email: emails.alice },
    });
    const res = await http()
      .get(`/v1/orders?customerId=${alice.id}`)
      .set('Authorization', as('bob'))
      .expect(200);
    expect(res.body.total).toBe(0);
  });

  it('lets only admins move an order to PAID', async () => {
    const res = await http()
      .patch(`/v1/orders/${aliceOrder}/status`)
      .set('Authorization', as('alice'))
      .send({ status: 'PAID' })
      .expect(403);
    expect(res.body.statusCode).toBe(403);
  });

  it("lets a customer cancel their own PENDING order but not someone else's", async () => {
    const res = await http()
      .post('/v1/orders')
      .set('Authorization', as('alice'))
      .send({ items: [{ productId, quantity: 2 }] })
      .expect(201);
    await http()
      .patch(`/v1/orders/${res.body.id}/status`)
      .set('Authorization', as('bob'))
      .send({ status: 'CANCELLED' })
      .expect(404);
    await http()
      .patch(`/v1/orders/${res.body.id}/status`)
      .set('Authorization', as('alice'))
      .send({ status: 'CANCELLED' })
      .expect(200);
  });

  it('does not let a customer cancel once the order is paid', async () => {
    await http()
      .patch(`/v1/orders/${aliceOrder}/status`)
      .set('Authorization', as('admin'))
      .send({ status: 'PAID' })
      .expect(200);
    await http()
      .patch(`/v1/orders/${aliceOrder}/status`)
      .set('Authorization', as('alice'))
      .send({ status: 'CANCELLED' })
      .expect(409);
  });

  it('keeps users, reports and product writes for admins (403 for customers)', async () => {
    await http().get('/v1/users').set('Authorization', as('alice')).expect(403);
    await http()
      .get('/v1/reports/top-customers')
      .set('Authorization', as('alice'))
      .expect(403);
    await http()
      .patch(`/v1/products/${productId}`)
      .set('Authorization', as('alice'))
      .send({ priceCents: 1 })
      .expect(403);

    await http()
      .get('/v1/users?limit=1')
      .set('Authorization', as('admin'))
      .expect(200);
    await http()
      .get('/v1/reports/top-customers')
      .set('Authorization', as('admin'))
      .expect(200);
  });

  it('answers 401 (not 403) when there is no token at all', async () => {
    await http().get('/v1/users').expect(401);
    await http().get('/v1/orders').expect(401);
  });

  it('never returns a password hash, even to admins', async () => {
    const res = await http()
      .get('/v1/users?limit=50')
      .set('Authorization', as('admin'))
      .expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  it("admins can't place orders (orders:create is for customers)", async () => {
    await http()
      .post('/v1/orders')
      .set('Authorization', as('admin'))
      .send({ items: [{ productId, quantity: 1 }] })
      .expect(403);
  });
});
