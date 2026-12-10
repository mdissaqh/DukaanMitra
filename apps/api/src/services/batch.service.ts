import {
  and,
  asc,
  eq,
  sql,
  inventory,
  inventoryBatches,
  inventoryMovements,
  products,
  auditLogs,
  type Database,
} from '@dukaanmitra/database';
import {
  daysUntilExpiryKolkata,
  getKolkataTodayDateString,
} from '@dukaanmitra/shared';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';

type TxOrDb = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

export interface BatchAllocation {
  batchId: string;
  batchNumber: string | null;
  expiryDate: string | null;
  quantityTaken: number;
}

export interface BatchView {
  id: string;
  productId: string;
  batchNumber: string | null;
  quantityReceived: number;
  quantityAvailable: number;
  receivedDate: string;
  expiryDate: string | null;
  costPricePaise: number | null;
  status: string;
  isOpeningStock: boolean;
  daysRemaining: number | null;
  isExpired: boolean;
  isNearExpiry: boolean;
}

export class BatchService {
  constructor(private readonly db: Database) {}

  async listBatches(params: {
    storeId: string;
    productId?: string;
    nearExpiryWindowDays?: number;
    referenceDate?: string;
  }): Promise<BatchView[]> {
    const today = params.referenceDate ?? getKolkataTodayDateString();
    const windowDays = params.nearExpiryWindowDays ?? 10;

    const conditions = [eq(inventoryBatches.storeId, params.storeId)];
    if (params.productId) {
      conditions.push(eq(inventoryBatches.productId, params.productId));
    }

    const rows = await this.db
      .select()
      .from(inventoryBatches)
      .where(and(...conditions))
      .orderBy(
        sql`${inventoryBatches.expiryDate} IS NULL ASC`,
        asc(inventoryBatches.expiryDate),
        asc(inventoryBatches.createdAt),
      );

    return rows.map((r) => {
      const exp = r.expiryDate ? String(r.expiryDate).slice(0, 10) : null;
      const daysRemaining = exp ? daysUntilExpiryKolkata(exp, today) : null;
      const isExpired = daysRemaining !== null && daysRemaining < 0;
      const isNearExpiry =
        daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= windowDays && r.quantityAvailable > 0;

      return {
        id: r.id,
        productId: r.productId,
        batchNumber: r.batchNumber,
        quantityReceived: r.quantityReceived,
        quantityAvailable: r.quantityAvailable,
        receivedDate: String(r.receivedDate).slice(0, 10),
        expiryDate: exp,
        costPricePaise: r.costPricePaise,
        status: isExpired ? 'expired' : r.quantityAvailable <= 0 ? 'depleted' : r.status,
        isOpeningStock: r.isOpeningStock,
        daysRemaining,
        isExpired,
        isNearExpiry,
      };
    });
  }

  /**
   * Synchronizes inventory.quantityOnHand to equal the sum of non-expired active batch quantities.
   */
  async syncInventoryFromBatches(
    tx: TxOrDb,
    params: { storeId: string; productId: string; referenceDate?: string },
  ): Promise<number> {
    const today = params.referenceDate ?? getKolkataTodayDateString();

    const batches = await tx
      .select()
      .from(inventoryBatches)
      .where(
        and(
          eq(inventoryBatches.storeId, params.storeId),
          eq(inventoryBatches.productId, params.productId),
        ),
      );

    let sellableTotal = 0;
    const now = new Date();

    for (const b of batches) {
      const exp = b.expiryDate ? String(b.expiryDate).slice(0, 10) : null;
      const expired = exp !== null && daysUntilExpiryKolkata(exp, today) < 0;

      if (expired && b.status !== 'expired') {
        await tx
          .update(inventoryBatches)
          .set({ status: 'expired', updatedAt: now })
          .where(eq(inventoryBatches.id, b.id));
        if (b.quantityAvailable > 0) {
          await tx.insert(auditLogs).values({
            storeId: params.storeId,
            actorType: 'system',
            actorId: 'system',
            action: 'EXPIRED_STOCK_FLAGGED',
            entityType: 'inventory_batch',
            entityId: b.id,
            metadataJson: {
              productId: params.productId,
              batchNumber: b.batchNumber,
              expiryDate: exp,
              quantityAffected: b.quantityAvailable,
            },
          });
        }
      } else if (!expired && b.quantityAvailable === 0 && b.status !== 'depleted') {
        await tx
          .update(inventoryBatches)
          .set({ status: 'depleted', updatedAt: now })
          .where(eq(inventoryBatches.id, b.id));
      } else if (!expired && b.quantityAvailable > 0) {
        sellableTotal += b.quantityAvailable;
      }
    }

    await tx
      .update(inventory)
      .set({ quantityOnHand: sellableTotal, updatedAt: now })
      .where(and(eq(inventory.storeId, params.storeId), eq(inventory.productId, params.productId)));

    return sellableTotal;
  }

