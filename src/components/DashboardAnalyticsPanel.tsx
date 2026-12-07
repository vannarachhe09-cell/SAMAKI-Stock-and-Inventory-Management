import { useMemo } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Clock,
  DollarSign,
  PackageX,
} from 'lucide-react';
import {
  EXPIRY_ALERT_WINDOW_DAYS,
  formatCurrency,
  getProductExpiryInfo,
  type ExpirySummary,
  type ProductRecord,
  type StockMovementRecord,
} from '../types/inventory';
import { ExpiryStatusBadge, StockStatusBadge } from './StatusBadge';

interface DashboardAnalyticsPanelProps {
  products: ProductRecord[];
  expirySummary: ExpirySummary;
  onOpenInventory: () => void;
  onOpenLowStockInventory: () => void;
  onOpenExpiringInventory: () => void;
  onOpenMissingExpiryInventory: () => void;
}

interface CategoryStat {
  category: string;
  valueCents: number;
}

function formatTrendCompactValue(dollars: number, isAxisZero = false): string {
  if (dollars <= 0) {
    return isAxisZero ? '0' : '$0';
  }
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

const TREND_NICE_STEPS = [
  1, 2, 5, 10, 20, 25, 50, 60, 100, 150, 200, 250, 500, 1_000, 2_000, 2_500,
  5_000, 10_000, 20_000, 25_000, 40_000, 50_000, 100_000, 200_000, 250_000,
  500_000, 1_000_000,
];

const VALUE_DONUT_COLORS = [
  '#114b8b',
  '#3f9638',
  '#e5a60f',
  '#9863a4',
  '#089191',
];

function buildDonutSectorPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);
  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

  return [
    `M ${x1.toFixed(3)} ${y1.toFixed(3)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`,
    `L ${x3.toFixed(3)} ${y3.toFixed(3)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(3)} ${y4.toFixed(3)}`,
    'Z',
  ].join(' ');
}

