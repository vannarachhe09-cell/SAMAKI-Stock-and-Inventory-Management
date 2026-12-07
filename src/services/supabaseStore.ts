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
import {
  fetchSupabaseItemBySku,
  fetchSupabaseItems,
  insertSupabaseItem,
  isSupabaseConfigured,
  isSupabaseTableMissingError,
  supabaseFetch,
  updateSupabaseItem,
  type SupabaseInventoryItem,
} from './supabaseInventory.ts';
import type {
  MovementInput,
  OrderInput,
  ProductInput,
} from './inventoryService.ts';
import { AppError } from './errors.ts';

interface SupabaseMovementRow {
  id: number;
  movement_code: string;
  user_uid: string;
  product_sku: string;
  type: MovementType;
  quantity: number;
  unit_cost_cents: number;
  movement_date: string;
  reference: string;
  notes: string;
  reversed_movement_id: number | null;
  is_reversed: boolean;
  order_id: number | null;
  idempotency_key: string | null;
  created_at: string;
}

interface SupabaseOrderRow {
  id: number;
  order_number: string;
  user_uid: string;
  order_type: OrderType;
  party_name: string;
  order_date: string;
  status: OrderStatus;
  notes: string;
  processed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SupabaseOrderItemRow {
  id: number;
  order_id: number;
  user_uid: string;
  product_sku: string;
  quantity: number;
  unit_cost_cents: number;
}

const SEVEN_DAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function ensureSupabaseConfigured() {
  if (!isSupabaseConfigured()) {
    throw new AppError(
      500,
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY in your environment variables.'
    );
  }
}

function hashSku(sku: string): number {
  let hash = 2166136261;
  const normalized = sku.trim().toLowerCase();
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = (hash >>> 0) % 2_147_483_645;
  return positive + 1;
}

function buildSkuIdRegistry(items: SupabaseInventoryItem[]) {
  const sorted = [...items].sort((a, b) =>
    a.item_id.localeCompare(b.item_id)
  );
  const usedIds = new Set<number>();
  const skuToId = new Map<string, number>();
  const idToItem = new Map<number, SupabaseInventoryItem>();
  const skuToItem = new Map<string, SupabaseInventoryItem>();

  for (const item of sorted) {
    const sku = item.item_id.trim();
    if (!sku) continue;
    let id = hashSku(sku);
    while (usedIds.has(id)) {
      id = id >= 2_147_483_646 ? 1 : id + 1;
    }
    usedIds.add(id);
    const key = sku.toLowerCase();
    skuToId.set(key, id);
    idToItem.set(id, item);
    skuToItem.set(key, item);
  }

  return { sorted, skuToId, idToItem, skuToItem };
}

function mapSupabaseItemToProduct(
  item: SupabaseInventoryItem,
  id: number,
  userUid: string
): ProductRecord {
  const amt = Math.max(0, Math.round(item.amount ?? 0));
  const used = Math.max(0, Math.round(item.usage_stock ?? 0));
  const closing = Math.max(0, Math.round(item.closing_stock ?? 0));
  const openingStock = amt - used === closing ? amt : closing + used;
  const stockIn = 0;
  const stockOut = used;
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
  const currentStock = computeCurrentStock(openingStock, stockIn, stockOut);
  const stockValueCents = computeStockValueCents(currentStock, unitCostCents);
  const status = computeStockStatus(currentStock, reorderLevel);
  const nowIso = new Date().toISOString();

  return {
    id,
    userUid,
    sku: item.item_id.trim(),
    name: (item.item_name || item.item_id).trim(),
    category: (item.category || 'General').trim(),
    section: item.section?.trim() || null,
    equipment: item.equipment?.trim() || null,
    unit: item.unit?.trim() || null,
    storageCondition: item.storage_condition?.trim() || null,
    brandName: item.brand_name?.trim() || null,
    supplier: item.supplier?.trim() || null,
    expiryTracking: item.expiry_tracking?.trim() || null,
    expiryDate: item.expiry_date?.trim() || null,
    openingStock,
    stockIn,
    stockOut,
    reorderLevel,
    maximumStock,
    unitCostCents,
    archived,
    createdAt: nowIso,
    updatedAt: nowIso,
    currentStock,
    stockValueCents,
    status,
  };
}

function formatCode(prefix: string, num: number): string {
  return `${prefix}${String(num).padStart(4, '0')}`;
}

function validateProductFields(input: ProductInput) {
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
    throw new AppError(
      400,
      'Unique Item ID / SKU is required and must be 64 characters or less.'
    );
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

function validateOrderFields(input: OrderInput) {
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

async function fetchOptionalTable<T>(path: string): Promise<T[]> {
  try {
    return await supabaseFetch<T[]>(path);
  } catch (error) {
    if (isSupabaseTableMissingError(error)) {
      return [];
    }
    throw error;
  }
}

function wrapMissingSchemaError(error: unknown): never {
  if (isSupabaseTableMissingError(error)) {
    throw new AppError(
      400,
      'Stock Movements and Orders require the Supabase tables from supabase/schema.sql. Please run supabase/schema.sql once in your Supabase SQL Editor.'
    );
  }
  throw error;
}

export async function getWorkspaceSnapshotSupabase(
  userUid: string
): Promise<WorkspaceSnapshot> {
  ensureSupabaseConfigured();
  const sbItems = await fetchSupabaseItems();
  const { sorted, skuToId, skuToItem } = buildSkuIdRegistry(sbItems);

  const mappedProducts = sorted.map((item) =>
    mapSupabaseItemToProduct(
      item,
      skuToId.get(item.item_id.trim().toLowerCase())!,
      userUid
    )
  );

  const encodedUid = encodeURIComponent(userUid);
  const [movementRows, orderRows, orderItemRows] = await Promise.all([
    fetchOptionalTable<SupabaseMovementRow>(
      `stock_movements?user_uid=eq.${encodedUid}&order=movement_date.desc,id.desc`
    ),
    fetchOptionalTable<SupabaseOrderRow>(
      `orders?user_uid=eq.${encodedUid}&order=order_date.desc,id.desc`
    ),
    fetchOptionalTable<SupabaseOrderItemRow>(
      `order_items?user_uid=eq.${encodedUid}&order=id.asc`
    ),
  ]);

  const mappedMovements: StockMovementRecord[] = movementRows.map((m) => {
    const skuKey = m.product_sku.trim().toLowerCase();
    const prod = skuToItem.get(skuKey);
    const productId = skuToId.get(skuKey) ?? 0;
    return {
      id: m.id,
      movementCode: m.movement_code,
      userUid: m.user_uid,
      productId,
      productSku: prod?.item_id ?? m.product_sku,
      productName: prod?.item_name ?? 'Unknown Product',
      type: m.type,
      quantity: m.quantity,
      unitCostCents: m.unit_cost_cents,
      totalValueCents: m.quantity * m.unit_cost_cents,
      movementDate: m.movement_date,
      reference: m.reference,
      notes: m.notes,
      reversedMovementId: m.reversed_movement_id,
      isReversed: m.is_reversed,
      orderId: m.order_id,
      createdAt: m.created_at,
    };
  });

  const itemsByOrder = new Map<number, OrderItemRecord[]>();
  for (const item of orderItemRows) {
    const skuKey = item.product_sku.trim().toLowerCase();
    const prod = skuToItem.get(skuKey);
    const productId = skuToId.get(skuKey) ?? 0;
    const mappedItem: OrderItemRecord = {
      id: item.id,
      orderId: item.order_id,
      productId,
      productSku: prod?.item_id ?? item.product_sku,
      productName: prod?.item_name ?? 'Unknown Product',
      productSupplier: prod?.supplier ?? null,
      productCategory: prod?.category ?? 'General',
      productSection: prod?.section ?? null,
      quantity: item.quantity,
      unitCostCents: item.unit_cost_cents,
      lineTotalCents: item.quantity * item.unit_cost_cents,
    };
    const existingList = itemsByOrder.get(item.order_id) ?? [];
    existingList.push(mappedItem);
    itemsByOrder.set(item.order_id, existingList);
  }

  const mappedOrders: OrderRecord[] = orderRows.map((o) => {
    const items = itemsByOrder.get(o.id) ?? [];
    return {
      id: o.id,
      orderNumber: o.order_number,
      userUid: o.user_uid,
      orderType: o.order_type,
      partyName: o.party_name,
      orderDate: o.order_date,
      status: o.status,
      notes: o.notes,
      processedAt: o.processed_at,
      createdAt: o.created_at,
      updatedAt: o.updated_at,
      totalAmountCents: items.reduce((s, i) => s + i.lineTotalCents, 0),
      totalUnits: items.reduce((s, i) => s + i.quantity, 0),
      items,
    };
  });

  return {
    products: mappedProducts,
    movements: mappedMovements,
    orders: mappedOrders,
  };
}

export async function createProductSupabase(
  userUid: string,
  input: ProductInput
): Promise<ProductRecord> {
  ensureSupabaseConfigured();
  const v = validateProductFields(input);

  const allItems = await fetchSupabaseItems();
  const duplicate = allItems.some(
    (item) => item.item_id.trim().toLowerCase() === v.sku.toLowerCase()
  );
  if (duplicate) {
    throw new AppError(
      409,
      `Duplicate SKU / Product ID: "${v.sku}" already exists in your inventory. SKU / Product ID must be unique.`
    );
  }

  const inserted = await insertSupabaseItem({
    item_id: v.sku,
    item_name: v.name,
    category: v.category,
    section: v.section,
    equipment: v.equipment,
    unit: v.unit,
    storage_condition: v.storageCondition,
    brand_name: v.brandName,
    supplier: v.supplier,
    expiry_tracking: v.expiryTracking,
    expiry_date: v.expiryDate,
    amount: input.openingStock,
    usage_stock: 0,
    closing_stock: input.openingStock,
    minimum_stock: input.reorderLevel,
    maximum_stock: v.maximumStock,
    unit_price: Number((input.unitCostCents / 100).toFixed(2)),
    status: 'Yes',
  });

  const { skuToId } = buildSkuIdRegistry([...allItems, inserted]);
  return mapSupabaseItemToProduct(
    inserted,
    skuToId.get(inserted.item_id.trim().toLowerCase())!,
    userUid
  );
}

export async function updateProductSupabase(
  userUid: string,
  productId: number,
  input: ProductInput
): Promise<ProductRecord> {
  ensureSupabaseConfigured();
  const v = validateProductFields(input);

  const allItems = await fetchSupabaseItems();
  const { idToItem } = buildSkuIdRegistry(allItems);
  const existing = idToItem.get(productId);
  if (!existing) {
    throw new AppError(404, 'Product not found in your workspace.');
  }

  const duplicate = allItems.some(
    (item) =>
      item.item_id !== existing.item_id &&
      item.item_id.trim().toLowerCase() === v.sku.toLowerCase()
  );
  if (duplicate) {
    throw new AppError(
      409,
      `Duplicate SKU / Product ID: "${v.sku}" is already used by another product. SKU / Product ID must be unique.`
    );
  }

  const used = Math.max(0, Math.round(existing.usage_stock ?? 0));
  const projectedBalance = input.openingStock - used;
  if (projectedBalance < 0) {
    throw new AppError(
      400,
      `Opening stock cannot be reduced to ${input.openingStock} because existing usage (${used} out) would result in negative stock (${projectedBalance}).`
    );
  }

  const updated = await updateSupabaseItem(existing.item_id, {
    item_id: v.sku,
    item_name: v.name,
    category: v.category,
    section: v.section,
    equipment: v.equipment,
    unit: v.unit,
    storage_condition: v.storageCondition,
    brand_name: v.brandName,
    supplier: v.supplier,
    expiry_tracking: v.expiryTracking,
    expiry_date: v.expiryDate,
    amount: input.openingStock,
    closing_stock: projectedBalance,
    minimum_stock: input.reorderLevel,
    maximum_stock: v.maximumStock,
    unit_price: Number((input.unitCostCents / 100).toFixed(2)),
  });

  if (!updated) {
    throw new AppError(404, 'Product not found in your workspace.');
  }

  const nextItems = allItems.map((item) =>
    item.item_id === existing.item_id ? updated : item
  );
  const { skuToId } = buildSkuIdRegistry(nextItems);
  return mapSupabaseItemToProduct(
    updated,
    skuToId.get(updated.item_id.trim().toLowerCase())!,
    userUid
  );
}

export async function setProductArchivedSupabase(
  userUid: string,
  productId: number,
  archived: boolean
): Promise<ProductRecord> {
  ensureSupabaseConfigured();
  const allItems = await fetchSupabaseItems();
  const { idToItem, skuToId } = buildSkuIdRegistry(allItems);
  const existing = idToItem.get(productId);
  if (!existing) {
    throw new AppError(404, 'Product not found in your workspace.');
  }

  const updated = await updateSupabaseItem(existing.item_id, {
    status: archived ? 'Archived' : 'Yes',
  });
  if (!updated) {
    throw new AppError(404, 'Product not found in your workspace.');
  }
  return mapSupabaseItemToProduct(
    updated,
    skuToId.get(updated.item_id.trim().toLowerCase())!,
    userUid
  );
}

async function getNextMovementNumber(userUid: string): Promise<number> {
  try {
    const rows = await supabaseFetch<{ id: number }[]>(
      `stock_movements?select=id&user_uid=eq.${encodeURIComponent(userUid)}`
    );
    return rows.length + 1;
  } catch (error) {
    wrapMissingSchemaError(error);
  }
}

export async function recordMovementSupabase(
  userUid: string,
  input: MovementInput
): Promise<StockMovementRecord> {
  ensureSupabaseConfigured();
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
  const encodedUid = encodeURIComponent(userUid);

  const allItems = await fetchSupabaseItems();
  const { idToItem, skuToId, skuToItem } = buildSkuIdRegistry(allItems);

  if (idempotencyKey) {
    try {
      const existing = await supabaseFetch<SupabaseMovementRow[]>(
        `stock_movements?user_uid=eq.${encodedUid}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&limit=1`
      );
      if (existing[0]) {
        const m = existing[0];
        const prod = skuToItem.get(m.product_sku.trim().toLowerCase());
        return {
          id: m.id,
          movementCode: m.movement_code,
          userUid: m.user_uid,
          productId: skuToId.get(m.product_sku.trim().toLowerCase()) ?? 0,
          productSku: prod?.item_id ?? m.product_sku,
          productName: prod?.item_name ?? 'Unknown Product',
          type: m.type,
          quantity: m.quantity,
          unitCostCents: m.unit_cost_cents,
          totalValueCents: m.quantity * m.unit_cost_cents,
          movementDate: m.movement_date,
          reference: m.reference,
          notes: m.notes,
          reversedMovementId: m.reversed_movement_id,
          isReversed: m.is_reversed,
          orderId: m.order_id,
          createdAt: m.created_at,
        };
      }
    } catch (error) {
      wrapMissingSchemaError(error);
    }
  }

  const product = idToItem.get(input.productId);
  if (!product) {
    throw new AppError(404, 'Product not found in your workspace.');
  }
  if (product.status === 'Archived' || product.status === 'No') {
    throw new AppError(
      400,
      `Cannot record stock movement for archived product "${product.item_name}".`
    );
  }

  const currentStock = Math.max(0, Math.round(product.closing_stock ?? 0));
  if (input.type === 'OUT' && currentStock - input.quantity < 0) {
    throw new AppError(
      400,
      `Insufficient stock for ${product.item_name} (${product.item_id}). Available: ${currentStock}, requested Stock Out: ${input.quantity}.`
    );
  }

  const nextNum = await getNextMovementNumber(userUid);
  const movementCode = formatCode('T', nextNum);
  const unitCostCents = Math.max(
    0,
    Math.round(Number(product.unit_price ?? 0) * 100)
  );

  let insertedRows: SupabaseMovementRow[];
  try {
    insertedRows = await supabaseFetch<SupabaseMovementRow[]>(
      'stock_movements',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          movement_code: movementCode,
          user_uid: userUid,
          product_sku: product.item_id,
          type: input.type,
          quantity: input.quantity,
          unit_cost_cents: unitCostCents,
          movement_date: dateStr,
          reference,
          notes,
          reversed_movement_id: null,
          is_reversed: false,
          order_id: null,
          idempotency_key: idempotencyKey,
        }),
      }
    );
  } catch (error) {
    wrapMissingSchemaError(error);
  }

