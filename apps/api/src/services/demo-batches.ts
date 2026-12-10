import { and, eq, inArray, inventory, inventoryBatches, products, productCategories } from '@dukaanmitra/database';
import { addDaysToDateString, getKolkataTodayDateString } from '@dukaanmitra/shared';
import type { Database } from '@dukaanmitra/database';

type TxOrDb = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

const NEAR_EXPIRY_DEMO_SPECS: Record<
  string,
  { nearQty: number; nearDays: number; futureDays: number }
> = {
  'DM-BISC-002': { nearQty: 8, nearDays: 3, futureDays: 120 },
  'DM-SNCK-006': { nearQty: 6, nearDays: 6, futureDays: 110 },
  'DM-SNCK-008': { nearQty: 6, nearDays: 8, futureDays: 140 },
  'DM-BISC-004': { nearQty: 5, nearDays: 9, futureDays: 150 },
};

const PERISHABLE_PREFIXES = ['DM-BISC-', 'DM-SNCK-', 'DM-NOOD-', 'DM-DAIRY-', 'DM-BEV-'];

function getFutureDaysForSku(sku: string, idx: number): number | null {
  if (sku.startsWith('DM-DAIRY-')) return 25 + (idx % 4) * 5;
  if (PERISHABLE_PREFIXES.some((p) => sku.startsWith(p))) return 90 + (idx % 5) * 20;
  return null; // Non-perishables / staples / personal care / household: no expiry date
}

/**
 * Idempotently populates realistic batch expiry dates for existing inventory
 * while strictly preserving total sellable stock per product.
 * - Only 4 packaged food products get near-expiry batches (+3d, +6d, +8d, +9d) + future batches.
 * - Other perishable packaged foods get comfortable future expiry dates (+25d..+170d).
 * - Non-perishables keep expiryDate = null.
 */
export async function ensureDemoBatchDistribution(
  tx: TxOrDb,
  storeId: string,
  options: { resetDemoSubset?: boolean } = {},
) {
  const today = getKolkataTodayDateString();

  const rows = await tx
    .select({
      productId: products.id,
      sku: products.sku,
      categorySlug: productCategories.slug,
      qty: inventory.quantityOnHand,
    })
    .from(products)
    .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
    .innerJoin(inventory, eq(inventory.productId, products.id))
    .where(and(eq(products.storeId, storeId), eq(products.isActive, true)));

  const existingBatches = await tx
    .select()
    .from(inventoryBatches)
    .where(eq(inventoryBatches.storeId, storeId));

  const batchesByProduct = new Map<string, typeof existingBatches>();
  for (const b of existingBatches) {
    const arr = batchesByProduct.get(b.productId) ?? [];
    arr.push(b);
    batchesByProduct.set(b.productId, arr);
  }

  let updatedProducts = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.qty <= 0) continue;

    const pBatches = batchesByProduct.get(row.productId) ?? [];
    const nearSpec = NEAR_EXPIRY_DEMO_SPECS[row.sku];

    if (nearSpec) {
      const alreadyHasDated = pBatches.some((b) => b.expiryDate !== null && b.quantityAvailable > 0);
      if (alreadyHasDated && !options.resetDemoSubset) {
        continue;
      }

      // Replace only opening/demo batches cleanly so sum(quantityAvailable) === row.qty
      await tx
        .delete(inventoryBatches)
        .where(
          and(
            eq(inventoryBatches.storeId, storeId),
            eq(inventoryBatches.productId, row.productId),
          ),
        );

      const nearQty = Math.min(nearSpec.nearQty, row.qty);
      const futureQty = row.qty - nearQty;

      await tx.insert(inventoryBatches).values({
        storeId,
        productId: row.productId,
        batchNumber: `DEMO-NEAR-${row.sku.slice(-3)}`,
        quantityReceived: nearQty,
        quantityAvailable: nearQty,
        receivedDate: today,
        expiryDate: addDaysToDateString(today, nearSpec.nearDays),
        status: 'active',
        isOpeningStock: false,
      });

      if (futureQty > 0) {
        await tx.insert(inventoryBatches).values({
          storeId,
          productId: row.productId,
          batchNumber: `DEMO-FRESH-${row.sku.slice(-3)}`,
          quantityReceived: futureQty,
          quantityAvailable: futureQty,
          receivedDate: today,
          expiryDate: addDaysToDateString(today, nearSpec.futureDays),
          status: 'active',
          isOpeningStock: false,
        });
      }
      updatedProducts++;
      continue;
    }

    const futureDays = getFutureDaysForSku(row.sku, i);
    if (futureDays === null) {
      // Non-perishable: keep expiryDate = null
      continue;
    }

    // Only convert OPENING-STOCK (expiryDate IS NULL) if product has no dated batches yet
    const hasDated = pBatches.some((b) => b.expiryDate !== null);
    if (hasDated) continue;

    const openingBatchIds = pBatches
      .filter((b) => b.isOpeningStock && b.expiryDate === null && b.quantityAvailable > 0)
      .map((b) => b.id);

    if (openingBatchIds.length > 0) {
      await tx
        .update(inventoryBatches)
        .set({
          expiryDate: addDaysToDateString(today, futureDays),
          batchNumber: `DEMO-STD-${row.sku.slice(-3)}`,
          isOpeningStock: false,
          updatedAt: new Date(),
        })
        .where(inArray(inventoryBatches.id, openingBatchIds));
      updatedProducts++;
    }
  }

  return { updatedProducts };
}
