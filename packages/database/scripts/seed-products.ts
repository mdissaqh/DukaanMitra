import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  and,
  eq,
  sql,
  billItems,
  createDatabase,
  customerPurchaseHistory,
  inventory,
  inventoryMovements,
  lowStockAlerts,
  orderItems,
  productAliases,
  productCategories,
  productSubstitutions,
  products,
  purchaseOrderItems,
  stores,
  supplierProducts,
  suppliers,
} from '../src/index.js';

const productSeedItemSchema = z.object({
  sku: z.string().min(2),
  categorySlug: z.string().min(2),
  categoryName: z.string().min(2),
  name: z.string().min(2),
  brand: z.string().min(1),
  description: z.string().min(1),
  unit: z.enum(['piece', 'packet', 'gram', 'kilogram', 'millilitre', 'litre']),
  packSize: z.string().min(1),
  pricePaise: z.number().int().nonnegative(),
  costPricePaise: z.number().int().nonnegative(),
  gstRateBps: z.number().int().min(0).max(10000),
  stockQty: z.number().int().nonnegative(),
  reorderLevel: z.number().int().nonnegative(),
  targetStockQty: z.number().int().positive(),
  supplierGroup: z.enum(['metro', 'dairy', 'fmcg']),
  aliases: z.array(z.string()).default([]),
  imageUrl: z.string().url(),
  imageUrls: z.array(z.string().url()).min(1),
  barcode: z.string().optional(),
});

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const dataPath = resolve(import.meta.dirname, '../data/products.json');
  const raw = JSON.parse(readFileSync(dataPath, 'utf8')) as unknown;
  const catalog = z.array(productSeedItemSchema).parse(raw);

  const { db, close } = createDatabase(dbUrl);

  try {
    const [store] = await db
      .select()
      .from(stores)
      .where(eq(stores.slug, 'sharma-kirana'))
      .limit(1);

    if (!store) {
      throw new Error('Store sharma-kirana not found. Run db:seed first.');
    }

    const storeId = store.id;

    // 1. Ensure suppliers exist
    const existingSuppliers = await db
      .select()
      .from(suppliers)
      .where(eq(suppliers.storeId, storeId));

    const findOrCreateSupplier = async (
      matchText: string,
      defaults: { name: string; contactName: string; phone: string; whatsappNumber: string; leadTimeDays: number },
    ) => {
      const found = existingSuppliers.find((s) => s.name.toLowerCase().includes(matchText));
      if (found) return found;
      const [created] = await db
        .insert(suppliers)
        .values({ storeId, ...defaults })
        .returning();
      return created!;
    };

    const metroSupplier = await findOrCreateSupplier('metro', {
      name: 'Metro Wholesale Mart',
      contactName: 'Suresh Agarwal',
      phone: '+919810112233',
      whatsappNumber: '+919810112233',
      leadTimeDays: 1,
    });
    const dairySupplier = await findOrCreateSupplier('dairy', {
      name: 'Gupta Dairy & Fresh',
      contactName: 'Anil Gupta',
      phone: '+919810445566',
      whatsappNumber: '+919810445566',
      leadTimeDays: 1,
    });
    const fmcgSupplier = await findOrCreateSupplier('fmcg', {
      name: 'National FMCG Distributors',
      contactName: 'Pradeep Jain',
      phone: '+919810778899',
      whatsappNumber: '+919810778899',
      leadTimeDays: 2,
    });

    const supplierByGroup = {
      metro: metroSupplier.id,
      dairy: dairySupplier.id,
      fmcg: fmcgSupplier.id,
    } as const;

    // 2. Upsert categories
    const categoryIdBySlug = new Map<string, string>();
    const uniqueCategories = new Map<string, string>();
    for (const item of catalog) {
      uniqueCategories.set(item.categorySlug, item.categoryName);
    }

    for (const [slug, name] of uniqueCategories.entries()) {
      const [cat] = await db
        .insert(productCategories)
        .values({ storeId, slug, name })
        .onConflictDoUpdate({
          target: [productCategories.storeId, productCategories.slug],
          set: { name, updatedAt: new Date() },
        })
        .returning();
      categoryIdBySlug.set(slug, cat!.id);
    }

    // 3. Upsert products, inventory, aliases, supplier_products
    let inserted = 0;
    let updated = 0;
    const productIdBySku = new Map<string, string>();

    for (const item of catalog) {
      const categoryId = categoryIdBySlug.get(item.categorySlug)!;
      const [existingProd] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.storeId, storeId), eq(products.sku, item.sku)))
        .limit(1);

      const [prod] = await db
        .insert(products)
        .values({
          storeId,
          categoryId,
          sku: item.sku,
          barcode: item.barcode ?? null,
          name: item.name,
          brand: item.brand,
          description: item.description,
          unit: item.unit,
          packSize: item.packSize,
          pricePaise: item.pricePaise,
          gstRateBps: item.gstRateBps,
          imageUrl: item.imageUrl,
          imageUrls: item.imageUrls,
          imageSource: 'wikimedia_commons',
          imageUpdatedAt: new Date(),
          isActive: true,
        })
        .onConflictDoUpdate({
          target: [products.storeId, products.sku],
          set: {
            categoryId,
            barcode: item.barcode ?? null,
            name: item.name,
            brand: item.brand,
            description: item.description,
            unit: item.unit,
            packSize: item.packSize,
            pricePaise: item.pricePaise,
            gstRateBps: item.gstRateBps,
            imageUrl: item.imageUrl,
            imageUrls: item.imageUrls,
            imageSource: 'wikimedia_commons',
            imageUpdatedAt: new Date(),
            isActive: true,
            updatedAt: new Date(),
          },
        })
        .returning();

      if (existingProd) updated++;
      else inserted++;

      productIdBySku.set(item.sku, prod!.id);

      await db
        .insert(inventory)
        .values({
          storeId,
          productId: prod!.id,
          quantityOnHand: item.stockQty,
          reorderLevel: item.reorderLevel,
          targetStockQty: item.targetStockQty,
          reorderQuantity: Math.max(10, item.targetStockQty - item.reorderLevel),
          autoReorderEnabled: true,
        })
        .onConflictDoUpdate({
          target: [inventory.storeId, inventory.productId],
          set: {
            reorderLevel: item.reorderLevel,
            targetStockQty: item.targetStockQty,
            updatedAt: new Date(),
          },
        });

      const supplierId = supplierByGroup[item.supplierGroup];
      await db
        .insert(supplierProducts)
        .values({
          storeId,
          supplierId,
          productId: prod!.id,
          costPricePaise: item.costPricePaise,
          minOrderQty: 10,
          isPreferred: true,
        })
        .onConflictDoUpdate({
          target: [supplierProducts.storeId, supplierProducts.supplierId, supplierProducts.productId],
          set: {
            costPricePaise: item.costPricePaise,
            isPreferred: true,
          },
        });

      if (item.aliases.length > 0) {
        await db
          .insert(productAliases)
          .values(
            item.aliases.map((alias) => ({
              storeId,
              productId: prod!.id,
              alias: alias.toLowerCase(),
              language: 'hinglish',
            })),
          )
          .onConflictDoNothing();
      }
    }

    // 4. Upsert key product substitution pairs
    const subPairs: Array<[string, string, number, string]> = [
      ['DM-BISC-005', 'DM-BISC-006', 1, 'Popular chocolate cream biscuit alternative in stock at ₹20'],
      ['DM-BISC-005', 'DM-BISC-004', 2, 'Crisp butter cashew biscuit alternative'],
      ['DM-NOOD-001', 'DM-NOOD-002', 1, 'Popular instant masala noodles alternative'],
      ['DM-NOOD-001', 'DM-NOOD-004', 2, 'Savory curry instant noodles alternative'],
      ['DM-DAIRY-001', 'DM-DAIRY-002', 1, 'Fresh full cream milk alternative'],
      ['DM-BISC-001', 'DM-BISC-002', 1, 'Light crisp tea-time biscuit alternative'],
      ['DM-OIL-001', 'DM-OIL-002', 1, 'Heart-healthy blended cooking oil alternative'],
      ['DM-TEA-001', 'DM-TEA-002', 1, 'Strong Assam leaf tea alternative'],
    ];

    for (const [srcSku, subSku, priority, reason] of subPairs) {
      const srcId = productIdBySku.get(srcSku);
      const subId = productIdBySku.get(subSku);
      if (srcId && subId) {
        await db
          .insert(productSubstitutions)
          .values({
            storeId,
            productId: srcId,
            substituteProductId: subId,
            priority,
            reason,
          })
          .onConflictDoNothing();
      }
    }

    // 5. Safely archive or remove old unseeded products without breaking historical transactions
    const seededSkuSet = new Set(catalog.map((c) => c.sku));
    const storeProducts = await db
      .select({ id: products.id, sku: products.sku, name: products.name })
      .from(products)
      .where(eq(products.storeId, storeId));
    const oldProducts = storeProducts.filter((p) => !seededSkuSet.has(p.sku));

    let archived = 0;
    let removed = 0;

    for (const oldProd of oldProducts) {
      const [[oi], [bi], [poi], [cph]] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(orderItems)
          .where(eq(orderItems.productId, oldProd.id)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(billItems)
          .where(eq(billItems.productId, oldProd.id)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.productId, oldProd.id)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(customerPurchaseHistory)
          .where(eq(customerPurchaseHistory.productId, oldProd.id)),
      ]);

      const isReferenced =
        (oi?.count ?? 0) > 0 ||
        (bi?.count ?? 0) > 0 ||
        (poi?.count ?? 0) > 0 ||
        (cph?.count ?? 0) > 0;

      if (isReferenced) {
        await db
          .update(products)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(products.id, oldProd.id));
        archived++;
      } else {
        await db.delete(lowStockAlerts).where(eq(lowStockAlerts.productId, oldProd.id));
        await db.delete(inventoryMovements).where(eq(inventoryMovements.productId, oldProd.id));
        await db
          .delete(productSubstitutions)
          .where(
            sql`${productSubstitutions.productId} = ${oldProd.id} OR ${productSubstitutions.substituteProductId} = ${oldProd.id}`,
          );
        await db.delete(productAliases).where(eq(productAliases.productId, oldProd.id));
        await db.delete(supplierProducts).where(eq(supplierProducts.productId, oldProd.id));
        await db.delete(inventory).where(eq(inventory.productId, oldProd.id));
        await db.delete(products).where(eq(products.id, oldProd.id));
        removed++;
      }
    }

    const [{ activeCount }] = await db
      .select({ activeCount: sql<number>`count(*)::int` })
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.isActive, true)));

    console.log(
      JSON.stringify(
        {
          ok: true,
          catalogCount: catalog.length,
          categories: uniqueCategories.size,
          inserted,
          updated,
          archived,
          removed,
          totalActiveProducts: activeCount,
        },
        null,
        2,
      ),
    );
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
