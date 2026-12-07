import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from '../db/index.ts';
import {
  orders,
  orderItems,
  products,
  stockMovements,
} from '../db/schema.ts';
import {
  computeCurrentStock,
  computeStockStatus,
  computeStockValueCents,
  type MovementType,
  type OrderItemRecord,
  type OrderRecord,
  type OrderStatus,
  type OrderType,
  type ProductRecord,
  type StockMovementRecord,
  type WorkspaceSnapshot,
} from '../types/inventory.ts';
import { AppError } from './errors.ts';
import {
  deleteSupabaseItem,
  fetchSupabaseItemBySku,
  fetchSupabaseItems,
  insertSupabaseItem,
  isSupabaseConfigured,
  updateSupabaseItem,
} from './supabaseInventory.ts';
import {
  createOrderSupabase,
  createProductSupabase,
  deleteOrderSupabase,
  getWorkspaceSnapshotSupabase,
  processDraftOrderSupabase,
  recordMovementSupabase,
  reverseMovementSupabase,
  seedSampleWorkspaceSupabase,
  setProductArchivedSupabase,
  updateOrderSupabase,
  updateProductSupabase,
} from './supabaseStore.ts';

export { AppError };

function mapProductRow(row: typeof products.$inferSelect): ProductRecord {
  const currentStock = computeCurrentStock(
    row.openingStock,
    row.stockIn,
    row.stockOut
  );
  const stockValueCents = computeStockValueCents(currentStock, row.unitCostCents);
  const status = computeStockStatus(currentStock, row.reorderLevel);
  return {
    id: row.id,
    userUid: row.userUid,
    sku: row.sku,
    name: row.name,
    category: row.category,
    section: row.section ?? null,
    equipment: row.equipment ?? null,
    unit: row.unit ?? null,
    storageCondition: row.storageCondition ?? null,
    brandName: row.brandName ?? null,
    supplier: row.supplier ?? null,
    expiryTracking: row.expiryTracking ?? null,
    expiryDate: row.expiryDate ?? null,
    openingStock: row.openingStock,
    stockIn: row.stockIn,
    stockOut: row.stockOut,
    reorderLevel: row.reorderLevel,
    maximumStock: row.maximumStock ?? null,
    unitCostCents: row.unitCostCents,
    archived: row.archived,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    currentStock,
    stockValueCents,
    status,
  };
}

function formatCode(prefix: string, num: number): string {
  return `${prefix}${String(num).padStart(4, '0')}`;
}

async function syncSupabaseProducts(userUid: string): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const sbItems = await fetchSupabaseItems();
  await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(products)
      .where(eq(products.userUid, userUid));

    const existingBySku = new Map(
      existingRows.map((row) => [row.sku.toLowerCase(), row])
    );

    for (const item of sbItems) {
      const sku = item.item_id.trim();
      if (!sku) continue;
      const name = (item.item_name || sku).trim();
      const category = (item.category || 'General').trim();
      const section = item.section?.trim() || null;
      const equipment = item.equipment?.trim() || null;
      const unit = item.unit?.trim() || null;
      const storageCondition = item.storage_condition?.trim() || null;
      const brandName = item.brand_name?.trim() || null;
      const supplier = item.supplier?.trim() || null;
      const expiryTracking = item.expiry_tracking?.trim() || null;
      const expiryDate = item.expiry_date?.trim() || null;
      const reorderLevel = Math.max(0, Math.round(item.minimum_stock ?? 0));
      const maximumStock =
        item.maximum_stock !== null && item.maximum_stock !== undefined
          ? Math.max(0, Math.round(item.maximum_stock))
          : null;
      const unitCostCents = Math.max(
        0,
        Math.round(Number(item.unit_price ?? 0) * 100)
      );
      const archived = item.status === 'Archived' || item.status === 'No';
      const closing = Math.max(0, Math.round(item.closing_stock ?? 0));
      const used = Math.max(0, Math.round(item.usage_stock ?? 0));
      const amt = Math.max(0, Math.round(item.amount ?? 0));

      const existing = existingBySku.get(sku.toLowerCase());
      if (!existing) {
        const openingStock =
          amt - used === closing ? amt : closing + used;
        await tx.insert(products).values({
          userUid,
          sku,
          name,
          category,
          section,
          equipment,
          unit,
          storageCondition,
          brandName,
          supplier,
          expiryTracking,
          expiryDate,
          openingStock,
          stockIn: 0,
          stockOut: used,
          reorderLevel,
          maximumStock,
          unitCostCents,
          archived,
        });
      } else {
        const localCurrent = computeCurrentStock(
          existing.openingStock,
          existing.stockIn,
          existing.stockOut
        );
        const nextOpeningStock =
          localCurrent !== closing
            ? Math.max(0, closing + existing.stockOut - existing.stockIn)
            : existing.openingStock;

        const changed =
          existing.sku !== sku ||
          existing.name !== name ||
          existing.category !== category ||
          (existing.section ?? null) !== section ||
          (existing.equipment ?? null) !== equipment ||
          (existing.unit ?? null) !== unit ||
          (existing.storageCondition ?? null) !== storageCondition ||
          (existing.brandName ?? null) !== brandName ||
          (existing.supplier ?? null) !== supplier ||
          (existing.expiryTracking ?? null) !== expiryTracking ||
          (existing.expiryDate ?? null) !== expiryDate ||
          existing.reorderLevel !== reorderLevel ||
          (existing.maximumStock ?? null) !== maximumStock ||
          existing.unitCostCents !== unitCostCents ||
          existing.archived !== archived ||
          existing.openingStock !== nextOpeningStock;

        if (changed) {
          await tx
            .update(products)
            .set({
              sku,
              name,
              category,
              section,
              equipment,
              unit,
              storageCondition,
              brandName,
              supplier,
              expiryTracking,
              expiryDate,
              openingStock: nextOpeningStock,
              reorderLevel,
              maximumStock,
              unitCostCents,
              archived,
              updatedAt: new Date(),
            })
            .where(
              and(eq(products.id, existing.id), eq(products.userUid, userUid))
            );
        }
      }
    }

    // Remove or archive products that were deleted directly from Supabase
    const sbSkuSet = new Set(
      sbItems.map((item) => item.item_id.trim().toLowerCase()).filter(Boolean)
    );

    for (const existing of existingRows) {
      if (!sbSkuSet.has(existing.sku.toLowerCase())) {
        const referencedByOrders = await tx
          .select({ id: orderItems.id })
          .from(orderItems)
          .where(
            and(
              eq(orderItems.productId, existing.id),
              eq(orderItems.userUid, userUid)
            )
          )
          .limit(1);

        if (referencedByOrders.length > 0) {
          if (!existing.archived) {
            await tx
              .update(products)
              .set({ archived: true, updatedAt: new Date() })
              .where(
                and(eq(products.id, existing.id), eq(products.userUid, userUid))
              );
          }
        } else {
          await tx
            .delete(products)
            .where(
              and(eq(products.id, existing.id), eq(products.userUid, userUid))
            );
        }
      }
    }
  });
}

