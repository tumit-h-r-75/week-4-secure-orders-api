// Fills the database with test data: 8 categories, 60 products,
// 200 customers and 1000 orders spread over 2026, plus one admin.
// Run with: npx prisma db seed   (it wipes the tables first)
//
// Login accounts (password = SEED_PASSWORD from .env):
//   customer@example.com   customer, user 1, has orders
//   customer2@example.com  customer, user 2, has orders (for the ownership demo)
//   admin@example.com      admin
// The other 198 customers have no usable password.
import { faker } from '@faker-js/faker';
import bcrypt from 'bcryptjs';
import { OrderStatus, Role } from '../src/generated/prisma/client.js';
import { createPrisma } from '../scripts/lib/prisma.js';

const seedPassword = process.env.SEED_PASSWORD;
if (!seedPassword || seedPassword.length < 10) {
  console.error('Set SEED_PASSWORD (10+ characters) in .env first');
  process.exit(1);
}

const prisma = createPrisma();
faker.seed(2026); // same data every run

const CATEGORIES = [
  'Clothing',
  'Shoes',
  'Bags',
  'Electronics',
  'Home',
  'Books',
  'Beauty',
  'Sports',
];
const USERS = 200;
const PRODUCTS = 60;
const ORDERS = 1000;

async function main() {
  // TRUNCATE ... RESTART IDENTITY so ids start from 1 again
  await prisma.$executeRawUnsafe(
    'TRUNCATE refresh_tokens, order_items, orders, product_categories, products, categories, profiles, users RESTART IDENTITY CASCADE',
  );
  // hashed once and shared by the demo accounts, hashing 200 times would
  // take ~30 s with bcryptjs
  const demoHash = await bcrypt.hash(seedPassword!, 10);
  const DEMO_EMAILS = ['customer@example.com', 'customer2@example.com'];

  await prisma.category.createMany({
    data: CATEGORIES.map((name) => ({ name, slug: name.toLowerCase() })),
  });

  // faker.internet.email() repeats sometimes and email is UNIQUE, so the
  // loop index goes into every address
  await prisma.user.createMany({
    data: Array.from({ length: USERS }, (_, i) => {
      const firstName = faker.person.firstName();
      const lastName = faker.person.lastName();
      const demo = DEMO_EMAILS[i];
      return {
        name: demo ? `Demo Customer ${i + 1}` : `${firstName} ${lastName}`,
        email:
          demo ?? `${firstName}.${lastName}.${i + 1}@example.com`.toLowerCase(),
        passwordHash: demo ? demoHash : '!no-password',
        createdAt: faker.date.between({ from: '2025-06-01', to: '2025-12-31' }),
      };
    }),
  });
  await prisma.profile.createMany({
    data: Array.from({ length: USERS }, (_, i) => i + 1)
      .filter(() => faker.datatype.boolean(0.7))
      .map((userId) => ({
        userId,
        phone: faker.phone.number({ style: 'international' }),
        address: faker.location.streetAddress({ useFullAddress: true }),
      })),
  });

  await prisma.product.createMany({
    data: Array.from({ length: PRODUCTS }, (_, i) => ({
      sku: `SKU-${String(i + 1).padStart(4, '0')}`,
      name: faker.commerce.productName(),
      description: faker.commerce.productDescription(),
      priceCents: faker.number.int({ min: 5, max: 500 }) * 100,
      stock: faker.number.int({ min: 20, max: 300 }),
    })),
  });
  await prisma.productCategory.createMany({
    data: Array.from({ length: PRODUCTS }, (_, i) => i + 1).flatMap(
      (productId) =>
        faker.helpers
          .arrayElements(CATEGORIES, { min: 1, max: 2 })
          .map((name) => ({
            productId,
            categoryId: CATEGORIES.indexOf(name) + 1,
          })),
    ),
  });

  const products = await prisma.product.findMany({
    select: { id: true, priceCents: true },
  });

  // Products 59 and 60 are never ordered, so the "unsold products" report has something to find
  const sellable = products.filter((p) => p.id <= PRODUCTS - 2);
  const statuses = [
    OrderStatus.PAID,
    OrderStatus.PAID,
    OrderStatus.SHIPPED,
    OrderStatus.SHIPPED,
    OrderStatus.PENDING,
    OrderStatus.CANCELLED,
  ];

  for (let i = 0; i < ORDERS; i++) {
    const picked = faker.helpers.arrayElements(sellable, { min: 1, max: 4 });
    const items = picked.map((p) => ({
      productId: p.id,
      quantity: faker.number.int({ min: 1, max: 3 }),
      unitPriceCents: p.priceCents,
    }));
    await prisma.order.create({
      data: {
        customerId: faker.number.int({ min: 1, max: USERS }),
        status: faker.helpers.arrayElement(statuses),
        totalCents: items.reduce(
          (s, it) => s + it.unitPriceCents * it.quantity,
          0,
        ),
        createdAt: faker.date.between({ from: '2026-01-01', to: '2026-12-15' }),
        items: { create: items },
      },
    });
  }

  await prisma.user.create({
    data: {
      email: 'admin@example.com',
      name: 'Shop Admin',
      role: Role.ADMIN,
      passwordHash: demoHash,
    },
  });

  const counts = await Promise.all([
    prisma.user.count(),
    prisma.product.count(),
    prisma.order.count(),
    prisma.orderItem.count(),
  ]);
  console.log(
    `Seeded ${counts[0]} users, ${counts[1]} products, ${counts[2]} orders, ${counts[3]} order items`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