  const nextAmount =
    input.type === 'IN'
      ? Math.max(0, Math.round(product.amount ?? 0)) + input.quantity
      : Math.max(0, Math.round(product.amount ?? 0));
  const nextUsage =
    input.type === 'OUT'
      ? Math.max(0, Math.round(product.usage_stock ?? 0)) + input.quantity
      : Math.max(0, Math.round(product.usage_stock ?? 0));
  const nextClosing =
    input.type === 'IN'
      ? currentStock + input.quantity
      : currentStock - input.quantity;

  await updateSupabaseItem(product.item_id, {
    amount: nextAmount,
    usage_stock: nextUsage,
    closing_stock: nextClosing,
  });

  const inserted = insertedRows[0];
  return {
    id: inserted.id,
    movementCode: inserted.movement_code,
    userUid: inserted.user_uid,
    productId: input.productId,
    productSku: product.item_id,
    productName: product.item_name,
    type: inserted.type,
    quantity: inserted.quantity,
    unitCostCents: inserted.unit_cost_cents,
    totalValueCents: inserted.quantity * inserted.unit_cost_cents,
    movementDate: inserted.movement_date,
    reference: inserted.reference,
    notes: inserted.notes,
    reversedMovementId: inserted.reversed_movement_id,
    isReversed: inserted.is_reversed,
    orderId: inserted.order_id,
    createdAt: inserted.created_at,
  };
}

