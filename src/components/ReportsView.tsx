import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  Coins,
  FileDown,
  Package,
} from 'lucide-react';
import {
  computeStockStatus,
  EXPIRY_ALERT_WINDOW_DAYS,
  formatCurrency,
  getExpirySummary,
  type ProductRecord,
  type StockMovementRecord,
} from '../types/inventory';
import { downloadPdfReport } from '../lib/pdfExport';
import {
  ExpiryStatusBadge,
  MovementTypeBadge,
  StockStatusBadge,
} from './StatusBadge';
import { InventoryChartsGrid } from './DashboardAnalyticsPanel';

interface ReportsViewProps {
  products: ProductRecord[];
  movements: StockMovementRecord[];
}

interface MomDelta {
  pct: number;
  direction: 'up' | 'down' | 'flat';
}

function computeMomDelta(current: number, previous: number): MomDelta {
  if (previous <= 0 && current <= 0) {
    return { pct: 0, direction: 'flat' };
  }
  if (previous <= 0) {
    return { pct: 100, direction: 'up' };
  }
  const raw = ((current - previous) / previous) * 100;
  if (Math.abs(raw) < 0.05) {
    return { pct: 0, direction: 'flat' };
  }
  return {
    pct: Math.abs(raw),
    direction: raw > 0 ? 'up' : 'down',
  };
}

function formatMomSublabel(delta: MomDelta): string {
  const sign =
    delta.direction === 'up' ? '+' : delta.direction === 'down' ? '-' : '';
  return `vs Last Month: ${sign}${delta.pct.toFixed(1)}%`;
}

