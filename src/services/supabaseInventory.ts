export interface SupabaseInventoryItem {
  item_id: string;
  item_name: string;
  category: string | null;
  section: string | null;
  equipment: string | null;
  unit: string | null;
  amount: number;
  unit_price: number | null;
  expiry_date: string | null;
  brand_name: string | null;
  supplier: string | null;
  expiry_tracking: string | null;
  maximum_stock: number | null;
  minimum_stock: number | null;
  usage_stock: number;
  closing_stock: number;
  storage_condition: string | null;
  status: string;
}

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) {
    return null;
  }
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

export class SupabaseHttpError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string, message: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export function isSupabaseTableMissingError(error: unknown): boolean {
  if (error instanceof SupabaseHttpError) {
    return (
      error.status === 404 ||
      error.body.includes('PGRST205') ||
      error.body.includes('does not exist')
    );
  }
  return false;
}

export async function supabaseFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const config = getSupabaseConfig();
  if (!config) {
    throw new Error('Supabase is not configured.');
  }

  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new SupabaseHttpError(
      response.status,
      errText,
      `Supabase request failed (${response.status}): ${errText || response.statusText}`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export async function fetchSupabaseItems(): Promise<SupabaseInventoryItem[]> {
  return supabaseFetch<SupabaseInventoryItem[]>(
    'inventory_items?select=*&order=item_id.asc'
  );
}

export async function fetchSupabaseItemBySku(
  sku: string
): Promise<SupabaseInventoryItem | null> {
  const rows = await supabaseFetch<SupabaseInventoryItem[]>(
    `inventory_items?item_id=eq.${encodeURIComponent(sku)}&limit=1`
  );
  return rows[0] ?? null;
}

export async function insertSupabaseItem(item: {
  item_id: string;
  item_name: string;
  category: string;
  section?: string | null;
  equipment?: string | null;
  unit?: string | null;
  storage_condition?: string | null;
  brand_name?: string | null;
  supplier?: string | null;
  expiry_tracking?: string | null;
  expiry_date?: string | null;
  amount: number;
  usage_stock: number;
  closing_stock: number;
  minimum_stock: number;
  maximum_stock?: number | null;
  unit_price: number;
  status: string;
}): Promise<SupabaseInventoryItem> {
  const rows = await supabaseFetch<SupabaseInventoryItem[]>('inventory_items', {
    method: 'POST',
    headers: {
      Prefer: 'return=representation',
    },
    body: JSON.stringify(item),
  });
  return rows[0];
}

export async function updateSupabaseItem(
  currentItemId: string,
  patch: Partial<{
    item_id: string;
    item_name: string;
    category: string;
    section: string | null;
    equipment: string | null;
    unit: string | null;
    storage_condition: string | null;
    brand_name: string | null;
    supplier: string | null;
    expiry_tracking: string | null;
    expiry_date: string | null;
    amount: number;
    usage_stock: number;
    closing_stock: number;
    minimum_stock: number;
    maximum_stock: number | null;
    unit_price: number;
    status: string;
  }>
): Promise<SupabaseInventoryItem | null> {
  const rows = await supabaseFetch<SupabaseInventoryItem[]>(
    `inventory_items?item_id=eq.${encodeURIComponent(currentItemId)}`,
    {
      method: 'PATCH',
      headers: {
        Prefer: 'return=representation',
      },
      body: JSON.stringify(patch),
    }
  );
  return rows[0] ?? null;
}

export async function deleteSupabaseItem(itemId: string): Promise<void> {
  await supabaseFetch<void>(
    `inventory_items?item_id=eq.${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
    }
  );
}
