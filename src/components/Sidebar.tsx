import { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import type { AuthUser } from '../context/AuthContext';

export type NavTab =
  | 'dashboard'
  | 'inventory'
  | 'transactions'
  | 'purchases'
  | 'distribution'
  | 'suppliers'
  | 'reports';

interface SidebarProps {
  user: AuthUser;
  activeTab: NavTab;
  lowAlertCount: number;
  onSelectTab: (tab: NavTab) => void;
  onLogout: () => Promise<void>;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { id: 'purchases', label: 'Purchases', icon: ShoppingCart },
  { id: 'distribution', label: 'Departmental Distribution', icon: Building2 },
  { id: 'suppliers', label: 'Suppliers', icon: Truck },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
];

export function Sidebar({
  user,
  activeTab,
  lowAlertCount,
  onSelectTab,
  onLogout,
}: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const displayName = user.displayName || user.email?.split('@')[0] || 'Workspace User';
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#16424d] text-white select-none overflow-hidden">
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Brand mark */}
        <div className="px-5 pt-6 pb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/IMG_8374_84c49f52.JPG"
              alt="SAMAKI Medical Lab Stock and Inventory Management Logo"
              className="w-10 h-10 rounded-xl bg-white object-contain p-0.5 shrink-0 shadow-sm"
            />
            <span className="text-[13px] font-bold leading-tight tracking-tight text-white">
              SAMAKI Medical Lab
              <span className="block text-[11px] font-semibold text-slate-100/90 mt-0.5">
                Stock and Inventory Management
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User profile block matching reference */}
        <div className="px-6 pt-3 pb-7 flex flex-col items-center text-center border-b border-white/10">
          <div className="w-20 h-20 rounded-full p-1 border-2 border-white/40 bg-white/10 shadow-sm">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#148f86] flex items-center justify-center text-xl font-bold text-white">
                {initials || 'ST'}
              </div>
            )}
          </div>
          <p className="mt-3 text-sm font-semibold text-white truncate max-w-full">
            {displayName}
          </p>
          <p className="text-xs text-slate-200/75 truncate max-w-full mt-0.5">
            {user.email}
          </p>
        </div>

        {/* Navigation links */}
        <nav aria-label="Primary navigation" className="mt-5 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-[calc(100%-1rem)] ml-4 flex items-center gap-3 px-4 py-3 text-sm transition-colors cursor-pointer whitespace-nowrap rounded-l-full focus-visible:outline-2 focus-visible:outline-white ${
                  isActive
                    ? 'bg-[#eef4f7] text-[#16424d] font-semibold shadow-sm'
                    : 'text-slate-100/90 hover:bg-white/10 hover:text-white font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[#178d86]' : 'text-slate-200/80'
                  }`}
                />
                <span className="truncate">{item.label}</span>
                {item.id === 'inventory' && lowAlertCount > 0 && (
                  <span
                    className={`ml-auto text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-md ${
                      isActive
                        ? 'bg-[#ff5a52]/15 text-[#c8342d]'
                        : 'bg-[#ff5a52] text-white'
                    }`}
                  >
                    {lowAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom logout pinned at bottom */}
      <div className="shrink-0 p-4 border-t border-white/10 bg-[#16424d]">
        <button
          type="button"
          onClick={() => onLogout()}
          className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-100/90 hover:bg-white/10 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0 text-slate-200/80" />
          <span>Log Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile sticky top bar (<15% viewport height) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-[#16424d] text-white px-4 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/aistudio/IMG_8374_84c49f52.JPG"
            alt="SAMAKI Medical Lab Stock and Inventory Management Logo"
            className="w-8 h-8 rounded-lg bg-white object-contain p-0.5 shrink-0"
          />
          <span className="text-sm font-bold tracking-tight truncate">
            SAMAKI Medical Lab Stock and Inventory Management
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          className="p-2 rounded-lg text-white hover:bg-white/10 min-w-[44px] min-h-[44px] flex items-center justify-center"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[82vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>
    </>
  );
}
