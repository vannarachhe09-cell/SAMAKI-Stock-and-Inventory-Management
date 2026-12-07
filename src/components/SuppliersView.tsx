import { useMemo, useState } from 'react';
import {
  ChevronRight,
  FileDown,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import {
  formatCurrency,
  type OrderRecord,
  type ProductRecord,
} from '../types/inventory';
import { downloadPdfReport } from '../lib/pdfExport';
import { OrderStatusBadge, StockStatusBadge } from './StatusBadge';

interface SuppliersViewProps {
  products: ProductRecord[];
  orders: OrderRecord[];
  onOpenPurchases: () => void;
}

interface SupplierSummary {
  name: string;
  products: ProductRecord[];
  activeProductCount: number;
  lowOrOutCount: number;
  totalUnitsInStock: number;
  totalStockValueCents: number;
  categories: string[];
  purchaseOrders: OrderRecord[];
  receivedOrderCount: number;
  draftOrderCount: number;
  totalPurchasedCents: number;
  lastOrderDate: string | null;
}

export function SuppliersView({
  products,
  orders,
  onOpenPurchases,
}: SuppliersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [activityFilter, setActivityFilter] = useState<
    'ALL' | 'WITH_ORDERS' | 'LOW_STOCK'
  >('ALL');
  const [selectedSupplierName, setSelectedSupplierName] = useState<
    string | null
  >(null);
  const [detailTab, setDetailTab] = useState<'products' | 'orders'>('products');

  const supplierSummaries = useMemo<SupplierSummary[]>(() => {
    const map = new Map<
      string,
      {
        name: string;
        products: ProductRecord[];
        purchaseOrders: OrderRecord[];
      }
    >();

    const ensureEntry = (rawName: string) => {
      const trimmed = rawName.trim();
      const key = trimmed.toLowerCase();
      let existing = map.get(key);
      if (!existing) {
        existing = { name: trimmed, products: [], purchaseOrders: [] };
        map.set(key, existing);
      }
      return existing;
    };

    for (const product of products) {
      if (product.archived) continue;
      const rawSupplier = product.supplier?.trim();
      if (!rawSupplier || rawSupplier.toUpperCase() === 'N/A') continue;
      ensureEntry(rawSupplier).products.push(product);
    }

    for (const order of orders) {
      if (order.orderType !== 'PURCHASE') continue;
      const rawParty = order.partyName?.trim();
      if (!rawParty || rawParty.toUpperCase() === 'N/A') continue;
      ensureEntry(rawParty).purchaseOrders.push(order);
    }

    const list: SupplierSummary[] = [];
    for (const entry of map.values()) {
      const categorySet = new Set<string>();
      let lowOrOutCount = 0;
      let totalUnitsInStock = 0;
      let totalStockValueCents = 0;

      for (const p of entry.products) {
        if (p.category) categorySet.add(p.category);
        if (p.status === 'Low Stock' || p.status === 'Out of Stock') {
          lowOrOutCount += 1;
        }
        totalUnitsInStock += p.currentStock;
        totalStockValueCents += p.stockValueCents;
      }

      const sortedOrders = [...entry.purchaseOrders].sort((a, b) =>
        b.orderDate.localeCompare(a.orderDate)
      );
      let receivedOrderCount = 0;
      let draftOrderCount = 0;
      let totalPurchasedCents = 0;

      for (const o of sortedOrders) {
        if (o.status === 'RECEIVED') {
          receivedOrderCount += 1;
          totalPurchasedCents += o.totalAmountCents;
        } else if (o.status === 'DRAFT') {
          draftOrderCount += 1;
        }
      }

      list.push({
        name: entry.name,
        products: [...entry.products].sort((a, b) =>
          a.sku.localeCompare(b.sku)
        ),
        activeProductCount: entry.products.length,
        lowOrOutCount,
        totalUnitsInStock,
        totalStockValueCents,
        categories: Array.from(categorySet).sort(),
        purchaseOrders: sortedOrders,
        receivedOrderCount,
        draftOrderCount,
        totalPurchasedCents,
        lastOrderDate: sortedOrders[0]?.orderDate ?? null,
      });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [products, orders]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of supplierSummaries) {
      for (const c of s.categories) {
        set.add(c);
      }
    }
    return Array.from(set).sort();
  }, [supplierSummaries]);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return supplierSummaries.filter((s) => {
      if (categoryFilter !== 'ALL' && !s.categories.includes(categoryFilter)) {
        return false;
      }
      if (
        activityFilter === 'WITH_ORDERS' &&
        s.purchaseOrders.length === 0
      ) {
        return false;
      }
      if (activityFilter === 'LOW_STOCK' && s.lowOrOutCount === 0) {
        return false;
      }
      if (q) {
        const matchesName = s.name.toLowerCase().includes(q);
        const matchesProduct = s.products.some(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q)
        );
        if (!matchesName && !matchesProduct) return false;
      }
      return true;
    });
  }, [supplierSummaries, searchQuery, categoryFilter, activityFilter]);

  const selectedSupplier = useMemo(() => {
    if (filteredSuppliers.length === 0) return null;
    if (selectedSupplierName) {
      const found = filteredSuppliers.find(
        (s) => s.name === selectedSupplierName
      );
      if (found) return found;
    }
    return filteredSuppliers[0];
  }, [filteredSuppliers, selectedSupplierName]);

  const overviewTotals = useMemo(() => {
    let totalSkus = 0;
    let totalStockValueCents = 0;
    let totalPurchasedCents = 0;
    let receivedOrders = 0;
    for (const s of filteredSuppliers) {
      totalSkus += s.activeProductCount;
      totalStockValueCents += s.totalStockValueCents;
      totalPurchasedCents += s.totalPurchasedCents;
      receivedOrders += s.receivedOrderCount;
    }
    return {
      supplierCount: filteredSuppliers.length,
      totalSkus,
      totalStockValueCents,
      totalPurchasedCents,
      receivedOrders,
    };
  }, [filteredSuppliers]);

  const hasNonDefaultFilters =
    Boolean(searchQuery.trim()) ||
    categoryFilter !== 'ALL' ||
    activityFilter !== 'ALL';

  const clearFilters = () => {
    setSearchQuery('');
    setCategoryFilter('ALL');
    setActivityFilter('ALL');
  };

  const handleSavePdf = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadPdfReport({
      filename: `samaki-suppliers-${stamp}.pdf`,
      title: 'Suppliers Directory & Valuation Report',
      subtitle: `${filteredSuppliers.length} supplier${filteredSuppliers.length === 1 ? '' : 's'}  |  Category: ${categoryFilter === 'ALL' ? 'All' : categoryFilter}`,
      generatedAt: stamp,
      summaryItems: [
        {
          label: 'Total Suppliers',
          value: String(overviewTotals.supplierCount),
          sublabel: 'Active vendors',
          accentColor: 'teal',
        },
        {
          label: 'Supplied SKUs',
          value: String(overviewTotals.totalSkus),
          sublabel: 'Active catalog items',
          accentColor: 'blue',
        },
        {
          label: 'Inventory Value',
          value: formatCurrency(overviewTotals.totalStockValueCents),
          sublabel: 'Current stock on hand',
          accentColor: 'green',
        },
        {
          label: 'Total Purchased',
          value: formatCurrency(overviewTotals.totalPurchasedCents),
          sublabel: `${overviewTotals.receivedOrders} received order${overviewTotals.receivedOrders === 1 ? '' : 's'}`,
          accentColor: 'amber',
        },
      ],
      columns: [
        { header: 'Supplier', width: 145 },
        { header: 'Categories', width: 125 },
        { header: 'SKUs', width: 50, align: 'right' },
        { header: 'Low / Out', width: 62, align: 'right' },
        { header: 'Stock Qty', width: 65, align: 'right' },
        { header: 'Stock Value', width: 92, align: 'right' },
        { header: 'POs', width: 48, align: 'right' },
        { header: 'Purchased', width: 83, align: 'right' },
        { header: 'Last Order', width: 50 },
      ],
      rows: filteredSuppliers.map((s) => [
        s.name,
        s.categories.join(', ') || '-',
        s.activeProductCount,
        s.lowOrOutCount,
        s.totalUnitsInStock,
        formatCurrency(s.totalStockValueCents),
        s.purchaseOrders.length,
        formatCurrency(s.totalPurchasedCents),
        s.lastOrderDate || '-',
      ]),
      footerRow: {
        label: `Total (${filteredSuppliers.length} suppliers)`,
        labelColSpan: 2,
        cells: [
          {
            colIndex: 2,
            text: overviewTotals.totalSkus.toLocaleString(),
            align: 'right',
          },
          {
            colIndex: 5,
            text: formatCurrency(overviewTotals.totalStockValueCents),
            align: 'right',
          },
          {
            colIndex: 7,
            text: formatCurrency(overviewTotals.totalPurchasedCents),
            align: 'right',
          },
        ],
      },
      emptyMessage: 'No suppliers match the selected filters.',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            Suppliers
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Track laboratory vendors, supplied catalog items, stock valuation, and purchase order history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={filteredSuppliers.length === 0}
            onClick={handleSavePdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#cbd8e1] bg-white hover:bg-[#f1f6f9] text-[#0f2537] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileDown className="w-4 h-4" />
            <span>Save PDF</span>
          </button>

          <button
            type="button"
            onClick={onOpenPurchases}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>Go to Purchases</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#dce6ec] p-5">
          <p className="text-xs font-semibold text-slate-500">
            Total Suppliers
          </p>
          <p className="mt-2 text-2xl font-bold font-mono-num text-[#0f2537]">
            {overviewTotals.supplierCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Active catalog &amp; PO vendors
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#dce6ec] p-5">
          <p className="text-xs font-semibold text-slate-500">
            Supplied Products
          </p>
          <p className="mt-2 text-2xl font-bold font-mono-num text-[#0f2537]">
            {overviewTotals.totalSkus}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Active SKUs linked to suppliers
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#dce6ec] p-5">
          <p className="text-xs font-semibold text-slate-500">
            Supplied Stock Value
          </p>
          <p className="mt-2 text-2xl font-bold font-mono-num text-[#16424d]">
            {formatCurrency(overviewTotals.totalStockValueCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Current inventory valuation
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#dce6ec] p-5">
          <p className="text-xs font-semibold text-slate-500">
            Total Purchased
          </p>
          <p className="mt-2 text-2xl font-bold font-mono-num text-[#0f2537]">
            {formatCurrency(overviewTotals.totalPurchasedCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {overviewTotals.receivedOrders} received purchase order
            {overviewTotals.receivedOrders === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-[#16424d] rounded-2xl border border-[#123842] shadow-sm p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search supplier, product SKU, or item name"
              placeholder="Search supplier, product SKU, or item name..."
              className="w-full pl-10 pr-9 py-2 text-sm rounded-xl border border-white/20 bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-white/40"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-[#0f2537] hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer shrink-0"
          >
            <option value="ALL">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Supplier filter mode"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#10333c] border border-white/15"
          >
            {(
              [
                { id: 'ALL', label: 'All Suppliers' },
                { id: 'WITH_ORDERS', label: 'With Purchase Orders' },
                { id: 'LOW_STOCK', label: 'Needs Restock' },
              ] as const
            ).map((tab) => {
              const isSelected = activityFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivityFilter(tab.id)}
                  className={`px-3.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-white text-[#0f2537] shadow-sm'
                      : 'text-teal-100 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {hasNonDefaultFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-semibold text-teal-100 hover:text-white cursor-pointer whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Suppliers Directory Table */}
      <div className="bg-white rounded-2xl border border-[#c8dae3] shadow-sm overflow-hidden">
        {filteredSuppliers.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {supplierSummaries.length === 0
                ? 'No suppliers recorded yet.'
                : 'No suppliers match your current filters.'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {supplierSummaries.length === 0
                ? 'Assign a supplier when adding products in Inventory or create a Purchase Order.'
                : 'Try clearing the search box or switching the category filter.'}
            </p>
            {supplierSummaries.length > 0 && hasNonDefaultFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-3 inline-flex items-center px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#f1f6f9] hover:bg-[#e4edf2] text-[#0f2537] cursor-pointer"
              >
                Clear search and filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[880px]">
              <thead>
                <tr className="bg-[#16424d] border-b border-[#123842] text-[11px] font-bold uppercase tracking-wide text-white whitespace-nowrap">
                  <th className="py-3.5 px-4">Supplier</th>
                  <th className="py-3.5 px-4 text-right">Active SKUs</th>
                  <th className="py-3.5 px-4 text-right">Stock Qty</th>
                  <th className="py-3.5 px-4 text-right">Stock Value</th>
                  <th className="py-3.5 px-4 text-right">Purchase Orders</th>
                  <th className="py-3.5 px-4 text-right">Total Purchased</th>
                  <th className="py-3.5 px-4">Last Order</th>
                  <th className="py-3.5 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e3edf2] text-sm">
                {filteredSuppliers.map((sup) => {
                  const isSelected = selectedSupplier?.name === sup.name;
                  return (
                    <tr
                      key={sup.name}
                      onClick={() => setSelectedSupplierName(sup.name)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#e6f3f2]'
                          : 'bg-white even:bg-[#f7fafc] hover:bg-[#eaf3f6]'
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0f2537]">
                          {sup.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {sup.categories.length > 0
                            ? sup.categories.join(' · ')
                            : 'Purchase vendor only'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-mono-num font-semibold text-[#0f2537]">
                          {sup.activeProductCount}
                        </div>
                        {sup.lowOrOutCount > 0 && (
                          <div className="text-[11px] font-medium text-[#b45309]">
                            {sup.lowOrOutCount} low / out
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-slate-700">
                        {sup.totalUnitsInStock}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-[#16424d]">
                        {formatCurrency(sup.totalStockValueCents)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-mono-num font-semibold text-[#0f2537]">
                          {sup.purchaseOrders.length}
                        </div>
                        {sup.purchaseOrders.length > 0 && (
                          <div className="text-[11px] text-slate-500">
                            {sup.receivedOrderCount} received
                            {sup.draftOrderCount > 0
                              ? ` · ${sup.draftOrderCount} draft`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                        {formatCurrency(sup.totalPurchasedCents)}
                      </td>
                      <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {sup.lastOrderDate || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSupplierName(sup.name);
                          }}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            isSelected
                              ? 'bg-[#16424d] text-white'
                              : 'text-[#16424d] hover:bg-[#dcecef]'
                          }`}
                        >
                          <span>{isSelected ? 'Viewing' : 'Inspect'}</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Supplier Details */}
      {selectedSupplier && (
        <div className="bg-white rounded-2xl border border-[#c8dae3] shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-[#e8eff4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0f2537]">
                {selectedSupplier.name}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedSupplier.activeProductCount} active SKU
                {selectedSupplier.activeProductCount === 1 ? '' : 's'} ·{' '}
                {selectedSupplier.totalUnitsInStock} units on hand ·{' '}
                {formatCurrency(selectedSupplier.totalStockValueCents)} stock
                value
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#f1f6f9] border border-[#dce6ec] self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setDetailTab('products')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  detailTab === 'products'
                    ? 'bg-white text-[#0f2537] shadow-sm'
                    : 'text-slate-600 hover:text-[#0f2537]'
                }`}
              >
                Supplied Items ({selectedSupplier.products.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('orders')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  detailTab === 'orders'
                    ? 'bg-white text-[#0f2537] shadow-sm'
                    : 'text-slate-600 hover:text-[#0f2537]'
                }`}
              >
                Purchase Orders ({selectedSupplier.purchaseOrders.length})
              </button>
            </div>
          </div>

          {detailTab === 'products' ? (
            selectedSupplier.products.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No active catalog items currently assigned to{' '}
                {selectedSupplier.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[780px]">
                  <thead>
                    <tr className="bg-[#f8fbfd] border-b border-[#eef3f7] text-xs font-semibold text-slate-500 whitespace-nowrap">
                      <th className="py-2.5 px-6">SKU</th>
                      <th className="py-2.5 px-4">Product Name</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4">Section</th>
                      <th className="py-2.5 px-4">Unit</th>
                      <th className="py-2.5 px-4 text-right">Stock Qty</th>
                      <th className="py-2.5 px-4 text-right">Unit Cost</th>
                      <th className="py-2.5 px-4 text-right">Stock Value</th>
                      <th className="py-2.5 px-6">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f8] text-xs">
                    {selectedSupplier.products.map((product) => (
                      <tr
                        key={product.id}
                        className="hover:bg-[#f9fbfd] transition-colors"
                      >
                        <td className="py-2.5 px-6 font-mono-num font-semibold text-[#16424d] whitespace-nowrap">
                          {product.sku}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-[#0f2537]">
                          {product.name}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {product.category}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {product.section && product.section !== 'N/A'
                            ? product.section
                            : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {product.unit || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                          {product.currentStock}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-slate-600">
                          {formatCurrency(product.unitCostCents)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                          {formatCurrency(product.stockValueCents)}
                        </td>
                        <td className="py-2.5 px-6">
                          <StockStatusBadge
                            status={product.status}
                            archived={product.archived}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : selectedSupplier.purchaseOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No purchase orders recorded for {selectedSupplier.name} yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-[#f8fbfd] border-b border-[#eef3f7] text-xs font-semibold text-slate-500 whitespace-nowrap">
                    <th className="py-2.5 px-6">Order No.</th>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Line Items</th>
                    <th className="py-2.5 px-4 text-right">Total Units</th>
                    <th className="py-2.5 px-4 text-right">Total Amount</th>
                    <th className="py-2.5 px-6">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f8] text-xs">
                  {selectedSupplier.purchaseOrders.map((order) => (
                    <tr
                      key={order.id}
                      className="hover:bg-[#f9fbfd] transition-colors"
                    >
                      <td className="py-2.5 px-6 font-mono-num font-bold text-[#0f2537] whitespace-nowrap">
                        {order.orderNumber}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                        {order.orderDate}
                      </td>
                      <td className="py-2.5 px-4">
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-600">
                        {order.items.length}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                        {order.totalUnits}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                        {formatCurrency(order.totalAmountCents)}
                      </td>
                      <td className="py-2.5 px-6 text-slate-600">
                        {order.notes || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