async function syncSupabaseStockChange(
  sku: string,
  type: MovementType,
  quantity: number,
  nextCurrentStock: number,
  fallbackAmount: number,
  fallbackUsage: number
): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const sbItem = await fetchSupabaseItemBySku(sku);
  if (!sbItem) return;

  const nextAmount =
    type === 'IN'
      ? (sbItem.amount ?? fallbackAmount) + quantity
      : (sbItem.amount ?? fallbackAmount);
  const nextUsage =
    type === 'OUT'
      ? (sbItem.usage_stock ?? fallbackUsage) + quantity
      : (sbItem.usage_stock ?? fallbackUsage);

  await updateSupabaseItem(sku, {
    amount: nextAmount,
    usage_stock: nextUsage,
    closing_stock: nextCurrentStock,
  });
}

export async function getWorkspaceSnapshot(
  userUid: string
): Promise<WorkspaceSnapshot> {
  if (!isCloudSqlConfigured()) {
    return getWorkspaceSnapshotSupabase(userUid);
  }
  try {
    await syncSupabaseProducts(userUid);

    const [productRows, movementRows, orderRows, orderItemRows] =
      await Promise.all([
        db
          .select()
          .from(products)
          .where(eq(products.userUid, userUid))
          .orderBy(asc(products.id)),
        db
          .select()
          .from(stockMovements)
          .where(eq(stockMovements.userUid, userUid))
          .orderBy(desc(stockMovements.movementDate), desc(stockMovements.id)),
        db
          .select()
          .from(orders)
          .where(eq(orders.userUid, userUid))
          .orderBy(desc(orders.orderDate), desc(orders.id)),
        db
          .select()
          .from(orderItems)
          .where(eq(orderItems.userUid, userUid))
          .orderBy(asc(orderItems.id)),
      ]);

    const productMap = new Map<number, typeof products.$inferSelect>();
    for (const p of productRows) {
      productMap.set(p.id, p);
    }

    const mappedProducts = productRows.map(mapProductRow);

    const mappedMovements: StockMovementRecord[] = movementRows.map((m) => {
      const prod = productMap.get(m.productId);
      return {
        id: m.id,
        movementCode: m.movementCode,
        userUid: m.userUid,
        productId: m.productId,
        productSku: prod?.sku ?? 'UNKNOWN',
        productName: prod?.name ?? 'Unknown Product',
        type: m.type as MovementType,
        quantity: m.quantity,
        unitCostCents: m.unitCostCents,
        totalValueCents: m.quantity * m.unitCostCents,
        movementDate: m.movementDate,
        reference: m.reference,
        notes: m.notes,
        reversedMovementId: m.reversedMovementId,
        isReversed: m.isReversed,
        orderId: m.orderId,
        createdAt: m.createdAt.toISOString(),
      };
    });

    const itemsByOrder = new Map<number, OrderItemRecord[]>();
    for (const item of orderItemRows) {
      const prod = productMap.get(item.productId);
      const mappedItem: OrderItemRecord = {
        id: item.id,
        orderId: item.orderId,
        productId: item.productId,
        productSku: prod?.sku ?? 'UNKNOWN',
        productName: prod?.name ?? 'Unknown Product',
        productSupplier: prod?.supplier ?? null,
        productCategory: prod?.category ?? 'General',
        productSection: prod?.section ?? null,
        quantity: item.quantity,
        unitCostCents: item.unitCostCents,
        lineTotalCents: item.quantity * item.unitCostCents,
      };
      const existingList = itemsByOrder.get(item.orderId) ?? [];
      existingList.push(mappedItem);
      itemsByOrder.set(item.orderId, existingList);
    }

    const mappedOrders: OrderRecord[] = orderRows.map((o) => {
      const items = itemsByOrder.get(o.id) ?? [];
      const totalAmountCents = items.reduce(
        (sum, item) => sum + item.lineTotalCents,
        0
      );
      const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        userUid: o.userUid,
        orderType: o.orderType as OrderType,
        partyName: o.partyName,
        orderDate: o.orderDate,
        status: o.status as OrderStatus,
        notes: o.notes,
        processedAt: o.processedAt ? o.processedAt.toISOString() : null,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
        totalAmountCents,
        totalUnits,
        items,
      };
    });

    return {
      products: mappedProducts,
      movements: mappedMovements,
      orders: mappedOrders,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to fetch workspace snapshot:', error);
    throw new Error('Failed to load workspace data.', { cause: error });
  }
}

export interface ProductInput {
  sku: string;
  name: string;
  category: string;
  section?: string | null;
  equipment?: string | null;
  unit?: string | null;
  storageCondition?: string | null;
  brandName?: string | null;
  supplier?: string | null;
  expiryTracking?: string | null;
  expiryDate?: string | null;
  openingStock: number;
  reorderLevel: number;
  maximumStock?: number | null;
  unitCostCents: number;
}

function validateProductInput(input: ProductInput) {
  const sku = input.sku?.trim();
  const name = input.name?.trim();
  const category = input.category?.trim();
  const section = input.section?.trim() || null;
  const equipment = input.equipment?.trim() || null;
  const unit = input.unit?.trim() || null;
  const storageCondition = input.storageCondition?.trim() || null;
  const brandName = input.brandName?.trim() || null;
  const supplier = input.supplier?.trim() || null;
  const expiryTracking = input.expiryTracking?.trim() || null;
  const expiryDate = input.expiryDate?.trim() || null;
  const maximumStock =
    input.maximumStock !== null &&
    input.maximumStock !== undefined &&
    Number.isFinite(input.maximumStock)
      ? input.maximumStock
      : null;

  if (!sku || sku.length > 64) {
    throw new AppError(400, 'Unique Item ID / SKU is required and must be 64 characters or less.');
  }
  if (!name || name.length > 140) {
    throw new AppError(
      400,
      'Item name is required and must be 140 characters or less.'
    );
  }
  if (!category || category.length > 80) {
    throw new AppError(
      400,
      'Category is required and must be 80 characters or less.'
    );
  }
  if (!Number.isInteger(input.openingStock) || input.openingStock < 0) {
    throw new AppError(
      400,
      'Opening stock must be a whole number of 0 or greater.'
    );
  }
  if (!Number.isInteger(input.reorderLevel) || input.reorderLevel < 0) {
    throw new AppError(
      400,
      'Minimum stock / reorder level is required and must be a whole number of 0 or greater.'
    );
  }
  if (
    maximumStock !== null &&
    (!Number.isInteger(maximumStock) || maximumStock < 0)
  ) {
    throw new AppError(
      400,
      'Maximum stock must be a whole number of 0 or greater.'
    );
  }
  if (
    maximumStock !== null &&
    maximumStock > 0 &&
    maximumStock < input.reorderLevel
  ) {
    throw new AppError(
      400,
      'Maximum stock must be greater than or equal to Minimum stock.'
    );
  }
  if (!Number.isInteger(input.unitCostCents) || input.unitCostCents < 0) {
    throw new AppError(400, 'Unit price must be 0 or greater.');
  }

  return {
    sku,
    name,
    category,
    section,
    equipment,
    unit,
    storageCondition,
    brandName,
    supplier,
    expiryTracking,
    expiryDate,
    maximumStock,
  };
}

