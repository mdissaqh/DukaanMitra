import { eq } from 'drizzle-orm';
import { createDatabase } from './client.js';
import { hashPassword } from './auth.js';
import {
  stores,
  users,
  userRoles,
  productCategories,
  products,
  productAliases,
  productSubstitutions,
  inventory,
  inventoryBatches,
  inventoryMovements,
  customers,
  customerPreferences,
  customerPurchaseHistory,
  suppliers,
  supplierProducts,
  lowStockAlerts,
  auditLogs,
} from './schema/index.js';
import type { ProductUnit } from '@dukaanmitra/shared';

interface SeedProductSpec {
  sku: string;
  categorySlug: string;
  name: string;
  brand: string;
  unit: ProductUnit;
  packSize: string;
  pricePaise: number;
  gstRateBps: number;
  stockQty: number;
  reorderLevel: number;
  reorderQty: number;
  aliases: Array<{ alias: string; language: 'hinglish' | 'hindi' | 'english' }>;
}

const CATEGORIES = [
  { slug: 'noodles-instant', name: 'Instant & Noodles', description: 'Maggi, pasta & quick snacks' },
  { slug: 'dairy-bread', name: 'Dairy & Bread', description: 'Milk, curd, paneer, butter & bread' },
  { slug: 'biscuits-snacks', name: 'Biscuits & Snacks', description: 'Biscuits, namkeen & chips' },
  { slug: 'staples-grains', name: 'Staples & Grains', description: 'Atta, rice, dal, oil & sugar' },
  { slug: 'beverages', name: 'Beverages', description: 'Tea, coffee & cold drinks' },
  { slug: 'household-care', name: 'Household & Care', description: 'Soaps, detergent & daily care' },
] as const;

