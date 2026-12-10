import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, Search, Heart, History, Trash2, Plus, Sparkles, UserX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { formatInr } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { useChatStore } from '@/stores/chatStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface CustomerItem {
  id: string;
  name: string;
  phone: string;
  nickname: string | null;
  preferredLanguage: string;
  notes: string | null;
  totalOrders: number;
  totalSpentPaise: number;
}

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [prefKey, setPrefKey] = useState('');
  const [prefValue, setPrefValue] = useState('');
  const [resetOpen, setResetOpen] = useState(false);

  const { data } = useQuery({
    queryKey: queryKeys.customers(search),
    queryFn: () =>
      apiFetch<{ customers: CustomerItem[] }>(
        `/customers${search ? `?query=${encodeURIComponent(search)}` : ''}`,
      ),
  });

  const activeId = selectedId || data?.customers[0]?.id || '';

  const { data: detail } = useQuery({
    queryKey: queryKeys.customerDetail(activeId),
    queryFn: () =>
      apiFetch<{
        customer: CustomerItem;
        history: Array<{
          historyId: string;
          productName: string;
          purchaseCount: number;
          lastQuantity: number;
          lastPurchasedAt: string;
        }>;
        preferences: Array<{ id: string; preferenceType: string; key: string; value: string }>;
      }>(`/customers/${activeId}`),
    enabled: Boolean(activeId),
  });

  const { data: insights } = useQuery({
    queryKey: ['customer-insights', activeId],
    queryFn: () =>
      apiFetch<{
        favouriteBrands: Array<{ brand: string; purchaseCount: number }>;
        repeatSuggestion: {
          source: string;
          items: Array<{ productId: string; productName: string; quantity: number }>;
        };
      }>(`/customers/${activeId}/insights`),
    enabled: Boolean(activeId),
  });

  const addPrefMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/customers/${activeId}/preferences`, {
        method: 'POST',
        body: JSON.stringify({
          preferenceType: 'usual_item',
          key: prefKey.trim(),
          value: prefValue.trim(),
        }),
      }),
    onSuccess: () => {
      setPrefKey('');
      setPrefValue('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.customerDetail(activeId) });
      toast.success('Preference saved');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to save preference'),
  });

  const deletePrefMutation = useMutation({
    mutationFn: (prefId: string) =>
      apiFetch(`/customers/${activeId}/preferences/${prefId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.customerDetail(activeId) });
      toast.success('Preference removed');
    },
  });

  const resetCustomerMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        ok: boolean;
        customer: { id: string; name: string };
        conversationId: string;
      }>('/demo/reset-customer', { method: 'POST' }),
    onSuccess: (res) => {
      setResetOpen(false);
      useChatStore.getState().resetLiveState();
      useChatStore.getState().setActiveConversationId(res.conversationId);
      setSelectedId(res.customer.id);
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-insights'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
      toast.success(`Demo customer ${res.customer.name} reset cleanly.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Customer reset failed'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Customers &amp; Memory
          </h1>
          <p className="text-sm text-muted-foreground">
            Customer Insights: store-scoped customer profiles, purchase history, and Mithu&apos;s
            remembered preferences (kept separate from Store Insights).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setResetOpen(true)}>
          <UserX className="h-4 w-4" />
          Reset Customer
        </Button>
      </div>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Active Demo Customer?</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground pt-2">
            <p>
              This clears only the active demo customer&apos;s conversation history, preferences,
              purchase history, and draft cart/orders.
            </p>
            <p className="text-xs font-medium text-foreground">
              Store inventory, suppliers, and completed store revenue/invoices remain intact.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setResetOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={resetCustomerMutation.isPending}
                onClick={() => resetCustomerMutation.mutate()}
              >
                {resetCustomerMutation.isPending ? 'Resetting…' : 'Confirm Reset Customer'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          className="pl-9"
          placeholder="Search customer by name, nickname, or phone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-2.5">
          {data?.customers.map((c) => (
            <Card
              key={c.id}
              onClick={() => setSelectedId(c.id)}
              className={`cursor-pointer transition-all hover:border-primary/60 ${
                activeId === c.id ? 'border-primary ring-1 ring-primary/30' : ''
              }`}
            >
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-muted-foreground font-mono">{c.phone}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold tabular-nums">{formatInr(c.totalSpentPaise)}</p>
                  <p className="text-[11px] text-muted-foreground">{c.totalOrders} orders</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="lg:col-span-7 space-y-4">
          {detail ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2">
                    <span>{detail.customer.name}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="capitalize">
                        {detail.customer.preferredLanguage}
                      </Badge>
                      <Button asChild size="sm" variant="default" className="h-8 text-xs">
                        <Link to={`/assistant?customerId=${detail.customer.id}`}>
                          <Sparkles className="h-3.5 w-3.5" />
                          Chat with Mithu
                        </Link>
                      </Button>
                    </div>
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {detail.customer.notes ?? 'Regular neighbourhood customer.'}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Heart className="h-4 w-4 text-primary" />
                    Remembered Preferences
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {detail.preferences.length ? (
                    detail.preferences.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-lg border bg-secondary/25 px-3 py-2 text-xs"
                      >
                        <span>
                          <span className="font-semibold capitalize">{p.key}:</span> {p.value}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => deletePrefMutation.mutate(p.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No preferences recorded yet.</p>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (prefKey.trim() && prefValue.trim()) addPrefMutation.mutate();
                    }}
                    className="flex gap-2 pt-2 border-t"
                  >
                    <Input
                      className="h-8 text-xs"
                      placeholder="Key (e.g. biscuit)"
                      value={prefKey}
                      onChange={(e) => setPrefKey(e.target.value)}
                    />
                    <Input
                      className="h-8 text-xs"
                      placeholder="Value (e.g. Marie Gold)"
                      value={prefValue}
                      onChange={(e) => setPrefValue(e.target.value)}
                    />
                    <Button type="submit" size="sm" className="h-8" disabled={addPrefMutation.isPending}>
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {insights && (insights.favouriteBrands.length > 0 || insights.repeatSuggestion.items.length > 0) && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Memory Insights &amp; Repeat Order</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    {insights.favouriteBrands.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {insights.favouriteBrands.map((b) => (
                          <Badge key={b.brand} variant="secondary">
                            {b.brand} ({b.purchaseCount}×)
                          </Badge>
                        ))}
                      </div>
                    )}
                    {insights.repeatSuggestion.items.length > 0 && (
                      <div className="rounded-lg border bg-secondary/20 p-2.5">
                        <p className="font-semibold mb-1">Suggested Repeat Basket:</p>
                        <p className="text-muted-foreground">
                          {insights.repeatSuggestion.items
                            .map((i) => `${i.quantity}× ${i.productName}`)
                            .join(', ')}
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <History className="h-4 w-4 text-primary" />
                    Purchase History
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {detail.history.length ? (
                    detail.history.map((h) => (
                      <div
                        key={h.historyId}
                        className="flex items-center justify-between text-xs border-b last:border-0 pb-2"
                      >
                        <div>
                          <p className="font-medium">{h.productName}</p>
                          <p className="text-muted-foreground">
                            Last bought: {new Date(h.lastPurchasedAt).toLocaleDateString('en-IN')}
                          </p>
                        </div>
                        <Badge variant="secondary">{h.purchaseCount}× bought</Badge>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No purchase history yet.</p>
                  )}
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