export async function createProduct(
  userUid: string,
  input: ProductInput
): Promise<ProductRecord> {
  if (!isCloudSqlConfigured()) {
    return createProductSupabase(userUid, input);
  }
  const {
    sku,
    name,
    category,
    section,
    equipment,
    unit,
    storageCondition,
    brandName,
    supplier,
    expiryTracking,
    expiryDate,
    maximumStock,
  } = validateProductInput(input);

  let insertedInSupabase = false;
  try {
    if (isSupabaseConfigured()) {
      const existingSb = await fetchSupabaseItemBySku(sku);
      if (existingSb) {
        throw new AppError(
          409,
          `Duplicate SKU / Product ID: "${sku}" already exists in Supabase. SKU / Product ID must be unique.`
        );
      }
    }

    return await db.transaction(async (tx) => {
      const duplicate = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.userUid, userUid),
            sql`lower(${products.sku}) = lower(${sku})`
          )
        );

      if (duplicate.length > 0) {
        throw new AppError(
          409,
          `Duplicate SKU / Product ID: "${sku}" already exists in your inventory. SKU / Product ID must be unique.`
        );
      }

      if (isSupabaseConfigured()) {
        await insertSupabaseItem({
          item_id: sku,
          item_name: name,
          category,
          section,
          equipment,
          unit,
          storage_condition: storageCondition,
          brand_name: brandName,
          supplier,
          expiry_tracking: expiryTracking,
          expiry_date: expiryDate,
          amount: input.openingStock,
          usage_stock: 0,
          closing_stock: input.openingStock,
          minimum_stock: input.reorderLevel,
          maximum_stock: maximumStock,
          unit_price: Number((input.unitCostCents / 100).toFixed(2)),
          status: 'Yes',
        });
        insertedInSupabase = true;
      }

      const [created] = await tx
        .insert(products)
        .values({
          userUid,
          sku,
          name,
          category,
          section,
          equipment,
          unit,
          storageCondition,
          brandName,
          supplier,
          expiryTracking,
          expiryDate,
          openingStock: input.openingStock,
          stockIn: 0,
          stockOut: 0,
          reorderLevel: input.reorderLevel,
          maximumStock,
          unitCostCents: input.unitCostCents,
          archived: false,
        })
        .returning();

      return mapProductRow(created);
    });
  } catch (error) {
    if (insertedInSupabase) {
      await deleteSupabaseItem(sku).catch((cleanupErr) =>
        console.error('Failed to clean up Supabase item on rollback:', cleanupErr)
      );
    }
    if (error instanceof AppError) throw error;
    console.error('Failed to create product:', error);
    throw new Error('Failed to create product.', { cause: error });
  }
}

export async function updateProduct(
  userUid: string,
  productId: number,
  input: ProductInput
): Promise<ProductRecord> {
  if (!isCloudSqlConfigured()) {
    return updateProductSupabase(userUid, productId, input);
  }
  const {
    sku,
    name,
    category,
    section,
    equipment,
    unit,
    storageCondition,
    brandName,
    supplier,
    expiryTracking,
    expiryDate,
    maximumStock,
  } = validateProductInput(input);

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, productId), eq(products.userUid, userUid)))
        .for('update');

      if (!existing) {
        throw new AppError(404, 'Product not found in your workspace.');
      }

      const duplicate = await tx
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.userUid, userUid),
            sql`lower(${products.sku}) = lower(${sku})`
          )
        );

      if (duplicate.some((d) => d.id !== productId)) {
        throw new AppError(
          409,
          `Duplicate SKU / Product ID: "${sku}" is already used by another product. SKU / Product ID must be unique.`
        );
      }

      const projectedBalance = computeCurrentStock(
        input.openingStock,
        existing.stockIn,
        existing.stockOut
      );
      if (projectedBalance < 0) {
        throw new AppError(
          400,
          `Opening stock cannot be reduced to ${input.openingStock} because existing movements (${existing.stockIn} in, ${existing.stockOut} out) would result in negative stock (${projectedBalance}).`
        );
      }

      const [updated] = await tx
        .update(products)
        .set({
          sku,
          name,
          category,
          section,
          equipment,
          unit,
          storageCondition,
          brandName,
          supplier,
          expiryTracking,
          expiryDate,
          openingStock: input.openingStock,
          reorderLevel: input.reorderLevel,
          maximumStock,
          unitCostCents: input.unitCostCents,
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, productId), eq(products.userUid, userUid)))
        .returning();

      if (isSupabaseConfigured()) {
        await updateSupabaseItem(existing.sku, {
          item_id: sku,
          item_name: name,
          category,
          section,
          equipment,
          unit,
          storage_condition: storageCondition,
          brand_name: brandName,
          supplier,
          expiry_tracking: expiryTracking,
          expiry_date: expiryDate,
          closing_stock: projectedBalance,
          minimum_stock: input.reorderLevel,
          maximum_stock: maximumStock,
          unit_price: Number((input.unitCostCents / 100).toFixed(2)),
        });
      }

      return mapProductRow(updated);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update product:', error);
    throw new Error('Failed to update product.', { cause: error });
  }
}

export async function setProductArchived(
  userUid: string,
  productId: number,
  archived: boolean
): Promise<ProductRecord> {
  if (!isCloudSqlConfigured()) {
    return setProductArchivedSupabase(userUid, productId, archived);
  }
  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(products)
        .set({ archived, updatedAt: new Date() })
        .where(and(eq(products.id, productId), eq(products.userUid, userUid)))
        .returning();

      if (!updated) {
        throw new AppError(404, 'Product not found in your workspace.');
      }

      if (isSupabaseConfigured()) {
        await updateSupabaseItem(updated.sku, {
          status: archived ? 'Archived' : 'Yes',
        });
      }

      return mapProductRow(updated);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update product archive status:', error);
    throw new Error('Failed to update archive status.', { cause: error });
  }
}

export interface MovementInput {
  productId: number;
  type: MovementType;
  quantity: number;
  movementDate: string;
  reference?: string;
  notes?: string;
  idempotencyKey?: string;
}

