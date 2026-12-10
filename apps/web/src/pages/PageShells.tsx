import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Sparkles,
  ShoppingBag,
  Package,
  Users,
  Truck,
  Receipt,
  Activity,
  Settings,
} from 'lucide-react';
import { toast } from 'sonner';
import { MITHU_MODES, type MithuMode } from '@dukaanmitra/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/stores/appStore';

interface SectionShellProps {
  title: string;
  description: string;
  phaseBadge: string;
  icon: React.ComponentType<{ className?: string }>;
  highlights: string[];
}

function SectionShell({
  title,
  description,
  phaseBadge,
  icon: Icon,
  highlights,
}: SectionShellProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        <Badge variant="secondary">{phaseBadge}</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Module Ready for Upcoming Phase</CardTitle>
          <CardDescription>
            Foundation, navigation, and PostgreSQL schema are active for this workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3 sm:grid-cols-2">
            {highlights.map((item) => (
              <li
                key={item}
                className="rounded-lg border bg-secondary/30 px-4 py-3 text-sm text-foreground"
              >
                {item}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

export function AssistantPage() {
  return (
    <SectionShell
      title="Mithu AI Assistant"
      description="Hinglish, Hindi & English WhatsApp-style customer ordering with live MCP tool execution."
      phaseBadge="Phase 3–4 Target"
      icon={Sparkles}
      highlights={[
        'Gemini 3.5 Flash Lite orchestrator with Charming, Friendly & Professional modes',
        'Live Socket.IO token streaming & MCP tool call badges',
        'Automatic customer memory recall for usual items',
        'Interactive substitution & order confirmation gates',
      ]}
    />
  );
}

export function OrdersPage() {
  return (
    <SectionShell
      title="Orders"
      description="Track customer orders from draft to confirmation and fulfillment."
      phaseBadge="Phase 2 Target"
      icon={ShoppingBag}
      highlights={[
        'Transactional order creation with row-level inventory locking',
        'Idempotent checkout preventing duplicate stock deductions',
        'Substitution tracking & audit trail',
        'Live Socket.IO order status updates',
      ]}
    />
  );
}

export function InventoryPage() {
  return (
    <SectionShell
      title="Inventory"
      description="Manage products, Hindi/Hinglish aliases, units, stock levels & substitutes."
      phaseBadge="Phase 2 Target"
      icon={Package}
      highlights={[
        '22+ seeded kirana SKUs with Hindi/Hinglish search aliases',
        'Unit validation across pieces, packets, grams, kg, ml & litres',
        'Explicit substitute product mappings (e.g. Parle-G Gold alternatives)',
        'Movement ledger for every restock and sale',
      ]}
    />
  );
}

export function CustomersPage() {
  return (
    <SectionShell
      title="Customers"
      description="Customer directory, purchase history, and Mithu's long-term memory."
      phaseBadge="Phase 2–3 Target"
      icon={Users}
      highlights={[
        'Store-scoped customer profiles by phone & nickname',
        'Purchase history & frequent item frequency',
        'Customer preferences (usual biscuit, milk, language)',
        'Real-time memory updates from Mithu conversations',
      ]}
    />
  );
}

export function SuppliersPage() {
  return (
    <SectionShell
      title="Suppliers"
      description="Wholesalers, low-stock reorder suggestions & WhatsApp message drafts."
      phaseBadge="Phase 3 Target"
      icon={Truck}
      highlights={[
        'Preferred supplier mapping per product',
        'Automated reorder quantity suggestions',
        'Hinglish/Hindi/English WhatsApp reorder drafts',
        'Purchase order tracking & restock receiving',
      ]}
    />
  );
}

export function BillsPage() {
  return (
    <SectionShell
      title="Bills"
      description="Deterministic INR bills with store-configured GST & discounts."
      phaseBadge="Phase 2 Target"
      icon={Receipt}
      highlights={[
        'Integer paise precision — zero floating-point rounding bugs',
        'Store-configured GST rates & discount controls',
        'Payment status tracking (Paid, Unpaid, Udhaar)',
        'Printable & itemized bill breakdown',
      ]}
    />
  );
}

export function ActivityPage() {
  return (
    <SectionShell
      title="Activity & Audit"
      description="Live MCP tool execution logs, agent runs, and store audit trail."
      phaseBadge="Phase 3–4 Target"
      icon={Activity}
      highlights={[
        'Per-run latency & MCP server attribution',
        'Full audit trail for inventory, orders & settings',
        'Low-stock alert resolution history',
        'Idempotency & outbox event observability',
      ]}
    />
  );
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { mithuMode, setMithuMode } = useAppStore();

  const { data } = useQuery({
    queryKey: ['store-settings'],
    queryFn: () =>
      apiFetch<{ store: { name: string; ownerName: string; phone: string; mithuMode: MithuMode } }>(
        '/store',
      ),
  });

  const mutation = useMutation({
    mutationFn: (mode: MithuMode) =>
      apiFetch<{ store: { mithuMode: MithuMode } }>('/store', {
        method: 'PATCH',
        body: JSON.stringify({ mithuMode: mode }),
      }),
    onSuccess: (res) => {
      setMithuMode(res.store.mithuMode);
      void queryClient.invalidateQueries({ queryKey: ['store-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['store-overview'] });
      toast.success(`Mithu personality set to "${res.store.mithuMode}"`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update settings');
    },
  });

  const activeMode = data?.store.mithuMode ?? mithuMode;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Settings className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Store Settings</h1>
          <p className="text-sm text-muted-foreground">
            Configure Mithu&apos;s personality mode and store preferences.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Mithu Personality Mode</CardTitle>
          <CardDescription>
            Choose how Mithu speaks with your neighbourhood customers.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {MITHU_MODES.map((mode) => (
            <Button
              key={mode}
              variant={activeMode === mode ? 'default' : 'outline'}
              className="h-auto py-4 flex-col items-start text-left gap-1"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(mode)}
            >
              <span className="capitalize font-semibold">{mode}</span>
              <span className="text-xs opacity-80 font-normal">
                {mode === 'charming' && 'Warm, witty & lightly playful Hinglish'}
                {mode === 'friendly' && 'Cheerful & helpful neighbourhood tone'}
                {mode === 'professional' && 'Polite, crisp & business-focused'}
              </span>
            </Button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
