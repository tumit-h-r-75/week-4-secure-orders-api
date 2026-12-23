// Proves that order creation is all-or-nothing and safe when people buy at
// the same time. Needs the API running (npm run start:dev) and seeded data.
//   npx tsx scripts/transaction-demo.ts
// Week 4: orders need a logged-in customer now, so it logs in as the seeded
// customer@example.com (password = SEED_PASSWORD from .env) first.
import { createPrisma } from './lib/prisma.js';

const API =
  process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 3400}`;
const prisma = createPrisma();

const A = 1; // product ids used in the demo
const B = 2;
let accessToken = '';

async function loginAsCustomer() {
  const res = await fetch(`${API}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'customer@example.com',
      password: process.env.SEED_PASSWORD,
    }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status}`);
  accessToken = ((await res.json()) as { accessToken: string }).accessToken;
}

async function placeOrder(
  items: { productId: number; quantity: number }[],
  key?: string,
) {
  const res = await fetch(`${API}/v1/orders`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
      ...(key && { 'idempotency-key': key }),
    },
    body: JSON.stringify({ items }),
  });
  const body = (await res.json()) as { id?: number; message?: string };
  return { status: res.status, body };
}

async function stock(id: number) {
  const p = await prisma.product.findUniqueOrThrow({
    where: { id },
    select: { stock: true },
  });
  return p.stock;
}

async function counts() {
  const [orders, items] = await Promise.all([
    prisma.order.count(),
    prisma.orderItem.count(),
  ]);
  return { orders, items };
}

async function main() {
  await loginAsCustomer();
  const startStocks = { a: await stock(A), b: await stock(B) };

  console.log('1) One product is short on stock -> nothing is saved');
  await prisma.product.update({ where: { id: A }, data: { stock: 5 } });
  await prisma.product.update({ where: { id: B }, data: { stock: 1 } });
  const before = await counts();
  console.log(
    `   before: product ${A} stock=5, product ${B} stock=1, orders=${before.orders}, items=${before.items}`,
  );
  const r1 = await placeOrder([
    { productId: A, quantity: 2 },
    { productId: B, quantity: 3 },
  ]);
  const after = await counts();
  console.log(
    `   POST /v1/orders (A x2, B x3) -> ${r1.status} ${r1.body.message}`,
  );
  console.log(
    `   after:  product ${A} stock=${await stock(A)}, product ${B} stock=${await stock(B)}, orders=${after.orders}, items=${after.items}`,
  );
  console.log(
    `   product ${A} was lowered first inside the transaction, then the rollback put it back\n`,
  );

  console.log('2) Same thing WITHOUT a transaction (two separate statements)');
  await prisma.product.update({
    where: { id: A },
    data: { stock: { decrement: 2 } },
  });
  const b2 = await prisma.product.updateMany({
    where: { id: B, stock: { gte: 3 } },
    data: { stock: { decrement: 3 } },
  });
  console.log(`   lowered A by 2, then B failed (rows updated: ${b2.count})`);
  console.log(
    `   product ${A} stock is now ${await stock(A)}: 2 items "sold" with no order. That's the bug a transaction prevents.`,
  );
  await prisma.product.update({ where: { id: A }, data: { stock: 5 } });
  console.log('   (stock reset to 5)\n');

  console.log('3) Two customers buy the last item at the same moment');
  await prisma.product.update({ where: { id: B }, data: { stock: 1 } });
  const race = await Promise.all([
    placeOrder([{ productId: B, quantity: 1 }]),
    placeOrder([{ productId: B, quantity: 1 }]),
  ]);
  console.log(
    `   results: ${race.map((r) => r.status).join(', ')}  -> stock now ${await stock(B)}\n`,
  );

  console.log('4) 10 buyers, only 3 left');
  await prisma.product.update({ where: { id: B }, data: { stock: 3 } });
  const crowd = await Promise.all(
    Array.from({ length: 10 }, () =>
      placeOrder([{ productId: B, quantity: 1 }]),
    ),
  );
  const ok = crowd.filter((r) => r.status === 201).length;
  const conflict = crowd.filter((r) => r.status === 409).length;
  console.log(
    `   201 Created: ${ok}, 409 Not enough stock: ${conflict}, stock now ${await stock(B)} (never negative)\n`,
  );

  console.log(
    '5) Client retries with the same Idempotency-Key (sent twice at once)',
  );
  await prisma.product.update({ where: { id: A }, data: { stock: 5 } });
  const key = `demo-${Date.now()}`;
  const ordersBefore = (await counts()).orders;
  const retry = await Promise.all([
    placeOrder([{ productId: A, quantity: 1 }], key),
    placeOrder([{ productId: A, quantity: 1 }], key),
  ]);
  console.log(
    `   responses: ${retry.map((r) => `${r.status} order #${r.body.id}`).join(', ')}`,
  );
  console.log(
    `   orders created: ${(await counts()).orders - ordersBefore}, product ${A} stock: 5 -> ${await stock(A)}\n`,
  );

  // leave the data close to how the seed made it
  await prisma.product.update({
    where: { id: A },
    data: { stock: startStocks.a },
  });
  await prisma.product.update({
    where: { id: B },
    data: { stock: startStocks.b },
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