export async function recordMovement(
  userUid: string,
  input: MovementInput
): Promise<StockMovementRecord> {
  if (!isCloudSqlConfigured()) {
    return recordMovementSupabase(userUid, input);
  }
  if (input.type !== 'IN' && input.type !== 'OUT') {
    throw new AppError(400, 'Movement type must be IN or OUT.');
  }
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new AppError(
      400,
      'Quantity must be a positive whole number greater than 0.'
    );
  }
  const dateStr = input.movementDate?.trim();
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new AppError(400, 'Valid date (YYYY-MM-DD) is required.');
  }

  const reference = (input.reference ?? '').trim().slice(0, 120);
  const notes = (input.notes ?? '').trim().slice(0, 500);
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  try {
    return await db.transaction(async (tx) => {
      if (idempotencyKey) {
        const [existingMovement] = await tx
          .select()
          .from(stockMovements)
          .where(
            and(
              eq(stockMovements.userUid, userUid),
              eq(stockMovements.idempotencyKey, idempotencyKey)
            )
          );
        if (existingMovement) {
          const [prod] = await tx
            .select()
            .from(products)
            .where(eq(products.id, existingMovement.productId));
          return {
            id: existingMovement.id,
            movementCode: existingMovement.movementCode,
            userUid: existingMovement.userUid,
            productId: existingMovement.productId,
            productSku: prod?.sku ?? 'UNKNOWN',
            productName: prod?.name ?? 'Unknown Product',
            type: existingMovement.type as MovementType,
            quantity: existingMovement.quantity,
            unitCostCents: existingMovement.unitCostCents,
            totalValueCents:
              existingMovement.quantity * existingMovement.unitCostCents,
            movementDate: existingMovement.movementDate,
            reference: existingMovement.reference,
            notes: existingMovement.notes,
            reversedMovementId: existingMovement.reversedMovementId,
            isReversed: existingMovement.isReversed,
            orderId: existingMovement.orderId,
            createdAt: existingMovement.createdAt.toISOString(),
          };
        }
      }

      const [product] = await tx
        .select()
        .from(products)
        .where(
          and(eq(products.id, input.productId), eq(products.userUid, userUid))
        )
        .for('update');

      if (!product) {
        throw new AppError(404, 'Product not found in your workspace.');
      }
      if (product.archived) {
        throw new AppError(
          400,
          `Cannot record stock movement for archived product "${product.name}".`
        );
      }

      const currentStock = computeCurrentStock(
        product.openingStock,
        product.stockIn,
        product.stockOut
      );

      if (input.type === 'OUT' && currentStock - input.quantity < 0) {
        throw new AppError(
          400,
          `Insufficient stock for ${product.name} (${product.sku}). Available: ${currentStock}, requested Stock Out: ${input.quantity}.`
        );
      }

      const nextStockIn =
        input.type === 'IN' ? product.stockIn + input.quantity : product.stockIn;
      const nextStockOut =
        input.type === 'OUT'
          ? product.stockOut + input.quantity
          : product.stockOut;
      const nextCurrentStock = computeCurrentStock(
        product.openingStock,
        nextStockIn,
        nextStockOut
      );

      await tx
        .update(products)
        .set({
          stockIn: nextStockIn,
          stockOut: nextStockOut,
          updatedAt: new Date(),
        })
        .where(
          and(eq(products.id, product.id), eq(products.userUid, userUid))
        );

      const countRes = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockMovements)
        .where(eq(stockMovements.userUid, userUid));
      const nextNum = (countRes[0]?.count ?? 0) + 1;
      const movementCode = formatCode('T', nextNum);

      const [inserted] = await tx
        .insert(stockMovements)
        .values({
          movementCode,
          userUid,
          productId: product.id,
          type: input.type,
          quantity: input.quantity,
          unitCostCents: product.unitCostCents,
          movementDate: dateStr,
          reference,
          notes,
          reversedMovementId: null,
          isReversed: false,
          orderId: null,
          idempotencyKey,
        })
        .returning();

      await syncSupabaseStockChange(
        product.sku,
        input.type,
        input.quantity,
        nextCurrentStock,
        product.openingStock + product.stockIn,
        product.stockOut
      );

      return {
        id: inserted.id,
        movementCode: inserted.movementCode,
        userUid: inserted.userUid,
        productId: inserted.productId,
        productSku: product.sku,
        productName: product.name,
        type: inserted.type as MovementType,
        quantity: inserted.quantity,
        unitCostCents: inserted.unitCostCents,
        totalValueCents: inserted.quantity * inserted.unitCostCents,
        movementDate: inserted.movementDate,
        reference: inserted.reference,
        notes: inserted.notes,
        reversedMovementId: inserted.reversedMovementId,
        isReversed: inserted.isReversed,
        orderId: inserted.orderId,
        createdAt: inserted.createdAt.toISOString(),
      };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to record movement:', error);
    throw new Error('Failed to record stock movement.', { cause: error });
  }
}

