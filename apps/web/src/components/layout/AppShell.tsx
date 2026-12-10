import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  Sparkles,
  ShoppingBag,
  Package,
  Users,
  UserCheck,
  Truck,
  ClipboardList,
  RefreshCw,
  Receipt,
  BarChart3,
  Activity,
  Settings,
  Sliders,
  Menu,
  X,
  Wifi,
  WifiOff,
  Store,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/stores/appStore';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  showBadge?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Customer',
    items: [
      { to: '/assistant', label: 'AI Shopping Assistant', icon: Sparkles },
      { to: '/orders', label: 'My Orders', icon: ShoppingBag },
      { to: '/bills', label: 'My Bills & Invoices', icon: Receipt },
      { to: '/customers', label: 'My Shopping Insights', icon: Users },
    ],
  },
  {
    title: 'Store',
    items: [
      { to: '/', label: 'Store Dashboard', icon: LayoutDashboard },
      { to: '/inventory', label: 'Inventory & Products', icon: Package },
      { to: '/analytics', label: 'Sales & Revenue', icon: BarChart3 },
      { to: '/activity', label: 'Activity Timeline', icon: Activity },
      { to: '/sellers', label: 'Sellers & Staff', icon: UserCheck },
      { to: '/settings', label: 'Store Settings', icon: Settings },
    ],
  },
  {
    title: 'Supplier',
    items: [
      { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList },
      { to: '/reorder-activity', label: 'Automatic Reorders', icon: RefreshCw, showBadge: true },
    ],
  },
  {
    title: 'Demo / Judge Controls',
    items: [
      { to: '/assistant-settings', label: 'Assistant & Demo Mode', icon: Sliders },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export function AppShell() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const { user, socketConnected, mithuMode, unreadReorderCount, clearUnreadReorder } =
    useAppStore();

  const toggleGroup = (title: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [title]: !prev[title] }));
  };

  const renderNav = (onNavigate?: () => void) => (
    <div className="space-y-4">
      {NAV_GROUPS.map((group) => {
        const isCollapsed = Boolean(collapsedGroups[group.title]);
        return (
          <div key={group.title} className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup(group.title)}
              className="w-full flex items-center justify-between px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/90 hover:text-foreground transition-colors"
            >
              <span>{group.title}</span>
              {isCollapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
            {!isCollapsed &&
              group.items.map((item) => {
                const Icon = item.icon;
                const showBadge = 'showBadge' in item && item.showBadge && unreadReorderCount > 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => {
                      if ('showBadge' in item && item.showBadge) clearUnreadReorder();
                      onNavigate?.();
                    }}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-all',
                        isActive
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                      )
                    }
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showBadge && (
                      <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
                        {unreadReorderCount}
                      </span>
                    )}
                  </NavLink>
                );
              })}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r bg-card/90 backdrop-blur-sm">
        <div className="flex h-16 items-center gap-3 px-5 border-b">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight">DukaanMitra</p>
            <p className="text-[11px] text-muted-foreground">Smart Retail OS</p>
          </div>
        </div>

        <nav className="flex-1 p-3 overflow-y-auto">{renderNav()}</nav>

        <div className="border-t p-3.5">
          <div className="rounded-xl bg-secondary/70 p-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-muted-foreground">Mithu Mode</p>
              <p className="text-xs font-semibold capitalize">{mithuMode}</p>
            </div>
            <Badge variant="default" className="text-[10px]">
              Gemini 3.5
            </Badge>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 bg-card border-r p-4 flex flex-col z-50">
            <div className="flex items-center justify-between pb-4 border-b">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Store className="h-4 w-4" />
                </div>
                <span className="font-bold text-sm">DukaanMitra</span>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setMobileNavOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <nav className="flex-1 pt-4 overflow-y-auto">
              {renderNav(() => setMobileNavOpen(false))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-card/85 backdrop-blur-md px-4 lg:px-8">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Sharma Kirana &amp; General Store</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                {socketConnected ? (
                  <>
                    <Wifi className="h-3.5 w-3.5 text-success" />
                    <span className="text-success font-medium">Realtime Live</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Connecting…</span>
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge variant="outline" className="hidden md:inline-flex text-xs gap-1.5 py-1">
              <span className="h-2 w-2 rounded-full bg-success" />
              {user?.name ?? 'Rajesh Sharma'} ({user?.role ?? 'owner'})
            </Badge>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
