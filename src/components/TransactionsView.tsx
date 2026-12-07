import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileDown,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  formatCurrency,
  type MovementType,
  type ProductRecord,
  type StockMovementRecord,
} from '../types/inventory';
import { downloadPdfReport } from '../lib/pdfExport';
import { MovementTypeBadge } from './StatusBadge';

interface TransactionsViewProps {
  products: ProductRecord[];
  movements: StockMovementRecord[];
  initialProductId: number | null;
  onRecordMovement: (data: {
    productId: number;
    type: MovementType;
    quantity: number;
    movementDate: string;
    reference?: string;
    notes?: string;
    idempotencyKey: string;
  }) => Promise<void>;
  onReverseMovement: (id: number, notes?: string) => Promise<void>;
}

export function TransactionsView({
  products,
  movements,
  initialProductId,
  onRecordMovement,
  onReverseMovement,
}: TransactionsViewProps) {
  const activeProducts = useMemo(
    () => products.filter((p) => !p.archived),
    [products]
  );

  const today = new Date().toISOString().slice(0, 10);
  const [productId, setProductId] = useState<string>(
    initialProductId
      ? String(initialProductId)
      : activeProducts[0]
      ? String(activeProducts[0].id)
      : ''
  );
  const [type, setType] = useState<MovementType>('IN');
  const [quantity, setQuantity] = useState('1');
  const [movementDate, setMovementDate] = useState(today);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID()
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // History filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | MovementType>('ALL');

  // Reversal modal
  const [reversingTarget, setReversingTarget] =
    useState<StockMovementRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reverseSubmitting, setReverseSubmitting] = useState(false);

  useEffect(() => {
    if (initialProductId) {
      setProductId(String(initialProductId));
    } else if (!productId && activeProducts.length > 0) {
      setProductId(String(activeProducts[0].id));
    }
  }, [initialProductId, activeProducts, productId]);

  const selectedProduct = activeProducts.find(
    (p) => String(p.id) === productId
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    const parsedProductId = Number(productId);
    const parsedQty = Number(quantity);

    if (!Number.isInteger(parsedProductId) || parsedProductId <= 0) {
      setFormError('Please select a product.');
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setFormError('Quantity must be a positive whole number greater than 0.');
      return;
    }
    if (!movementDate) {
      setFormError('Movement date is required.');
      return;
    }

    setSubmitting(true);
    try {
      await onRecordMovement({
        productId: parsedProductId,
        type,
        quantity: parsedQty,
        movementDate,
        reference: reference.trim(),
        notes: notes.trim(),
        idempotencyKey,
      });
      setSuccessMsg(
        `Recorded ${type === 'IN' ? 'Stock In' : 'Stock Out'} of ${parsedQty} unit${parsedQty === 1 ? '' : 's'} for ${selectedProduct?.name ?? 'product'}.`
      );
      setQuantity('1');
      setReference('');
      setNotes('');
      setIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to record movement.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingTarget) return;
    setReverseError(null);
    setReverseSubmitting(true);
    try {
      await onReverseMovement(reversingTarget.id, reverseReason.trim());
      setReversingTarget(null);
      setReverseReason('');
    } catch (err) {
      setReverseError(
        err instanceof Error ? err.message : 'Failed to reverse transaction.'
      );
    } finally {
      setReverseSubmitting(false);
    }
  };

  const filteredMovements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'ALL' && m.type !== typeFilter) return false;
      if (q) {
        const match =
          m.movementCode.toLowerCase().includes(q) ||
          m.productName.toLowerCase().includes(q) ||
          m.productSku.toLowerCase().includes(q) ||
          m.reference.toLowerCase().includes(q) ||
          m.notes.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [movements, searchQuery, typeFilter]);

  const handleSavePdf = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    let inUnits = 0;
    let outUnits = 0;
    let inValueCents = 0;
    let outValueCents = 0;
    let inCount = 0;
    let outCount = 0;

    for (const m of filteredMovements) {
      if (m.type === 'IN') {
        inUnits += m.quantity;
        inValueCents += m.totalValueCents;
        inCount += 1;
      } else {
        outUnits += m.quantity;
        outValueCents += m.totalValueCents;
        outCount += 1;
      }
    }

    const typeLabel =
      typeFilter === 'ALL'
        ? 'All Movements'
        : typeFilter === 'IN'
        ? 'Stock In'
        : 'Stock Out';
    const searchLabel = searchQuery.trim()
      ? `  |  Search: "${searchQuery.trim()}"`
      : '';

    downloadPdfReport({
      filename: `stock-transactions-${stamp}.pdf`,
      title: 'Stock Transactions Report',
      subtitle: `${filteredMovements.length} movement${filteredMovements.length === 1 ? '' : 's'}  |  Filter: ${typeLabel}${searchLabel}`,
      generatedAt: stamp,
      summaryItems: [
        {
          label: 'Total Transactions',
          value: String(filteredMovements.length),
          sublabel: `${inCount} Stock In, ${outCount} Stock Out`,
          accentColor: 'teal',
        },
        {
          label: 'Stock In Units',
          value: `+${inUnits.toLocaleString()}`,
          sublabel: formatCurrency(inValueCents),
          accentColor: 'green',
        },
        {
          label: 'Stock Out Units',
          value: `-${outUnits.toLocaleString()}`,
          sublabel: formatCurrency(outValueCents),
          accentColor: 'amber',
        },
        {
          label: 'Total Transaction Value',
          value: formatCurrency(inValueCents + outValueCents),
          sublabel: 'Across filtered movements',
          accentColor: 'blue',
        },
      ],
      columns: [
        { header: 'Date', width: 68 },
        { header: 'ID', width: 58 },
        { header: 'Product', width: 150 },
        { header: 'Type', width: 68, align: 'center' },
        { header: 'Qty', width: 42, align: 'right' },
        { header: 'Unit Cost', width: 64, align: 'right' },
        { header: 'Total Value', width: 70, align: 'right' },
        { header: 'Reference', width: 80 },
        { header: 'Notes', width: 120 },
      ],
      rows: filteredMovements.map((m) => {
        const statusSuffix =
          m.reversedMovementId !== null
            ? ' (Rev)'
            : m.isReversed
            ? ' (Rev)'
            : '';
        return [
          m.movementDate,
          m.movementCode,
          `${m.productName} (${m.productSku})`,
          `${m.type === 'IN' ? 'Stock In' : 'Stock Out'}${statusSuffix}`,
          m.quantity,
          formatCurrency(m.unitCostCents),
          formatCurrency(m.totalValueCents),
          m.reference || '-',
          m.notes || '-',
        ];
      }),
      footerRow: {
        label: `Filtered Total (${filteredMovements.length} movements)`,
        labelColSpan: 4,
        cells: [
          {
            colIndex: 4,
            text: `+${inUnits.toLocaleString()} / -${outUnits.toLocaleString()}`,
            align: 'right',
          },
          {
            colIndex: 6,
            text: formatCurrency(inValueCents + outValueCents),
            align: 'right',
          },
        ],
      },
      emptyMessage: 'No stock movements match the current filter.',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            Stock Transactions
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Record Stock In and Stock Out movements. Corrections create a reversing entry while preserving original audit history.
          </p>
        </div>

        <button
          type="button"
          disabled={filteredMovements.length === 0}
          onClick={handleSavePdf}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#cbd8e1] bg-white hover:bg-[#f1f6f9] text-[#0f2537] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
        >
          <FileDown className="w-4 h-4" />
          <span>Save PDF</span>
        </button>
      </div>

      {/* Record Movement Form */}
      <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm p-6">
        <h2 className="text-base font-bold text-[#0f2537] mb-4">
          Record Stock Movement
        </h2>

        {activeProducts.length === 0 ? (
          <div className="rounded-xl bg-[#f6f9fb] border border-dashed border-[#d4e0e8] p-6 text-sm text-slate-600">
            Add at least one active product in Inventory before recording stock movements.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm text-[#B42318]"
              >
                {formError}
              </div>
            )}
            {successMsg && (
              <div
                role="status"
                className="rounded-xl bg-[#ECFDF3] border border-[#ABEFC6] px-4 py-3 text-sm text-[#067647]"
              >
                {successMsg}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Product
                </label>
                <select
                  value={productId}
                  onChange={(e) => {
                    setProductId(e.target.value);
                    setFormError(null);
                  }}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] bg-[#f8fbfd] text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                >
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku}) — Available: {p.currentStock}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Movement Type
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#f1f6f9] border border-[#dce6ec]">
                  <button
                    type="button"
                    onClick={() => {
                      setType('IN');
                      setFormError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      type === 'IN'
                        ? 'bg-[#168d86] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#0f2537]'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Stock In</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setType('OUT');
                      setFormError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      type === 'OUT'
                        ? 'bg-[#ff5a52] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#0f2537]'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Stock Out</span>
                  </button>
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Quantity
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86] font-mono-num"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={movementDate}
                  onChange={(e) => setMovementDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86] font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Reference
                </label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. INV-402 or Receiving Slip #12"
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                />
              </div>

              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional movement details..."
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                />
              </div>

              <div className="md:col-span-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {submitting
                    ? 'Recording...'
                    : type === 'IN'
                    ? 'Record Stock In'
                    : 'Record Stock Out'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Movement History */}
      <div className="bg-white rounded-2xl border border-[#dce6ec] shadow-sm overflow-hidden">
        <div className="p-4 sm:px-6 border-b border-[#e8eff4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0f2537]">
              Movement History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {filteredMovements.length} movement
              {filteredMovements.length === 1 ? '' : 's'} shown
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, product, ref, notes..."
                className="w-full sm:w-64 pl-9 pr-3 py-1.5 text-sm rounded-xl border border-[#d4e0e8] bg-[#f8fbfd] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#f1f6f9] border border-[#dce6ec]">
              {(['ALL', 'IN', 'OUT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    typeFilter === t
                      ? 'bg-white text-[#0f2537] shadow-sm'
                      : 'text-slate-600 hover:text-[#0f2537]'
                  }`}
                >
                  {t === 'ALL' ? 'All' : t === 'IN' ? 'Stock In' : 'Stock Out'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredMovements.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {movements.length === 0
              ? 'No movements recorded yet.'
              : 'No movements match your search filters.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-[#f6f9fb] border-b border-[#e8eff4] text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Quantity</th>
                  <th className="py-3 px-4 text-right">Unit Cost</th>
                  <th className="py-3 px-4 text-right">Total Value</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Notes</th>
                  <th className="py-3 px-4 text-right">Correction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3f7] text-sm">
                {filteredMovements.map((m) => (
                  <tr
                    key={m.id}
                    className={`hover:bg-[#f9fbfd] transition-colors ${
                      m.isReversed ? 'bg-slate-50/60' : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {m.movementDate}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#0f2537] whitespace-nowrap">
                      {m.movementCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0f2537]">
                        {m.productName}
                      </div>
                      <div className="text-xs font-mono-num text-slate-500">
                        {m.productSku}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MovementTypeBadge type={m.type} />
                        {m.reversedMovementId !== null && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                            Reversal
                          </span>
                        )}
                        {m.isReversed && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                            Reversed
                          </span>
                        )}
                      </div>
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
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {m.reference || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-[220px] truncate">
                      {m.notes || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!m.isReversed && m.reversedMovementId === null ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReversingTarget(m);
                            setReverseReason('');
                            setReverseError(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reverse</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reversal Confirmation Modal */}
      {reversingTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reverse-modal-title"
            className="w-full max-w-md bg-white rounded-2xl border border-[#dce6ec] shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[#e8eff4] flex items-center justify-between">
              <h2
                id="reverse-modal-title"
                className="text-lg font-bold text-[#0f2537]"
              >
                Reverse Transaction {reversingTarget.movementCode}
              </h2>
              <button
                type="button"
                onClick={() => setReversingTarget(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmReverse} className="p-6 space-y-4">
              <p className="text-sm text-slate-600 leading-relaxed">
                This will preserve original entry{' '}
                <span className="font-mono-num font-semibold text-[#0f2537]">
                  {reversingTarget.movementCode}
                </span>{' '}
                and record a new{' '}
                <span className="font-semibold text-[#0f2537]">
                  {reversingTarget.type === 'IN' ? 'Stock Out' : 'Stock In'}
                </span>{' '}
                correction of{' '}
                <span className="font-mono-num font-semibold text-[#0f2537]">
                  {reversingTarget.quantity}
                </span>{' '}
                unit{reversingTarget.quantity === 1 ? '' : 's'} for{' '}
                <span className="font-semibold text-[#0f2537]">
                  {reversingTarget.productName}
                </span>
                .
              </p>

              {reverseError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm text-[#B42318]"
                >
                  {reverseError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Correction Reason (Optional)
                </label>
                <input
                  type="text"
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="e.g. Incorrect quantity entered"
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-[#d4e0e8] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#e8eff4]">
                <button
                  type="button"
                  onClick={() => setReversingTarget(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reverseSubmitting}
                  className="px-5 py-2 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {reverseSubmitting ? 'Recording...' : 'Record Reversal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