export async function reverseMovementSupabase(
  userUid: string,
  movementId: number,
  notesInput?: string
): Promise<StockMovementRecord> {
  ensureSupabaseConfigured();
  const today = new Date().toISOString().slice(0, 10);
  const customNotes = (notesInput ?? '').trim().slice(0, 400);
  const encodedUid = encodeURIComponent(userUid);

  let origRows: SupabaseMovementRow[];
  try {
    origRows = await supabaseFetch<SupabaseMovementRow[]>(
      `stock_movements?id=eq.${movementId}&user_uid=eq.${encodedUid}&limit=1`
    );
  } catch (error) {
    wrapMissingSchemaError(error);
  }

  const original = origRows[0];
  if (!original) {
    throw new AppError(404, 'Transaction not found in your workspace.');
  }
  if (original.is_reversed) {
    throw new AppError(
      409,
      `Transaction ${original.movement_code} has already been reversed.`
    );
  }
  if (original.reversed_movement_id !== null) {
    throw new AppError(
      400,
      'A reversing correction entry cannot itself be reversed.'
    );
  }

  const product = await fetchSupabaseItemBySku(original.product_sku);
  if (!product) {
    throw new AppError(404, 'Associated product not found.');
  }

  const reverseType: MovementType = original.type === 'IN' ? 'OUT' : 'IN';
  const currentStock = Math.max(0, Math.round(product.closing_stock ?? 0));
  if (reverseType === 'OUT' && currentStock - original.quantity < 0) {
    throw new AppError(
      400,
      `Cannot reverse ${original.movement_code}: removing ${original.quantity} units of ${product.item_name} would make stock negative (current stock: ${currentStock}).`
    );
  }

  const nextNum = await getNextMovementNumber(userUid);
  const movementCode = formatCode('T', nextNum);

  const [reversal] = await supabaseFetch<SupabaseMovementRow[]>(
    'stock_movements',
    {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        movement_code: movementCode,
        user_uid: userUid,
        product_sku: product.item_id,
        type: reverseType,
        quantity: original.quantity,
        unit_cost_cents: original.unit_cost_cents,
        movement_date: today,
        reference: `REV-${original.movement_code}`,
        notes:
          customNotes ||
          `Reversal correction for ${original.movement_code} (${original.type === 'IN' ? 'Stock In' : 'Stock Out'} ${original.quantity})`,
        reversed_movement_id: original.id,
        is_reversed: false,
        order_id: original.order_id,
        idempotency_key: `reversal-${original.id}`,
      }),
    }
  );

  await supabaseFetch<SupabaseMovementRow[]>(
    `stock_movements?id=eq.${original.id}&user_uid=eq.${encodedUid}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_reversed: true }),
    }
  );

  const nextAmount =
    reverseType === 'IN'
      ? Math.max(0, Math.round(product.amount ?? 0)) + original.quantity
      : Math.max(0, Math.round(product.amount ?? 0));
  const nextUsage =
    reverseType === 'OUT'
      ? Math.max(0, Math.round(product.usage_stock ?? 0)) + original.quantity
      : Math.max(0, Math.round(product.usage_stock ?? 0));
  const nextClosing =
    reverseType === 'IN'
      ? currentStock + original.quantity
      : currentStock - original.quantity;

  await updateSupabaseItem(product.item_id, {
    amount: nextAmount,
    usage_stock: nextUsage,
    closing_stock: nextClosing,
  });

  const allItems = await fetchSupabaseItems();
  const { skuToId } = buildSkuIdRegistry(allItems);

  return {
    id: reversal.id,
    movementCode: reversal.movement_code,
    userUid: reversal.user_uid,
    productId: skuToId.get(product.item_id.trim().toLowerCase()) ?? 0,
    productSku: product.item_id,
    productName: product.item_name,
    type: reversal.type,
    quantity: reversal.quantity,
    unitCostCents: reversal.unit_cost_cents,
    totalValueCents: reversal.quantity * reversal.unit_cost_cents,
    movementDate: reversal.movement_date,
    reference: reversal.reference,
    notes: reversal.notes,
    reversedMovementId: reversal.reversed_movement_id,
    isReversed: reversal.is_reversed,
    orderId: reversal.order_id,
    createdAt: reversal.created_at,
  };
}

async function executeOrderFulfillmentSupabase(
  userUid: string,
  orderId: number
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  const encodedUid = encodeURIComponent(userUid);
  let orderRows: SupabaseOrderRow[];
  try {
    orderRows = await supabaseFetch<SupabaseOrderRow[]>(
      `orders?id=eq.${orderId}&user_uid=eq.${encodedUid}&limit=1`
    );
  } catch (error) {
    wrapMissingSchemaError(error);
  }

  const order = orderRows[0];
  if (!order) {
    throw new AppError(404, 'Order not found in your workspace.');
  }
  if (order.status !== 'DRAFT') {
    return { orderId: order.id, alreadyProcessed: true };
  }

  const items = await supabaseFetch<SupabaseOrderItemRow[]>(
    `order_items?order_id=eq.${order.id}&user_uid=eq.${encodedUid}&order=id.asc`
  );
  if (items.length === 0) {
    throw new AppError(400, 'Cannot process an order with no line items.');
  }

  const allItems = await fetchSupabaseItems();
  const { skuToItem } = buildSkuIdRegistry(allItems);

  const qtyBySku = new Map<string, number>();
  for (const item of items) {
    const prod = skuToItem.get(item.product_sku.trim().toLowerCase());
    if (!prod) {
      throw new AppError(
        404,
        'One or more products in this order no longer exist.'
      );
    }
    if (prod.status === 'Archived' || prod.status === 'No') {
      throw new AppError(
        400,
        `Cannot process order because "${prod.item_name}" is archived.`
      );
    }
    qtyBySku.set(
      prod.item_id,
      (qtyBySku.get(prod.item_id) ?? 0) + item.quantity
    );
  }

  const movementType: MovementType =
    order.order_type === 'SALES' ? 'OUT' : 'IN';

  if (movementType === 'OUT') {
    for (const [sku, totalQty] of qtyBySku.entries()) {
      const prod = skuToItem.get(sku.toLowerCase())!;
      const available = Math.max(0, Math.round(prod.closing_stock ?? 0));
      if (available - totalQty < 0) {
        throw new AppError(
          400,
          `Insufficient stock for ${prod.item_name} (${prod.item_id}). Available: ${available}, required by sales order: ${totalQty}.`
        );
      }
    }
  }

  for (const [sku, totalQty] of qtyBySku.entries()) {
    const prod = skuToItem.get(sku.toLowerCase())!;
    const current = Math.max(0, Math.round(prod.closing_stock ?? 0));
    const nextAmount =
      movementType === 'IN'
        ? Math.max(0, Math.round(prod.amount ?? 0)) + totalQty
        : Math.max(0, Math.round(prod.amount ?? 0));
    const nextUsage =
      movementType === 'OUT'
        ? Math.max(0, Math.round(prod.usage_stock ?? 0)) + totalQty
        : Math.max(0, Math.round(prod.usage_stock ?? 0));
    const nextClosing =
      movementType === 'IN' ? current + totalQty : current - totalQty;

    await updateSupabaseItem(prod.item_id, {
      amount: nextAmount,
      usage_stock: nextUsage,
      closing_stock: nextClosing,
    });
  }

  let nextNum = await getNextMovementNumber(userUid);
  const movementPayload = items.map((item) => ({
    movement_code: formatCode('T', nextNum++),
    user_uid: userUid,
    product_sku: item.product_sku,
    type: movementType,
    quantity: item.quantity,
    unit_cost_cents: item.unit_cost_cents,
    movement_date: order.order_date,
    reference: order.order_number,
    notes:
      order.order_type === 'SALES'
        ? `Sales Order ${order.order_number} — ${order.party_name}`
        : `Purchase Order ${order.order_number} — ${order.party_name}`,
    reversed_movement_id: null,
    is_reversed: false,
    order_id: order.id,
    idempotency_key: `order-${order.id}-item-${item.id}`,
  }));

  await supabaseFetch<SupabaseMovementRow[]>('stock_movements', {
    method: 'POST',
    body: JSON.stringify(movementPayload),
  });

  const nextStatus: OrderStatus =
    order.order_type === 'SALES' ? 'COMPLETED' : 'RECEIVED';

  await supabaseFetch<SupabaseOrderRow[]>(
    `orders?id=eq.${order.id}&user_uid=eq.${encodedUid}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: nextStatus,
        processed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    }
  );

  return { orderId: order.id, alreadyProcessed: false };
}

