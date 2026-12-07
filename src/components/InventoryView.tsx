import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Database,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  EXPIRY_ALERT_WINDOW_DAYS,
  formatCurrency,
  getProductExpiryInfo,
  parseCurrencyToCents,
  type ProductRecord,
} from '../types/inventory';
import { ExpiryStatusBadge, StockStatusBadge } from './StatusBadge';

export type InventoryStatusFilter =
  | 'all_items'
  | 'all_active'
  | 'in_stock'
  | 'low_or_out'
  | 'low_stock'
  | 'out_of_stock'
  | 'expiring_soon'
  | 'missing_expiry'
  | 'archived';

type StockStateFilter =
  | 'ALL'
  | 'in_stock'
  | 'low_or_out'
  | 'low_stock'
  | 'out_of_stock'
  | 'expiring_soon'
  | 'missing_expiry';

type ActivityFilter = 'all' | 'active' | 'inactive';

interface InventoryViewProps {
  products: ProductRecord[];
  statusFilter: InventoryStatusFilter;
  onStatusFilterChange: (filter: InventoryStatusFilter) => void;
  categoryFilter: string;
  onCategoryFilterChange: (category: string) => void;
  seeding: boolean;
  refreshing: boolean;
  onRefresh: () => Promise<void>;
  onSeedSampleData: () => Promise<void>;
  onCreateProduct: (data: {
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
  }) => Promise<void>;
  onUpdateProduct: (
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
  ) => Promise<void>;
  onSetArchived: (id: number, archived: boolean) => Promise<void>;
  onQuickMovement: (productId: number) => void;
}

const DEFAULT_CATEGORIES = ['Rapid Test', 'Consumable', 'Reagent'];

const DEFAULT_SECTIONS = [
  'Biochemistry',
  'General Laboratory',
  'Micrology',
  'Phlebotomy',
  'Hematology',
  'Immunology',
  'Serology',
  'Microbiology',
  'Urinalysis',
  'Warehouse',
];

const DEFAULT_STORAGE_CONDITIONS = [
  '2–8°C (Refrigerated)',
  '15–25°C (Room Temperature)',
  '-20°C (Frozen)',
  '-80°C (Ultra-Low Freezer)',
  'Cool & Dry Place',
];

