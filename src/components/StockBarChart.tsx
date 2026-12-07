import { useState } from 'react';
import { formatCurrency, type ProductRecord } from '../types/inventory';

interface StockBarChartProps {
  products: ProductRecord[];
}

export function StockBarChart({ products }: StockBarChartProps) {
  const [hoveredProduct, setHoveredProduct] = useState<ProductRecord | null>(
    null
  );

  const activeProducts = products.filter((p) => !p.archived);
  const maxStock = Math.max(
    10,
    ...activeProducts.map((p) => Math.max(p.currentStock, p.reorderLevel))
  );
  // Round Y-axis ceiling to a clean multiple of 5 or 10 or 50
  const step =
    maxStock <= 20 ? 5 : maxStock <= 100 ? 20 : maxStock <= 300 ? 50 : 100;
  const yCeiling = Math.ceil(maxStock / step) * step;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) =>
    Math.round(yCeiling * ratio)
  );

  if (activeProducts.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden">
        <div className="bg-[#16424d] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold tracking-tight">
              Stock Overview
            </h2>
            <p className="text-xs text-teal-100/90 mt-0.5">
              Current units on hand by product
            </p>
          </div>
        </div>
        <div className="p-6">
          <div className="h-56 rounded-xl bg-[#f7fafc] border border-dashed border-[#d4e0e8] flex items-center justify-center text-sm text-slate-500">
            Add products or load sample data to view stock levels by item.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden">
      <div className="bg-[#16424d] text-white px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight">
            Stock Overview
          </h2>
          <p className="text-xs text-teal-100/90 mt-0.5">
            Current units on hand across {activeProducts.length} active product
            {activeProducts.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-white/95">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#168d86] ring-1 ring-white/30 inline-block" />
            In Stock
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#ff5a52] ring-1 ring-white/30 inline-block" />
            Low / Out of Stock
          </span>
        </div>
      </div>

      <div className="p-5 pt-4">
        {/* Interactive detail strip */}
        <div className="min-h-[28px] flex items-center">
        {hoveredProduct ? (
          <div className="text-xs text-slate-700 bg-[#f3f7fa] border border-[#dce6ec] rounded-lg px-3 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-[#0f2537]">
              {hoveredProduct.name}
            </span>
            <span className="font-mono-num text-slate-500">
              {hoveredProduct.sku}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-semibold">
              {hoveredProduct.currentStock} units
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-slate-500">
              Reorder at {hoveredProduct.reorderLevel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-slate-600">
              Value {formatCurrency(hoveredProduct.stockValueCents)}
            </span>
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            Hover any bar to inspect SKU stock, reorder threshold, and valuation.
          </p>
        )}
      </div>

      <div className="mt-3 overflow-x-auto pb-1">
        <div
          className="relative flex items-end gap-2 pt-6 pb-8 pl-10 pr-2"
          style={{
            minWidth:
              activeProducts.length > 10
                ? `${activeProducts.length * 64}px`
                : '100%',
            height: '268px',
          }}
        >
          {/* Horizontal gridlines & Y-axis labels */}
          <div className="absolute inset-x-0 top-6 bottom-8 pointer-events-none">
            {ticks.map((tick) => {
              const bottomPct = yCeiling === 0 ? 0 : (tick / yCeiling) * 100;
              return (
                <div
                  key={tick}
                  className="absolute left-0 right-0 flex items-center"
                  style={{ bottom: `${bottomPct}%` }}
                >
                  <span className="w-8 text-right pr-2 text-[11px] font-mono-num text-slate-400 -translate-y-1/2">
                    {tick}
                  </span>
                  <div className="flex-1 border-b border-dashed border-slate-200/80" />
                </div>
              );
            })}
          </div>

          {/* Bars */}
          {activeProducts.map((product) => {
            const pct =
              yCeiling === 0 ? 0 : (product.currentStock / yCeiling) * 100;
            const isAlert =
              product.status === 'Low Stock' ||
              product.status === 'Out of Stock';
            const barColor = isAlert
              ? 'bg-[#ff5a52] hover:bg-[#e54840]'
              : 'bg-[#168d86] hover:bg-[#11746e]';

            return (
              <div
                key={product.id}
                onMouseEnter={() => setHoveredProduct(product)}
                onMouseLeave={() => setHoveredProduct(null)}
                className="relative z-10 flex-1 min-w-[44px] h-full flex flex-col items-center justify-end group cursor-pointer"
              >
                <span className="mb-1 text-[11px] font-semibold font-mono-num text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity">
                  {product.currentStock}
                </span>
                <div
                  className={`w-8 sm:w-10 rounded-t-md transition-all duration-150 ${barColor}`}
                  style={{
                    height:
                      product.currentStock === 0
                        ? '4px'
                        : `${Math.max(4, pct)}%`,
                  }}
                />
                <span
                  title={product.name}
                  className="absolute -bottom-6 w-full text-center text-[11px] font-medium text-slate-600 truncate px-0.5"
                >
                  {product.name}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
    </div>
  );
}
