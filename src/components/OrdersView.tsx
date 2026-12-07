import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileDown,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatCurrency,
  parseCurrencyToCents,
  type OrderRecord,
  type OrderType,
  type ProductRecord,
} from '../types/inventory';
import { downloadPdfReport } from '../lib/pdfExport';
import { OrderStatusBadge } from './StatusBadge';

interface DraftLine {
  productId: string;
  quantity: string;
  unitCost: string;
}

export type OrdersViewMode = 'purchases' | 'distribution';

interface OrdersViewProps {
  mode: OrdersViewMode;
  products: ProductRecord[];
  orders: OrderRecord[];
  onCreateOrder: (data: {
    orderType: OrderType;
    partyName: string;
    orderDate: string;
    notes?: string;
    saveAsDraft: boolean;
    items: { productId: number; quantity: number; unitCostCents: number }[];
  }) => Promise<void>;
  onUpdateOrder: (
    orderId: number,
    data: {
      orderType: OrderType;
      partyName: string;
      orderDate: string;
      notes?: string;
      saveAsDraft: boolean;
      items: { productId: number; quantity: number; unitCostCents: number }[];
    }
  ) => Promise<void>;
  onProcessOrder: (orderId: number) => Promise<void>;
  onDeleteOrder: (orderId: number) => Promise<void>;
}

const DEFAULT_DEPARTMENTS = [
  'Biochemistry',
  'General Laboratory',
  'Micrology',
  'Phlebotomy',
  'Hematology',
  'Immunology',
  'Serology',
  'Microbiology',
  'Urinalysis',
];

const SEVEN_DAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function getSevenDayWindowState(
  processedAt: string | null,
  createdAt: string,
  orderDate: string
): { withinWindow: boolean; daysRemaining: number } {
  const timestamp = processedAt || createdAt || `${orderDate}T00:00:00Z`;
  const timestampMs = new Date(timestamp).getTime();
  if (!Number.isFinite(timestampMs)) {
    return { withinWindow: false, daysRemaining: 0 };
  }
  const elapsedMs = Date.now() - timestampMs;
  if (elapsedMs > SEVEN_DAY_WINDOW_MS) {
    return { withinWindow: false, daysRemaining: 0 };
  }
  const remainingMs = Math.max(
    0,
    SEVEN_DAY_WINDOW_MS - Math.max(0, elapsedMs)
  );
  const daysRemaining = Math.min(
    7,
    Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)))
  );
  return { withinWindow: true, daysRemaining };
}

function getCompletedDistributionEditState(order: OrderRecord): {
  canEdit: boolean;
  daysRemaining: number;
} {
  if (order.orderType !== 'SALES' || order.status !== 'COMPLETED') {
    return { canEdit: false, daysRemaining: 0 };
  }
  const { withinWindow, daysRemaining } = getSevenDayWindowState(
    order.processedAt,
    order.createdAt,
    order.orderDate
  );
  return { canEdit: withinWindow, daysRemaining };
}

function getProcessedOrderDeleteState(order: OrderRecord): {
  canDelete: boolean;
  daysRemaining: number;
} {
  const isProcessedPurchase =
    order.orderType === 'PURCHASE' && order.status === 'RECEIVED';
  const isProcessedDistribution =
    order.orderType === 'SALES' && order.status === 'COMPLETED';
  if (!isProcessedPurchase && !isProcessedDistribution) {
    return { canDelete: false, daysRemaining: 0 };
  }
  const { withinWindow, daysRemaining } = getSevenDayWindowState(
    order.processedAt,
    order.createdAt,
    order.orderDate
  );
  return { canDelete: withinWindow, daysRemaining };
}

