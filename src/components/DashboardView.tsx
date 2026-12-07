import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Boxes,
  Clock,
  Database,
  Package,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  EXPIRY_ALERT_WINDOW_DAYS,
  formatCurrency,
  getExpirySummary,
  type ProductRecord,
  type StockMovementRecord,
} from '../types/inventory';
import { StockBarChart } from './StockBarChart';
import {
  DashboardAnalyticsPanel,
  InventoryManagementDashboardCard,
} from './DashboardAnalyticsPanel';
import { MovementTypeBadge } from './StatusBadge';

interface DashboardViewProps {
  products: ProductRecord[];
  movements: StockMovementRecord[];
  seeding: boolean;
  refreshing: boolean;
  onRefresh: () => Promise<void>;
  onSeedSampleData: () => Promise<void>;
  onOpenLowStockInventory: () => void;
  onOpenExpiringInventory: () => void;
  onOpenMissingExpiryInventory: () => void;
  onOpenInventory: () => void;
  onOpenCategoryInventory: (category?: string) => void;
  onOpenTransactions: () => void;
}

export function DashboardView({
  products,
  movements,
  seeding,
  refreshing,
  onRefresh,
  onSeedSampleData,
  onOpenLowStockInventory,
  onOpenExpiringInventory,
  onOpenMissingExpiryInventory,
  onOpenInventory,
  onOpenCategoryInventory,
  onOpenTransactions,
}: DashboardViewProps) {
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedSection, setSelectedSection] = useState('ALL');
  const [selectedEquipment, setSelectedEquipment] = useState('ALL');
  const [selectedSupplier, setSelectedSupplier] = useState('ALL');

  const activeProducts = useMemo(
    () => products.filter((p) => !p.archived),
    [products]
  );

  const filterOptions = useMemo(() => {
    const categories = new Set<string>();
    const sections = new Set<string>();
    const equipment = new Set<string>();
    const suppliers = new Set<string>();

    for (const p of activeProducts) {
      if (p.category) categories.add(p.category);
      if (p.section && p.section !== 'N/A') sections.add(p.section);
      if (p.equipment && p.equipment !== 'N/A') equipment.add(p.equipment);
      if (p.supplier && p.supplier !== 'N/A') suppliers.add(p.supplier);
    }

    return {
      categories: Array.from(categories).sort(),
      sections: Array.from(sections).sort(),
      equipment: Array.from(equipment).sort(),
      suppliers: Array.from(suppliers).sort(),
    };
  }, [activeProducts]);

  const scopedProducts = useMemo(() => {
    return activeProducts.filter((p) => {
      if (selectedCategory !== 'ALL' && p.category !== selectedCategory) {
        return false;
      }
      if (selectedSection !== 'ALL' && (p.section ?? '') !== selectedSection) {
        return false;
      }
      if (
        selectedEquipment !== 'ALL' &&
        (p.equipment ?? '') !== selectedEquipment
      ) {
        return false;
      }
      if (
        selectedSupplier !== 'ALL' &&
        (p.supplier ?? '') !== selectedSupplier
      ) {
        return false;
      }
      return true;
    });
  }, [
    activeProducts,
    selectedCategory,
    selectedSection,
    selectedEquipment,
    selectedSupplier,
  ]);

  const scopedProductIds = useMemo(
    () => new Set(scopedProducts.map((p) => p.id)),
    [scopedProducts]
  );

  const hasScopeFilter =
    selectedCategory !== 'ALL' ||
    selectedSection !== 'ALL' ||
    selectedEquipment !== 'ALL' ||
    selectedSupplier !== 'ALL';

  const resetScope = () => {
    setSelectedCategory('ALL');
    setSelectedSection('ALL');
    setSelectedEquipment('ALL');
    setSelectedSupplier('ALL');
  };

  const totalProducts = scopedProducts.length;
  const totalUnits = scopedProducts.reduce((sum, p) => sum + p.currentStock, 0);
  const lowStockAlerts = scopedProducts.filter(
    (p) => p.status === 'Low Stock' || p.status === 'Out of Stock'
  ).length;
  const expirySummary = useMemo(
    () => getExpirySummary(scopedProducts, EXPIRY_ALERT_WINDOW_DAYS),
    [scopedProducts]
  );

  const scopedMovements = useMemo(
    () => movements.filter((m) => scopedProductIds.has(m.productId)),
    [movements, scopedProductIds]
  );

  const recentMovements = useMemo(
    () => scopedMovements.slice(0, 7),
    [scopedMovements]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live stock overview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#cbd8e1] bg-white hover:bg-slate-50 text-[#0f2537] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing...' : 'Sync'}</span>
          </button>
          {products.length === 0 && (
            <button
              type="button"
              onClick={onSeedSampleData}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#168d86] hover:bg-[#11746e] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              <span>{seeding ? 'Loading sample data...' : 'Load sample data'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInventory}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Manage Inventory</span>
          </button>
        </div>
      </div>

      {/* Overview Scope Filter Bar */}
      <div className="bg-[#16424d] rounded-2xl border border-[#123842] shadow-sm px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-white mr-1 whitespace-nowrap">
            Overview Scope
          </span>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter overview by category"
            className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
          >
            <option value="ALL">All Categories</option>
            {filterOptions.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={selectedSection}
            onChange={(e) => setSelectedSection(e.target.value)}
            aria-label="Filter overview by section"
            className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
          >
            <option value="ALL">All Sections</option>
            {filterOptions.sections.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <select
            value={selectedEquipment}
            onChange={(e) => setSelectedEquipment(e.target.value)}
            aria-label="Filter overview by equipment"
            className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
          >
            <option value="ALL">All Equipment</option>
            {filterOptions.equipment.map((eq) => (
              <option key={eq} value={eq}>
                {eq}
              </option>
            ))}
          </select>

          <select
            value={selectedSupplier}
            onChange={(e) => setSelectedSupplier(e.target.value)}
            aria-label="Filter overview by supplier"
            className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
          >
            <option value="ALL">All Suppliers</option>
            {filterOptions.suppliers.map((sup) => (
              <option key={sup} value={sup}>
                {sup}
              </option>
            ))}
          </select>

          {hasScopeFilter && (
            <button
              type="button"
              onClick={resetScope}
              className="text-xs font-semibold text-teal-100 hover:text-white px-2 py-1 cursor-pointer whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Empty workspace prompt */}
      {products.length === 0 && (
        <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div>
            <h2 className="text-base font-bold text-[#0f2537]">
              Your workspace is ready
            </h2>
            <p className="mt-1 text-sm text-slate-600 max-w-xl">
              Load our sample small-business electronics & office catalog (laptops, monitors, keyboards, printers) to explore charts, alerts, and orders right away, or add your own products in Inventory.
            </p>
          </div>
          <button
            type="button"
            onClick={onSeedSampleData}
            disabled={seeding}
            className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#168d86] hover:bg-[#11746e] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Database className="w-4 h-4" />
            <span>{seeding ? 'Loading...' : 'Load sample data'}</span>
          </button>
        </div>
      )}

      {/* Four Dashboard Metric Cards: Navy, Teal, Coral, Amber */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <div className="rounded-2xl bg-[#16424d] text-white p-6 shadow-sm flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-white/12 flex items-center justify-center shrink-0">
            <Package className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-blue-100/90 uppercase">
              Total Products
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums leading-none">
              {totalProducts.toLocaleString()}
            </p>
            <p className="mt-1.5 text-xs text-blue-100/75">Active SKUs tracked</p>
          </div>
        </div>

        <div className="rounded-2xl bg-[#168d86] text-white p-6 shadow-sm flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Boxes className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-teal-50/90 uppercase">
              Total Units in Stock
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums leading-none">
              {totalUnits.toLocaleString()}
            </p>
            <p className="mt-1.5 text-xs text-teal-50/80">
              Across scoped active items
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLowStockInventory}
          className="text-left rounded-2xl bg-[#ff5a52] hover:bg-[#f24d45] text-white p-6 shadow-sm flex items-center gap-4 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b2e59]"
        >
          <div className="w-13 h-13 rounded-2xl bg-white/18 flex items-center justify-center shrink-0">
            <Bell className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-red-50/95 uppercase">
              Low Stock Alerts
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums leading-none">
              {lowStockAlerts.toLocaleString()}
            </p>
            <p className="mt-1.5 text-xs text-red-50/90 inline-flex items-center gap-1">
              <span>At or below reorder</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 shrink-0" />
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenExpiringInventory}
          className="text-left rounded-2xl bg-[#d97706] hover:bg-[#c26705] text-white p-6 shadow-sm flex items-center gap-4 transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b2e59]"
        >
          <div className="w-13 h-13 rounded-2xl bg-white/18 flex items-center justify-center shrink-0">
            <Clock className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-amber-50/95 uppercase">
              Expiry Alerts
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums leading-none">
                {expirySummary.alertCount.toLocaleString()}
              </span>
              <span className="text-xs font-semibold text-amber-100/90 font-mono-num">
                ≤ {EXPIRY_ALERT_WINDOW_DAYS}d
              </span>
            </div>
            <p className="mt-1.5 text-xs text-amber-50/95 inline-flex items-center gap-1 font-mono-num">
              <span>
                {expirySummary.expiredCount > 0
                  ? `${expirySummary.expiredCount} expired · `
                  : ''}
                {expirySummary.blankTrackingCount} tracking blank
              </span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 shrink-0" />
            </p>
          </div>
        </button>
      </div>

      {/* Inventory & Stock Management Dashboard Panel (Charts, Quick Summary, Tracker, Low Stock & Expiry Alerts) */}
      <DashboardAnalyticsPanel
        products={scopedProducts}
        expirySummary={expirySummary}
        onOpenInventory={onOpenInventory}
        onOpenLowStockInventory={onOpenLowStockInventory}
        onOpenExpiringInventory={onOpenExpiringInventory}
        onOpenMissingExpiryInventory={onOpenMissingExpiryInventory}
      />

      {/* Recent Transactions Table */}
      <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden">
        <div className="bg-[#16424d] text-white px-5 py-3.5 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold tracking-tight">
              Recent Transactions
            </h2>
            <p className="text-xs text-teal-100/90 mt-0.5">
              Latest stock movements and order fulfillments
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenTransactions}
            className="text-xs font-semibold text-teal-100 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>View all transactions</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentMovements.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {hasScopeFilter
              ? 'No stock movements found for the selected Overview Scope.'
              : 'No stock movements recorded yet. Record a Stock In or Stock Out entry to see activity here.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#f6f9fb] border-b border-[#e8eff4] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Transaction ID</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Quantity</th>
                  <th className="py-3 px-4 text-right">Unit Cost</th>
                  <th className="py-3 px-4 text-right">Total Value</th>
                  <th className="py-3 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3f7] text-sm">
                {recentMovements.map((m) => (
                  <tr
                    key={m.id}
                    className="hover:bg-[#f9fbfd] transition-colors"
                  >
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {m.movementDate}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#0f2537] whitespace-nowrap">
                      {m.movementCode}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#0f2537]">
                      {m.productName}
                    </td>
                    <td className="py-3 px-4">
                      <MovementTypeBadge type={m.type} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                      {m.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-600">
                      {formatCurrency(m.unitCostCents)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-medium text-[#0f2537]">
                      {formatCurrency(m.totalValueCents)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-[220px] truncate">
                      {m.notes || m.reference || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inventory & Stock Management Dashboard Panel */}
      <InventoryManagementDashboardCard
        products={scopedProducts}
        movements={scopedMovements}
        onSelectCategory={onOpenCategoryInventory}
      />

      {/* Bar chart of current stock by product */}
      <StockBarChart products={scopedProducts} />
    </div>
  );
}
