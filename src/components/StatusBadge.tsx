import type {
  ExpiryInfo,
  MovementType,
  OrderStatus,
  StockStatus,
} from '../types/inventory';

export function StockStatusBadge({
  status,
  archived = false,
}: {
  status: StockStatus;
  archived?: boolean;
}) {
  if (archived) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
        Archived
      </span>
    );
  }

  if (status === 'Out of Stock') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#FEE4E2] text-[#B42318] border border-[#FECDCA] whitespace-nowrap">
        Out of Stock
      </span>
    );
  }

  if (status === 'Low Stock') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#FEF0C7] text-[#B54708] border border-[#FEDF89] whitespace-nowrap">
        Low Stock
      </span>
    );
  }

  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] whitespace-nowrap">
      In Stock
    </span>
  );
}

export function ExpiryStatusBadge({ info }: { info: ExpiryInfo }) {
  if (info.status === 'Expired') {
    const label =
      info.daysRemaining === 0
        ? 'Expires today'
        : info.daysRemaining !== null
        ? `Expired (${Math.abs(info.daysRemaining)}d ago)`
        : 'Expired';
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold font-mono-num bg-[#FEE4E2] text-[#B42318] border border-[#FECDCA] whitespace-nowrap">
        {label}
      </span>
    );
  }

  if (info.status === 'Expiring Soon') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold font-mono-num bg-[#FEF0C7] text-[#B54708] border border-[#FEDF89] whitespace-nowrap">
        {info.daysRemaining !== null ? `${info.daysRemaining}d left` : 'Expiring Soon'}
      </span>
    );
  }

  if (info.status === 'Valid') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold font-mono-num bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] whitespace-nowrap">
        {info.daysRemaining !== null ? `${info.daysRemaining}d left` : 'Valid'}
      </span>
    );
  }

  if (info.status === 'Missing Date') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] whitespace-nowrap">
        Tracking Blank
      </span>
    );
  }

  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
      Not Tracked
    </span>
  );
}

export function MovementTypeBadge({ type }: { type: MovementType }) {
  if (type === 'IN') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#E0F5F2] text-[#0F6E67] border border-[#B4E8E2] whitespace-nowrap">
        Stock In
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#FEE4E2] text-[#B42318] border border-[#FECDCA] whitespace-nowrap">
      Stock Out
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  if (status === 'DRAFT') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
        Draft
      </span>
    );
  }
  if (status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#e8f1f3] text-[#16424d] border border-[#c5dce2] whitespace-nowrap">
        Completed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#E0F5F2] text-[#0F6E67] border border-[#B4E8E2] whitespace-nowrap">
      Received
    </span>
  );
}