export async function reverseMovement(
  userUid: string,
  movementId: number,
  notesInput?: string
): Promise<StockMovementRecord> {
  if (!isCloudSqlConfigured()) {
    return reverseMovementSupabase(userUid, movementId, notesInput);
  }
  const today = new Date().toISOString().slice(0, 10);
  const customNotes = (notesInput ?? '').trim().slice(0, 400);

  try {
    return await db.transaction(async (tx) => {
      const [original] = await tx
        .select()
        .from(stockMovements)
        .where(
          and(
            eq(stockMovements.id, movementId),
            eq(stockMovements.userUid, userUid)
          )
        )
        .for('update');

      if (!original) {
        throw new AppError(404, 'Transaction not found in your workspace.');
      }
      if (original.isReversed) {
        throw new AppError(
          409,
          `Transaction ${original.movementCode} has already been reversed.`
        );
      }
      if (original.reversedMovementId !== null) {
        throw new AppError(
          400,
          'A reversing correction entry cannot itself be reversed.'
        );
      }

      const [product] = await tx
        .select()
        .from(products)
        .where(
          and(
            eq(products.id, original.productId),
            eq(products.userUid, userUid)
          )
        )
        .for('update');

      if (!product) {
        throw new AppError(404, 'Associated product not found.');
      }

      const reverseType: MovementType = original.type === 'IN' ? 'OUT' : 'IN';
      const currentStock = computeCurrentStock(
        product.openingStock,
        product.stockIn,
        product.stockOut
      );

      if (reverseType === 'OUT' && currentStock - original.quantity < 0) {
        throw new AppError(
          400,
          `Cannot reverse ${original.movementCode}: removing ${original.quantity} units of ${product.name} would make stock negative (current stock: ${currentStock}).`
        );
      }

      const nextStockIn =
        reverseType === 'IN'
          ? product.stockIn + original.quantity
          : product.stockIn;
      const nextStockOut =
        reverseType === 'OUT'
          ? product.stockOut + original.quantity
          : product.stockOut;
      const nextCurrentStock = computeCurrentStock(
        product.openingStock,
        nextStockIn,
        nextStockOut
      );

      await tx
        .update(products)
        .set({
          stockIn: nextStockIn,
          stockOut: nextStockOut,
          updatedAt: new Date(),
        })
        .where(
          and(eq(products.id, product.id), eq(products.userUid, userUid))
        );

      await tx
        .update(stockMovements)
        .set({ isReversed: true })
        .where(
          and(
            eq(stockMovements.id, original.id),
            eq(stockMovements.userUid, userUid)
          )
        );

      const countRes = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stockMovements)
        .where(eq(stockMovements.userUid, userUid));
      const nextNum = (countRes[0]?.count ?? 0) + 1;
      const movementCode = formatCode('T', nextNum);

      const [reversal] = await tx
        .insert(stockMovements)
        .values({
          movementCode,
          userUid,
          productId: product.id,
          type: reverseType,
          quantity: original.quantity,
          unitCostCents: original.unitCostCents,
          movementDate: today,
          reference: `REV-${original.movementCode}`,
          notes:
            customNotes ||
            `Reversal correction for ${original.movementCode} (${original.type === 'IN' ? 'Stock In' : 'Stock Out'} ${original.quantity})`,
          reversedMovementId: original.id,
          isReversed: false,
          orderId: original.orderId,
          idempotencyKey: `reversal-${original.id}`,
        })
        .returning();

      await syncSupabaseStockChange(
        product.sku,
        reverseType,
        original.quantity,
        nextCurrentStock,
        product.openingStock + product.stockIn,
        product.stockOut
      );

      return {
        id: reversal.id,
        movementCode: reversal.movementCode,
        userUid: reversal.userUid,
        productId: reversal.productId,
        productSku: product.sku,
        productName: product.name,
        type: reversal.type as MovementType,
        quantity: reversal.quantity,
        unitCostCents: reversal.unitCostCents,
        totalValueCents: reversal.quantity * reversal.unitCostCents,
        movementDate: reversal.movementDate,
        reference: reversal.reference,
        notes: reversal.notes,
        reversedMovementId: reversal.reversedMovementId,
        isReversed: reversal.isReversed,
        orderId: reversal.orderId,
        createdAt: reversal.createdAt.toISOString(),
      };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to reverse movement:', error);
    throw new Error('Failed to reverse movement.', { cause: error });
  }
}

export interface OrderLineInput {
  productId: number;
  quantity: number;
  unitCostCents: number;
}

export interface OrderInput {
  orderType: OrderType;
  partyName: string;
  orderDate: string;
  notes?: string;
  items: OrderLineInput[];
  saveAsDraft?: boolean;
}

function validateOrderInput(input: OrderInput) {
  if (input.orderType !== 'SALES' && input.orderType !== 'PURCHASE') {
    throw new AppError(400, 'Order type must be SALES or PURCHASE.');
  }
  const partyName = input.partyName?.trim();
  if (!partyName || partyName.length > 140) {
    throw new AppError(
      400,
      `${input.orderType === 'SALES' ? 'Customer' : 'Supplier'} name is required.`
    );
  }
  const orderDate = input.orderDate?.trim();
  if (!orderDate || !/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) {
    throw new AppError(400, 'Valid order date (YYYY-MM-DD) is required.');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new AppError(400, 'At least one product line item is required.');
  }
  for (const item of input.items) {
    if (!Number.isInteger(item.productId) || item.productId <= 0) {
      throw new AppError(400, 'Every line item must select a valid product.');
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new AppError(
        400,
        'Every line item quantity must be a whole number greater than 0.'
      );
    }
    if (!Number.isInteger(item.unitCostCents) || item.unitCostCents < 0) {
      throw new AppError(400, 'Unit cost must be 0 or greater.');
    }
  }
  return {
    partyName,
    orderDate,
    notes: (input.notes ?? '').trim().slice(0, 500),
  };
}

async function executeOrderFulfillmentInTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userUid: string,
  orderId: number
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  const [order] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userUid, userUid)))
    .for('update');

  if (!order) {
    throw new AppError(404, 'Order not found in your workspace.');
  }

  if (order.status !== 'DRAFT') {
    return { orderId: order.id, alreadyProcessed: true };
  }

  const items = await tx
    .select()
    .from(orderItems)
    .where(
      and(eq(orderItems.orderId, order.id), eq(orderItems.userUid, userUid))
    )
    .orderBy(asc(orderItems.id));

  if (items.length === 0) {
    throw new AppError(400, 'Cannot process an order with no line items.');
  }

  const distinctProductIds = Array.from(
    new Set(items.map((item) => item.productId))
  ).sort((a, b) => a - b);

  const lockedProducts = await tx
    .select()
    .from(products)
    .where(
      and(
        eq(products.userUid, userUid),
        inArray(products.id, distinctProductIds)
      )
    )
    .orderBy(asc(products.id))
    .for('update');

  const productMap = new Map<number, typeof products.$inferSelect>();
  for (const p of lockedProducts) {
    productMap.set(p.id, p);
  }

  const qtyByProduct = new Map<number, number>();
  for (const item of items) {
    const prod = productMap.get(item.productId);
    if (!prod) {
      throw new AppError(404, 'One or more products in this order no longer exist.');
    }
    if (prod.archived) {
      throw new AppError(
        400,
        `Cannot process order because "${prod.name}" is archived.`
      );
    }
    qtyByProduct.set(
      item.productId,
      (qtyByProduct.get(item.productId) ?? 0) + item.quantity
    );
  }

  const movementType: MovementType =
    order.orderType === 'SALES' ? 'OUT' : 'IN';

  if (movementType === 'OUT') {
    for (const [productId, totalQty] of qtyByProduct.entries()) {
      const prod = productMap.get(productId)!;
      const available = computeCurrentStock(
        prod.openingStock,
        prod.stockIn,
        prod.stockOut
      );
      if (available - totalQty < 0) {
        throw new AppError(
          400,
          `Insufficient stock for ${prod.name} (${prod.sku}). Available: ${available}, required by sales order: ${totalQty}.`
        );
      }
    }
  }

  for (const [productId, totalQty] of qtyByProduct.entries()) {
    const prod = productMap.get(productId)!;
    const nextStockIn =
      movementType === 'IN' ? prod.stockIn + totalQty : prod.stockIn;
    const nextStockOut =
      movementType === 'OUT' ? prod.stockOut + totalQty : prod.stockOut;
    const nextCurrentStock = computeCurrentStock(
      prod.openingStock,
      nextStockIn,
      nextStockOut
    );

    await tx
      .update(products)
      .set({
        stockIn: nextStockIn,
        stockOut: nextStockOut,
        updatedAt: new Date(),
      })
      .where(and(eq(products.id, productId), eq(products.userUid, userUid)));

    await syncSupabaseStockChange(
      prod.sku,
      movementType,
      totalQty,
      nextCurrentStock,
      prod.openingStock + prod.stockIn,
      prod.stockOut
    );
  }

  const countRes = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(stockMovements)
    .where(eq(stockMovements.userUid, userUid));
  let nextNum = (countRes[0]?.count ?? 0) + 1;

  for (const item of items) {
    const idempotencyKey = `order-${order.id}-item-${item.id}`;
    const movementCode = formatCode('T', nextNum++);
    await tx.insert(stockMovements).values({
      movementCode,
      userUid,
      productId: item.productId,
      type: movementType,
      quantity: item.quantity,
      unitCostCents: item.unitCostCents,
      movementDate: order.orderDate,
      reference: order.orderNumber,
      notes:
        order.orderType === 'SALES'
          ? `Sales Order ${order.orderNumber} — ${order.partyName}`
          : `Purchase Order ${order.orderNumber} — ${order.partyName}`,
      reversedMovementId: null,
      isReversed: false,
      orderId: order.id,
      idempotencyKey,
    });
  }

  const nextStatus: OrderStatus =
    order.orderType === 'SALES' ? 'COMPLETED' : 'RECEIVED';

  await tx
    .update(orders)
    .set({
      status: nextStatus,
      processedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, order.id), eq(orders.userUid, userUid)));

  return { orderId: order.id, alreadyProcessed: false };
}