export function InventoryChartsGrid({
  products,
  movements = [],
  chartMovements,
  middleChart = 'stock_status',
  onSelectCategory,
}: {
  products: ProductRecord[];
  movements?: StockMovementRecord[];
  chartMovements?: StockMovementRecord[];
  middleChart?: 'stock_status' | 'stock_movement';
  onSelectCategory?: (category?: string) => void;
}) {
  const categoryStats = useMemo(() => {
    if (products.length === 0) return [];
    const map = new Map<string, CategoryStat>();
    for (const coreCat of ['Reagent', 'Consumable', 'Rapid Test']) {
      map.set(coreCat, { category: coreCat, valueCents: 0 });
    }
    for (const p of products) {
      const cat = p.category || 'General';
      const entry = map.get(cat) ?? {
        category: cat,
        valueCents: 0,
      };
      entry.valueCents += p.stockValueCents;
      map.set(cat, entry);
    }
    return Array.from(map.values());
  }, [products]);

  const totalInventoryValueCents = useMemo(
    () => products.reduce((sum, p) => sum + p.stockValueCents, 0),
    [products]
  );

  const categoryValueDonut = useMemo(() => {
    const sorted = [...categoryStats].sort(
      (a, b) =>
        b.valueCents - a.valueCents || a.category.localeCompare(b.category)
    );

    if (sorted.length === 0) {
      return { legend: [], slices: [] };
    }

    const grouped =
      sorted.length <= 5
        ? sorted.map((c) => ({
            category: c.category,
            valueCents: c.valueCents,
          }))
        : [
            ...sorted.slice(0, 4).map((c) => ({
              category: c.category,
              valueCents: c.valueCents,
            })),
            {
              category: 'Others',
              valueCents: sorted
                .slice(4)
                .reduce((sum, c) => sum + c.valueCents, 0),
            },
          ];

    const legend = grouped.map((item, idx) => {
      const fraction =
        totalInventoryValueCents > 0
          ? item.valueCents / totalInventoryValueCents
          : 0;
      return {
        category: item.category,
        valueCents: item.valueCents,
        fraction,
        pct: Math.round(fraction * 100),
        color: VALUE_DONUT_COLORS[idx % VALUE_DONUT_COLORS.length],
      };
    });

    const positiveItems = legend.filter((item) => item.valueCents > 0);
    let angleCursor = -Math.PI / 2;
    const outerR = 54;
    const innerR = 25;
    const labelR = (outerR + innerR) / 2;

    const slices = positiveItems.map((item) => {
      const sweep = item.fraction * Math.PI * 2;
      const startAngle = angleCursor;
      const endAngle = angleCursor + sweep;
      const midAngle = (startAngle + endAngle) / 2;
      angleCursor = endAngle;

      return {
        ...item,
        path:
          positiveItems.length > 1
            ? buildDonutSectorPath(60, 60, outerR, innerR, startAngle, endAngle)
            : '',
        labelX: 60 + labelR * Math.cos(midAngle),
        labelY: 60 + labelR * Math.sin(midAngle),
      };
    });

    return { legend, slices };
  }, [categoryStats, totalInventoryValueCents]);

  const stockStatusChart = useMemo(() => {
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    for (const p of products) {
      if (p.status === 'Out of Stock') outOfStock++;
      else if (p.status === 'Low Stock') lowStock++;
      else inStock++;
    }
    const rawMax = Math.max(4, inStock, lowStock, outOfStock);
    const niceStep =
      rawMax <= 4
        ? 1
        : rawMax <= 8
        ? 2
        : rawMax <= 20
        ? 5
        : rawMax <= 40
        ? 10
        : rawMax <= 100
        ? 25
        : rawMax <= 200
        ? 50
        : rawMax <= 400
        ? 100
        : 200;
    const yCeiling = Math.ceil(rawMax / (niceStep * 4)) * (niceStep * 4);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) =>
      Math.round(yCeiling * r)
    );
    return {
      yCeiling,
      ticks,
      bars: [
        { label: 'In Stock', value: inStock, color: '#3f9638' },
        { label: 'Low Stock', value: lowStock, color: '#f5b81c' },
        { label: 'Out of Stock', value: outOfStock, color: '#c93b35' },
      ],
    };
  }, [products]);

  const movementDashboardChart = useMemo(() => {
    const source = chartMovements ?? movements;
    const byDate = new Map<
      string,
      {
        date: string;
        inUnits: number;
        outUnits: number;
        inValueCents: number;
        outValueCents: number;
      }
    >();

    for (const m of source) {
      const entry = byDate.get(m.movementDate) ?? {
        date: m.movementDate,
        inUnits: 0,
        outUnits: 0,
        inValueCents: 0,
        outValueCents: 0,
      };
      if (m.type === 'IN') {
        entry.inUnits += m.quantity;
        entry.inValueCents += m.totalValueCents;
      } else {
        entry.outUnits += m.quantity;
        entry.outValueCents += m.totalValueCents;
      }
      byDate.set(m.movementDate, entry);
    }

    const days = Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-8);

    const rawMax = Math.max(
      1,
      ...days.map((d) => Math.max(d.inUnits, d.outUnits))
    );
    const niceSteps = [
      2, 4, 5, 10, 20, 25, 40, 50, 100, 200, 250, 500, 1000, 2500, 5000,
    ];
    const targetMax = Math.max(10, Math.ceil(rawMax * 1.15));
    const halfStep =
      niceSteps.find((step) => step * 2 >= targetMax) ??
      Math.ceil(targetMax / 2);
    const yMax = halfStep * 2;
    const ticks = [0, halfStep, yMax];

    return {
      days,
      yMax,
      ticks,
    };
  }, [chartMovements, movements]);

  const inventoryValueTrend = useMemo(() => {
    const now = new Date();
    const months: {
      monthKey: string;
      label: string;
      fullLabel: string;
    }[] = [];

    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      months.push({
        monthKey: `${yyyy}-${mm}`,
        label: d.toLocaleDateString('en-US', { month: 'short' }),
        fullLabel: d.toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric',
        }),
      });
    }

    const movementsByProduct = new Map<number, StockMovementRecord[]>();
    for (const m of movements) {
      const list = movementsByProduct.get(m.productId) ?? [];
      list.push(m);
      movementsByProduct.set(m.productId, list);
    }

    const rawPoints = months.map((bucket, idx) => {
      let valueCents = 0;
      if (idx === months.length - 1) {
        valueCents = totalInventoryValueCents;
      } else {
        for (const p of products) {
          let unitsAtMonthEnd = p.currentStock;
          const prodMovements = movementsByProduct.get(p.id);
          if (prodMovements) {
            for (const m of prodMovements) {
              if (m.movementDate.slice(0, 7) > bucket.monthKey) {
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
      return {
        ...bucket,
        valueCents,
        dollars,
        compactLabel: formatTrendCompactValue(dollars, false),
      };
    });

    const maxDollars = Math.max(0, ...rawPoints.map((p) => p.dollars));
    const targetCeiling = Math.max(4, maxDollars * 1.15);
    const chosenStep =
      TREND_NICE_STEPS.find((step) => step * 4 >= targetCeiling) ??
      Math.ceil(targetCeiling / 4);
    const yCeilingDollars = chosenStep * 4;
    const ticks = [0, 1, 2, 3, 4].map((i) => ({
      value: chosenStep * i,
      label: formatTrendCompactValue(chosenStep * i, i === 0),
    }));

    const points = rawPoints.map((pt, idx) => {
      const xPct = ((idx + 0.5) / rawPoints.length) * 100;
      const yPct =
        yCeilingDollars > 0
          ? Math.min(100, Math.max(0, (pt.dollars / yCeilingDollars) * 100))
          : 0;
      return {
        ...pt,
        xPct,
        yPct,
      };
    });

    const polylinePoints = points
      .map((pt) => `${pt.xPct.toFixed(2)},${(100 - pt.yPct).toFixed(2)}`)
      .join(' ');

    return {
      points,
      ticks,
      polylinePoints,
    };
  }, [products, movements, totalInventoryValueCents]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* 1. Inventory Value by Category Donut Chart */}
          <div className="rounded-xl border border-[#dce6ec] bg-white p-4 flex flex-col justify-between min-h-[230px]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#0f2537] tracking-wide uppercase">
                Inventory Value by Category
              </h3>
              {onSelectCategory && (
                <button
                  type="button"
                  onClick={() => onSelectCategory()}
                  className="text-[11px] font-semibold text-[#168d86] hover:text-[#116f69] inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Inventory</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            {categoryValueDonut.legend.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                No inventory valuation data
              </div>
            ) : (
              <div className="flex items-center justify-center gap-4 my-auto py-2">
                <div className="relative w-32 h-32 shrink-0">
                  <svg
                    viewBox="0 0 120 120"
                    className="w-full h-full"
                    aria-label="Inventory value by category"
                  >
                    {categoryValueDonut.slices.length === 0 ? (
                      <g>
                        <title>Total Value: $0.00</title>
                        <circle
                          cx="60"
                          cy="60"
                          r="39.5"
                          fill="none"
                          stroke="#e2e8f0"
                          strokeWidth="29"
                        />
                        <text
                          x="60"
                          y="60"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#64748b"
                          fontSize="9"
                          fontWeight="700"
                          className="font-mono-num pointer-events-none"
                        >
                          $0
                        </text>
                      </g>
                    ) : categoryValueDonut.slices.length === 1 ? (
                      <g
                        onClick={
                          onSelectCategory
                            ? () =>
                                onSelectCategory(
                                  categoryValueDonut.slices[0].category
                                )
                            : undefined
                        }
                        onKeyDown={
                          onSelectCategory
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onSelectCategory(
                                    categoryValueDonut.slices[0].category
                                  );
                                }
                              }
                            : undefined
                        }
                        role={onSelectCategory ? 'button' : undefined}
                        tabIndex={onSelectCategory ? 0 : undefined}
                        className={
                          onSelectCategory
                            ? 'cursor-pointer transition-opacity hover:opacity-85 focus:outline-none'
                            : undefined
                        }
                      >
                        <title>
                          {categoryValueDonut.slices[0].category}:{' '}
                          {formatCurrency(
                            categoryValueDonut.slices[0].valueCents
                          )}{' '}
                          (100%)
                          {onSelectCategory ? ' — Click to view in Inventory' : ''}
                        </title>
                        <circle
                          cx="60"
                          cy="60"
                          r="39.5"
                          fill="none"
                          stroke={categoryValueDonut.slices[0].color}
                          strokeWidth="29"
                        />
                        <text
                          x="60"
                          y="20.5"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#ffffff"
                          fontSize="9"
                          fontWeight="700"
                          className="font-mono-num pointer-events-none"
                        >
                          100%
                        </text>
                      </g>
                    ) : (
                      categoryValueDonut.slices.map((slice) => (
                        <g
                          key={slice.category}
                          onClick={
                            onSelectCategory
                              ? () => onSelectCategory(slice.category)
                              : undefined
                          }
                          onKeyDown={
                            onSelectCategory
                              ? (e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelectCategory(slice.category);
                                  }
                                }
                              : undefined
                          }
                          role={onSelectCategory ? 'button' : undefined}
                          tabIndex={onSelectCategory ? 0 : undefined}
                          className={
                            onSelectCategory
                              ? 'cursor-pointer transition-opacity hover:opacity-85 focus:outline-none'
                              : undefined
                          }
                        >
                          <title>
                            {slice.category}: {formatCurrency(slice.valueCents)} (
                            {slice.pct}%)
                            {onSelectCategory ? ' — Click to view in Inventory' : ''}
                          </title>
                          <path
                            d={slice.path}
                            fill={slice.color}
                            stroke="#ffffff"
                            strokeWidth="1.5"
                          />
                          {slice.fraction >= 0.06 && (
                            <text
                              x={slice.labelX}
                              y={slice.labelY}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#ffffff"
                              fontSize="8.5"
                              fontWeight="700"
                              className="font-mono-num pointer-events-none"
                            >
                              {slice.pct}%
                            </text>
                          )}
                        </g>
                      ))
                    )}
                  </svg>
                </div>

                <div className="space-y-1 text-xs min-w-0">
                  {categoryValueDonut.legend.map((slice) =>
                    onSelectCategory ? (
                      <button
                        key={slice.category}
                        type="button"
                        onClick={() => onSelectCategory(slice.category)}
                        title={`View ${slice.category} (${formatCurrency(slice.valueCents)}, ${slice.pct}%) in Inventory`}
                        className="w-full flex items-center gap-2 min-w-0 px-1.5 py-1 -mx-1.5 rounded-md hover:bg-[#eef6f8] transition-colors cursor-pointer text-left group"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="text-slate-700 group-hover:text-[#16424d] font-medium truncate max-w-[105px]">
                          {slice.category}
                        </span>
                      </button>
                    ) : (
                      <div
                        key={slice.category}
                        title={`${slice.category}: ${formatCurrency(slice.valueCents)} (${slice.pct}%)`}
                        className="flex items-center gap-2 min-w-0"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="text-slate-700 font-medium truncate max-w-[105px]">
                          {slice.category}
                        </span>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            <div className="text-center text-xs pt-1.5 border-t border-slate-100">
              {onSelectCategory ? (
                <button
                  type="button"
                  onClick={() => onSelectCategory()}
                  className="inline-flex items-center justify-center gap-1 hover:text-[#16424d] transition-colors cursor-pointer"
                >
                  <span className="font-medium text-slate-600">Total Value:</span>{' '}
                  <span className="font-bold font-mono-num text-[#0f2537] underline decoration-slate-300 underline-offset-2">
                    {formatCurrency(totalInventoryValueCents)}
                  </span>
                </button>
              ) : (
                <>
                  <span className="font-medium text-slate-600">Total Value:</span>{' '}
                  <span className="font-bold font-mono-num text-[#0f2537]">
                    {formatCurrency(totalInventoryValueCents)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 2. Column 2: Stock Status (Dashboard) or Stock Movement Dashboard (Reports) */}
          {middleChart === 'stock_status' ? (
            <div className="rounded-xl border border-[#dce6ec] bg-white p-4 flex flex-col justify-between min-h-[230px]">
              <h3 className="text-xs font-bold text-[#0f2537] tracking-wide uppercase text-center">
                Stock Status
              </h3>

              {products.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  No active items
                </div>
              ) : (
                <div className="mt-3 flex-1 flex flex-col justify-end">
                  <div className="relative h-[155px] pl-8 pr-2 pt-5">
                    {/* Y-axis ticks & axis lines */}
                    <div className="absolute left-8 right-2 top-5 bottom-0 border-l border-b border-slate-300 pointer-events-none">
                      {stockStatusChart.ticks.map((tick) => {
                        const bottomPct =
                          stockStatusChart.yCeiling === 0
                            ? 0
                            : (tick / stockStatusChart.yCeiling) * 100;
                        return (
                          <div
                            key={tick}
                            className="absolute -left-8 right-0 flex items-center"
                            style={{ bottom: `${bottomPct}%` }}
                          >
                            <span className="w-7 text-right pr-1.5 text-[10px] font-mono-num text-slate-500 translate-y-1/2 leading-none">
                              {tick}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Three status bars */}
                    <div className="relative z-10 h-full grid grid-cols-3 gap-3 items-end px-2">
                      {stockStatusChart.bars.map((bar) => {
                        const pct =
                          stockStatusChart.yCeiling === 0
                            ? 0
                            : (bar.value / stockStatusChart.yCeiling) * 100;
                        return (
                          <div
                            key={bar.label}
                            title={`${bar.label}: ${bar.value}`}
                            className="h-full flex flex-col items-center justify-end"
                          >
                            <span className="mb-1 text-[11px] font-bold font-mono-num text-[#0f2537] leading-none">
                              {bar.value.toLocaleString()}
                            </span>
                            <div
                              className="w-10 sm:w-11 rounded-t-[2px] transition-all duration-300"
                              style={{
                                height:
                                  bar.value === 0 ? '0px' : `${Math.max(4, pct)}%`,
                                backgroundColor: bar.color,
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* X-axis labels */}
                  <div className="pl-8 pr-2 pt-1.5">
                    <div className="grid grid-cols-3 gap-3 px-2 text-center">
                      {stockStatusChart.bars.map((bar) => (
                        <span
                          key={bar.label}
                          className="text-[11px] font-medium text-slate-700 leading-tight whitespace-nowrap"
                        >
                          {bar.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
          <div className="rounded-xl border border-[#dce6ec] bg-white p-4 flex flex-col justify-between min-h-[230px]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-xs font-bold text-[#0f2537] tracking-tight">
                  Stock Movement Dashboard
                </h3>
                <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                  Stock In vs Stock Out units across filtered dates
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-600 shrink-0">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#168d86] inline-block" />
                  Stock In
                </span>
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#ff5a52] inline-block" />
                  Stock Out
                </span>
              </div>
            </div>

            {movementDashboardChart.days.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 text-center px-2">
                No stock movements in selected dates
              </div>
            ) : (
              <div className="mt-3 flex-1 flex flex-col justify-end overflow-x-auto">
                <div
                  className="min-w-full"
                  style={{
                    minWidth:
                      movementDashboardChart.days.length > 4
                        ? `${movementDashboardChart.days.length * 64}px`
                        : '100%',
                  }}
                >
                  <div className="relative h-[145px] pl-8 pr-2 pt-5">
                    {/* Horizontal gridlines & Y-axis ticks */}
                    <div className="absolute left-8 right-2 top-5 bottom-0 pointer-events-none">
                      {movementDashboardChart.ticks.map((tick) => {
                        const bottomPct =
                          movementDashboardChart.yMax === 0
                            ? 0
                            : (tick / movementDashboardChart.yMax) * 100;
                        return (
                          <div
                            key={tick}
                            className="absolute -left-8 right-0 flex items-center"
                            style={{ bottom: `${bottomPct}%` }}
                          >
                            <span className="w-6 text-right pr-1.5 text-[10px] font-mono-num text-slate-500 translate-y-1/2 leading-none">
                              {tick}
                            </span>
                            <div className="flex-1 border-b border-slate-200/90 translate-y-1/2" />
                          </div>
                        );
                      })}
                    </div>

                    {/* Grouped Stock In / Stock Out bars */}
                    <div className="relative z-10 h-full flex items-end justify-around gap-2 px-2">
                      {movementDashboardChart.days.map((day) => {
                        const inPct =
                          movementDashboardChart.yMax === 0
                            ? 0
                            : (day.inUnits / movementDashboardChart.yMax) * 100;
                        const outPct =
                          movementDashboardChart.yMax === 0
                            ? 0
                            : (day.outUnits / movementDashboardChart.yMax) * 100;
                        return (
                          <div
                            key={day.date}
                            title={`${day.date}: +${day.inUnits} In (${formatCurrency(day.inValueCents)}) · -${day.outUnits} Out (${formatCurrency(day.outValueCents)})`}
                            className="h-full flex items-end justify-center gap-1"
                          >
                            <div className="h-full flex flex-col items-center justify-end">
                              {day.inUnits > 0 && (
                                <span className="mb-1 text-[10px] font-bold font-mono-num text-[#0f6e67] leading-none">
                                  {day.inUnits}
                                </span>
                              )}
                              <div
                                className="w-4 sm:w-5 rounded-t-[2px] bg-[#168d86] transition-all duration-300"
                                style={{
                                  height:
                                    day.inUnits === 0
                                      ? '3px'
                                      : `${Math.max(4, inPct)}%`,
                                }}
                              />
                            </div>

                            <div className="h-full flex flex-col items-center justify-end">
                              {day.outUnits > 0 && (
                                <span className="mb-1 text-[10px] font-bold font-mono-num text-[#d93830] leading-none">
                                  {day.outUnits}
                                </span>
                              )}
                              <div
                                className="w-4 sm:w-5 rounded-t-[2px] bg-[#ff5a52] transition-all duration-300"
                                style={{
                                  height:
                                    day.outUnits === 0
                                      ? '3px'
                                      : `${Math.max(4, outPct)}%`,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* X-axis dates */}
                  <div className="pl-8 pr-2 pt-1.5">
                    <div className="flex items-center justify-around gap-2 px-2 text-center">
                      {movementDashboardChart.days.map((day) => (
                        <span
                          key={day.date}
                          className="text-[11px] font-mono-num text-slate-500 leading-tight whitespace-nowrap"
                        >
                          {day.date.slice(5)}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
          )}

          {/* 3. Inventory Value Trend Line Chart */}
          <div className="rounded-xl border border-[#dce6ec] bg-white p-4 flex flex-col justify-between min-h-[230px] md:col-span-2 xl:col-span-2">
            <h3 className="text-xs font-bold text-[#0f2537] tracking-wide uppercase">
              Inventory Value Trend
            </h3>

            {products.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                No inventory trend data
              </div>
            ) : (
              <div className="mt-3 flex-1 flex flex-col justify-end">
                <div className="relative h-[155px] pl-11 pr-2 pt-5">
                  {/* Y-axis ticks & axis lines */}
                  <div className="absolute left-11 right-2 top-5 bottom-0 border-l border-b border-slate-300 pointer-events-none">
                    {inventoryValueTrend.ticks.map((tick, idx) => {
                      const bottomPct = (idx / 4) * 100;
                      return (
                        <div
                          key={tick.value}
                          className="absolute -left-11 right-0 flex items-center"
                          style={{ bottom: `${bottomPct}%` }}
                        >
                          <span className="w-10 text-right pr-2 text-[10px] font-mono-num text-slate-600 translate-y-1/2 leading-none">
                            {tick.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Line & point plot */}
                  <div className="relative z-10 h-full w-full">
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
                      aria-label="Inventory value trend over last 6 months"
                    >
                      <polyline
                        points={inventoryValueTrend.polylinePoints}
                        fill="none"
                        stroke="#163b69"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    {inventoryValueTrend.points.map((pt) => (
                      <div
                        key={pt.monthKey}
                        title={`${pt.fullLabel}: ${formatCurrency(pt.valueCents)}`}
                        className="absolute -translate-x-1/2 translate-y-1/2 group"
                        style={{
                          left: `${pt.xPct}%`,
                          bottom: `${pt.yPct}%`,
                        }}
                      >
                        <span className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 text-[11px] font-bold font-mono-num text-[#0f2537] whitespace-nowrap leading-none">
                          {pt.compactLabel}
                        </span>
                        <div className="w-3 h-3 rounded-full bg-[#4b7bc3] border-2 border-[#163b69] shadow-xs transition-transform group-hover:scale-125" />
                      </div>
                    ))}
                  </div>
                </div>

                {/* X-axis month labels */}
                <div className="pl-11 pr-2 pt-2">
                  <div className="grid grid-cols-6 text-center">
                    {inventoryValueTrend.points.map((pt) => (
                      <span
                        key={pt.monthKey}
                        className="text-[11px] font-medium text-slate-700 leading-tight whitespace-nowrap"
                      >
                        {pt.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
    </div>
  );
}

export function InventoryManagementDashboardCard({
  products,
  movements = [],
  onSelectCategory,
}: {
  products: ProductRecord[];
  movements?: StockMovementRecord[];
  onSelectCategory?: (category?: string) => void;
}) {
  const todayLabel = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });

  return (
    <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden">
      <div className="bg-[#16424d] text-white px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="text-sm sm:text-base font-bold tracking-wider uppercase">
          Inventory & Stock Management Dashboard
        </h2>
        <div className="text-xs text-teal-100/90 flex items-center gap-3 font-mono-num">
          <span>Last Updated: {todayLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Currency: USD</span>
        </div>
      </div>

      <div className="p-5">
        <InventoryChartsGrid
          products={products}
          movements={movements}
          onSelectCategory={onSelectCategory}
        />
      </div>
    </div>
  );
}

export function DashboardAnalyticsPanel({
  products,
  expirySummary,
  onOpenInventory,
  onOpenLowStockInventory,
  onOpenExpiringInventory,
  onOpenMissingExpiryInventory,
}: DashboardAnalyticsPanelProps) {
  const totalValuationCents = products.reduce(
    (sum, p) => sum + p.stockValueCents,
    0
  );
  const totalStockIn = products.reduce((sum, p) => sum + p.stockIn, 0);
  const totalStockOut = products.reduce((sum, p) => sum + p.stockOut, 0);
  const outOfStockCount = products.filter(
    (p) => p.status === 'Out of Stock'
  ).length;

  const lowStockProducts = useMemo(
    () =>
      products.filter(
        (p) => p.status === 'Low Stock' || p.status === 'Out of Stock'
      ),
    [products]
  );

  return (
    <div className="space-y-6">
      {/* Dark Teal Framed Secondary KPI Strip */}
      <div className="rounded-2xl bg-[#16424d] p-3 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-white px-4 py-3 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#e8f1f3] text-[#16424d] flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Stock Value
              </p>
              <p className="text-xl font-bold font-mono-num text-[#16424d] leading-tight">
                {formatCurrency(totalValuationCents)}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white px-4 py-3 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#e0f5f2] text-[#168d86] flex items-center justify-center shrink-0">
              <ArrowDownLeft className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Total Stock In
              </p>
              <p className="text-xl font-bold font-mono-num text-[#168d86] leading-tight">
                +{totalStockIn.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white px-4 py-3 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#fef3c7] text-[#d97706] flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Total Stock Out
              </p>
              <p className="text-xl font-bold font-mono-num text-[#d97706] leading-tight">
                -{totalStockOut.toLocaleString()}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenLowStockInventory}
            className="text-left rounded-xl bg-white hover:bg-[#fff8f8] px-4 py-3 flex items-center gap-3.5 transition-colors cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-[#fee4e2] text-[#d92d20] flex items-center justify-center shrink-0">
              <PackageX className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Out of Stock Items
              </p>
              <p className="text-xl font-bold font-mono-num text-[#d92d20] leading-tight">
                {outOfStockCount.toLocaleString()}
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Inventory Tracker (Summary) */}
      <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden flex flex-col">
        <div className="bg-[#16424d] text-white px-5 py-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold tracking-wide uppercase">
            Inventory Tracker (Summary)
          </h2>
          <button
            type="button"
            onClick={onOpenInventory}
            className="text-xs font-semibold text-teal-100 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>Open Inventory</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {products.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No active products in your current scope.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1060px]">
              <thead>
                <tr className="bg-[#f6f9fb] border-b border-[#e8eff4] text-[11px] font-bold uppercase tracking-wide text-slate-600 whitespace-nowrap">
                  <th className="py-2.5 px-3">No.</th>
                  <th className="py-2.5 px-3">SKU</th>
                  <th className="py-2.5 px-3">Product Name</th>
                  <th className="py-2.5 px-3">Suppliers</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Section</th>
                  <th className="py-2.5 px-3 text-right">Stock Qty</th>
                  <th className="py-2.5 px-3 text-right">Reorder</th>
                  <th className="py-2.5 px-3">Expiry</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Unit Price</th>
                  <th className="py-2.5 px-3 text-right">Stock Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3f7] text-xs">
                {products.slice(0, 8).map((p, index) => {
                  const expiry = getProductExpiryInfo(p, EXPIRY_ALERT_WINDOW_DAYS);
                  return (
                    <tr key={p.id} className="hover:bg-[#f9fbfd]">
                      <td className="py-2.5 px-3 font-mono-num text-slate-500">
                        {index + 1}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-slate-600 whitespace-nowrap">
                        {p.sku}
                      </td>
                      <td
                        title={p.name}
                        className="py-2.5 px-3 font-semibold text-[#0f2537] max-w-[200px] truncate"
                      >
                        {p.name}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {p.supplier && p.supplier !== 'N/A' ? p.supplier : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {p.category}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {p.section && p.section !== 'N/A' ? p.section : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#0f2537]">
                        {p.currentStock}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-500">
                        {p.reorderLevel}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-slate-600">
                            {p.expiryDate || '—'}
                          </span>
                          <ExpiryStatusBadge info={expiry} />
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StockStatusBadge status={p.status} />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 whitespace-nowrap">
                        {formatCurrency(p.unitCostCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-[#0f2537] whitespace-nowrap">
                        {formatCurrency(p.stockValueCents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Automatic Alerts Split: Low Stock Alert & Expiry Alert */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Low Stock Alert (Automatic) */}
        <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden flex flex-col">
          <div className="bg-[#c93b35] text-white px-5 py-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold tracking-wide uppercase">
              Low Stock Alert (Automatic)
            </h2>
            <button
              type="button"
              onClick={onOpenLowStockInventory}
              className="text-xs font-semibold text-red-50 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>Manage Alerts</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-4 border-b border-[#eef3f7] bg-[#fffaf9] flex items-center gap-4">
            <div className="rounded-xl overflow-hidden border border-[#f5c6c2] shrink-0 text-center min-w-[116px]">
              <div className="bg-[#c93b35] text-white text-[10px] font-bold uppercase tracking-wider px-3 py-1">
                Items to Reorder
              </div>
              <div className="bg-[#fdeceb] text-[#b42318] text-2xl font-bold font-mono-num py-1.5 px-3">
                {lowStockProducts.length}
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Automatically lists products that are at or below their reorder level ({' '}
              <span className="font-semibold text-[#b42318]">Low Stock</span> or{' '}
              <span className="font-semibold text-[#b42318]">Out of Stock</span> ).
            </p>
          </div>

          {lowStockProducts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 flex-1 flex items-center justify-center">
              All scoped items are currently stocked above their reorder levels.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[460px]">
                <thead>
                  <tr className="bg-[#c93b35]/10 border-b border-[#f5c6c2] text-[11px] font-bold uppercase tracking-wide text-[#9e2722]">
                    <th className="py-2.5 px-3">No.</th>
                    <th className="py-2.5 px-3">Product Name</th>
                    <th className="py-2.5 px-3 text-right">Stock</th>
                    <th className="py-2.5 px-3 text-right">Reorder</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f7] text-xs">
                  {lowStockProducts.slice(0, 8).map((p, index) => (
                    <tr key={p.id} className="hover:bg-[#fff9f9]">
                      <td className="py-2.5 px-3 font-mono-num text-slate-500">
                        {index + 1}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#0f2537] max-w-[160px] truncate">
                        {p.name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#b42318]">
                        {p.currentStock}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">
                        {p.reorderLevel}
                      </td>
                      <td className="py-2.5 px-3">
                        <StockStatusBadge status={p.status} />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-medium text-[#0f2537]">
                        {formatCurrency(p.stockValueCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Expiry Alert (Automatic) */}
        <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden flex flex-col">
          <div className="bg-[#d97706] text-white px-5 py-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold tracking-wide uppercase">
              Expiry Alert (Automatic · ≤ {EXPIRY_ALERT_WINDOW_DAYS}d)
            </h2>
            <button
              type="button"
              onClick={onOpenExpiringInventory}
              className="text-xs font-semibold text-amber-50 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>Manage Expiries</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-4 border-b border-[#eef3f7] bg-[#fffdf7] flex flex-wrap sm:flex-nowrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#fef7e6] text-[#b45309] flex items-center justify-center shrink-0 border border-[#fde68a]">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-600">
                  Expiry Alerts
                </p>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-2xl font-bold font-mono-num text-[#0f2537] leading-none">
                    {expirySummary.alertCount}
                  </span>
                  <span className="text-xs font-mono-num text-slate-500">
                    ≤ {EXPIRY_ALERT_WINDOW_DAYS}d
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  {expirySummary.expiredCount > 0 && (
                    <span className="font-semibold text-[#b42318] font-mono-num">
                      {expirySummary.expiredCount} expired
                    </span>
                  )}
                  {expirySummary.expiredCount > 0 && (
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onOpenMissingExpiryInventory}
                    className="font-medium text-[#b45309] hover:underline cursor-pointer font-mono-num"
                  >
                    {expirySummary.blankTrackingCount} tracking blank
                  </button>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed max-w-[240px]">
              Flags items expired or expiring within {EXPIRY_ALERT_WINDOW_DAYS} days so stock can be rotated or replaced first.
            </p>
          </div>

          {expirySummary.alertItems.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 flex-1 flex flex-col items-center justify-center gap-2">
              <p>
                No scoped items are expired or expiring within {EXPIRY_ALERT_WINDOW_DAYS} days.
              </p>
              {expirySummary.blankTrackingCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenMissingExpiryInventory}
                  className="text-xs font-semibold text-[#b45309] hover:underline cursor-pointer"
                >
                  Review {expirySummary.blankTrackingCount} item
                  {expirySummary.blankTrackingCount === 1 ? '' : 's'} with blank expiry date
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[460px]">
                <thead>
                  <tr className="bg-[#d97706]/10 border-b border-[#fde68a] text-[11px] font-bold uppercase tracking-wide text-[#92400e]">
                    <th className="py-2.5 px-3">No.</th>
                    <th className="py-2.5 px-3">Product Name</th>
                    <th className="py-2.5 px-3">Expiry Date</th>
                    <th className="py-2.5 px-3 text-right">Stock</th>
                    <th className="py-2.5 px-3">Expiry Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef3f7] text-xs">
                  {expirySummary.alertItems.slice(0, 8).map(({ product, expiry }, index) => (
                    <tr key={product.id} className="hover:bg-[#fffcf5]">
                      <td className="py-2.5 px-3 font-mono-num text-slate-500">
                        {index + 1}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#0f2537] max-w-[170px] truncate">
                        {product.name}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-slate-700 whitespace-nowrap">
                        {product.expiryDate}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#0f2537]">
                        {product.currentStock}
                      </td>
                      <td className="py-2.5 px-3">
                        <ExpiryStatusBadge info={expiry} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