export async function createOrderSupabase(
  userUid: string,
  input: OrderInput
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  ensureSupabaseConfigured();
  const { partyName, orderDate, notes } = validateOrderFields(input);

  const allItems = await fetchSupabaseItems();
  const { idToItem } = buildSkuIdRegistry(allItems);

  const resolvedLines = input.items.map((item) => {
    const prod = idToItem.get(item.productId);
    if (!prod) {
      throw new AppError(400, 'One or more selected products were not found.');
    }
    if (prod.status === 'Archived' || prod.status === 'No') {
      throw new AppError(
        400,
        `Product "${prod.item_name}" is archived and cannot be added to an order.`
      );
    }
    return {
      productSku: prod.item_id,
      quantity: item.quantity,
      unitCostCents: item.unitCostCents,
    };
  });

  const encodedUid = encodeURIComponent(userUid);
  let existingOrders: { id: number }[];
  try {
    existingOrders = await supabaseFetch<{ id: number }[]>(
      `orders?select=id&user_uid=eq.${encodedUid}&order_type=eq.${encodeURIComponent(input.orderType)}`
    );
  } catch (error) {
    wrapMissingSchemaError(error);
  }

  const nextNum = existingOrders.length + 1001;
  const prefix = input.orderType === 'SALES' ? 'SO-' : 'PO-';
  const orderNumber = `${prefix}${nextNum}`;

  const [createdOrder] = await supabaseFetch<SupabaseOrderRow[]>('orders', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      order_number: orderNumber,
      user_uid: userUid,
      order_type: input.orderType,
      party_name: partyName,
      order_date: orderDate,
      status: 'DRAFT',
      notes,
    }),
  });

  try {
    await supabaseFetch<SupabaseOrderItemRow[]>('order_items', {
      method: 'POST',
      body: JSON.stringify(
        resolvedLines.map((line) => ({
          order_id: createdOrder.id,
          user_uid: userUid,
          product_sku: line.productSku,
          quantity: line.quantity,
          unit_cost_cents: line.unitCostCents,
        }))
      ),
    });

    if (input.saveAsDraft) {
      return { orderId: createdOrder.id, alreadyProcessed: false };
    }

    return await executeOrderFulfillmentSupabase(userUid, createdOrder.id);
  } catch (error) {
    await supabaseFetch<void>(
      `orders?id=eq.${createdOrder.id}&user_uid=eq.${encodedUid}`,
      { method: 'DELETE' }
    ).catch(() => {});
    throw error;
  }
}