const PRODUCTS: SeedProductSpec[] = [
  {
    sku: 'DM-NOOD-001',
    categorySlug: 'noodles-instant',
    name: 'Maggi 2-Minute Masala Noodles',
    brand: 'Nestle',
    unit: 'packet',
    packSize: '70g',
    pricePaise: 1400,
    gstRateBps: 1200,
    stockQty: 48,
    reorderLevel: 12,
    reorderQty: 48,
    aliases: [
      { alias: 'maggi', language: 'hinglish' },
      { alias: 'maggie', language: 'hinglish' },
      { alias: 'noodles', language: 'english' },
    ],
  },
  {
    sku: 'DM-NOOD-002',
    categorySlug: 'noodles-instant',
    name: 'Yippee Magic Masala Noodles',
    brand: 'Sunfeast',
    unit: 'packet',
    packSize: '70g',
    pricePaise: 1400,
    gstRateBps: 1200,
    stockQty: 26,
    reorderLevel: 10,
    reorderQty: 30,
    aliases: [
      { alias: 'yippee', language: 'hinglish' },
      { alias: 'sunfeast noodles', language: 'english' },
    ],
  },
  {
    sku: 'DM-DAIRY-001',
    categorySlug: 'dairy-bread',
    name: 'Amul Taaza Toned Milk',
    brand: 'Amul',
    unit: 'millilitre',
    packSize: '500ml',
    pricePaise: 2700,
    gstRateBps: 0,
    stockQty: 32,
    reorderLevel: 10,
    reorderQty: 30,
    aliases: [
      { alias: 'doodh', language: 'hinglish' },
      { alias: 'milk', language: 'english' },
      { alias: 'amul doodh', language: 'hinglish' },
      { alias: 'taaza milk', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-DAIRY-002',
    categorySlug: 'dairy-bread',
    name: 'Mother Dairy Full Cream Milk',
    brand: 'Mother Dairy',
    unit: 'litre',
    packSize: '1L',
    pricePaise: 6600,
    gstRateBps: 0,
    stockQty: 14,
    reorderLevel: 6,
    reorderQty: 20,
    aliases: [
      { alias: 'full cream doodh', language: 'hinglish' },
      { alias: '1 litre milk', language: 'english' },
    ],
  },
  {
    sku: 'DM-DAIRY-003',
    categorySlug: 'dairy-bread',
    name: 'Amul Pasteurised Butter',
    brand: 'Amul',
    unit: 'gram',
    packSize: '100g',
    pricePaise: 5800,
    gstRateBps: 1200,
    stockQty: 18,
    reorderLevel: 6,
    reorderQty: 20,
    aliases: [
      { alias: 'makkhan', language: 'hinglish' },
      { alias: 'butter', language: 'english' },
      { alias: 'amul butter', language: 'english' },
    ],
  },
  {
    sku: 'DM-DAIRY-004',
    categorySlug: 'dairy-bread',
    name: 'Harvest Gold White Bread',
    brand: 'Harvest Gold',
    unit: 'packet',
    packSize: '400g',
    pricePaise: 4500,
    gstRateBps: 0,
    stockQty: 4, // Low stock intentionally for demo
    reorderLevel: 6,
    reorderQty: 18,
    aliases: [
      { alias: 'bread', language: 'english' },
      { alias: 'double roti', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-BISC-001',
    categorySlug: 'biscuits-snacks',
    name: 'Parle-G Gold Biscuit',
    brand: 'Parle',
    unit: 'packet',
    packSize: '250g',
    pricePaise: 2500,
    gstRateBps: 1800,
    stockQty: 12, // Can be toggled to 0 in substitution demo
    reorderLevel: 8,
    reorderQty: 24,
    aliases: [
      { alias: 'parle g gold', language: 'hinglish' },
      { alias: 'biscuit', language: 'english' },
      { alias: 'biskut', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-BISC-002',
    categorySlug: 'biscuits-snacks',
    name: 'Britannia Marie Gold Biscuit',
    brand: 'Britannia',
    unit: 'packet',
    packSize: '250g',
    pricePaise: 3000,
    gstRateBps: 1800,
    stockQty: 24,
    reorderLevel: 8,
    reorderQty: 24,
    aliases: [
      { alias: 'marie gold', language: 'english' },
      { alias: 'marie biscuit', language: 'english' },
    ],
  },
  {
    sku: 'DM-BISC-003',
    categorySlug: 'biscuits-snacks',
    name: 'Parle-G Original Glucose Biscuit',
    brand: 'Parle',
    unit: 'packet',
    packSize: '200g',
    pricePaise: 2000,
    gstRateBps: 1800,
    stockQty: 36,
    reorderLevel: 10,
    reorderQty: 30,
    aliases: [
      { alias: 'parle g', language: 'hinglish' },
      { alias: 'glucose biscuit', language: 'english' },
    ],
  },
  {
    sku: 'DM-BISC-004',
    categorySlug: 'biscuits-snacks',
    name: 'Britannia Good Day Cashew',
    brand: 'Britannia',
    unit: 'packet',
    packSize: '200g',
    pricePaise: 4000,
    gstRateBps: 1800,
    stockQty: 20,
    reorderLevel: 6,
    reorderQty: 20,
    aliases: [
      { alias: 'good day', language: 'english' },
      { alias: 'kaju biscuit', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-BISC-005',
    categorySlug: 'biscuits-snacks',
    name: 'Haldiram Aloo Bhujia',
    brand: 'Haldiram',
    unit: 'packet',
    packSize: '200g',
    pricePaise: 5500,
    gstRateBps: 1200,
    stockQty: 15,
    reorderLevel: 5,
    reorderQty: 20,
    aliases: [
      { alias: 'bhujia', language: 'hinglish' },
      { alias: 'namkeen', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-STAP-001',
    categorySlug: 'staples-grains',
    name: 'Aashirvaad Shudh Chakki Atta',
    brand: 'Aashirvaad',
    unit: 'kilogram',
    packSize: '5kg',
    pricePaise: 24500,
    gstRateBps: 0,
    stockQty: 18,
    reorderLevel: 5,
    reorderQty: 15,
    aliases: [
      { alias: 'atta', language: 'hinglish' },
      { alias: 'aata', language: 'hinglish' },
      { alias: 'wheat flour', language: 'english' },
    ],
  },
  {
    sku: 'DM-STAP-002',
    categorySlug: 'staples-grains',
    name: 'India Gate Basmati Rice',
    brand: 'India Gate',
    unit: 'kilogram',
    packSize: '1kg',
    pricePaise: 11500,
    gstRateBps: 500,
    stockQty: 22,
    reorderLevel: 6,
    reorderQty: 20,
    aliases: [
      { alias: 'chawal', language: 'hinglish' },
      { alias: 'basmati rice', language: 'english' },
    ],
  },
  {
    sku: 'DM-STAP-003',
    categorySlug: 'staples-grains',
    name: 'Tata Sampann Toor Dal',
    brand: 'Tata Sampann',
    unit: 'kilogram',
    packSize: '1kg',
    pricePaise: 16500,
    gstRateBps: 0,
    stockQty: 3, // Low stock intentionally for demo
    reorderLevel: 5,
    reorderQty: 15,
    aliases: [
      { alias: 'toor dal', language: 'hinglish' },
      { alias: 'arhar dal', language: 'hinglish' },
      { alias: 'dal', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-STAP-004',
    categorySlug: 'staples-grains',
    name: 'Fortune Sunlite Refined Oil',
    brand: 'Fortune',
    unit: 'litre',
    packSize: '1L',
    pricePaise: 14500,
    gstRateBps: 500,
    stockQty: 20,
    reorderLevel: 6,
    reorderQty: 18,
    aliases: [
      { alias: 'tel', language: 'hinglish' },
      { alias: 'cooking oil', language: 'english' },
      { alias: 'fortune oil', language: 'english' },
    ],
  },
  {
    sku: 'DM-STAP-005',
    categorySlug: 'staples-grains',
    name: 'Tata Salt Vacuum Evaporated',
    brand: 'Tata',
    unit: 'kilogram',
    packSize: '1kg',
    pricePaise: 2800,
    gstRateBps: 0,
    stockQty: 35,
    reorderLevel: 10,
    reorderQty: 30,
    aliases: [
      { alias: 'namak', language: 'hinglish' },
      { alias: 'salt', language: 'english' },
    ],
  },
  {
    sku: 'DM-BEV-001',
    categorySlug: 'beverages',
    name: 'Tata Tea Gold',
    brand: 'Tata Tea',
    unit: 'gram',
    packSize: '250g',
    pricePaise: 15500,
    gstRateBps: 500,
    stockQty: 16,
    reorderLevel: 5,
    reorderQty: 15,
    aliases: [
      { alias: 'chai patti', language: 'hinglish' },
      { alias: 'tea', language: 'english' },
      { alias: 'tata tea', language: 'english' },
    ],
  },
  {
    sku: 'DM-BEV-002',
    categorySlug: 'beverages',
    name: 'Nescafe Classic Coffee',
    brand: 'Nescafe',
    unit: 'gram',
    packSize: '50g',
    pricePaise: 17500,
    gstRateBps: 1800,
    stockQty: 11,
    reorderLevel: 4,
    reorderQty: 12,
    aliases: [
      { alias: 'coffee', language: 'english' },
      { alias: 'nescafe', language: 'english' },
    ],
  },
  {
    sku: 'DM-BEV-003',
    categorySlug: 'beverages',
    name: 'Coca-Cola PET Bottle',
    brand: 'Coca-Cola',
    unit: 'millilitre',
    packSize: '750ml',
    pricePaise: 4000,
    gstRateBps: 2800,
    stockQty: 28,
    reorderLevel: 8,
    reorderQty: 24,
    aliases: [
      { alias: 'coke', language: 'english' },
      { alias: 'cold drink', language: 'english' },
      { alias: 'thanda', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-CARE-001',
    categorySlug: 'household-care',
    name: 'Dettol Original Soap',
    brand: 'Dettol',
    unit: 'piece',
    packSize: '125g',
    pricePaise: 3800,
    gstRateBps: 1800,
    stockQty: 30,
    reorderLevel: 10,
    reorderQty: 24,
    aliases: [
      { alias: 'sabun', language: 'hinglish' },
      { alias: 'dettol soap', language: 'english' },
    ],
  },
  {
    sku: 'DM-CARE-002',
    categorySlug: 'household-care',
    name: 'Surf Excel Easy Wash Detergent',
    brand: 'Surf Excel',
    unit: 'kilogram',
    packSize: '1kg',
    pricePaise: 13800,
    gstRateBps: 1800,
    stockQty: 2, // Low stock intentionally for demo
    reorderLevel: 5,
    reorderQty: 15,
    aliases: [
      { alias: 'surf', language: 'hinglish' },
      { alias: 'detergent', language: 'english' },
      { alias: 'kapde dhone ka powder', language: 'hinglish' },
    ],
  },
  {
    sku: 'DM-CARE-003',
    categorySlug: 'household-care',
    name: 'Colgate Strong Teeth Toothpaste',
    brand: 'Colgate',
    unit: 'gram',
    packSize: '200g',
    pricePaise: 11200,
    gstRateBps: 1800,
    stockQty: 19,
    reorderLevel: 6,
    reorderQty: 18,
    aliases: [
      { alias: 'colgate', language: 'hinglish' },
      { alias: 'toothpaste', language: 'english' },
      { alias: 'manjan', language: 'hinglish' },
    ],
  },
];

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED_IN_PROD !== 'true') {
    throw new Error('Refusing to run development seed in NODE_ENV=production');
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to seed');
  }

  const conn = createDatabase(databaseUrl);
  const { db } = conn;

  try {
    console.log('[db:seed] Seeding DukaanMitra development database...');

    // Idempotent check: skip if store already exists
    const existingStore = await db.query.stores?.findFirst({
      where: eq(stores.slug, 'sharma-kirana'),
    });

    if (existingStore) {
      console.log('[db:seed] Store "sharma-kirana" already seeded. Skipping.');
      return;
    }

    await db.transaction(async (tx) => {
      // 1. Store
      const [store] = await tx
        .insert(stores)
        .values({
          slug: 'sharma-kirana',
          name: 'Sharma Kirana & General Store',
          ownerName: 'Rajesh Sharma',
          phone: '+919811001100',
          address: 'Shop 14, Sector 18 Market, Noida, UP 201301',
          gstin: '09AABCS1429B1Z5',
          mithuMode: 'charming',
          defaultTaxRateBps: 0,
          defaultDiscountBps: 0,
        })
        .returning();

      if (!store) throw new Error('Failed to create seed store');

      // 2. Users & Roles
      const ownerHash = await hashPassword('Kirana@123');
      const staffHash = await hashPassword('Staff@123');

      const [ownerUser] = await tx
        .insert(users)
        .values({
          storeId: store.id,
          email: 'owner@sharmakirana.in',
          name: 'Rajesh Sharma',
          phone: '+919811001100',
          passwordHash: ownerHash,
        })
        .returning();

      const [staffUser] = await tx
        .insert(users)
        .values({
          storeId: store.id,
          email: 'staff@sharmakirana.in',
          name: 'Vikram Verma',
          phone: '+919811002200',
          passwordHash: staffHash,
        })
        .returning();

      if (ownerUser && staffUser) {
        await tx.insert(userRoles).values([
          { storeId: store.id, userId: ownerUser.id, role: 'owner' },
          { storeId: store.id, userId: staffUser.id, role: 'staff' },
        ]);
      }

      // 3. Categories
      const insertedCategories = await tx
        .insert(productCategories)
        .values(
          CATEGORIES.map((cat) => ({
            storeId: store.id,
            slug: cat.slug,
            name: cat.name,
            description: cat.description,
          })),
        )
        .returning();

      const categoryMap = new Map(insertedCategories.map((c) => [c.slug, c.id]));

      // 4. Products, Aliases & Inventory
      const productBySku = new Map<string, string>();

      for (const spec of PRODUCTS) {
        const categoryId = categoryMap.get(spec.categorySlug);
        if (!categoryId) throw new Error(`Missing category ${spec.categorySlug}`);

        const [prod] = await tx
          .insert(products)
          .values({
            storeId: store.id,
            categoryId,
            sku: spec.sku,
            name: spec.name,
            brand: spec.brand,
            unit: spec.unit,
            packSize: spec.packSize,
            pricePaise: spec.pricePaise,
            gstRateBps: spec.gstRateBps,
          })
          .returning();

        if (!prod) throw new Error(`Failed to insert product ${spec.sku}`);
        productBySku.set(spec.sku, prod.id);

        if (spec.aliases.length > 0) {
          await tx.insert(productAliases).values(
            spec.aliases.map((a) => ({
              storeId: store.id,
              productId: prod.id,
              alias: a.alias.toLowerCase(),
              language: a.language,
            })),
          );
        }

        await tx.insert(inventory).values({
          storeId: store.id,
          productId: prod.id,
          quantityOnHand: spec.stockQty,
          reservedQuantity: 0,
          reorderLevel: spec.reorderLevel,
          reorderQuantity: spec.reorderQty,
        });

        if (spec.stockQty > 0) {
          const todayStr = new Date().toISOString().slice(0, 10);
          const addDays = (d: number) => {
            const dt = new Date(Date.now() + d * 86_400_000);
            return dt.toISOString().slice(0, 10);
          };

          if (spec.sku === 'DM-BISC-002' && spec.stockQty >= 12) {
            const nearQty = Math.min(8, spec.stockQty);
            const freshQty = spec.stockQty - nearQty;
            await tx.insert(inventoryBatches).values([
              {
                storeId: store.id,
                productId: prod.id,
                batchNumber: 'BATCH-NEAR-01',
                quantityReceived: nearQty,
                quantityAvailable: nearQty,
                receivedDate: todayStr,
                expiryDate: addDays(6),
                status: 'active',
                isOpeningStock: false,
              },
              ...(freshQty > 0
                ? [
                    {
                      storeId: store.id,
                      productId: prod.id,
                      batchNumber: 'BATCH-FRESH-02',
                      quantityReceived: freshQty,
                      quantityAvailable: freshQty,
                      receivedDate: todayStr,
                      expiryDate: addDays(150),
                      status: 'active',
                      isOpeningStock: false,
                    },
                  ]
                : []),
            ]);
          } else {
            await tx.insert(inventoryBatches).values({
              storeId: store.id,
              productId: prod.id,
              batchNumber: 'OPENING-STOCK',
              quantityReceived: spec.stockQty,
              quantityAvailable: spec.stockQty,
              receivedDate: todayStr,
              expiryDate: null,
              status: 'active',
              isOpeningStock: true,
            });
          }
        }

        await tx.insert(inventoryMovements).values({
          storeId: store.id,
          productId: prod.id,
          deltaQuantity: spec.stockQty,
          balanceAfter: spec.stockQty,
          reason: 'seed',
          referenceType: 'seed',
        });

        if (spec.stockQty <= spec.reorderLevel) {
          await tx.insert(lowStockAlerts).values({
            storeId: store.id,
            productId: prod.id,
            currentQty: spec.stockQty,
            reorderLevel: spec.reorderLevel,
            status: 'open',
          });
        }
      }

      // 5. Explicit Product Substitutions (crucial for biscuit substitution demo)
      const parleGoldId = productBySku.get('DM-BISC-001')!;
      const marieGoldId = productBySku.get('DM-BISC-002')!;
      const parleOrigId = productBySku.get('DM-BISC-003')!;
      const maggiId = productBySku.get('DM-NOOD-001')!;
      const yippeeId = productBySku.get('DM-NOOD-002')!;
      const amulMilkId = productBySku.get('DM-DAIRY-001')!;
      const motherDairyId = productBySku.get('DM-DAIRY-002')!;

      await tx.insert(productSubstitutions).values([
        {
          storeId: store.id,
          productId: parleGoldId,
          substituteProductId: marieGoldId,
          priority: 1,
          reason: 'Similar 250g tea-time biscuit pack in stock',
        },
        {
          storeId: store.id,
          productId: parleGoldId,
          substituteProductId: parleOrigId,
          priority: 2,
          reason: 'Same Parle-G brand in 200g pack',
        },
        {
          storeId: store.id,
          productId: maggiId,
          substituteProductId: yippeeId,
          priority: 1,
          reason: 'Popular instant masala noodles alternative',
        },
        {
          storeId: store.id,
          productId: amulMilkId,
          substituteProductId: motherDairyId,
          priority: 1,
          reason: 'Fresh milk alternative available',
        },
      ]);

      // 6. Suppliers & Supplier Products
      const [metroSupplier, dairySupplier, fmcgSupplier] = await tx
        .insert(suppliers)
        .values([
          {
            storeId: store.id,
            name: 'Metro Wholesale Mart',
            contactName: 'Suresh Agarwal',
            phone: '+919810112233',
            whatsappNumber: '+919810112233',
            leadTimeDays: 1,
            notes: 'Bulk staples, oil, atta & detergent',
          },
          {
            storeId: store.id,
            name: 'Gupta Dairy & Fresh',
            contactName: 'Anil Gupta',
            phone: '+919810445566',
            whatsappNumber: '+919810445566',
            leadTimeDays: 1,
            notes: 'Morning delivery 6:00 AM for milk, butter & bread',
          },
          {
            storeId: store.id,
            name: 'National FMCG Distributors',
            contactName: 'Pradeep Jain',
            phone: '+919810778899',
            whatsappNumber: '+919810778899',
            leadTimeDays: 2,
            notes: 'Nestle, Parle, Britannia, Tata & HUL',
          },
        ])
        .returning();

      if (metroSupplier && dairySupplier && fmcgSupplier) {
        const supplierAssignments = PRODUCTS.map((spec) => {
          const prodId = productBySku.get(spec.sku)!;
          const supplierId =
            spec.categorySlug === 'dairy-bread'
              ? dairySupplier.id
              : spec.categorySlug === 'staples-grains' || spec.sku === 'DM-CARE-002'
                ? metroSupplier.id
                : fmcgSupplier.id;
          return {
            storeId: store.id,
            supplierId,
            productId: prodId,
            costPricePaise: Math.round(spec.pricePaise * 0.85),
            minOrderQty: Math.max(10, spec.reorderQty),
            isPreferred: true,
          };
        });

        await tx.insert(supplierProducts).values(supplierAssignments).onConflictDoNothing();
      }

      // 7. Customers (including deterministic demo customer Rohan Sharma)
      const insertedCustomers = await tx
        .insert(customers)
        .values([
          {
            storeId: store.id,
            name: 'Rohan Sharma',
            phone: '+919876543210',
            nickname: 'Rohan Bhai',
            preferredLanguage: 'hinglish',
            notes: 'Regular evening customer, prefers Parle-G Gold with chai',
            totalOrders: 6,
            totalSpentPaise: 84500,
            lastOrderAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            name: 'Priya Nair',
            phone: '+919822334455',
            nickname: 'Priya ji',
            preferredLanguage: 'english',
            notes: 'Orders weekly groceries on Saturday mornings',
            totalOrders: 4,
            totalSpentPaise: 152000,
            lastOrderAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            name: 'Amitabh Tiwari',
            phone: '+919833445566',
            nickname: 'Tiwari ji',
            preferredLanguage: 'hindi',
            notes: 'Prefers Tata Sampann dals and Aashirvaad Atta',
            totalOrders: 9,
            totalSpentPaise: 241000,
            lastOrderAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            name: 'Neha Kapoor',
            phone: '+919844556677',
            nickname: 'Neha',
            preferredLanguage: 'hinglish',
            notes: 'Likes Good Day Cashew and Nescafe',
            totalOrders: 3,
            totalSpentPaise: 62000,
            lastOrderAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            name: 'Imran Khan',
            phone: '+919855667788',
            nickname: 'Imran Bhai',
            preferredLanguage: 'hinglish',
            notes: 'Buys cold drinks and Maggi late evening',
            totalOrders: 5,
            totalSpentPaise: 54000,
            lastOrderAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            name: 'Sunita Devi',
            phone: '+919866778899',
            nickname: 'Sunita Aunty',
            preferredLanguage: 'hindi',
            notes: 'Monthly ration customer',
            totalOrders: 11,
            totalSpentPaise: 318000,
            lastOrderAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
          },
        ])
        .returning();

      const rohan = insertedCustomers[0];
      const priya = insertedCustomers[1];
      const tiwari = insertedCustomers[2];

      if (rohan) {
        await tx.insert(customerPreferences).values([
          {
            storeId: store.id,
            customerId: rohan.id,
            preferenceType: 'usual_item',
            key: 'biscuit',
            value: 'Parle-G Gold Biscuit (250g)',
            productId: parleGoldId,
            confidence: 0.98,
            lastReferencedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            customerId: rohan.id,
            preferenceType: 'usual_item',
            key: 'milk',
            value: 'Amul Taaza Toned Milk (500ml)',
            productId: amulMilkId,
            confidence: 0.95,
            lastReferencedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            customerId: rohan.id,
            preferenceType: 'communication',
            key: 'tone',
            value: 'Prefers warm Hinglish banter',
            confidence: 0.9,
          },
        ]);

        await tx.insert(customerPurchaseHistory).values([
          {
            storeId: store.id,
            customerId: rohan.id,
            productId: parleGoldId,
            purchaseCount: 5,
            lastQuantity: 1,
            lastUnitPricePaise: 2500,
            lastPurchasedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            customerId: rohan.id,
            productId: maggiId,
            purchaseCount: 4,
            lastQuantity: 2,
            lastUnitPricePaise: 1400,
            lastPurchasedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          },
          {
            storeId: store.id,
            customerId: rohan.id,
            productId: amulMilkId,
            purchaseCount: 6,
            lastQuantity: 1,
            lastUnitPricePaise: 2700,
            lastPurchasedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          },
        ]);
      }

      if (priya) {
        await tx.insert(customerPreferences).values({
          storeId: store.id,
          customerId: priya.id,
          preferenceType: 'usual_item',
          key: 'tea',
          value: 'Tata Tea Gold (250g)',
          productId: productBySku.get('DM-BEV-001')!,
          confidence: 0.92,
        });
      }

      if (tiwari) {
        await tx.insert(customerPreferences).values({
          storeId: store.id,
          customerId: tiwari.id,
          preferenceType: 'usual_item',
          key: 'atta',
          value: 'Aashirvaad Shudh Chakki Atta (5kg)',
          productId: productBySku.get('DM-STAP-001')!,
          confidence: 0.96,
        });
      }

      // 8. Initial Audit Log
      await tx.insert(auditLogs).values({
        storeId: store.id,
        actorType: 'system',
        actorId: 'seed-script',
        action: 'STORE_SEEDED',
        entityType: 'store',
        entityId: store.id,
        metadataJson: {
          productsCount: PRODUCTS.length,
          customersCount: insertedCustomers.length,
          suppliersCount: 3,
        },
      });
    });

    console.log('[db:seed] Seed completed successfully.');
  } finally {
    await conn.close();
  }
}

seed().catch((err) => {
  console.error('[db:seed] Seed failed:', err);
  process.exit(1);
});
