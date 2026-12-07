export type StockStatus = 'In Stock' | 'Low Stock' | 'Out of Stock';
export type MovementType = 'IN' | 'OUT';
export type OrderType = 'SALES' | 'PURCHASE';
export type OrderStatus = 'DRAFT' | 'COMPLETED' | 'RECEIVED';

export interface ProductRecord {
  id: number;
  userUid: string;
  sku: string;
  name: string;
  category: string;
  section: string | null;
  equipment: string | null;
  unit: string | null;
  storageCondition: string | null;
  brandName: string | null;
  supplier: string | null;
  expiryTracking: string | null;
  expiryDate: string | null;
  openingStock: number;
  stockIn: number;
  stockOut: number;
  reorderLevel: number;
  maximumStock: number | null;
  unitCostCents: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  // Computed fields
  currentStock: number;
  stockValueCents: number;
  status: StockStatus;
}

export interface StockMovementRecord {
  id: number;
  movementCode: string;
  userUid: string;
  productId: number;
  productSku: string;
  productName: string;
  type: MovementType;
  quantity: number;
  unitCostCents: number;
  totalValueCents: number;
  movementDate: string;
  reference: string;
  notes: string;
  reversedMovementId: number | null;
  isReversed: boolean;
  orderId: number | null;
  createdAt: string;
}

export interface OrderItemRecord {
  id: number;
  orderId: number;
  productId: number;
  productSku: string;
  productName: string;
  productSupplier: string | null;
  productCategory: string;
  productSection: string | null;
  quantity: number;
  unitCostCents: number;
  lineTotalCents: number;
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  userUid: string;
  orderType: OrderType;
  partyName: string;
  orderDate: string;
  status: OrderStatus;
  notes: string;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
  totalAmountCents: number;
  totalUnits: number;
  items: OrderItemRecord[];
}

export interface WorkspaceSnapshot {
  products: ProductRecord[];
  movements: StockMovementRecord[];
  orders: OrderRecord[];
}

export function computeCurrentStock(
  openingStock: number,
  stockIn: number,
  stockOut: number
): number {
  return openingStock + stockIn - stockOut;
}

export function computeStockStatus(
  currentStock: number,
  reorderLevel: number
): StockStatus {
  if (currentStock <= 0) {
    return 'Out of Stock';
  }
  if (currentStock <= reorderLevel) {
    return 'Low Stock';
  }
  return 'In Stock';
}

export function computeStockValueCents(
  currentStock: number,
  unitCostCents: number
): number {
  return currentStock * unitCostCents;
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function parseCurrencyToCents(input: string | number): number {
  const num = typeof input === 'number' ? input : Number.parseFloat(input);
  if (!Number.isFinite(num) || num < 0) {
    return NaN;
  }
  return Math.round(num * 100);
}

export const EXPIRY_ALERT_WINDOW_DAYS = 90;

export type ExpiryAlertStatus =
  | 'Expired'
  | 'Expiring Soon'
  | 'Valid'
  | 'Missing Date'
  | 'Not Tracked';

export interface ExpiryInfo {
  status: ExpiryAlertStatus;
  daysRemaining: number | null;
  isAlert: boolean;
  isExpired: boolean;
  isBlankTracking: boolean;
}

export function parseUtcDateMs(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

export function getProductExpiryInfo(
  product: Pick<ProductRecord, 'expiryTracking' | 'expiryDate'>,
  windowDays: number = EXPIRY_ALERT_WINDOW_DAYS,
  now: Date = new Date()
): ExpiryInfo {
  if (product.expiryTracking === 'No') {
    return {
      status: 'Not Tracked',
      daysRemaining: null,
      isAlert: false,
      isExpired: false,
      isBlankTracking: false,
    };
  }

  const expiryUtc = parseUtcDateMs(product.expiryDate);
  if (expiryUtc === null) {
    return {
      status: 'Missing Date',
      daysRemaining: null,
      isAlert: false,
      isExpired: false,
      isBlankTracking: true,
    };
  }

  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const daysRemaining = Math.round((expiryUtc - todayUtc) / 86400000);

  if (daysRemaining <= 0) {
    return {
      status: 'Expired',
      daysRemaining,
      isAlert: true,
      isExpired: true,
      isBlankTracking: false,
    };
  }

  if (daysRemaining <= windowDays) {
    return {
      status: 'Expiring Soon',
      daysRemaining,
      isAlert: true,
      isExpired: false,
      isBlankTracking: false,
    };
  }

  return {
    status: 'Valid',
    daysRemaining,
    isAlert: false,
    isExpired: false,
    isBlankTracking: false,
  };
}

export interface ExpirySummaryItem {
  product: ProductRecord;
  expiry: ExpiryInfo;
}

export interface ExpirySummary {
  alertCount: number;
  expiredCount: number;
  expiringSoonCount: number;
  blankTrackingCount: number;
  notTrackedCount: number;
  alertItems: ExpirySummaryItem[];
}

export function getExpirySummary(
  products: ProductRecord[],
  windowDays: number = EXPIRY_ALERT_WINDOW_DAYS,
  now: Date = new Date()
): ExpirySummary {
  let expiredCount = 0;
  let expiringSoonCount = 0;
  let blankTrackingCount = 0;
  let notTrackedCount = 0;
  const alertItems: ExpirySummaryItem[] = [];

  for (const product of products) {
    if (product.archived) continue;
    const expiry = getProductExpiryInfo(product, windowDays, now);
    if (expiry.status === 'Not Tracked') {
      notTrackedCount += 1;
    } else if (expiry.isBlankTracking) {
      blankTrackingCount += 1;
    } else if (expiry.isAlert) {
      if (expiry.isExpired) {
        expiredCount += 1;
      } else {
        expiringSoonCount += 1;
      }
      alertItems.push({ product, expiry });
    }
  }

  alertItems.sort(
    (a, b) => (a.expiry.daysRemaining ?? 0) - (b.expiry.daysRemaining ?? 0)
  );

  return {
    alertCount: alertItems.length,
    expiredCount,
    expiringSoonCount,
    blankTrackingCount,
    notTrackedCount,
    alertItems,
  };
}

