import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { inventoryApi } from './lib/api';
import type {
  MovementType,
  OrderType,
  WorkspaceSnapshot,
} from './types/inventory';
import { SignInScreen } from './components/SignInScreen';
import { Sidebar, type NavTab } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import {
  InventoryView,
  type InventoryStatusFilter,
} from './components/InventoryView';
import { TransactionsView } from './components/TransactionsView';
import { OrdersView } from './components/OrdersView';
import { SuppliersView } from './components/SuppliersView';
import { ReportsView } from './components/ReportsView';

function WorkspaceApp() {
  const { user, loading: authLoading, logout, getToken } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [inventoryStatusFilter, setInventoryStatusFilter] =
    useState<InventoryStatusFilter>('all_items');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] =
    useState<string>('ALL');
  const [quickMoveProductId, setQuickMoveProductId] = useState<number | null>(
    null
  );

  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>({
    products: [],
    movements: [],
    orders: [],
  });
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const refreshWorkspace = useCallback(async () => {
    if (!user) return;
    setWorkspaceError(null);
    try {
      const token = await getToken();
      const data = await inventoryApi.getWorkspace(token);
      setSnapshot(data);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Failed to load inventory data.'
      );
    }
  }, [user, getToken]);

  const handleManualRefresh = useCallback(async () => {
    if (!user || refreshing) return;
    setRefreshing(true);
    try {
      await refreshWorkspace();
    } finally {
      setRefreshing(false);
    }
  }, [user, refreshing, refreshWorkspace]);

  useEffect(() => {
    if (!user) {
      setSnapshot({ products: [], movements: [], orders: [] });
      return;
    }
    setLoadingWorkspace(true);
    refreshWorkspace().finally(() => setLoadingWorkspace(false));
  }, [user, refreshWorkspace]);

  useEffect(() => {
    if (!user) return;
    const onFocus = () => {
      refreshWorkspace();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [user, refreshWorkspace]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#eef4f7] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-medium text-[#16424d]">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span>Loading SAMAKI Medical Lab Stock and Inventory Management...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <SignInScreen />;
  }

  const lowAlertCount = snapshot.products.filter(
    (p) =>
      !p.archived && (p.status === 'Low Stock' || p.status === 'Out of Stock')
  ).length;

  const handleSeedSampleData = async () => {
    setSeeding(true);
    setWorkspaceError(null);
    try {
      const token = await getToken();
      await inventoryApi.seedSampleData(token);
      await refreshWorkspace();
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Failed to load sample data.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateProduct = async (data: {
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
  }) => {
    const token = await getToken();
    await inventoryApi.createProduct(token, data);
    await refreshWorkspace();
  };

  const handleUpdateProduct = async (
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
  ) => {
    const token = await getToken();
    await inventoryApi.updateProduct(token, id, data);
    await refreshWorkspace();
  };

  const handleSetArchived = async (id: number, archived: boolean) => {
    const token = await getToken();
    await inventoryApi.setProductArchived(token, id, archived);
    await refreshWorkspace();
  };

  const handleRecordMovement = async (data: {
    productId: number;
    type: MovementType;
    quantity: number;
    movementDate: string;
    reference?: string;
    notes?: string;
    idempotencyKey: string;
  }) => {
    const token = await getToken();
    await inventoryApi.recordMovement(token, data);
    await refreshWorkspace();
  };

  const handleReverseMovement = async (id: number, notes?: string) => {
    const token = await getToken();
    await inventoryApi.reverseMovement(token, id, notes);
    await refreshWorkspace();
  };

  const handleCreateOrder = async (data: {
    orderType: OrderType;
    partyName: string;
    orderDate: string;
    notes?: string;
    saveAsDraft: boolean;
    items: { productId: number; quantity: number; unitCostCents: number }[];
  }) => {
    const token = await getToken();
    await inventoryApi.createOrder(token, data);
    await refreshWorkspace();
  };

  const handleUpdateOrder = async (
    orderId: number,
    data: {
      orderType: OrderType;
      partyName: string;
      orderDate: string;
      notes?: string;
      saveAsDraft: boolean;
      items: { productId: number; quantity: number; unitCostCents: number }[];
    }
  ) => {
    const token = await getToken();
    await inventoryApi.updateOrder(token, orderId, data);
    await refreshWorkspace();
  };

  const handleProcessOrder = async (orderId: number) => {
    const token = await getToken();
    await inventoryApi.processOrder(token, orderId);
    await refreshWorkspace();
  };

  const handleDeleteOrder = async (orderId: number) => {
    const token = await getToken();
    await inventoryApi.deleteOrder(token, orderId);
    await refreshWorkspace();
  };

  const handleOpenLowStockInventory = () => {
    setInventoryStatusFilter('low_or_out');
    setInventoryCategoryFilter('ALL');
    setActiveTab('inventory');
  };

  const handleOpenExpiringInventory = () => {
    setInventoryStatusFilter('expiring_soon');
    setInventoryCategoryFilter('ALL');
    setActiveTab('inventory');
  };

  const handleOpenMissingExpiryInventory = () => {
    setInventoryStatusFilter('missing_expiry');
    setInventoryCategoryFilter('ALL');
    setActiveTab('inventory');
  };

  const handleOpenCategoryInventory = (category?: string) => {
    setInventoryStatusFilter('all_active');
    setInventoryCategoryFilter(
      category && category !== 'Others' ? category : 'ALL'
    );
    setActiveTab('inventory');
  };

  return (
    <div className="min-h-screen bg-[#eef4f7] flex flex-col lg:flex-row">
      <Sidebar
        user={user}
        activeTab={activeTab}
        lowAlertCount={lowAlertCount}
        onSelectTab={(tab) => {
          if (tab === 'inventory' && activeTab !== 'inventory') {
            setInventoryStatusFilter('all_items');
            setInventoryCategoryFilter('ALL');
          }
          setActiveTab(tab);
          refreshWorkspace();
        }}
        onLogout={logout}
      />

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1440px]">
        {workspaceError && (
          <div
            role="alert"
            className="mb-6 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm text-[#B42318] flex items-center justify-between gap-4"
          >
            <span>{workspaceError}</span>
            <button
              type="button"
              onClick={() => refreshWorkspace()}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {loadingWorkspace ? (
          <div className="space-y-6">
            <div className="h-8 w-48 bg-slate-200/80 rounded-lg animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="h-28 bg-slate-200/80 rounded-2xl animate-pulse" />
              <div className="h-28 bg-slate-200/80 rounded-2xl animate-pulse" />
              <div className="h-28 bg-slate-200/80 rounded-2xl animate-pulse" />
            </div>
            <div className="h-72 bg-white rounded-2xl border border-[#dce6ec] animate-pulse" />
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                products={snapshot.products}
                movements={snapshot.movements}
                seeding={seeding}
                refreshing={refreshing}
                onRefresh={handleManualRefresh}
                onSeedSampleData={handleSeedSampleData}
                onOpenLowStockInventory={handleOpenLowStockInventory}
                onOpenExpiringInventory={handleOpenExpiringInventory}
                onOpenMissingExpiryInventory={handleOpenMissingExpiryInventory}
                onOpenInventory={() => {
                  setInventoryStatusFilter('all_items');
                  setInventoryCategoryFilter('ALL');
                  setActiveTab('inventory');
                }}
                onOpenCategoryInventory={handleOpenCategoryInventory}
                onOpenTransactions={() => setActiveTab('transactions')}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryView
                products={snapshot.products}
                statusFilter={inventoryStatusFilter}
                onStatusFilterChange={setInventoryStatusFilter}
                categoryFilter={inventoryCategoryFilter}
                onCategoryFilterChange={setInventoryCategoryFilter}
                seeding={seeding}
                refreshing={refreshing}
                onRefresh={handleManualRefresh}
                onSeedSampleData={handleSeedSampleData}
                onCreateProduct={handleCreateProduct}
                onUpdateProduct={handleUpdateProduct}
                onSetArchived={handleSetArchived}
                onQuickMovement={(id) => {
                  setQuickMoveProductId(id);
                  setActiveTab('transactions');
                }}
              />
            )}

            {activeTab === 'transactions' && (
              <TransactionsView
                products={snapshot.products}
                movements={snapshot.movements}
                initialProductId={quickMoveProductId}
                onRecordMovement={handleRecordMovement}
                onReverseMovement={handleReverseMovement}
              />
            )}

            {activeTab === 'purchases' && (
              <OrdersView
                key="purchases"
                mode="purchases"
                products={snapshot.products}
                orders={snapshot.orders}
                onCreateOrder={handleCreateOrder}
                onUpdateOrder={handleUpdateOrder}
                onProcessOrder={handleProcessOrder}
                onDeleteOrder={handleDeleteOrder}
              />
            )}

            {activeTab === 'distribution' && (
              <OrdersView
                key="distribution"
                mode="distribution"
                products={snapshot.products}
                orders={snapshot.orders}
                onCreateOrder={handleCreateOrder}
                onUpdateOrder={handleUpdateOrder}
                onProcessOrder={handleProcessOrder}
                onDeleteOrder={handleDeleteOrder}
              />
            )}

            {activeTab === 'suppliers' && (
              <SuppliersView
                products={snapshot.products}
                orders={snapshot.orders}
                onOpenPurchases={() => setActiveTab('purchases')}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                products={snapshot.products}
                movements={snapshot.movements}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceApp />
    </AuthProvider>
  );
}