export async function createOrder(
  userUid: string,
  input: OrderInput
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  if (!isCloudSqlConfigured()) {
    return createOrderSupabase(userUid, input);
  }
  const { partyName, orderDate, notes } = validateOrderInput(input);

  try {
    return await db.transaction(async (tx) => {
      const productIds = Array.from(
        new Set(input.items.map((i) => i.productId))
      );
      const validProducts = await tx
        .select({ id: products.id, archived: products.archived, name: products.name })
        .from(products)
        .where(
          and(eq(products.userUid, userUid), inArray(products.id, productIds))
        );

      if (validProducts.length !== productIds.length) {
        throw new AppError(400, 'One or more selected products were not found.');
      }
      const archivedItem = validProducts.find((p) => p.archived);
      if (archivedItem) {
        throw new AppError(
          400,
          `Product "${archivedItem.name}" is archived and cannot be added to an order.`
        );
      }

      const countRes = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(
          and(
            eq(orders.userUid, userUid),
            eq(orders.orderType, input.orderType)
          )
        );
      const nextNum = (countRes[0]?.count ?? 0) + 1001;
      const prefix = input.orderType === 'SALES' ? 'SO-' : 'PO-';
      const orderNumber = `${prefix}${nextNum}`;

      const [createdOrder] = await tx
        .insert(orders)
        .values({
          orderNumber,
          userUid,
          orderType: input.orderType,
          partyName,
          orderDate,
          status: 'DRAFT',
          notes,
        })
        .returning();

      await tx.insert(orderItems).values(
        input.items.map((item) => ({
          orderId: createdOrder.id,
          userUid,
          productId: item.productId,
          quantity: item.quantity,
          unitCostCents: item.unitCostCents,
        }))
      );

      if (input.saveAsDraft) {
        return { orderId: createdOrder.id, alreadyProcessed: false };
      }

      return await executeOrderFulfillmentInTx(tx, userUid, createdOrder.id);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to create order:', error);
    throw new Error('Failed to create order.', { cause: error });
  }
}

const SEVEN_DAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function revertOrderStockEffectsInTx(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userUid: string,
  order: typeof orders.$inferSelect,
  actionLabel: 'delete' | 'edit'
): Promise<void> {
  const orderMovements = await tx
    .select()
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.orderId, order.id),
        eq(stockMovements.userUid, userUid)
      )
    )
    .for('update');

  const deltaByProduct = new Map<number, { inQty: number; outQty: number }>();

  if (orderMovements.length > 0) {
    for (const m of orderMovements) {
      const entry = deltaByProduct.get(m.productId) ?? {
        inQty: 0,
        outQty: 0,
      };
      if (m.type === 'IN') {
        entry.inQty += m.quantity;
      } else {
        entry.outQty += m.quantity;
      }
      deltaByProduct.set(m.productId, entry);
    }
  } else {
    const items = await tx
      .select()
      .from(orderItems)
      .where(
        and(eq(orderItems.orderId, order.id), eq(orderItems.userUid, userUid))
      );
    for (const item of items) {
      const entry = deltaByProduct.get(item.productId) ?? {
        inQty: 0,
        outQty: 0,
      };
      if (order.orderType === 'PURCHASE') {
        entry.inQty += item.quantity;
      } else {
        entry.outQty += item.quantity;
      }
      deltaByProduct.set(item.productId, entry);
    }
  }

  const distinctProductIds = Array.from(deltaByProduct.keys()).sort(
    (a, b) => a - b
  );

  if (distinctProductIds.length > 0) {
    const lockedProducts = await tx
      .select()
      .from(products)
      .where(
        and(
          eq(products.userUid, userUid),
          inArray(products.id, distinctProductIds)
        )
      )
      .orderBy(asc(products.id))
      .for('update');

    const productMap = new Map(lockedProducts.map((p) => [p.id, p]));

    for (const productId of distinctProductIds) {
      const prod = productMap.get(productId);
      if (!prod) continue;

      const { inQty, outQty } = deltaByProduct.get(productId)!;
      const currentStock = computeCurrentStock(
        prod.openingStock,
        prod.stockIn,
        prod.stockOut
      );
      const netContribution = inQty - outQty;
      const nextCurrentStock = currentStock - netContribution;

      if (nextCurrentStock < 0) {
        throw new AppError(
          400,
          `Cannot ${actionLabel} ${order.orderNumber}: removing ${netContribution} units of ${prod.name} (${prod.sku}) would result in negative stock (current stock: ${currentStock}).`
        );
      }

      let nextOpening = prod.openingStock;
      let nextIn = prod.stockIn - inQty;
      let nextOut = prod.stockOut - outQty;

      if (nextIn < 0) {
        nextOpening += nextIn;
        nextIn = 0;
        if (nextOpening < 0) {
          nextOut += -nextOpening;
          nextOpening = 0;
        }
      }

      if (nextOut < 0) {
        nextOpening += -nextOut;
        nextOut = 0;
      }

      await tx
        .update(products)
        .set({
          openingStock: nextOpening,
          stockIn: nextIn,
          stockOut: nextOut,
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, prod.id), eq(products.userUid, userUid)));

      if (isSupabaseConfigured()) {
        const sbItem = await fetchSupabaseItemBySku(prod.sku);
        if (sbItem) {
          await updateSupabaseItem(prod.sku, {
            amount: Math.max(
              0,
              (sbItem.amount ?? prod.openingStock + prod.stockIn) - inQty
            ),
            usage_stock: Math.max(
              0,
              (sbItem.usage_stock ?? prod.stockOut) - outQty
            ),
            closing_stock: nextCurrentStock,
          });
        }
      }
    }
  }

  await tx
    .delete(stockMovements)
    .where(
      and(
        eq(stockMovements.orderId, order.id),
        eq(stockMovements.userUid, userUid)
      )
    );
}

