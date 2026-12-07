import type {
  MovementType,
  OrderType,
  ProductRecord,
  StockMovementRecord,
  WorkspaceSnapshot,
} from '../types/inventory';

let onUnauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorizedHandler = handler;
}

async function apiRequest<T>(
  path: string,
  token: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (response.status === 401 && onUnauthorizedHandler) {
    onUnauthorizedHandler();
  }
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string' && payload.error.length > 0
        ? payload.error
        : `Request failed with status ${response.status}`
    );
  }
  return payload as T;
}

export const inventoryApi = {
  getWorkspace(token: string) {
    return apiRequest<WorkspaceSnapshot>('/api/workspace', token);
  },

  seedSampleData(token: string) {
    return apiRequest<{ seeded: boolean }>(
      '/api/workspace/seed-sample',
      token,
      { method: 'POST' }
    );
  },

  createProduct(
    token: string,
    data: {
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
  ) {
    return apiRequest<ProductRecord>('/api/products', token, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateProduct(
    token: string,
    id: number,
    data: {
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
  ) {
    return apiRequest<ProductRecord>(`/api/products/${id}`, token, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  setProductArchived(token: string, id: number, archived: boolean) {
    return apiRequest<ProductRecord>(`/api/products/${id}/archive`, token, {
      method: 'PATCH',
      body: JSON.stringify({ archived }),
    });
  },

  recordMovement(
    token: string,
    data: {
      productId: number;
      type: MovementType;
      quantity: number;
      movementDate: string;
      reference?: string;
      notes?: string;
      idempotencyKey?: string;
    }
  ) {
    return apiRequest<StockMovementRecord>('/api/movements', token, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  reverseMovement(token: string, id: number, notes?: string) {
    return apiRequest<StockMovementRecord>(
      `/api/movements/${id}/reverse`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }
    );
  },

  createOrder(
    token: string,
    data: {
      orderType: OrderType;
      partyName: string;
      orderDate: string;
      notes?: string;
      saveAsDraft: boolean;
      items: { productId: number; quantity: number; unitCostCents: number }[];
    }
  ) {
    return apiRequest<{ orderId: number; alreadyProcessed: boolean }>(
      '/api/orders',
      token,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },

  updateOrder(
    token: string,
    orderId: number,
    data: {
      orderType: OrderType;
      partyName: string;
      orderDate: string;
      notes?: string;
      saveAsDraft: boolean;
      items: { productId: number; quantity: number; unitCostCents: number }[];
    }
  ) {
    return apiRequest<{ orderId: number; alreadyProcessed: boolean }>(
      `/api/orders/${orderId}`,
      token,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      }
    );
  },

  processOrder(token: string, orderId: number) {
    return apiRequest<{ orderId: number; alreadyProcessed: boolean }>(
      `/api/orders/${orderId}/process`,
      token,
      { method: 'POST' }
    );
  },

  deleteOrder(token: string, orderId: number) {
    return apiRequest<{ deleted: boolean }>(`/api/orders/${orderId}`, token, {
      method: 'DELETE',
    });
  },
};
