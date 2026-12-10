import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAppStore, type AuthUser } from '@/stores/appStore';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { AppShell } from '@/components/layout/AppShell';
import { OverviewPage } from '@/pages/OverviewPage';
import { AssistantPage } from '@/pages/AssistantPage';
import { InventoryPage } from '@/pages/InventoryPage';
import { OrdersPage } from '@/pages/OrdersPage';
import { CustomersPage } from '@/pages/CustomersPage';
import { SellersPage } from '@/pages/SellersPage';
import { PurchaseOrdersPage } from '@/pages/PurchaseOrdersPage';
import { ReorderActivityPage } from '@/pages/ReorderActivityPage';
import { BillsPage } from '@/pages/BillsPage';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { AssistantSettingsPage } from '@/pages/AssistantSettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

function DirectDashboardApp() {
  const { setUser } = useAppStore();
  const [bootstrapping, setBootstrapping] = useState(true);

  useRealtimeSync();

  // Direct dashboard access: check existing cookie session or auto-bootstrap controlled demo owner
  useEffect(() => {
    let active = true;
    async function bootstrapSession() {
      try {
        const res = await apiFetch<{ user: AuthUser }>('/auth/me');
        if (active) setUser(res.user);
      } catch {
        try {
          const demo = await apiFetch<{ user: AuthUser }>('/auth/demo-login', {
            method: 'POST',
            body: JSON.stringify({ role: 'owner' }),
          });
          if (active) setUser(demo.user);
        } catch {
          if (active) setUser(null);
        }
      } finally {
        if (active) setBootstrapping(false);
      }
    }
    void bootstrapSession();
    return () => {
      active = false;
    };
  }, [setUser]);

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-sm text-muted-foreground">
        Opening DukaanMitra Store Cockpit…
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/customers" element={<CustomersPage />} />
        <Route path="/sellers" element={<SellersPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/bills" element={<BillsPage />} />
        <Route path="/purchase-orders" element={<PurchaseOrdersPage />} />
        <Route path="/reorder-activity" element={<ReorderActivityPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/assistant-settings" element={<AssistantSettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <DirectDashboardApp />
        <Toaster position="top-right" richColors />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