export async function updateOrder(
  userUid: string,
  orderId: number,
  input: OrderInput
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  if (!isCloudSqlConfigured()) {
    return updateOrderSupabase(userUid, orderId, input);
  }
  const { partyName, orderDate, notes } = validateOrderInput(input);

  try {
    return await db.transaction(async (tx) => {
      const [existingOrder] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.userUid, userUid)))
        .for('update');

      if (!existingOrder) {
        throw new AppError(404, 'Order not found in your workspace.');
      }
      if (existingOrder.orderType !== input.orderType) {
        throw new AppError(400, 'Order type cannot be changed.');
      }

      const isCompletedDistribution =
        existingOrder.status === 'COMPLETED' &&
        existingOrder.orderType === 'SALES';

      if (existingOrder.status !== 'DRAFT' && !isCompletedDistribution) {
        throw new AppError(
          400,
          'Only draft orders or completed distributions within 7 days can be edited.'
        );
      }

      if (isCompletedDistribution) {
        const completedAt =
          existingOrder.processedAt ??
          existingOrder.createdAt ??
          new Date(`${existingOrder.orderDate}T00:00:00Z`);
        if (Date.now() - completedAt.getTime() > SEVEN_DAY_WINDOW_MS) {
          throw new AppError(
            400,
            'Completed distributions can only be edited within 7 days of completion.'
          );
        }
      }

      const productIds = Array.from(
        new Set(input.items.map((i) => i.productId))
      );
      const validProducts = await tx
        .select({
          id: products.id,
          archived: products.archived,
          name: products.name,
        })
        .from(products)
        .where(
          and(eq(products.userUid, userUid), inArray(products.id, productIds))
        );

      if (validProducts.length !== productIds.length) {
        throw new AppError(400, 'One or more selected products were not found.');
      }
      const archivedItem = validProducts.find((p) => p.archived);
      if (archivedItem) {
        throw new AppError(
          400,
          `Product "${archivedItem.name}" is archived and cannot be added to an order.`
        );
      }

      if (isCompletedDistribution) {
        await revertOrderStockEffectsInTx(tx, userUid, existingOrder, 'edit');
      }

      await tx
        .update(orders)
        .set({
          partyName,
          orderDate,
          notes,
          status: 'DRAFT',
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, orderId), eq(orders.userUid, userUid)));

      await tx
        .delete(orderItems)
        .where(
          and(eq(orderItems.orderId, orderId), eq(orderItems.userUid, userUid))
        );

      await tx.insert(orderItems).values(
        input.items.map((item) => ({
          orderId,
          userUid,
          productId: item.productId,
          quantity: item.quantity,
          unitCostCents: item.unitCostCents,
        }))
      );

      if (input.saveAsDraft && !isCompletedDistribution) {
        return { orderId, alreadyProcessed: false };
      }

      const result = await executeOrderFulfillmentInTx(tx, userUid, orderId);

      if (isCompletedDistribution && existingOrder.processedAt) {
        await tx
          .update(orders)
          .set({ processedAt: existingOrder.processedAt })
          .where(and(eq(orders.id, orderId), eq(orders.userUid, userUid)));
      }

      return result;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to update order:', error);
    throw new Error('Failed to update order.', { cause: error });
  }
}

export async function processDraftOrder(
  userUid: string,
  orderId: number
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  if (!isCloudSqlConfigured()) {
    return processDraftOrderSupabase(userUid, orderId);
  }
  try {
    return await db.transaction(async (tx) => {
      return await executeOrderFulfillmentInTx(tx, userUid, orderId);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to process order:', error);
    throw new Error('Failed to process order.', { cause: error });
  }
}

export async function deleteOrder(
  userUid: string,
  orderId: number
): Promise<void> {
  if (!isCloudSqlConfigured()) {
    return deleteOrderSupabase(userUid, orderId);
  }
  try {
    await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.userUid, userUid)))
        .for('update');

      if (!order) {
        throw new AppError(404, 'Order not found.');
      }

      if (order.status === 'RECEIVED' || order.status === 'COMPLETED') {
        const processedAt =
          order.processedAt ??
          order.createdAt ??
          new Date(`${order.orderDate}T00:00:00Z`);
        if (Date.now() - processedAt.getTime() > SEVEN_DAY_WINDOW_MS) {
          throw new AppError(
            400,
            order.orderType === 'PURCHASE' || order.status === 'RECEIVED'
              ? 'Received purchase orders can only be deleted within 7 days of receipt.'
              : 'Completed departmental distributions can only be deleted within 7 days of completion.'
          );
        }
      }

      if (order.status !== 'DRAFT') {
        await revertOrderStockEffectsInTx(tx, userUid, order, 'delete');
      }

      await tx
        .delete(orders)
        .where(and(eq(orders.id, orderId), eq(orders.userUid, userUid)));
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to delete order:', error);
    throw new Error('Failed to delete order.', { cause: error });
  }
}