async function revertOrderStockEffectsSupabase(
  userUid: string,
  order: SupabaseOrderRow,
  actionLabel: 'delete' | 'edit'
): Promise<void> {
  const encodedUid = encodeURIComponent(userUid);
  const orderMovements = await supabaseFetch<SupabaseMovementRow[]>(
    `stock_movements?order_id=eq.${order.id}&user_uid=eq.${encodedUid}`
  );

  const deltaBySku = new Map<string, { inQty: number; outQty: number }>();
  if (orderMovements.length > 0) {
    for (const m of orderMovements) {
      const entry = deltaBySku.get(m.product_sku) ?? { inQty: 0, outQty: 0 };
      if (m.type === 'IN') entry.inQty += m.quantity;
      else entry.outQty += m.quantity;
      deltaBySku.set(m.product_sku, entry);
    }
  } else {
    const items = await supabaseFetch<SupabaseOrderItemRow[]>(
      `order_items?order_id=eq.${order.id}&user_uid=eq.${encodedUid}`
    );
    for (const item of items) {
      const entry = deltaBySku.get(item.product_sku) ?? { inQty: 0, outQty: 0 };
      if (order.order_type === 'PURCHASE') entry.inQty += item.quantity;
      else entry.outQty += item.quantity;
      deltaBySku.set(item.product_sku, entry);
    }
  }

  const allItems = await fetchSupabaseItems();
  const { skuToItem } = buildSkuIdRegistry(allItems);

  for (const [sku, { inQty, outQty }] of deltaBySku.entries()) {
    const prod = skuToItem.get(sku.trim().toLowerCase());
    if (!prod) continue;
    const currentStock = Math.max(0, Math.round(prod.closing_stock ?? 0));
    const netContribution = inQty - outQty;
    const nextClosing = currentStock - netContribution;
    if (nextClosing < 0) {
      throw new AppError(
        400,
        `Cannot ${actionLabel} ${order.order_number}: removing ${netContribution} units of ${prod.item_name} (${prod.item_id}) would result in negative stock (current stock: ${currentStock}).`
      );
    }
    await updateSupabaseItem(prod.item_id, {
      amount: Math.max(0, Math.round(prod.amount ?? 0) - inQty),
      usage_stock: Math.max(0, Math.round(prod.usage_stock ?? 0) - outQty),
      closing_stock: nextClosing,
    });
  }

  await supabaseFetch<void>(
    `stock_movements?order_id=eq.${order.id}&user_uid=eq.${encodedUid}`,
    { method: 'DELETE' }
  );
}