export function OrdersView({
  mode,
  products,
  orders,
  onCreateOrder,
  onUpdateOrder,
  onProcessOrder,
  onDeleteOrder,
}: OrdersViewProps) {
  const isPurchases = mode === 'purchases';
  const targetOrderType: OrderType = isPurchases ? 'PURCHASE' : 'SALES';

  const activeProducts = useMemo(
    () => products.filter((p) => !p.archived),
    [products]
  );

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const partySuggestions = useMemo(() => {
    const set = new Set<string>(isPurchases ? [] : DEFAULT_DEPARTMENTS);
    const source = isPurchases ? activeProducts : products;
    for (const p of source) {
      if (isPurchases) {
        if (p.supplier && p.supplier !== 'N/A') set.add(p.supplier);
      } else {
        if (p.section && p.section !== 'N/A') set.add(p.section);
      }
    }
    return Array.from(set).sort();
  }, [activeProducts, products, isPurchases]);

  const [filterTab, setFilterTab] = useState<'ALL' | 'PROCESSED' | 'DRAFT'>(
    'ALL'
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderRecord | null>(null);
  const [partyName, setPartyName] = useState('');
  const [customSupplierMode, setCustomSupplierMode] = useState(false);
  const [orderDate, setOrderDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [processingOrderId, setProcessingOrderId] = useState<number | null>(
    null
  );
  const [confirmDeleteOrder, setConfirmDeleteOrder] =
    useState<OrderRecord | null>(null);

  const getProductsForSupplier = (supplierInput: string) => {
    if (!isPurchases) return activeProducts;
    const normalized = supplierInput.trim().toLowerCase();
    if (!normalized) return activeProducts;
    const matching = activeProducts.filter(
      (p) => (p.supplier ?? '').trim().toLowerCase() === normalized
    );
    return matching;
  };

  const supplierScopedProducts = useMemo(() => {
    if (!isPurchases || !partyName.trim()) return activeProducts;
    const matching = getProductsForSupplier(partyName);
    if (matching.length > 0) return matching;
    // If user entered a custom supplier with no catalog items yet, allow choosing any active product
    return customSupplierMode ? activeProducts : [];
  }, [activeProducts, isPurchases, partyName, customSupplierMode]);

  const isFilteredBySupplier = useMemo(() => {
    if (!isPurchases || !partyName.trim()) return false;
    return getProductsForSupplier(partyName).length > 0;
  }, [activeProducts, isPurchases, partyName]);

  const modalCategoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of supplierScopedProducts) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [supplierScopedProducts]);

  const filterProductsBySelection = (
    supplierInput: string,
    isCustomSupplier: boolean,
    category: string
  ) => {
    let base = activeProducts;
    if (isPurchases && supplierInput.trim()) {
      const supMatches = getProductsForSupplier(supplierInput);
      if (supMatches.length > 0) {
        base = supMatches;
      } else if (!isCustomSupplier) {
        base = [];
      }
    }
    return base.filter((p) => {
      if (category !== 'ALL' && p.category !== category) return false;
      return true;
    });
  };

  const modalFilteredProducts = useMemo(
    () =>
      filterProductsBySelection(
        partyName,
        customSupplierMode,
        selectedCategory
      ),
    [
      activeProducts,
      isPurchases,
      partyName,
      customSupplierMode,
      selectedCategory,
    ]
  );

  const openOrderModal = () => {
    setEditingOrder(null);
    setModalOpen(true);
    setPartyName('');
    setCustomSupplierMode(false);
    setOrderDate(new Date().toISOString().slice(0, 10));
    setSelectedCategory('ALL');
    setNotes('');
    setFormError(null);
    const first = activeProducts[0];
    setLines(
      first
        ? [
            {
              productId: String(first.id),
              quantity: '1',
              unitCost: (first.unitCostCents / 100).toFixed(2),
            },
          ]
        : []
    );
  };

  const openEditModal = (order: OrderRecord) => {
    setEditingOrder(order);
    setModalOpen(true);
    setPartyName(order.partyName);
    const hasSuggestedSupplier =
      isPurchases &&
      partySuggestions.some(
        (s) => s.toLowerCase() === order.partyName.trim().toLowerCase()
      );
    setCustomSupplierMode(isPurchases && !hasSuggestedSupplier);
    setOrderDate(order.orderDate);
    setSelectedCategory('ALL');
    setNotes(order.notes || '');
    setFormError(null);
    setLines(
      order.items.map((item) => ({
        productId: String(item.productId),
        quantity: String(item.quantity),
        unitCost: (item.unitCostCents / 100).toFixed(2),
      }))
    );
  };

  const syncLinesToMatchingProducts = (
    matching: ProductRecord[],
    syncAllNonMatching: boolean
  ) => {
    const firstMatch = matching[0];
    if (!firstMatch) return;
    setLines((prev) => {
      if (prev.length === 0) {
        return [
          {
            productId: String(firstMatch.id),
            quantity: '1',
            unitCost: (firstMatch.unitCostCents / 100).toFixed(2),
          },
        ];
      }
      if (!syncAllNonMatching && prev.length !== 1) return prev;
      return prev.map((line) => {
        const stillMatches = matching.some(
          (p) => String(p.id) === line.productId
        );
        if (stillMatches) return line;
        return {
          ...line,
          productId: String(firstMatch.id),
          unitCost: (firstMatch.unitCostCents / 100).toFixed(2),
        };
      });
    });
  };

  const handleSupplierChange = (
    nextSupplier: string,
    nextCustomMode: boolean
  ) => {
    setPartyName(nextSupplier);
    setCustomSupplierMode(nextCustomMode);

    const supBase =
      isPurchases && nextSupplier.trim()
        ? getProductsForSupplier(nextSupplier)
        : activeProducts;
    const effectiveBase =
      supBase.length > 0 ? supBase : nextCustomMode ? activeProducts : [];

    const nextCat =
      selectedCategory !== 'ALL' &&
      effectiveBase.some((p) => p.category === selectedCategory)
        ? selectedCategory
        : 'ALL';

    if (nextCat !== selectedCategory) setSelectedCategory(nextCat);

    const matching = filterProductsBySelection(
      nextSupplier,
      nextCustomMode,
      nextCat
    );
    syncLinesToMatchingProducts(matching, true);
  };

  const handleCategoryFilterChange = (nextCategory: string) => {
    setSelectedCategory(nextCategory);
    const matching = filterProductsBySelection(
      partyName,
      customSupplierMode,
      nextCategory
    );
    syncLinesToMatchingProducts(matching, false);
  };

  const addLine = () => {
    const first = modalFilteredProducts[0] ?? activeProducts[0];
    if (!first) return;
    setLines((prev) => [
      ...prev,
      {
        productId: String(first.id),
        quantity: '1',
        unitCost: (first.unitCostCents / 100).toFixed(2),
      },
    ]);
  };

  const updateLineProduct = (index: number, newProductId: string) => {
    const prod = activeProducts.find((p) => String(p.id) === newProductId);
    setLines((prev) =>
      prev.map((line, idx) =>
        idx === index
          ? {
              ...line,
              productId: newProductId,
              unitCost: prod
                ? (prod.unitCostCents / 100).toFixed(2)
                : line.unitCost,
            }
          : line
      )
    );
  };

  const updateLineField = (
    index: number,
    field: 'quantity' | 'unitCost',
    value: string
  ) => {
    setLines((prev) =>
      prev.map((line, idx) =>
        idx === index ? { ...line, [field]: value } : line
      )
    );
  };

  const removeLine = (index: number) => {
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const orderPreviewTotalCents = useMemo(() => {
    return lines.reduce((sum, line) => {
      const qty = Number(line.quantity);
      const costCents = parseCurrencyToCents(line.unitCost);
      if (Number.isFinite(qty) && qty > 0 && Number.isFinite(costCents)) {
        return sum + Math.round(qty) * costCents;
      }
      return sum;
    }, 0);
  }, [lines]);

  const submitOrder = async (saveAsDraft: boolean) => {
    if (!modalOpen) return;
    setFormError(null);

    if (!partyName.trim()) {
      setFormError(
        `${isPurchases ? 'Supplier name' : 'Department / Section'} is required.`
      );
      return;
    }
    if (!orderDate) {
      setFormError(
        `${isPurchases ? 'Order' : 'Distribution'} date is required.`
      );
      return;
    }
    if (lines.length === 0) {
      setFormError('Please add at least one product line item.');
      return;
    }

    const parsedItems: {
      productId: number;
      quantity: number;
      unitCostCents: number;
    }[] = [];

    for (const line of lines) {
      const pid = Number(line.productId);
      const qty = Number(line.quantity);
      const costCents = parseCurrencyToCents(line.unitCost);
      if (!Number.isInteger(pid) || pid <= 0) {
        setFormError('Every line item must select a valid product.');
        return;
      }
      if (!Number.isInteger(qty) || qty <= 0) {
        setFormError('Every line item quantity must be a whole number >= 1.');
        return;
      }
      if (!Number.isFinite(costCents) || costCents < 0) {
        setFormError('Every line item unit cost must be 0 or greater.');
        return;
      }
      parsedItems.push({
        productId: pid,
        quantity: qty,
        unitCostCents: costCents,
      });
    }

    setSubmitting(true);
    try {
      const effectiveSaveAsDraft =
        editingOrder?.status === 'COMPLETED' ? false : saveAsDraft;
      const payload = {
        orderType: targetOrderType,
        partyName: partyName.trim(),
        orderDate,
        notes: notes.trim(),
        saveAsDraft: effectiveSaveAsDraft,
        items: parsedItems,
      };
      if (editingOrder) {
        await onUpdateOrder(editingOrder.id, payload);
      } else {
        await onCreateOrder(payload);
      }
      setModalOpen(false);
      setEditingOrder(null);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : `Failed to save ${isPurchases ? 'purchase order' : 'distribution'}.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleProcessDraft = async (order: OrderRecord) => {
    if (processingOrderId !== null) return;
    setActionError(null);
    setProcessingOrderId(order.id);
    try {
      await onProcessOrder(order.id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to process order.'
      );
    } finally {
      setProcessingOrderId(null);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!confirmDeleteOrder || processingOrderId !== null) return;
    const targetOrder = confirmDeleteOrder;
    setActionError(null);
    setProcessingOrderId(targetOrder.id);
    try {
      await onDeleteOrder(targetOrder.id);
      setConfirmDeleteOrder(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to delete order.'
      );
      setConfirmDeleteOrder(null);
    } finally {
      setProcessingOrderId(null);
    }
  };

  const scopedOrders = useMemo(
    () => orders.filter((o) => o.orderType === targetOrderType),
    [orders, targetOrderType]
  );

  const filteredOrders = useMemo(() => {
    return scopedOrders.filter((o) => {
      if (filterTab === 'PROCESSED') return o.status !== 'DRAFT';
      if (filterTab === 'DRAFT') return o.status === 'DRAFT';
      return true;
    });
  }, [scopedOrders, filterTab]);

  const formatOrderStatusLabel = (status: OrderRecord['status']) => {
    if (status === 'RECEIVED') return 'Received';
    if (status === 'COMPLETED') return 'Completed';
    return 'Draft';
  };

  const handleSaveOrderPdf = (order: OrderRecord) => {
    const today = new Date().toISOString().slice(0, 10);
    const typeLabel = isPurchases
      ? 'Purchase Order'
      : 'Departmental Distribution';
    const partyLabel = isPurchases ? 'Supplier' : 'Department / Section';
    const statusLabel = formatOrderStatusLabel(order.status);

    downloadPdfReport({
      filename: `${order.orderNumber}-${order.orderDate}.pdf`,
      title: `${typeLabel} ${order.orderNumber}`,
      subtitle: `${partyLabel}: ${order.partyName}  |  Date: ${order.orderDate}  |  Status: ${statusLabel}`,
      generatedAt: today,
      summaryItems: [
        {
          label: isPurchases ? 'Purchase Order' : 'Distribution Ref',
          value: order.orderNumber,
          sublabel: typeLabel,
        },
        {
          label: partyLabel,
          value: order.partyName,
          sublabel: `Date: ${order.orderDate}`,
        },
        {
          label: 'Status',
          value: statusLabel,
          sublabel: order.notes ? `Notes: ${order.notes}` : 'No extra notes',
        },
        {
          label: 'Total Amount',
          value: formatCurrency(order.totalAmountCents),
          sublabel: `${order.totalUnits} unit${order.totalUnits === 1 ? '' : 's'} across ${order.items.length} line item${order.items.length === 1 ? '' : 's'}`,
        },
      ],
      columns: [
        { header: 'No.', width: 32 },
        { header: 'SKU', width: 92 },
        { header: 'Product', width: 156 },
        { header: 'Suppliers', width: 95 },
        { header: 'Category', width: 80 },
        { header: 'Section', width: 80 },
        { header: 'Qty', width: 45, align: 'right' },
        { header: 'Unit Cost', width: 68, align: 'right' },
        { header: 'Line Total', width: 72, align: 'right' },
      ],
      rows: order.items.map((item, idx) => {
        const fallbackProd = productById.get(item.productId);
        const supplier =
          item.productSupplier || fallbackProd?.supplier || '-';
        const category =
          item.productCategory || fallbackProd?.category || '-';
        const section =
          item.productSection || fallbackProd?.section || '-';
        return [
          idx + 1,
          item.productSku,
          item.productName,
          supplier,
          category,
          section,
          item.quantity,
          formatCurrency(item.unitCostCents),
          formatCurrency(item.lineTotalCents),
        ];
      }),
      emptyMessage: 'No line items recorded for this order.',
    });
  };

  const handleSaveListPdf = () => {
    const today = new Date().toISOString().slice(0, 10);
    const title = isPurchases
      ? 'Purchases Summary Report'
      : 'Departmental Distribution Summary Report';
    const partyHeader = isPurchases ? 'Supplier' : 'Department / Section';
    const totalAmountCents = filteredOrders.reduce(
      (sum, o) => sum + o.totalAmountCents,
      0
    );
    const totalUnits = filteredOrders.reduce((sum, o) => sum + o.totalUnits, 0);
    const processedCount = filteredOrders.filter(
      (o) => o.status !== 'DRAFT'
    ).length;
    const draftCount = filteredOrders.filter((o) => o.status === 'DRAFT').length;

    downloadPdfReport({
      filename: `${isPurchases ? 'purchases' : 'departmental-distribution'}-${today}.pdf`,
      title,
      subtitle: `${filteredOrders.length} ${isPurchases ? 'purchase order' : 'distribution'}${filteredOrders.length === 1 ? '' : 's'}  |  Filter: ${filterTab === 'ALL' ? 'All' : filterTab === 'PROCESSED' ? (isPurchases ? 'Received' : 'Completed') : 'Drafts'}`,
      generatedAt: today,
      summaryItems: [
        {
          label: isPurchases ? 'Purchase Orders' : 'Distributions',
          value: String(filteredOrders.length),
          sublabel: `${processedCount} ${isPurchases ? 'received' : 'completed'}, ${draftCount} draft${draftCount === 1 ? '' : 's'}`,
        },
        {
          label: 'Total Units',
          value: totalUnits.toLocaleString(),
          sublabel: isPurchases ? 'Units ordered' : 'Units distributed',
        },
        {
          label: 'Total Value',
          value: formatCurrency(totalAmountCents),
          sublabel: 'Across filtered records',
        },
      ],
      columns: [
        { header: 'Order No.', width: 80 },
        { header: 'Date', width: 78 },
        { header: partyHeader, width: 170 },
        { header: 'Status', width: 72 },
        { header: 'Items', width: 55, align: 'right' },
        { header: 'Total Units', width: 75, align: 'right' },
        { header: 'Total Amount', width: 95, align: 'right' },
        { header: 'Notes', width: 95 },
      ],
      rows: filteredOrders.map((o) => [
        o.orderNumber,
        o.orderDate,
        o.partyName,
        formatOrderStatusLabel(o.status),
        o.items.length,
        o.totalUnits,
        formatCurrency(o.totalAmountCents),
        o.notes || '-',
      ]),
      emptyMessage: isPurchases
        ? 'No purchase orders match the selected filter.'
        : 'No departmental distributions match the selected filter.',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            {isPurchases ? 'Purchases' : 'Departmental Distribution'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {isPurchases
              ? 'Receive purchase orders from suppliers (records Stock In on receipt). Drafts leave stock unchanged.'
              : 'Distribute and issue stock to laboratory departments & sections (records Stock Out on completion). Drafts leave stock unchanged.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={filteredOrders.length === 0}
            onClick={handleSaveListPdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#cbd8e1] bg-white hover:bg-[#f1f6f9] text-[#0f2537] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileDown className="w-4 h-4" />
            <span>Save PDF</span>
          </button>

          <button
            type="button"
            disabled={activeProducts.length === 0}
            onClick={openOrderModal}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              isPurchases
                ? 'bg-[#168d86] hover:bg-[#11746e]'
                : 'bg-[#16424d] hover:bg-[#10333c]'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>
              {isPurchases ? 'New Purchase Order' : 'New Distribution'}
            </span>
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

      {/* Filter tabs */}
      <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white border border-[#dce6ec] shadow-sm">
        {(
          [
            {
              id: 'ALL',
              label: isPurchases ? 'All Purchases' : 'All Distributions',
            },
            {
              id: 'PROCESSED',
              label: isPurchases ? 'Received' : 'Completed',
            },
            { id: 'DRAFT', label: 'Drafts' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              filterTab === tab.id
                ? 'bg-[#16424d] text-white'
                : 'text-slate-600 hover:bg-[#f1f6f9] hover:text-[#0f2537]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            {scopedOrders.length === 0
              ? isPurchases
                ? 'No purchase orders recorded yet.'
                : 'No departmental distributions recorded yet.'
              : isPurchases
              ? 'No purchase orders match the selected filter.'
              : 'No distributions match the selected filter.'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {isPurchases
              ? 'Create a Purchase Order to receive stock from suppliers into your inventory.'
              : 'Create a Departmental Distribution to issue stock to laboratory sections or departments.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const isDraft = order.status === 'DRAFT';
            const completedEditState = !isPurchases
              ? getCompletedDistributionEditState(order)
              : { canEdit: false, daysRemaining: 0 };
            const processedDeleteState = getProcessedOrderDeleteState(order);
            const canEditOrder = isDraft || completedEditState.canEdit;
            const canDeleteOrder = isDraft || processedDeleteState.canDelete;
            const isBusy = processingOrderId === order.id;

            return (
              <div
                key={order.id}
                className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-[#eef3f7] flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono-num text-sm font-bold text-[#0f2537]">
                        {order.orderNumber}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        {isPurchases
                          ? 'Purchase Order'
                          : 'Departmental Distribution'}
                      </span>
                      <OrderStatusBadge status={order.status} />
                      {completedEditState.canEdit &&
                      processedDeleteState.canDelete ? (
                        <span className="text-[11px] font-medium text-slate-500">
                          Editable &amp; Deletable (
                          {completedEditState.daysRemaining}d left)
                        </span>
                      ) : (
                        <>
                          {completedEditState.canEdit && (
                            <span className="text-[11px] font-medium text-slate-500">
                              Editable ({completedEditState.daysRemaining}d left)
                            </span>
                          )}
                          {processedDeleteState.canDelete && (
                            <span className="text-[11px] font-medium text-slate-500">
                              Deletable ({processedDeleteState.daysRemaining}d
                              left)
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <p className="text-sm text-slate-700">
                      <span className="text-slate-500">
                        {isPurchases ? 'Supplier:' : 'Department / Section:'}
                      </span>{' '}
                      <span className="font-semibold text-[#0f2537]">
                        {order.partyName}
                      </span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="font-mono-num text-xs text-slate-600">
                        {order.orderDate}
                      </span>
                      {order.notes && (
                        <>
                          <span className="mx-2 text-slate-300">·</span>
                          <span className="text-xs text-slate-500">
                            {order.notes}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="text-left md:text-right mr-2">
                      <p className="text-xs text-slate-500">
                        {order.totalUnits} unit{order.totalUnits === 1 ? '' : 's'}
                      </p>
                      <p className="text-base font-bold font-mono-num text-[#0f2537]">
                        {formatCurrency(order.totalAmountCents)}
                      </p>
                    </div>

                    {canEditOrder && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditModal(order)}
                        title={
                          completedEditState.canEdit
                            ? `Editable within 7 days of completion (${completedEditState.daysRemaining}d left)`
                            : undefined
                        }
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                          isPurchases
                            ? 'bg-[#168d86] hover:bg-[#11746e]'
                            : 'bg-[#16424d] hover:bg-[#10333c]'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    )}

                    {isDraft && !isPurchases && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleProcessDraft(order)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-[#16424d] hover:bg-[#10333c] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {isBusy
                            ? 'Completing...'
                            : 'Complete Distribution'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSaveOrderPdf(order)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#cbd8e1] bg-white hover:bg-[#f1f6f9] text-[#0f2537] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>Save PDF</span>
                    </button>

                    {canDeleteOrder && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteOrder(order)}
                        title={
                          processedDeleteState.canDelete
                            ? isPurchases
                              ? `Deletable within 7 days of receipt (${processedDeleteState.daysRemaining}d left)`
                              : `Deletable within 7 days of completion (${processedDeleteState.daysRemaining}d left)`
                            : undefined
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#fecdca] bg-[#fff5f4] hover:bg-[#fee4e2] text-[#b42318] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[840px]">
                    <thead>
                      <tr className="bg-[#f8fbfd] border-b border-[#eef3f7] text-xs font-semibold text-slate-500">
                        <th className="py-2 px-6">SKU</th>
                        <th className="py-2 px-4">Product</th>
                        <th className="py-2 px-4">Suppliers</th>
                        <th className="py-2 px-4">Category</th>
                        <th className="py-2 px-4">Section</th>
                        <th className="py-2 px-4 text-right">Qty</th>
                        <th className="py-2 px-4 text-right">Unit Cost</th>
                        <th className="py-2 px-6 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f5f8] text-xs">
                      {order.items.map((item) => {
                        const fallbackProd = productById.get(item.productId);
                        const supplier =
                          item.productSupplier || fallbackProd?.supplier || '—';
                        const category =
                          item.productCategory || fallbackProd?.category || '—';
                        const section =
                          item.productSection || fallbackProd?.section || '—';
                        return (
                          <tr key={item.id}>
                            <td className="py-2.5 px-6 font-mono-num text-slate-600">
                              {item.productSku}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-[#0f2537]">
                              {item.productName}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">
                              {supplier}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">
                              {category}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">
                              {section}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537]">
                              {item.quantity}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono-num text-slate-600">
                              {formatCurrency(item.unitCostCents)}
                            </td>
                            <td className="py-2.5 px-6 text-right font-mono-num font-semibold text-[#0f2537]">
                              {formatCurrency(item.lineTotalCents)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-modal-title"
            className="w-full max-w-2xl bg-white rounded-2xl border border-[#dce6ec] shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-6 py-4 border-b border-[#e8eff4] flex items-center justify-between shrink-0">
              <h2
                id="order-modal-title"
                className="text-lg font-bold text-[#0f2537]"
              >
                {editingOrder
                  ? `${isPurchases ? 'Edit Purchase Order' : 'Edit Departmental Distribution'} ${editingOrder.orderNumber}`
                  : isPurchases
                  ? 'New Purchase Order (Stock In on Receipt)'
                  : 'New Departmental Distribution (Stock Out on Completion)'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              {editingOrder?.status === 'COMPLETED' && (
                <div className="rounded-xl bg-[#eef5f7] border border-[#cde0e6] px-4 py-3 text-xs text-[#16424d]">
                  This completed distribution is within the 7-day edit window.
                  Saving changes will automatically adjust inventory stock and
                  movement records while keeping the original completion
                  timestamp.
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm text-[#B42318]"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isPurchases ? 'Supplier Name' : 'Department / Section'}
                  </label>
                  {isPurchases && partySuggestions.length > 0 && !customSupplierMode ? (
                    <select
                      required
                      value={partyName}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__CUSTOM__') {
                          handleSupplierChange('', true);
                        } else {
                          handleSupplierChange(val, false);
                        }
                      }}
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] bg-white focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                    >
                      <option value="">Select Supplier...</option>
                      {partySuggestions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                      <option value="__CUSTOM__">
                        + Other / New Supplier...
                      </option>
                    </select>
                  ) : (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        required
                        list="order-party-suggestions"
                        value={partyName}
                        onChange={(e) =>
                          isPurchases
                            ? handleSupplierChange(e.target.value, true)
                            : setPartyName(e.target.value)
                        }
                        placeholder={
                          isPurchases
                            ? 'e.g. MedTech Supply Co.'
                            : 'e.g. Biochemistry'
                        }
                        className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                      />
                      {isPurchases && partySuggestions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSupplierChange('', false)}
                          className="text-[11px] font-semibold text-[#168d86] hover:underline cursor-pointer"
                        >
                          Choose from existing suppliers
                        </button>
                      )}
                    </div>
                  )}
                  <datalist id="order-party-suggestions">
                    {partySuggestions.map((option) => (
                      <option key={option} value={option} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isPurchases ? 'Order Date' : 'Distribution Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86] font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Category
                </label>
                <select
                  value={selectedCategory}
                  onChange={(e) => handleCategoryFilterChange(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] bg-white focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                >
                  <option value="ALL">All Categories</option>
                  {modalCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {modalFilteredProducts.length === 0 && (
                <p className="text-xs text-[#b45309] bg-[#fffbeb] border border-[#fde68a] rounded-xl px-3.5 py-2">
                  No active products match the selected{' '}
                  {isFilteredBySupplier
                    ? 'Supplier and Category'
                    : 'Category'}
                  . Adjust your selection to see matching items.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    isPurchases
                      ? 'Delivery or invoice reference...'
                      : 'Requisition or department handout note...'
                  }
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                />
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Line Items
                    </h3>
                    {isFilteredBySupplier && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#e8f1f3] text-[#16424d] text-[11px] font-semibold">
                        Supplier: {partyName} ({modalFilteredProducts.length})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={modalFilteredProducts.length === 0}
                    onClick={addLine}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#168d86] hover:text-[#106c66] cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Line</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {lines.map((line, index) => {
                    const selectedProd = activeProducts.find(
                      (p) => String(p.id) === line.productId
                    );
                    const lineProductOptions =
                      !isFilteredBySupplier &&
                      selectedProd &&
                      !modalFilteredProducts.some(
                        (p) => p.id === selectedProd.id
                      )
                        ? [selectedProd, ...modalFilteredProducts]
                        : modalFilteredProducts;

                    return (
                      <div
                        key={index}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end p-3 rounded-xl bg-[#f8fbfd] border border-[#e3ecf2]"
                      >
                        <div className="sm:col-span-6">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Product
                          </label>
                          <select
                            value={line.productId}
                            onChange={(e) =>
                              updateLineProduct(index, e.target.value)
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-[#d4e0e8] bg-white"
                          >
                            {lineProductOptions.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.sku}) — Stock: {p.currentStock}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Qty
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={line.quantity}
                            onChange={(e) =>
                              updateLineField(index, 'quantity', e.target.value)
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-[#d4e0e8] bg-white font-mono-num"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Unit Cost ($)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.unitCost}
                            onChange={(e) =>
                              updateLineField(index, 'unitCost', e.target.value)
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-[#d4e0e8] bg-white font-mono-num"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removeLine(index)}
                            disabled={lines.length === 1}
                            aria-label="Remove line"
                            className="p-2 rounded-lg text-slate-400 hover:text-[#b42318] hover:bg-[#fee4e2] disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {selectedProd && (
                          <div className="sm:col-span-12 flex flex-wrap items-center gap-3 text-xs text-slate-600 pt-0.5">
                            <span>
                              <span className="text-slate-400">Category:</span>{' '}
                              <span className="font-semibold text-[#0f2537]">
                                {selectedProd.category}
                              </span>
                            </span>
                            <span className="text-slate-300">·</span>
                            <span>
                              <span className="text-slate-400">Section:</span>{' '}
                              <span className="font-semibold text-[#0f2537]">
                                {selectedProd.section || '—'}
                              </span>
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#e8eff4]">
                <span className="text-sm font-medium text-slate-600">
                  {isPurchases
                    ? 'Estimated Purchase Total'
                    : 'Estimated Distribution Total'}
                </span>
                <span className="text-lg font-bold font-mono-num text-[#0f2537]">
                  {formatCurrency(orderPreviewTotalCents)}
                </span>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#e8eff4] bg-[#f8fbfd] flex flex-wrap items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
              >
                Cancel
              </button>
              {editingOrder?.status === 'COMPLETED' ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitOrder(false)}
                  className="px-5 py-2 rounded-xl text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap bg-[#16424d] hover:bg-[#10333c]"
                >
                  {submitting ? 'Saving...' : 'Save Changes'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitOrder(true)}
                    className="px-4 py-2 rounded-xl border border-[#cbd8e1] bg-white hover:bg-slate-50 text-[#0f2537] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {editingOrder ? 'Save Changes' : 'Save as Draft'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitOrder(false)}
                    className={`px-5 py-2 rounded-xl text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                      isPurchases
                        ? 'bg-[#168d86] hover:bg-[#11746e]'
                        : 'bg-[#16424d] hover:bg-[#10333c]'
                    }`}
                  >
                    {submitting
                      ? 'Processing...'
                      : isPurchases
                      ? 'Receive Purchase Order'
                      : 'Complete Distribution'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-order-modal-title"
            className="w-full max-w-md bg-white rounded-2xl border border-[#dce6ec] shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[#e8eff4] flex items-center justify-between">
              <h2
                id="delete-order-modal-title"
                className="text-base font-bold text-[#0f2537]"
              >
                Delete{' '}
                {isPurchases ? 'Purchase Order' : 'Departmental Distribution'}
              </h2>
              <button
                type="button"
                disabled={processingOrderId === confirmDeleteOrder.id}
                onClick={() => setConfirmDeleteOrder(null)}
                aria-label="Close confirmation"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3 text-sm text-slate-600">
              <p>
                Are you sure you want to delete{' '}
                <span className="font-mono-num font-bold text-[#0f2537]">
                  {confirmDeleteOrder.orderNumber}
                </span>{' '}
                ({confirmDeleteOrder.partyName})?
              </p>
              <p className="text-xs rounded-xl bg-[#f8fbfd] border border-[#dce6ec] px-3.5 py-2.5 text-slate-600">
                {confirmDeleteOrder.status === 'DRAFT'
                  ? 'This draft has not affected stock levels and will be permanently removed.'
                  : isPurchases
                  ? `This purchase order is marked Received. Deleting it will remove the order and reverse its Stock In (${confirmDeleteOrder.totalUnits} unit${confirmDeleteOrder.totalUnits === 1 ? '' : 's'}) from inventory.`
                  : `This distribution is marked Completed. Deleting it will remove the record and restore its Stock Out (${confirmDeleteOrder.totalUnits} unit${confirmDeleteOrder.totalUnits === 1 ? '' : 's'}) back to inventory.`}
              </p>
            </div>

            <div className="px-6 py-4 border-t border-[#e8eff4] bg-[#f8fbfd] flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={processingOrderId === confirmDeleteOrder.id}
                onClick={() => setConfirmDeleteOrder(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-200/70 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingOrderId === confirmDeleteOrder.id}
                onClick={handleConfirmDeleteOrder}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#b42318] hover:bg-[#911d14] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {processingOrderId === confirmDeleteOrder.id
                    ? 'Deleting...'
                    : 'Confirm Delete'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