function formatCompactDollars(dollars: number): string {
  if (dollars <= 0) return '$0';
  if (dollars >= 1_000_000) {
    const m = dollars / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (dollars >= 10_000) {
    return `${Math.round(dollars / 1_000)}K`;
  }
  if (dollars >= 1_000) {
    const k = dollars / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `$${dollars.toLocaleString()}`;
}

function MomComparisonLine({
  delta,
  goodWhenUp = true,
}: {
  delta: MomDelta;
  goodWhenUp?: boolean;
}) {
  const isGood =
    delta.direction === 'flat'
      ? null
      : goodWhenUp
      ? delta.direction === 'up'
      : delta.direction === 'down';

  const colorClass =
    isGood === null
      ? 'text-slate-500'
      : isGood
      ? 'text-[#2e7d32]'
      : 'text-[#c93b35]';

  const arrow =
    delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '—';

  return (
    <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-600 whitespace-nowrap">
      <span>vs Last Month</span>
      <span
        className={`inline-flex items-center gap-0.5 font-mono-num font-bold ${colorClass}`}
      >
        <span aria-hidden="true" className="text-[9px]">
          {arrow}
        </span>
        <span>{delta.pct.toFixed(1)}%</span>
      </span>
    </div>
  );
}

export function ReportsView({
  products,
  movements,
}: ReportsViewProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activeReport, setActiveReport] = useState<
    'valuation' | 'low_stock' | 'expiry' | 'movements'
  >('valuation');

  const activeProducts = useMemo(
    () => products.filter((p) => !p.archived),
    [products]
  );

  const lowStockProducts = useMemo(
    () =>
      activeProducts.filter(
        (p) => p.status === 'Low Stock' || p.status === 'Out of Stock'
      ),
    [activeProducts]
  );

  const expirySummary = useMemo(
    () => getExpirySummary(activeProducts, EXPIRY_ALERT_WINDOW_DAYS),
    [activeProducts]
  );

  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      if (fromDate && m.movementDate < fromDate) return false;
      if (toDate && m.movementDate > toDate) return false;
      return true;
    });
  }, [movements, fromDate, toDate]);

  const totalInventoryValueCents = activeProducts.reduce(
    (sum, p) => sum + p.stockValueCents,
    0
  );
  const totalUnits = activeProducts.reduce((sum, p) => sum + p.currentStock, 0);

  const movementSummary = useMemo(() => {
    let inUnits = 0;
    let outUnits = 0;
    let inValueCents = 0;
    let outValueCents = 0;
    for (const m of filteredMovements) {
      if (m.type === 'IN') {
        inUnits += m.quantity;
        inValueCents += m.totalValueCents;
      } else {
        outUnits += m.quantity;
        outValueCents += m.totalValueCents;
      }
    }
    return { inUnits, outUnits, inValueCents, outValueCents };
  }, [filteredMovements]);

  const stockHealth = useMemo(() => {
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    for (const p of activeProducts) {
      if (p.status === 'Out of Stock') outOfStock++;
      else if (p.status === 'Low Stock') lowStock++;
      else inStock++;
    }
    const total = activeProducts.length;
    return { inStock, lowStock, outOfStock, total };
  }, [activeProducts]);

  const momMetrics = useMemo(() => {
    const now = new Date();
    const thisMonthKey = `${now.getFullYear()}-${String(
      now.getMonth() + 1
    ).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthKey = `${prevDate.getFullYear()}-${String(
      prevDate.getMonth() + 1
    ).padStart(2, '0')}`;

    const movementsByProduct = new Map<number, StockMovementRecord[]>();
    let thisMonthOutCents = 0;
    let prevMonthOutCents = 0;

    for (const m of movements) {
      const list = movementsByProduct.get(m.productId) ?? [];
      list.push(m);
      movementsByProduct.set(m.productId, list);

      if (m.type === 'OUT' && !m.isReversed && m.reversedMovementId === null) {
        const ym = m.movementDate.slice(0, 7);
        if (ym === thisMonthKey) {
          thisMonthOutCents += m.totalValueCents;
        } else if (ym === prevMonthKey) {
          prevMonthOutCents += m.totalValueCents;
        }
      }
    }

    let prevValueCents = 0;
    let prevTotalUnits = 0;
    let prevLowStock = 0;
    let prevOutOfStock = 0;

    for (const p of activeProducts) {
      let unitsLastMonth = p.currentStock;
      const prodMovements = movementsByProduct.get(p.id);
      if (prodMovements) {
        for (const m of prodMovements) {
          if (m.movementDate.slice(0, 7) > prevMonthKey) {
            if (m.type === 'IN') {
              unitsLastMonth -= m.quantity;
            } else {
              unitsLastMonth += m.quantity;
            }
          }
        }
      }
      unitsLastMonth = Math.max(0, unitsLastMonth);
      prevTotalUnits += unitsLastMonth;
      prevValueCents += unitsLastMonth * p.unitCostCents;
      const prevStatus = computeStockStatus(unitsLastMonth, p.reorderLevel);
      if (prevStatus === 'Out of Stock') prevOutOfStock += 1;
      else if (prevStatus === 'Low Stock') prevLowStock += 1;
    }

    return {
      valueDelta: computeMomDelta(totalInventoryValueCents, prevValueCents),
      unitsDelta: computeMomDelta(totalUnits, prevTotalUnits),
      lowStockDelta: computeMomDelta(stockHealth.lowStock, prevLowStock),
      outOfStockDelta: computeMomDelta(stockHealth.outOfStock, prevOutOfStock),
      thisMonthOutCents,
      outflowDelta: computeMomDelta(thisMonthOutCents, prevMonthOutCents),
    };
  }, [
    activeProducts,
    movements,
    totalInventoryValueCents,
    totalUnits,
    stockHealth.lowStock,
    stockHealth.outOfStock,
  ]);

  const categoryBreakdown = useMemo(() => {
    if (activeProducts.length === 0) return [];
    const map = new Map<
      string,
      { category: string; count: number; units: number; valueCents: number }
    >();
    for (const coreCat of ['Reagent', 'Consumable', 'Rapid Test']) {
      map.set(coreCat, {
        category: coreCat,
        count: 0,
        units: 0,
        valueCents: 0,
      });
    }
    for (const p of activeProducts) {
      const key = p.category || 'Uncategorized';
      const entry = map.get(key) ?? {
        category: key,
        count: 0,
        units: 0,
        valueCents: 0,
      };
      entry.count += 1;
      entry.units += p.currentStock;
      entry.valueCents += p.stockValueCents;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.valueCents - a.valueCents || a.category.localeCompare(b.category)
    );
  }, [activeProducts]);

  const movementTimeline = useMemo(() => {
    const byDate = new Map<
      string,
      {
        date: string;
        inUnits: number;
        outUnits: number;
      }
    >();
    for (const m of filteredMovements) {
      const entry = byDate.get(m.movementDate) ?? {
        date: m.movementDate,
        inUnits: 0,
        outUnits: 0,
      };
      if (m.type === 'IN') {
        entry.inUnits += m.quantity;
      } else {
        entry.outUnits += m.quantity;
      }
      byDate.set(m.movementDate, entry);
    }
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);
  }, [filteredMovements]);

  const applyPreset = (days: number | 'month' | 'all') => {
    if (days === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    const now = new Date();
    const end = now.toISOString().slice(0, 10);
    if (days === 'month') {
      const start = `${end.slice(0, 8)}01`;
      setFromDate(start);
      setToDate(end);
      return;
    }
    const past = new Date(now);
    past.setDate(past.getDate() - days);
    setFromDate(past.toISOString().slice(0, 10));
    setToDate(end);
  };

  const handleExportPdf = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const summaryItems = [
      {
        label: 'Total Inventory Value',
        value: formatCurrency(totalInventoryValueCents),
        sublabel: formatMomSublabel(momMetrics.valueDelta),
        accentColor: 'green' as const,
        trendDirection: momMetrics.valueDelta.direction,
        trendGood:
          momMetrics.valueDelta.direction === 'flat'
            ? undefined
            : momMetrics.valueDelta.direction === 'up',
      },
      {
        label: 'Total Items',
        value: totalUnits.toLocaleString(),
        sublabel: formatMomSublabel(momMetrics.unitsDelta),
        accentColor: 'blue' as const,
        trendDirection: momMetrics.unitsDelta.direction,
        trendGood:
          momMetrics.unitsDelta.direction === 'flat'
            ? undefined
            : momMetrics.unitsDelta.direction === 'up',
      },
      {
        label: 'Low Stock Items',
        value: stockHealth.lowStock.toLocaleString(),
        sublabel: formatMomSublabel(momMetrics.lowStockDelta),
        accentColor: 'amber' as const,
        trendDirection: momMetrics.lowStockDelta.direction,
        trendGood:
          momMetrics.lowStockDelta.direction === 'flat'
            ? undefined
            : momMetrics.lowStockDelta.direction === 'down',
      },
      {
        label: 'Out of Stock Items',
        value: stockHealth.outOfStock.toLocaleString(),
        sublabel: formatMomSublabel(momMetrics.outOfStockDelta),
        accentColor: 'red' as const,
        trendDirection: momMetrics.outOfStockDelta.direction,
        trendGood:
          momMetrics.outOfStockDelta.direction === 'flat'
            ? undefined
            : momMetrics.outOfStockDelta.direction === 'down',
      },
      {
        label: 'Monthly Distribution',
        value: formatCurrency(momMetrics.thisMonthOutCents),
        sublabel: formatMomSublabel(momMetrics.outflowDelta),
        accentColor: 'teal' as const,
        trendDirection: momMetrics.outflowDelta.direction,
        trendGood:
          momMetrics.outflowDelta.direction === 'flat'
            ? undefined
            : momMetrics.outflowDelta.direction === 'up',
      },
    ];

    // 6-month Inventory Value Trend matching InventoryChartsGrid
    const now = new Date();
    const movementsByProduct = new Map<number, StockMovementRecord[]>();
    for (const m of movements) {
      const list = movementsByProduct.get(m.productId) ?? [];
      list.push(m);
      movementsByProduct.set(m.productId, list);
    }

    const valueTrend = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const monthKey = `${yyyy}-${mm}`;
      const label = d.toLocaleDateString('en-US', { month: 'short' });

      let valueCents = 0;
      if (offset === 0) {
        valueCents = totalInventoryValueCents;
      } else {
        for (const p of activeProducts) {
          let unitsAtMonthEnd = p.currentStock;
          const prodMovements = movementsByProduct.get(p.id);
          if (prodMovements) {
            for (const m of prodMovements) {
              if (m.movementDate.slice(0, 7) > monthKey) {
                if (m.type === 'IN') {
                  unitsAtMonthEnd -= m.quantity;
                } else {
                  unitsAtMonthEnd += m.quantity;
                }
              }
            }
          }
          valueCents += Math.max(0, unitsAtMonthEnd) * p.unitCostCents;
        }
      }

      const dollars = Math.round(valueCents / 100);
      valueTrend.push({
        label,
        dollars,
        compactLabel: formatCompactDollars(dollars),
      });
    }

    const dashboard = {
      movementTimeline: movementTimeline.map((d) => ({
        date: d.date,
        inUnits: d.inUnits,
        outUnits: d.outUnits,
      })),
      stockHealth,
      categories: categoryBreakdown.map((cat) => ({
        category: cat.category,
        count: cat.count,
        valueFormatted: formatCurrency(cat.valueCents),
        pct:
          totalInventoryValueCents > 0
            ? (cat.valueCents / totalInventoryValueCents) * 100
            : 0,
      })),
      totalValueFormatted: formatCurrency(totalInventoryValueCents),
      valueTrend,
    };

    if (activeReport === 'valuation') {
      downloadPdfReport({
        filename: `samaki-inventory-valuation-${stamp}.pdf`,
        title: 'Inventory Valuation Report',
        subtitle: `Active inventory valuation across ${activeProducts.length} products`,
        generatedAt: stamp,
        summaryItems,
        dashboard,
        columns: [
          { header: 'Product ID', width: 90 },
          { header: 'Product Name', width: 165 },
          { header: 'Suppliers', width: 95 },
          { header: 'Category', width: 85 },
          { header: 'Stock Qty', width: 65, align: 'right' },
          { header: 'Unit Price', width: 70, align: 'right' },
          { header: 'Inventory Value', width: 80, align: 'right' },
          { header: 'Stock Status', width: 70, align: 'center' },
        ],
        rows: activeProducts.map((p) => [
          p.sku,
          p.name,
          p.supplier || '-',
          p.category,
          p.currentStock,
          formatCurrency(p.unitCostCents),
          formatCurrency(p.stockValueCents),
          p.status,
        ]),
        footerRow: {
          label: 'Total Inventory Value',
          labelColSpan: 6,
          cells: [
            {
              colIndex: 6,
              text: formatCurrency(totalInventoryValueCents),
              align: 'right',
            },
            {
              colIndex: 7,
              text: `${activeProducts.length} SKUs`,
              align: 'center',
            },
          ],
        },
        emptyMessage: 'No active products to report.',
      });
      return;
    }

    if (activeReport === 'low_stock') {
      const totalShortfall = lowStockProducts.reduce(
        (sum, p) => sum + Math.max(0, p.reorderLevel - p.currentStock),
        0
      );
      downloadPdfReport({
        filename: `samaki-low-stock-${stamp}.pdf`,
        title: 'Low Stock Alert Report',
        subtitle: `${lowStockProducts.length} products at or below reorder level`,
        generatedAt: stamp,
        summaryItems,
        dashboard,
        columns: [
          { header: 'Product ID', width: 95 },
          { header: 'Product Name', width: 175 },
          { header: 'Suppliers', width: 95 },
          { header: 'Category', width: 85 },
          { header: 'Stock Qty', width: 65, align: 'right' },
          { header: 'Reorder Level', width: 75, align: 'right' },
          { header: 'Shortfall', width: 60, align: 'right' },
          { header: 'Stock Status', width: 70, align: 'center' },
        ],
        rows: lowStockProducts.map((p) => [
          p.sku,
          p.name,
          p.supplier || '-',
          p.category,
          p.currentStock,
          p.reorderLevel,
          Math.max(0, p.reorderLevel - p.currentStock),
          p.status,
        ]),
        footerRow: {
          label: 'Total Items Requiring Reorder',
          labelColSpan: 6,
          cells: [
            {
              colIndex: 6,
              text: totalShortfall.toLocaleString(),
              align: 'right',
            },
            {
              colIndex: 7,
              text: `${lowStockProducts.length} items`,
              align: 'center',
            },
          ],
        },
        emptyMessage:
          'All active products are currently above their reorder levels.',
      });
      return;
    }

    if (activeReport === 'expiry') {
      downloadPdfReport({
        filename: `samaki-expiry-alerts-${stamp}.pdf`,
        title: `Expiry Alerts Report (<= ${EXPIRY_ALERT_WINDOW_DAYS} Days)`,
        subtitle: `${expirySummary.alertCount} expiring or expired (${expirySummary.expiredCount} expired, ${expirySummary.blankTrackingCount} tracking blank)`,
        generatedAt: stamp,
        summaryItems,
        dashboard,
        columns: [
          { header: 'Product ID', width: 90 },
          { header: 'Product Name', width: 165 },
          { header: 'Suppliers', width: 95 },
          { header: 'Category', width: 85 },
          { header: 'Stock Qty', width: 60, align: 'right' },
          { header: 'Expiry Date', width: 75 },
          { header: 'Days Left', width: 65, align: 'right' },
          { header: 'Expiry Status', width: 85, align: 'center' },
        ],
        rows: expirySummary.alertItems.map(({ product, expiry }) => [
          product.sku,
          product.name,
          product.supplier || '-',
          product.category,
          product.currentStock,
          product.expiryDate || '-',
          expiry.daysRemaining !== null ? `${expiry.daysRemaining}d` : '-',
          expiry.status,
        ]),
        footerRow: {
          label: 'Total Expiry Alert Items',
          labelColSpan: 6,
          cells: [
            {
              colIndex: 7,
              text: `${expirySummary.alertCount} alerts (${expirySummary.expiredCount} expired)`,
              align: 'right',
            },
          ],
        },
        emptyMessage: `No active products are expired or expiring within ${EXPIRY_ALERT_WINDOW_DAYS} days.`,
      });
      return;
    }

    const rangeLabel =
      fromDate || toDate
        ? `Date Range: ${fromDate || 'Beginning'} to ${toDate || 'Today'}`
        : 'Date Range: All Recorded Movements';

    downloadPdfReport({
      filename: `samaki-movements-${fromDate || 'start'}-to-${toDate || 'today'}.pdf`,
      title: 'Stock Movements Report',
      subtitle: `${filteredMovements.length} movements  |  ${rangeLabel}`,
      generatedAt: stamp,
      summaryItems,
      dashboard,
      columns: [
        { header: 'Date', width: 68 },
        { header: 'Txn ID', width: 58 },
        { header: 'Product', width: 170 },
        { header: 'Type', width: 62, align: 'center' },
        { header: 'Qty', width: 45, align: 'right' },
        { header: 'Total Value', width: 72, align: 'right' },
        { header: 'Reference', width: 85 },
        { header: 'Notes', width: 160 },
      ],
      rows: filteredMovements.map((m) => [
        m.movementDate,
        m.movementCode,
        `${m.productName} (${m.productSku})`,
        m.type === 'IN' ? 'Stock In' : 'Stock Out',
        m.quantity,
        formatCurrency(m.totalValueCents),
        m.reference || '-',
        m.notes || '-',
      ]),
      footerRow: {
        label: `Filtered Movement Summary (${filteredMovements.length} entries)`,
        labelColSpan: 4,
        cells: [
          {
            colIndex: 4,
            text: `+${movementSummary.inUnits.toLocaleString()} / -${movementSummary.outUnits.toLocaleString()}`,
            align: 'right',
          },
          {
            colIndex: 5,
            text: formatCurrency(
              movementSummary.inValueCents + movementSummary.outValueCents
            ),
            align: 'right',
          },
        ],
      },
      emptyMessage: 'No stock movements found for the selected date range.',
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            Reports & Exports
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Review inventory valuation, stock health trends, and detailed reports with PDF export.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportPdf}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <FileDown className="w-4 h-4" />
          <span>Export PDF</span>
        </button>
      </div>

      {/* 5 Top Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* 1. Total Inventory Value */}
        <div className="bg-white rounded-xl border border-[#b4dbbd] p-4 shadow-xs flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#edf8ef] text-[#3f9638] flex items-center justify-center shrink-0">
            <Coins className="w-6 h-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-[#0f2537] uppercase truncate">
              Total Inventory Value
            </p>
            <p className="mt-0.5 text-xl font-bold font-mono-num text-[#0f2537] leading-tight">
              {formatCurrency(totalInventoryValueCents)}
            </p>
            <MomComparisonLine delta={momMetrics.valueDelta} goodWhenUp />
          </div>
        </div>

        {/* 2. Total Items */}
        <div className="bg-white rounded-xl border border-[#b6cde3] p-4 shadow-xs flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#eef4fb] text-[#1e4b7a] flex items-center justify-center shrink-0">
            <Package className="w-6 h-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-[#0f2537] uppercase truncate">
              Total Items
            </p>
            <p className="mt-0.5 text-xl font-bold font-mono-num text-[#0f2537] leading-tight">
              {totalUnits.toLocaleString()}
            </p>
            <MomComparisonLine delta={momMetrics.unitsDelta} goodWhenUp />
          </div>
        </div>

        {/* 3. Low Stock Items */}
        <button
          type="button"
          onClick={() => setActiveReport('low_stock')}
          className="text-left bg-white hover:bg-[#fffdf4] rounded-xl border border-[#f2dc8e] p-4 shadow-xs flex items-center gap-3.5 transition-colors cursor-pointer"
        >
          <div className="w-10 h-10 rounded-lg bg-[#fef9e7] text-[#eab308] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-[#0f2537] uppercase truncate">
              Low Stock Items
            </p>
            <p className="mt-0.5 text-xl font-bold font-mono-num text-[#0f2537] leading-tight">
              {stockHealth.lowStock.toLocaleString()}
            </p>
            <MomComparisonLine
              delta={momMetrics.lowStockDelta}
              goodWhenUp={false}
            />
          </div>
        </button>

        {/* 4. Out of Stock Items */}
        <button
          type="button"
          onClick={() => setActiveReport('low_stock')}
          className="text-left bg-white hover:bg-[#fff9f9] rounded-xl border border-[#e7b8bf] p-4 shadow-xs flex items-center gap-3.5 transition-colors cursor-pointer"
        >
          <div className="w-10 h-10 rounded-lg bg-[#fdf1f2] text-[#a63a3a] flex items-center justify-center shrink-0">
            <Ban className="w-6 h-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-[#0f2537] uppercase truncate">
              Out of Stock Items
            </p>
            <p className="mt-0.5 text-xl font-bold font-mono-num text-[#0f2537] leading-tight">
              {stockHealth.outOfStock.toLocaleString()}
            </p>
            <MomComparisonLine
              delta={momMetrics.outOfStockDelta}
              goodWhenUp={false}
            />
          </div>
        </button>

        {/* 5. Monthly Distribution */}
        <button
          type="button"
          onClick={() => setActiveReport('movements')}
          className="text-left bg-white hover:bg-[#f6fbfa] rounded-xl border border-[#a8d8d2] p-4 shadow-xs flex items-center gap-3.5 transition-colors cursor-pointer"
        >
          <div className="w-10 h-10 rounded-lg bg-[#eaf7f5] text-[#168d86] flex items-center justify-center shrink-0">
            <BarChart3 className="w-6 h-6" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold tracking-wide text-[#0f2537] uppercase truncate">
              Monthly Distribution
            </p>
            <p className="mt-0.5 text-xl font-bold font-mono-num text-[#0f2537] leading-tight">
              {formatCurrency(momMetrics.thisMonthOutCents)}
            </p>
            <MomComparisonLine delta={momMetrics.outflowDelta} goodWhenUp />
          </div>
        </button>
      </div>

      {/* 3-Chart Analytics Row (Inventory Value by Category, Stock Movement Dashboard, Inventory Value Trend) */}
      <InventoryChartsGrid
        products={activeProducts}
        movements={movements}
        chartMovements={filteredMovements}
        middleChart="stock_movement"
      />

      {/* Report Tabs + Date Range Filter */}
      <div className="bg-white rounded-xl border border-[#dce6ec] shadow-xs p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#f1f6f9] border border-[#dce6ec]">
          {(
            [
              { id: 'valuation', label: 'Inventory Value' },
              { id: 'low_stock', label: 'Low Stock Products' },
              { id: 'expiry', label: 'Expiry Alerts' },
              { id: 'movements', label: 'Stock Movements' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveReport(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeReport === tab.id
                  ? 'bg-[#16424d] text-white'
                  : 'text-slate-600 hover:text-[#0f2537]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600">From</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#d4e0e8] bg-[#f8fbfd] font-mono-num"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600">To</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-[#d4e0e8] bg-[#f8fbfd] font-mono-num"
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => applyPreset('month')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#f1f6f9] hover:bg-[#e3edf2] text-slate-700 cursor-pointer whitespace-nowrap"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => applyPreset(30)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#f1f6f9] hover:bg-[#e3edf2] text-slate-700 cursor-pointer whitespace-nowrap"
            >
              30 Days
            </button>
            <button
              type="button"
              onClick={() => applyPreset('all')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#f1f6f9] hover:bg-[#e3edf2] text-slate-700 cursor-pointer whitespace-nowrap"
            >
              All
            </button>
          </div>
        </div>
      </div>

      {/* Report Table */}
      <div className="bg-white rounded-xl border border-[#dce6ec] shadow-sm overflow-hidden">
        {activeReport === 'valuation' && (
          <div className="overflow-x-auto">
            {activeProducts.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No active products to report.
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[920px]">
                <thead>
                  <tr className="bg-[#16424d] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Product ID</th>
                    <th className="py-3 px-4">Product Name</th>
                    <th className="py-3 px-4">Suppliers</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Stock Qty</th>
                    <th className="py-3 px-4 text-right">Unit Price</th>
                    <th className="py-3 px-4 text-right">Inventory Value</th>
                    <th className="py-3 px-4 text-center">Stock Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f7] text-sm">
                  {activeProducts.map((p) => (
                    <tr
                      key={p.id}
                      className="hover:bg-[#f7fafc] transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono-num text-xs font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {p.sku}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0f2537] border-r border-[#f1f5f8]">
                        {p.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 border-r border-[#f1f5f8]">
                        {p.supplier || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 border-r border-[#f1f5f8]">
                        {p.category}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {p.currentStock.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-700 border-r border-[#f1f5f8]">
                        {formatCurrency(p.unitCostCents)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {formatCurrency(p.stockValueCents)}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <StockStatusBadge status={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f3f7fa] border-t-2 border-[#dce6ec] text-sm font-bold text-[#0f2537]">
                    <td colSpan={6} className="py-3 px-4">
                      Total Inventory Value
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">
                      {formatCurrency(totalInventoryValueCents)}
                    </td>
                    <td className="py-3 px-4 text-center text-xs font-medium text-slate-500">
                      {activeProducts.length} SKUs
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        )}

        {activeReport === 'low_stock' && (
          <div className="overflow-x-auto">
            {lowStockProducts.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                All active products are currently above their reorder levels.
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[880px]">
                <thead>
                  <tr className="bg-[#16424d] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Product ID</th>
                    <th className="py-3 px-4">Product Name</th>
                    <th className="py-3 px-4">Suppliers</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Stock Qty</th>
                    <th className="py-3 px-4 text-right">Reorder Level</th>
                    <th className="py-3 px-4 text-right">Shortfall</th>
                    <th className="py-3 px-4 text-center">Stock Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f7] text-sm">
                  {lowStockProducts.map((p) => (
                    <tr
                      key={p.id}
                      className="hover:bg-[#f7fafc] transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono-num text-xs font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {p.sku}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0f2537] border-r border-[#f1f5f8]">
                        {p.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 border-r border-[#f1f5f8]">
                        {p.supplier || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 border-r border-[#f1f5f8]">
                        {p.category}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-bold text-[#b42318] border-r border-[#f1f5f8]">
                        {p.currentStock.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-600 border-r border-[#f1f5f8]">
                        {p.reorderLevel.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-700 border-r border-[#f1f5f8]">
                        {Math.max(0, p.reorderLevel - p.currentStock).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <StockStatusBadge status={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f3f7fa] border-t-2 border-[#dce6ec] text-sm font-bold text-[#0f2537]">
                    <td colSpan={6} className="py-3 px-4">
                      Total Items Requiring Reorder
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">
                      {lowStockProducts
                        .reduce(
                          (sum, p) => sum + Math.max(0, p.reorderLevel - p.currentStock),
                          0
                        )
                        .toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-center text-xs font-medium text-slate-500">
                      {lowStockProducts.length} items
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        )}

        {activeReport === 'expiry' && (
          <div className="overflow-x-auto">
            {expirySummary.alertItems.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No active products are expired or expiring within{' '}
                {EXPIRY_ALERT_WINDOW_DAYS} days.
                {expirySummary.blankTrackingCount > 0 && (
                  <span className="block mt-1 text-xs text-[#b45309] font-medium">
                    {expirySummary.blankTrackingCount} active item
                    {expirySummary.blankTrackingCount === 1 ? '' : 's'} currently
                    have a blank expiry date.
                  </span>
                )}
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[880px]">
                <thead>
                  <tr className="bg-[#16424d] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Product ID</th>
                    <th className="py-3 px-4">Product Name</th>
                    <th className="py-3 px-4">Suppliers</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Stock Qty</th>
                    <th className="py-3 px-4">Expiry Date</th>
                    <th className="py-3 px-4 text-center">Expiry Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f7] text-sm">
                  {expirySummary.alertItems.map(({ product, expiry }) => (
                    <tr
                      key={product.id}
                      className="hover:bg-[#f7fafc] transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono-num text-xs font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {product.sku}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0f2537] border-r border-[#f1f5f8]">
                        {product.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 border-r border-[#f1f5f8]">
                        {product.supplier || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 border-r border-[#f1f5f8]">
                        {product.category}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-bold text-[#0f2537] border-r border-[#f1f5f8]">
                        {product.currentStock.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-700 border-r border-[#f1f5f8]">
                        {product.expiryDate || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <ExpiryStatusBadge info={expiry} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f3f7fa] border-t-2 border-[#dce6ec] text-sm font-bold text-[#0f2537]">
                    <td colSpan={5} className="py-3 px-4">
                      Total Expiry Alert Items
                    </td>
                    <td colSpan={2} className="py-3 px-4 text-right font-mono-num">
                      {expirySummary.alertCount} alerts ({expirySummary.expiredCount}{' '}
                      expired)
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        )}

        {activeReport === 'movements' && (
          <div className="overflow-x-auto">
            {filteredMovements.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No stock movements found for the selected date range.
              </div>
            ) : (
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-[#16424d] text-white text-xs font-semibold">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Transaction ID</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Quantity</th>
                    <th className="py-3 px-4 text-right">Total Value</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f7] text-sm">
                  {filteredMovements.map((m) => (
                    <tr
                      key={m.id}
                      className="hover:bg-[#f7fafc] transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600 border-r border-[#f1f5f8]">
                        {m.movementDate}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-xs font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {m.movementCode}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#0f2537] border-r border-[#f1f5f8]">
                        {m.productName}{' '}
                        <span className="font-mono-num text-xs text-slate-400">
                          ({m.productSku})
                        </span>
                      </td>
                      <td className="py-2.5 px-4 border-r border-[#f1f5f8]">
                        <MovementTypeBadge type={m.type} />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold border-r border-[#f1f5f8]">
                        {m.quantity.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0f2537] border-r border-[#f1f5f8]">
                        {formatCurrency(m.totalValueCents)}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-xs text-slate-600 border-r border-[#f1f5f8]">
                        {m.reference || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[220px] truncate">
                        {m.notes || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f3f7fa] border-t-2 border-[#dce6ec] text-sm font-bold text-[#0f2537]">
                    <td colSpan={4} className="py-3 px-4">
                      Filtered Movement Summary ({filteredMovements.length} entries)
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs">
                      +{movementSummary.inUnits.toLocaleString()} / -
                      {movementSummary.outUnits.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num">
                      {formatCurrency(
                        movementSummary.inValueCents + movementSummary.outValueCents
                      )}
                    </td>
                    <td colSpan={2} className="py-3 px-4" />
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