  /**
   * Adds a new inventory batch (e.g. product creation, manual restock, PO receipt)
   * and updates inventory.quantityOnHand + movements.
   */
  async addBatch(params: {
    storeId: string;
    productId: string;
    quantity: number;
    batchNumber?: string;
    receivedDate?: string;
    expiryDate?: string | null;
    costPricePaise?: number;
    isOpeningStock?: boolean;
    reason?: string;
    referenceType?: string;
    referenceId?: string;
    actorId?: string;
    referenceDate?: string;
  }) {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new ValidationError('Batch quantity must be a positive integer');
    }

    const today = params.referenceDate ?? getKolkataTodayDateString();
    const exp = params.expiryDate ? params.expiryDate.slice(0, 10) : null;
    const isExpired = exp !== null && daysUntilExpiryKolkata(exp, today) < 0;

    return this.db.transaction(async (tx) => {
      const [prod] = await tx
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(and(eq(products.storeId, params.storeId), eq(products.id, params.productId)))
        .limit(1);
      if (!prod) throw new NotFoundError('Product not found in store');

      const [batch] = await tx
        .insert(inventoryBatches)
        .values({
          storeId: params.storeId,
          productId: params.productId,
          batchNumber:
            params.batchNumber?.trim() ||
            `B-${Date.now().toString(36).toUpperCase().slice(-6)}`,
          quantityReceived: params.quantity,
          quantityAvailable: params.quantity,
          receivedDate: params.receivedDate ?? today,
          expiryDate: exp,
          costPricePaise: params.costPricePaise ?? null,
          status: isExpired ? 'expired' : 'active',
          isOpeningStock: params.isOpeningStock ?? false,
        })
        .returning();

      const balanceAfter = await this.syncInventoryFromBatches(tx, {
        storeId: params.storeId,
        productId: params.productId,
        referenceDate: today,
      });

      if (!isExpired) {
        await tx.insert(inventoryMovements).values({
          storeId: params.storeId,
          productId: params.productId,
          deltaQuantity: params.quantity,
          balanceAfter,
          reason: params.reason ?? 'restock',
          referenceType: params.referenceType ?? 'inventory_batch',
          referenceId: params.referenceId ?? batch!.id,
        });
      }

      return { batch: batch!, balanceAfter };
    });
  }

  /**
   * FEFO (First Expiry, First Out) allocation inside an active DB transaction.
   * - Locks batches FOR UPDATE to prevent concurrent overselling.
   * - Excludes expired batches (expiryDate < today).
   * - Consumes earliest expiryDate first, then non-expiring/opening-stock (expiryDate IS NULL).
   */
  async allocateBatchesFEFO(
    tx: TxOrDb,
    params: {
      storeId: string;
      productId: string;
      quantity: number;
      referenceDate?: string;
    },
  ): Promise<{ allocations: BatchAllocation[]; remainingSellable: number }> {
    const today = params.referenceDate ?? getKolkataTodayDateString();

    const batches = await tx
      .select()
      .from(inventoryBatches)
      .where(
        and(
          eq(inventoryBatches.storeId, params.storeId),
          eq(inventoryBatches.productId, params.productId),
        ),
      )
      .orderBy(
        sql`${inventoryBatches.expiryDate} IS NULL ASC`,
        asc(inventoryBatches.expiryDate),
        asc(inventoryBatches.createdAt),
      )
      .for('update');

    // Legacy safety: if product has no batch rows at all, fall back to inventory.quantityOnHand
    if (batches.length === 0) {
      return { allocations: [], remainingSellable: -1 };
    }

    const sellable = batches.filter((b) => {
      if (b.quantityAvailable <= 0) return false;
      const exp = b.expiryDate ? String(b.expiryDate).slice(0, 10) : null;
      if (exp !== null && daysUntilExpiryKolkata(exp, today) < 0) return false;
      return b.status === 'active';
    });

    const totalSellable = sellable.reduce((s, b) => s + b.quantityAvailable, 0);
    if (totalSellable < params.quantity) {
      throw new ConflictError(
        `Insufficient non-expired stock: requested ${params.quantity}, available ${totalSellable}`,
      );
    }

    let remaining = params.quantity;
    const allocations: BatchAllocation[] = [];
    const now = new Date();

    for (const batch of sellable) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, batch.quantityAvailable);
      const nextAvail = batch.quantityAvailable - take;

      await tx
        .update(inventoryBatches)
        .set({
          quantityAvailable: nextAvail,
          status: nextAvail === 0 ? 'depleted' : 'active',
          updatedAt: now,
        })
        .where(eq(inventoryBatches.id, batch.id));

      allocations.push({
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        expiryDate: batch.expiryDate ? String(batch.expiryDate).slice(0, 10) : null,
        quantityTaken: take,
      });
      remaining -= take;
    }

    const remainingSellable = await this.syncInventoryFromBatches(tx, {
      storeId: params.storeId,
      productId: params.productId,
      referenceDate: today,
    });

    return { allocations, remainingSellable };
  }
}