export async function updateOrderSupabase(
  userUid: string,
  orderId: number,
  input: OrderInput
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  ensureSupabaseConfigured();
  const { partyName, orderDate, notes } = validateOrderFields(input);
  const encodedUid = encodeURIComponent(userUid);

  let orderRows: SupabaseOrderRow[];
  try {
    orderRows = await supabaseFetch<SupabaseOrderRow[]>(
      `orders?id=eq.${orderId}&user_uid=eq.${encodedUid}&limit=1`
    );
  } catch (error) {
    wrapMissingSchemaError(error);
  }

  const existingOrder = orderRows[0];
  if (!existingOrder) {
    throw new AppError(404, 'Order not found in your workspace.');
  }
  if (existingOrder.order_type !== input.orderType) {
    throw new AppError(400, 'Order type cannot be changed.');
  }

  const isCompletedDistribution =
    existingOrder.status === 'COMPLETED' &&
    existingOrder.order_type === 'SALES';

  if (existingOrder.status !== 'DRAFT' && !isCompletedDistribution) {
    throw new AppError(
      400,
      'Only draft orders or completed distributions within 7 days can be edited.'
    );
  }

  if (isCompletedDistribution) {
    const completedAt = new Date(
      existingOrder.processed_at ??
        existingOrder.created_at ??
        `${existingOrder.order_date}T00:00:00Z`
    );
    if (Date.now() - completedAt.getTime() > SEVEN_DAY_WINDOW_MS) {
      throw new AppError(
        400,
        'Completed distributions can only be edited within 7 days of completion.'
      );
    }
  }

  const allItems = await fetchSupabaseItems();
  const { idToItem } = buildSkuIdRegistry(allItems);
  const resolvedLines = input.items.map((item) => {
    const prod = idToItem.get(item.productId);
    if (!prod) {
      throw new AppError(400, 'One or more selected products were not found.');
    }
    if (prod.status === 'Archived' || prod.status === 'No') {
      throw new AppError(
        400,
        `Product "${prod.item_name}" is archived and cannot be added to an order.`
      );
    }
    return {
      productSku: prod.item_id,
      quantity: item.quantity,
      unitCostCents: item.unitCostCents,
    };
  });

  if (isCompletedDistribution) {
    await revertOrderStockEffectsSupabase(userUid, existingOrder, 'edit');
  }

  await supabaseFetch<SupabaseOrderRow[]>(
    `orders?id=eq.${orderId}&user_uid=eq.${encodedUid}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        party_name: partyName,
        order_date: orderDate,
        notes,
        status: 'DRAFT',
        updated_at: new Date().toISOString(),
      }),
    }
  );

  await supabaseFetch<void>(
    `order_items?order_id=eq.${orderId}&user_uid=eq.${encodedUid}`,
    { method: 'DELETE' }
  );

  await supabaseFetch<SupabaseOrderItemRow[]>('order_items', {
    method: 'POST',
    body: JSON.stringify(
      resolvedLines.map((line) => ({
        order_id: orderId,
        user_uid: userUid,
        product_sku: line.productSku,
        quantity: line.quantity,
        unit_cost_cents: line.unitCostCents,
      }))
    ),
  });

  if (input.saveAsDraft && !isCompletedDistribution) {
    return { orderId, alreadyProcessed: false };
  }

  const result = await executeOrderFulfillmentSupabase(userUid, orderId);
  if (isCompletedDistribution && existingOrder.processed_at) {
    await supabaseFetch<SupabaseOrderRow[]>(
      `orders?id=eq.${orderId}&user_uid=eq.${encodedUid}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ processed_at: existingOrder.processed_at }),
      }
    );
  }
  return result;
}