export async function seedSampleWorkspace(
  userUid: string
): Promise<{ seeded: boolean }> {
  if (!isCloudSqlConfigured()) {
    return seedSampleWorkspaceSupabase();
  }
  try {
    if (isSupabaseConfigured()) {
      await syncSupabaseProducts(userUid);
    }

    return await db.transaction(async (tx) => {
      const existing = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .where(eq(products.userUid, userUid));

      if ((existing[0]?.count ?? 0) > 0) {
        return { seeded: false };
      }

      const today = new Date().toISOString().slice(0, 10);
      const dayMinus = (days: number) => {
        const d = new Date();
        d.setDate(d.getDate() - days);
        return d.toISOString().slice(0, 10);
      };

      const sampleProducts = [
        {
          sku: 'P001',
          name: 'ProBook 14 Laptop',
          category: 'Electronics',
          openingStock: 50,
          stockIn: 20,
          stockOut: 5,
          reorderLevel: 15,
          unitCostCents: 80000,
        },
        {
          sku: 'P002',
          name: 'Ergonomic Wireless Mouse',
          category: 'Electronics',
          openingStock: 100,
          stockIn: 50,
          stockOut: 10,
          reorderLevel: 25,
          unitCostCents: 1500,
        },
        {
          sku: 'P003',
          name: 'Mechanical Keyboard',
          category: 'Electronics',
          openingStock: 80,
          stockIn: 30,
          stockOut: 20,
          reorderLevel: 20,
          unitCostCents: 2500,
        },
        {
          sku: 'P004',
          name: '27" UltraSharp Monitor',
          category: 'Electronics',
          openingStock: 10,
          stockIn: 5,
          stockOut: 11,
          reorderLevel: 5,
          unitCostCents: 15000,
        },
        {
          sku: 'P005',
          name: 'Mesh Task Chair',
          category: 'Furniture',
          openingStock: 30,
          stockIn: 5,
          stockOut: 10,
          reorderLevel: 8,
          unitCostCents: 6000,
        },
        {
          sku: 'P006',
          name: 'Standing Studio Desk',
          category: 'Furniture',
          openingStock: 20,
          stockIn: 10,
          stockOut: 5,
          reorderLevel: 6,
          unitCostCents: 12000,
        },
        {
          sku: 'P007',
          name: 'Office Laser Printer',
          category: 'Electronics',
          openingStock: 12,
          stockIn: 4,
          stockOut: 13,
          reorderLevel: 5,
          unitCostCents: 20000,
        },
        {
          sku: 'P008',
          name: 'Noise-Canceling Headset',
          category: 'Electronics',
          openingStock: 60,
          stockIn: 20,
          stockOut: 40,
          reorderLevel: 15,
          unitCostCents: 3500,
        },
        {
          sku: 'P009',
          name: '1080p Studio Webcam',
          category: 'Electronics',
          openingStock: 35,
          stockIn: 10,
          stockOut: 15,
          reorderLevel: 10,
          unitCostCents: 4500,
        },
        {
          sku: 'P010',
          name: 'USB-C Desktop Speaker',
          category: 'Electronics',
          openingStock: 8,
          stockIn: 0,
          stockOut: 8,
          reorderLevel: 4,
          unitCostCents: 5500,
        },
      ];

      if (isSupabaseConfigured()) {
        for (const p of sampleProducts) {
          const closing = computeCurrentStock(
            p.openingStock,
            p.stockIn,
            p.stockOut
          );
          await insertSupabaseItem({
            item_id: p.sku,
            item_name: p.name,
            category: p.category,
            amount: p.openingStock + p.stockIn,
            usage_stock: p.stockOut,
            closing_stock: closing,
            minimum_stock: p.reorderLevel,
            unit_price: Number((p.unitCostCents / 100).toFixed(2)),
            status: 'Yes',
          });
        }
      }

      const insertedProducts = await tx
        .insert(products)
        .values(
          sampleProducts.map((p) => ({
            userUid,
            ...p,
            archived: false,
          }))
        )
        .returning();

      const bySku = new Map(insertedProducts.map((p) => [p.sku, p]));

      const sampleMovements = [
        {
          movementCode: 'T0001',
          productId: bySku.get('P001')!.id,
          type: 'IN',
          quantity: 20,
          unitCostCents: 80000,
          movementDate: dayMinus(5),
          reference: 'PO-1001',
          notes: 'Quarterly laptop restock',
        },
        {
          movementCode: 'T0002',
          productId: bySku.get('P002')!.id,
          type: 'OUT',
          quantity: 10,
          unitCostCents: 1500,
          movementDate: dayMinus(4),
          reference: 'SO-1001',
          notes: 'Fulfilled office peripherals order',
        },
        {
          movementCode: 'T0003',
          productId: bySku.get('P003')!.id,
          type: 'IN',
          quantity: 30,
          unitCostCents: 2500,
          movementDate: dayMinus(4),
          reference: 'PO-1002',
          notes: 'Keyboard batch delivery',
        },
        {
          movementCode: 'T0004',
          productId: bySku.get('P004')!.id,
          type: 'OUT',
          quantity: 11,
          unitCostCents: 15000,
          movementDate: dayMinus(3),
          reference: 'SO-1002',
          notes: 'Design studio workstation rollout',
        },
        {
          movementCode: 'T0005',
          productId: bySku.get('P005')!.id,
          type: 'IN',
          quantity: 5,
          unitCostCents: 6000,
          movementDate: dayMinus(2),
          reference: 'PO-1003',
          notes: 'Chair replenishment',
        },
        {
          movementCode: 'T0006',
          productId: bySku.get('P007')!.id,
          type: 'OUT',
          quantity: 13,
          unitCostCents: 20000,
          movementDate: dayMinus(1),
          reference: 'SO-1003',
          notes: 'Regional branch printer deployment',
        },
        {
          movementCode: 'T0007',
          productId: bySku.get('P008')!.id,
          type: 'IN',
          quantity: 20,
          unitCostCents: 3500,
          movementDate: today,
          reference: 'PO-1004',
          notes: 'Support team headset restock',
        },
      ];

      await tx.insert(stockMovements).values(
        sampleMovements.map((m) => ({
          userUid,
          ...m,
          reversedMovementId: null,
          isReversed: false,
          orderId: null,
          idempotencyKey: null,
        }))
      );

      const [completedSo] = await tx
        .insert(orders)
        .values({
          orderNumber: 'SO-1001',
          userUid,
          orderType: 'SALES',
          partyName: 'Northwind Studio Co.',
          orderDate: dayMinus(4),
          status: 'COMPLETED',
          notes: 'Initial workstation equipment order',
          processedAt: new Date(),
        })
        .returning();

      await tx.insert(orderItems).values([
        {
          orderId: completedSo.id,
          userUid,
          productId: bySku.get('P002')!.id,
          quantity: 10,
          unitCostCents: 1500,
        },
      ]);

      const [draftPo] = await tx
        .insert(orders)
        .values({
          orderNumber: 'PO-1005',
          userUid,
          orderType: 'PURCHASE',
          partyName: 'Apex Hardware Supply',
          orderDate: today,
          status: 'DRAFT',
          notes: 'Replenishment for low and out-of-stock display & audio units',
        })
        .returning();

      await tx.insert(orderItems).values([
        {
          orderId: draftPo.id,
          userUid,
          productId: bySku.get('P004')!.id,
          quantity: 12,
          unitCostCents: 15000,
        },
        {
          orderId: draftPo.id,
          userUid,
          productId: bySku.get('P007')!.id,
          quantity: 8,
          unitCostCents: 20000,
        },
        {
          orderId: draftPo.id,
          userUid,
          productId: bySku.get('P010')!.id,
          quantity: 15,
          unitCostCents: 5500,
        },
      ]);

      return { seeded: true };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('Failed to seed sample workspace:', error);
    throw new Error('Failed to load sample data.', { cause: error });
  }
}
