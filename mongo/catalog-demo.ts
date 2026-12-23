// MongoDB + Mongoose demo.   docker compose up -d mongo && npx tsx mongo/catalog-demo.ts
import 'dotenv/config';
import mongoose from 'mongoose';
import { Category, Product } from './models.js';

const url = process.env.MONGO_URL ?? 'mongodb://localhost:27028/shop_catalog';

function show(title: string, value: unknown) {
  console.log(`\n${title}`);
  console.log(JSON.stringify(value, null, 2));
}

async function main() {
  await mongoose.connect(url);
  await Promise.all([Category.deleteMany({}), Product.deleteMany({})]);
  await Promise.all([Category.syncIndexes(), Product.syncIndexes()]);

  const [clothing, electronics] = await Category.create([
    { name: 'Clothing', slug: 'clothing' },
    { name: 'Electronics', slug: 'electronics' },
  ]);

  await Product.create([
    {
      sku: 'tsh-basic',
      name: 'Basic cotton T-shirt',
      priceCents: 45000,
      category: clothing._id,
      tags: ['cotton', 'summer'],
      specs: { material: '100% cotton', fit: 'regular' },
      variants: [
        { sku: 'TSH-BLK-M', color: 'black', size: 'M', stock: 12 },
        { sku: 'TSH-BLK-L', color: 'black', size: 'L', stock: 0 },
        { sku: 'TSH-WHT-M', color: 'white', size: 'M', stock: 7 },
      ],
    },
    {
      sku: 'hood-zip',
      name: 'Zip hoodie',
      priceCents: 120000,
      category: clothing._id,
      tags: ['winter'],
      specs: { material: 'fleece' },
      variants: [{ sku: 'HOOD-GRY-L', color: 'grey', size: 'L', stock: 4 }],
    },
    {
      sku: 'ear-bt5',
      name: 'Bluetooth earbuds',
      priceCents: 250000,
      category: electronics._id,
      // electronics need other specs; no ALTER TABLE, just different keys
      specs: { battery: '24h', bluetooth: '5.3', waterproof: 'IPX4' },
      variants: [{ sku: 'EAR-BLK', color: 'black', stock: 30 }],
    },
  ]);

  // 1. how one product is stored: variants inside, category as an id
  const one = await Product.findOne({ sku: 'TSH-BASIC' }).lean();
  show(
    '1) One product document (variants embedded, category referenced by id):',
    one,
  );

  // 2. Mongoose validates before writing
  try {
    await Product.create({
      sku: 'bad-1',
      name: 'X',
      priceCents: -5,
      category: clothing._id,
    });
  } catch (err) {
    const e = err as mongoose.Error.ValidationError;
    show(
      '2) Validation error from Mongoose (nothing was saved):',
      Object.values(e.errors).map((x) => x.message),
    );
  }

  // 3. populate = load the referenced category (a second query, like a join)
  const withCategory = await Product.find({ category: clothing._id })
    .select('sku name priceCents category')
    .populate('category', 'name slug')
    .lean();
  show('3) Clothing products with populate("category"):', withCategory);

  // 4. query inside the embedded array
  const blackM = await Product.find({
    variants: { $elemMatch: { color: 'black', size: 'M', stock: { $gt: 0 } } },
  })
    .select('sku name')
    .lean();
  show('4) Products with a black M variant in stock ($elemMatch):', blackM);

  // 5. take one from stock only if there is stock: same idea as the
  //    conditional UPDATE ... WHERE stock >= qty in the Postgres version
  const sell = async (variantSku: string) =>
    Product.updateOne(
      { variants: { $elemMatch: { sku: variantSku, stock: { $gte: 1 } } } },
      { $inc: { 'variants.$.stock': -1 } },
    );
  const ok = await sell('TSH-BLK-M');
  const soldOut = await sell('TSH-BLK-L');
  show('5) Sell one TSH-BLK-M and one TSH-BLK-L (stock 0):', {
    'TSH-BLK-M modified': ok.modifiedCount,
    'TSH-BLK-L modified': soldOut.modifiedCount,
  });

  // 6. aggregation: products and total stock per category ($lookup = join)
  const perCategory = await Product.aggregate([
    { $unwind: '$variants' },
    {
      $group: {
        _id: '$category',
        products: { $addToSet: '$sku' },
        totalStock: { $sum: '$variants.stock' },
      },
    },
    {
      $lookup: {
        from: 'categories',
        localField: '_id',
        foreignField: '_id',
        as: 'cat',
      },
    },
    {
      $project: {
        _id: 0,
        category: { $first: '$cat.name' },
        products: { $size: '$products' },
        totalStock: 1,
      },
    },
    { $sort: { category: 1 } },
  ]);
  show(
    '6) Products and stock per category (aggregate + $lookup):',
    perCategory,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