export async function processDraftOrderSupabase(
  userUid: string,
  orderId: number
): Promise<{ orderId: number; alreadyProcessed: boolean }> {
  ensureSupabaseConfigured();
  return executeOrderFulfillmentSupabase(userUid, orderId);
}

export async function deleteOrderSupabase(
  userUid: string,
  orderId: number
): Promise<void> {
  ensureSupabaseConfigured();
  const encodedUid = encodeURIComponent(userUid);

  let orderRows: SupabaseOrderRow[];
  try {
    orderRows = await supabaseFetch<SupabaseOrderRow[]>(
      `orders?id=eq.${orderId}&user_uid=eq.${encodedUid}&limit=1`
    );
  } catch (error) {
    wrapMissingSchemaError(error);
  }

  const order = orderRows[0];
  if (!order) {
    throw new AppError(404, 'Order not found.');
  }

  if (order.status === 'RECEIVED' || order.status === 'COMPLETED') {
    const processedAt = new Date(
      order.processed_at ?? order.created_at ?? `${order.order_date}T00:00:00Z`
    );
    if (Date.now() - processedAt.getTime() > SEVEN_DAY_WINDOW_MS) {
      throw new AppError(
        400,
        order.order_type === 'PURCHASE' || order.status === 'RECEIVED'
          ? 'Received purchase orders can only be deleted within 7 days of receipt.'
          : 'Completed departmental distributions can only be deleted within 7 days of completion.'
      );
    }
  }

  if (order.status !== 'DRAFT') {
    await revertOrderStockEffectsSupabase(userUid, order, 'delete');
  }

  await supabaseFetch<void>(
    `orders?id=eq.${orderId}&user_uid=eq.${encodedUid}`,
    { method: 'DELETE' }
  );
}

export async function seedSampleWorkspaceSupabase(): Promise<{
  seeded: boolean;
}> {
  ensureSupabaseConfigured();
  const items = await fetchSupabaseItems();
  if (items.length > 0) {
    return { seeded: false };
  }
  return { seeded: false };
}