export function InventoryView({
  products,
  statusFilter,
  onStatusFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  seeding,
  refreshing,
  onRefresh,
  onSeedSampleData,
  onCreateProduct,
  onUpdateProduct,
  onSetArchived,
  onQuickMovement,
}: InventoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('ALL');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>(() =>
    statusFilter === 'archived'
      ? 'inactive'
      : statusFilter === 'all_items'
      ? 'all'
      : 'active'
  );
  const [stockStateFilter, setStockStateFilter] = useState<StockStateFilter>(
    () =>
      statusFilter === 'all_active' ||
      statusFilter === 'all_items' ||
      statusFilter === 'archived'
        ? 'ALL'
        : statusFilter
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(
    null
  );

  useEffect(() => {
    if (statusFilter === 'archived') {
      setActivityFilter('inactive');
      setStockStateFilter('ALL');
    } else if (statusFilter === 'all_items') {
      setActivityFilter('all');
      setStockStateFilter('ALL');
    } else if (statusFilter === 'all_active') {
      setActivityFilter('active');
      setStockStateFilter('ALL');
    } else {
      setActivityFilter('active');
      setStockStateFilter(statusFilter);
    }
  }, [statusFilter]);

  // Form state
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Reagent');
  const [section, setSection] = useState('Biochemistry');
  const [equipment, setEquipment] = useState('N/A');
  const [unit, setUnit] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [storageCondition, setStorageCondition] = useState(
    '2–8°C (Refrigerated)'
  );
  const [brandName, setBrandName] = useState('');
  const [supplier, setSupplier] = useState('');
  const [expiryTracking, setExpiryTracking] = useState('Yes');
  const [expiryDate, setExpiryDate] = useState('');
  const [reorderLevel, setReorderLevel] = useState('2');
  const [maximumStock, setMaximumStock] = useState('10');
  const [openingStock, setOpeningStock] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const skuInputRef = useRef<HTMLInputElement>(null);

  const duplicateProduct = useMemo(() => {
    const normalizedSku = sku.trim().toLowerCase();
    if (!normalizedSku) return null;
    return (
      products.find(
        (p) =>
          p.id !== editingProduct?.id &&
          p.sku.trim().toLowerCase() === normalizedSku
      ) ?? null
    );
  }, [products, sku, editingProduct]);

  const showFormError = (message: string) => {
    setFormError(message);
    formRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.supplier && p.supplier !== 'N/A') set.add(p.supplier);
    }
    return Array.from(set).sort();
  }, [products]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [products]);

  const sections = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.section && p.section !== 'N/A') set.add(p.section);
    }
    return Array.from(set).sort();
  }, [products]);

  const modalCategoryOptions = useMemo(() => {
    const set = new Set(DEFAULT_CATEGORIES);
    if (editingProduct?.category) {
      set.add(editingProduct.category);
    }
    return Array.from(set);
  }, [editingProduct]);

  const modalSectionOptions = useMemo(() => {
    const set = new Set(DEFAULT_SECTIONS);
    for (const p of products) {
      if (p.section && p.section !== 'N/A') set.add(p.section);
    }
    return Array.from(set);
  }, [products]);

  const modalStorageOptions = useMemo(() => {
    const set = new Set(DEFAULT_STORAGE_CONDITIONS);
    for (const p of products) {
      if (p.storageCondition && p.storageCondition !== 'N/A') {
        set.add(p.storageCondition);
      }
    }
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activityFilter === 'active' && p.archived) {
        return false;
      }
      if (activityFilter === 'inactive' && !p.archived) {
        return false;
      }

      if (stockStateFilter === 'in_stock' && p.status !== 'In Stock') {
        return false;
      }
      if (stockStateFilter === 'low_stock' && p.status !== 'Low Stock') {
        return false;
      }
      if (
        stockStateFilter === 'low_or_out' &&
        p.status !== 'Low Stock' &&
        p.status !== 'Out of Stock'
      ) {
        return false;
      }
      if (stockStateFilter === 'out_of_stock' && p.status !== 'Out of Stock') {
        return false;
      }
      if (stockStateFilter === 'expiring_soon') {
        const expiry = getProductExpiryInfo(p, EXPIRY_ALERT_WINDOW_DAYS);
        if (!expiry.isAlert) return false;
      }
      if (stockStateFilter === 'missing_expiry') {
        const expiry = getProductExpiryInfo(p, EXPIRY_ALERT_WINDOW_DAYS);
        if (!expiry.isBlankTracking) return false;
      }

      if (supplierFilter !== 'ALL' && (p.supplier ?? '') !== supplierFilter) {
        return false;
      }

      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) {
        return false;
      }

      if (sectionFilter !== 'ALL' && (p.section ?? '') !== sectionFilter) {
        return false;
      }

      if (q) {
        const matches =
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.supplier ?? '').toLowerCase().includes(q) ||
          (p.equipment ?? '').toLowerCase().includes(q) ||
          (p.brandName ?? '').toLowerCase().includes(q) ||
          (p.section ?? '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });

    if (stockStateFilter === 'expiring_soon') {
      return [...list].sort((a, b) => {
        const ea = getProductExpiryInfo(a, EXPIRY_ALERT_WINDOW_DAYS);
        const eb = getProductExpiryInfo(b, EXPIRY_ALERT_WINDOW_DAYS);
        return (ea.daysRemaining ?? 0) - (eb.daysRemaining ?? 0);
      });
    }

    return list;
  }, [
    products,
    searchQuery,
    supplierFilter,
    categoryFilter,
    sectionFilter,
    activityFilter,
    stockStateFilter,
  ]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setSku('');
    setName('');
    setCategory('Reagent');
    setSection('Biochemistry');
    setEquipment('N/A');
    setUnit('');
    setUnitCost('');
    setStorageCondition('2–8°C (Refrigerated)');
    setBrandName('');
    setSupplier('');
    setExpiryTracking('Yes');
    setExpiryDate('');
    setReorderLevel('2');
    setMaximumStock('10');
    setOpeningStock('0');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (product: ProductRecord) => {
    setEditingProduct(product);
    setSku(product.sku);
    setName(product.name);
    setCategory(product.category || 'Reagent');
    setSection(product.section ?? '');
    setEquipment(product.equipment ?? 'N/A');
    setUnit(product.unit ?? '');
    setUnitCost(
      product.unitCostCents > 0 ? (product.unitCostCents / 100).toFixed(2) : ''
    );
    setStorageCondition(product.storageCondition || '2–8°C (Refrigerated)');
    setBrandName(product.brandName && product.brandName !== 'N/A' ? product.brandName : '');
    setSupplier(product.supplier && product.supplier !== 'N/A' ? product.supplier : '');
    setExpiryTracking(
      product.expiryTracking === 'No'
        ? 'No'
        : product.expiryTracking === 'Yes' || product.expiryDate
        ? 'Yes'
        : 'Yes'
    );
    setExpiryDate(product.expiryDate ?? '');
    setReorderLevel(String(product.reorderLevel));
    setMaximumStock(
      product.maximumStock !== null && product.maximumStock !== undefined
        ? String(product.maximumStock)
        : ''
    );
    setOpeningStock(String(product.openingStock));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedOpening = openingStock.trim() === '' ? 0 : Number(openingStock);
    const parsedReorder = Number(reorderLevel);
    const parsedMax =
      maximumStock.trim() === '' ? null : Number(maximumStock);
    const parsedCostCents =
      unitCost.trim() === '' ? 0 : parseCurrencyToCents(unitCost);

    if (!sku.trim()) {
      showFormError('Unique Item ID is required.');
      skuInputRef.current?.focus();
      return;
    }
    if (duplicateProduct) {
      showFormError(
        `Duplicate SKU / Product ID: "${duplicateProduct.sku}" is already used by "${duplicateProduct.name}". SKU / Product ID must be unique.`
      );
      skuInputRef.current?.focus();
      return;
    }
    if (!name.trim()) {
      showFormError('Item Name / Description is required.');
      return;
    }
    if (!category.trim()) {
      showFormError('Category is required.');
      return;
    }
    if (!Number.isInteger(parsedOpening) || parsedOpening < 0) {
      showFormError('Initial Opening Balance must be a whole number of 0 or greater.');
      return;
    }
    if (
      reorderLevel.trim() === '' ||
      !Number.isInteger(parsedReorder) ||
      parsedReorder < 0
    ) {
      showFormError('Minimum Stock is required and must be 0 or greater.');
      return;
    }
    if (
      parsedMax !== null &&
      (!Number.isInteger(parsedMax) || parsedMax < 0)
    ) {
      showFormError('Maximum Stock must be a whole number of 0 or greater.');
      return;
    }
    if (parsedMax !== null && parsedMax > 0 && parsedMax < parsedReorder) {
      showFormError('Maximum Stock must be greater than or equal to Minimum Stock.');
      return;
    }
    if (!Number.isFinite(parsedCostCents) || parsedCostCents < 0) {
      showFormError('Unit Price (USD) must be a valid non-negative amount.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        sku: sku.trim(),
        name: name.trim(),
        category: category.trim(),
        section: section.trim() || null,
        equipment: equipment.trim() || null,
        unit: unit.trim() || null,
        storageCondition: storageCondition.trim() || null,
        brandName: brandName.trim() || null,
        supplier: supplier.trim() || null,
        expiryTracking: expiryTracking || 'Yes',
        expiryDate:
          expiryTracking === 'No' ? null : expiryDate.trim() || null,
        openingStock: parsedOpening,
        reorderLevel: parsedReorder,
        maximumStock: parsedMax,
        unitCostCents: parsedCostCents,
      };
      if (editingProduct) {
        await onUpdateProduct(editingProduct.id, payload);
      } else {
        await onCreateProduct(payload);
      }
      setModalOpen(false);
    } catch (err) {
      showFormError(
        err instanceof Error ? err.message : 'Failed to save product.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveToggle = async (product: ProductRecord) => {
    setActionError(null);
    try {
      await onSetArchived(product.id, !product.archived);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to update archive state.'
      );
    }
  };

  const activityTabs: { id: ActivityFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
    { id: 'inactive', label: 'Inactive' },
  ];

  const hasNonDefaultFilters =
    Boolean(searchQuery.trim()) ||
    supplierFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    sectionFilter !== 'ALL' ||
    stockStateFilter !== 'ALL' ||
    activityFilter !== 'all';

  const clearAllFilters = () => {
    setSearchQuery('');
    setSupplierFilter('ALL');
    onCategoryFilterChange('ALL');
    setSectionFilter('ALL');
    setStockStateFilter('ALL');
    setActivityFilter('all');
    onStatusFilterChange('all_items');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            Product Inventory
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Current Stock = Opening Stock + Stock In - Stock Out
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
              <span>{seeding ? 'Loading...' : 'Load sample data'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm text-[#B42318]"
        >
          {actionError}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-[#16424d] rounded-2xl border border-[#123842] shadow-sm p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search ID, item, supplier, equipment"
              placeholder="Search ID, item, supplier, equipment..."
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center gap-2.5 shrink-0">
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              aria-label="Filter by supplier"
              className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
            >
              <option value="ALL">All Suppliers</option>
              {suppliers.map((sup) => (
                <option key={sup} value={sup}>
                  {sup}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value)}
              aria-label="Filter by category"
              className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
            >
              <option value="ALL">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              aria-label="Filter by section"
              className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
            >
              <option value="ALL">All Sections</option>
              {sections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            <select
              value={stockStateFilter}
              onChange={(e) =>
                setStockStateFilter(e.target.value as StockStateFilter)
              }
              aria-label="Filter by stock state"
              className="px-3.5 py-2 text-sm font-medium rounded-xl border border-white/20 bg-white text-[#0f2537] hover:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40 cursor-pointer"
            >
              <option value="ALL">All Stock States</option>
              <option value="in_stock">In Stock</option>
              <option value="low_or_out">Low &amp; Out of Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="expiring_soon">
                Expiring ≤ {EXPIRY_ALERT_WINDOW_DAYS}d
              </option>
              <option value="missing_expiry">Expiry Blank</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Item activity filter"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#10333c] border border-white/15"
          >
            {activityTabs.map((tab) => {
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
              onClick={clearAllFilters}
              className="text-xs font-semibold text-teal-100 hover:text-white cursor-pointer whitespace-nowrap"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white rounded-2xl border border-[#c8dae3] shadow-sm overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {products.length === 0
                ? 'No products in your inventory yet.'
                : 'No products match the current filters.'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {products.length === 0
                ? 'Add your first product or load sample data to get started.'
                : 'Try clearing the search query or switching the supplier, category, section, or stock state filter.'}
            </p>
            {products.length > 0 && hasNonDefaultFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-3 inline-flex items-center px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#f1f6f9] hover:bg-[#e4edf2] text-[#0f2537] cursor-pointer"
              >
                Clear search and filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-separate border-spacing-0 min-w-[1420px]">
              <thead>
                <tr className="bg-[#16424d] text-[11px] font-bold uppercase tracking-wide text-white whitespace-nowrap">
                  <th className="py-3.5 px-3.5 w-[168px] min-w-[168px] max-w-[168px] md:sticky md:left-0 z-20 bg-[#16424d] border-b border-[#123842]">
                    SKU
                  </th>
                  <th className="py-3.5 px-3.5 w-[216px] min-w-[216px] max-w-[216px] md:sticky md:left-[168px] z-20 bg-[#16424d] border-b border-[#123842]">
                    Product Name
                  </th>
                  <th className="py-3.5 px-3.5 w-[112px] min-w-[112px] max-w-[112px] md:sticky md:left-[384px] z-20 bg-[#16424d] border-b border-[#123842]">
                    Suppliers
                  </th>
                  <th className="py-3.5 px-3.5 w-[104px] min-w-[104px] max-w-[104px] md:sticky md:left-[496px] z-20 bg-[#16424d] border-b border-[#123842]">
                    Category
                  </th>
                  <th className="py-3.5 px-3.5 w-[144px] min-w-[144px] max-w-[144px] md:sticky md:left-[600px] z-20 bg-[#16424d] border-b border-[#123842] md:border-r md:border-r-[#245967] md:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.28)]">
                    Section
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Opening Stock
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Stock In
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Stock Out
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Current Stock
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Reorder
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Unit Cost
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Stock Value
                  </th>
                  <th className="py-3.5 px-3.5 bg-[#16424d] border-b border-[#123842]">
                    Expiry
                  </th>
                  <th className="py-3.5 px-3.5 bg-[#16424d] border-b border-[#123842]">
                    Status
                  </th>
                  <th className="py-3.5 px-3.5 text-right bg-[#16424d] border-b border-[#123842]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="text-sm [&_td]:border-b [&_td]:border-[#e3edf2] [&_tr:last-child_td]:border-b-0">
                {filteredProducts.map((product) => {
                  const expiry = getProductExpiryInfo(
                    product,
                    EXPIRY_ALERT_WINDOW_DAYS
                  );
                  return (
                    <tr
                      key={product.id}
                      className="group bg-white even:bg-[#f7fafc] hover:bg-[#eaf3f6] transition-colors"
                    >
                      <td
                        title={product.sku}
                        className="py-3 px-3.5 w-[168px] min-w-[168px] max-w-[168px] md:sticky md:left-0 z-10 bg-white group-even:bg-[#f7fafc] group-hover:bg-[#eaf3f6] transition-colors font-mono-num text-xs font-semibold text-[#16424d] truncate"
                      >
                        {product.sku}
                      </td>
                      <td className="py-3 px-3.5 w-[216px] min-w-[216px] max-w-[216px] md:sticky md:left-[168px] z-10 bg-white group-even:bg-[#f7fafc] group-hover:bg-[#eaf3f6] transition-colors font-semibold text-[#0f2537] break-words">
                        {product.name}
                      </td>
                      <td
                        title={
                          product.supplier && product.supplier !== 'N/A'
                            ? product.supplier
                            : undefined
                        }
                        className="py-3 px-3.5 w-[112px] min-w-[112px] max-w-[112px] md:sticky md:left-[384px] z-10 bg-white group-even:bg-[#f7fafc] group-hover:bg-[#eaf3f6] transition-colors text-xs text-slate-600 truncate"
                      >
                        {product.supplier && product.supplier !== 'N/A'
                          ? product.supplier
                          : '—'}
                      </td>
                      <td
                        title={product.category}
                        className="py-3 px-3.5 w-[104px] min-w-[104px] max-w-[104px] md:sticky md:left-[496px] z-10 bg-white group-even:bg-[#f7fafc] group-hover:bg-[#eaf3f6] transition-colors text-xs font-medium text-slate-700 truncate"
                      >
                        {product.category}
                      </td>
                      <td
                        title={
                          product.section && product.section !== 'N/A'
                            ? product.section
                            : undefined
                        }
                        className="py-3 px-3.5 w-[144px] min-w-[144px] max-w-[144px] md:sticky md:left-[600px] z-10 bg-white group-even:bg-[#f7fafc] group-hover:bg-[#eaf3f6] transition-colors md:border-r md:border-r-[#d3e1e9] md:shadow-[4px_0_8px_-4px_rgba(15,37,55,0.12)] text-xs text-slate-600 truncate"
                      >
                        {product.section && product.section !== 'N/A'
                          ? product.section
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs text-slate-600">
                        {product.openingStock}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs font-semibold text-[#0f6e67]">
                        +{product.stockIn}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs font-semibold text-[#b42318]">
                        -{product.stockOut}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono-num font-bold ${
                          product.status === 'Out of Stock'
                            ? 'text-[#b42318]'
                            : product.status === 'Low Stock'
                            ? 'text-[#b45309]'
                            : 'text-[#16424d]'
                        }`}
                      >
                        {product.currentStock}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs text-slate-500">
                        {product.reorderLevel}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs text-slate-700 whitespace-nowrap">
                        {formatCurrency(product.unitCostCents)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs font-semibold text-[#0f2537] whitespace-nowrap">
                        {formatCurrency(product.stockValueCents)}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          {product.expiryDate && product.expiryTracking !== 'No' && (
                            <span className="font-mono-num text-xs text-slate-600">
                              {product.expiryDate}
                            </span>
                          )}
                          <ExpiryStatusBadge info={expiry} />
                        </div>
                      </td>
                      <td className="py-3 px-3.5">
                        <StockStatusBadge
                          status={product.status}
                          archived={product.archived}
                        />
                      </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!product.archived && (
                          <button
                            type="button"
                            onClick={() => onQuickMovement(product.id)}
                            title="Record Stock In / Out"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#168d86] hover:bg-[#e0f5f2] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            <span>Move</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          title="Edit product"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(product)}
                          title={
                            product.archived
                              ? 'Restore product'
                              : 'Archive product'
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {product.archived ? (
                            <>
                              <ArchiveRestore className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </>
                          ) : (
                            <>
                              <Archive className="w-3.5 h-3.5" />
                              <span>Archive</span>
                            </>
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Item Master Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
            className="w-full max-w-3xl max-h-[92vh] bg-white rounded-2xl border border-[#dce6ec] shadow-xl flex flex-col overflow-hidden"
          >
            <div className="px-6 py-5 border-b border-[#e8eff4] flex items-start justify-between gap-4 shrink-0">
              <div>
                <h2
                  id="product-modal-title"
                  className="text-xl font-bold text-[#0f2537] tracking-tight"
                >
                  {editingProduct
                    ? 'Edit Item in Item Master'
                    : 'Add Item to Item Master'}
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  {editingProduct
                    ? 'Update item master details, stock thresholds, and tracking attributes.'
                    : 'Optional opening stock sets the initial inventory balance automatically.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              ref={formRef}
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto px-6 py-5 space-y-4"
            >
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm font-medium text-[#B42318]"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D92D20]" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Row 1: Unique Item ID * & Item Name / Description * */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Unique Item ID <span className="text-[#0f2537]">*</span>
                  </label>
                  <input
                    ref={skuInputRef}
                    type="text"
                    required
                    aria-invalid={Boolean(duplicateProduct)}
                    value={sku}
                    onChange={(e) => {
                      setSku(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. INV_RE_BIO_002"
                    className={`w-full px-3.5 py-2.5 text-sm rounded-xl border text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 font-mono-num ${
                      duplicateProduct
                        ? 'border-[#D92D20] bg-[#FEF3F2]/50 focus:ring-[#D92D20]/25 focus:border-[#D92D20]'
                        : 'border-[#cbd8e1] bg-white focus:ring-[#007a6e]/25 focus:border-[#007a6e]'
                    }`}
                  />
                  {duplicateProduct && (
                    <p
                      role="alert"
                      className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-[#B42318]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D92D20]" />
                      <span>
                        Duplicate SKU / Product ID: &ldquo;{duplicateProduct.sku}&rdquo; is already assigned to &ldquo;{duplicateProduct.name}&rdquo;
                        {duplicateProduct.archived ? ' (Inactive)' : ''}. Please enter a unique ID.
                      </span>
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Item Name / Description <span className="text-[#0f2537]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. ALAT (GPT) FS (IFCC mod.)"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e]"
                  />
                </div>
              </div>

              {/* Row 2: Category & Section / Location */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] cursor-pointer"
                  >
                    {modalCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Section / Location
                  </label>
                  <select
                    value={section}
                    onChange={(e) => setSection(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] cursor-pointer"
                  >
                    <option value="">None</option>
                    {modalSectionOptions.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 3: Equipment & Unit of Measure */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Equipment
                  </label>
                  <input
                    type="text"
                    value={equipment}
                    onChange={(e) => setEquipment(e.target.value)}
                    placeholder="N/A"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Unit of Measure
                  </label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="Kit/4x200tests"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e]"
                  />
                </div>
              </div>

              {/* Row 4: Unit Price (USD) & Storage Condition */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Unit Price (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Storage Condition
                  </label>
                  <select
                    value={storageCondition}
                    onChange={(e) => setStorageCondition(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] cursor-pointer"
                  >
                    {modalStorageOptions.map((cond) => (
                      <option key={cond} value={cond}>
                        {cond}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 5: Brand & Supplier */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Brand
                  </label>
                  <input
                    type="text"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="e.g. DIASYS"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Supplier
                  </label>
                  <input
                    type="text"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="e.g. MedTech Supply Co."
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e]"
                  />
                </div>
              </div>

              {/* Row 6: Expiry Tracking & Expiry Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Expiry Tracking
                  </label>
                  <select
                    value={expiryTracking}
                    onChange={(e) => setExpiryTracking(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] cursor-pointer"
                  >
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={expiryTracking === 'No' ? '' : expiryDate}
                    disabled={expiryTracking === 'No'}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] disabled:bg-slate-50 disabled:text-slate-400 font-mono-num"
                  />
                </div>
              </div>

              {/* Row 7: Minimum Stock & Maximum Stock */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Minimum Stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={reorderLevel}
                    onChange={(e) => setReorderLevel(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                    Maximum Stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={maximumStock}
                    onChange={(e) => setMaximumStock(e.target.value)}
                    placeholder="10"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] font-mono-num"
                  />
                </div>
              </div>

              {/* Row 8: Initial Opening Balance */}
              <div>
                <label className="block text-sm font-medium text-[#1e3547] mb-1.5">
                  Initial Opening Balance (Logged as OPENING Transaction)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={openingStock}
                  onChange={(e) => setOpeningStock(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#cbd8e1] bg-white text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#007a6e]/25 focus:border-[#007a6e] font-mono-num"
                />
              </div>

              <div className="pt-4 mt-2 flex items-center justify-end gap-3 border-t border-[#e8eff4]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl bg-[#f1f5f9] hover:bg-[#e2e8f0] text-sm font-semibold text-[#1e3547] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting
                    ? 'Saving...'
                    : editingProduct
                    ? 'Save Changes'
                    : 'Create Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
