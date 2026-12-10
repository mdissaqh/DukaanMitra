import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Pause, Play, Plus, Sparkles, Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatInr } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface PromotionsInsightsResponse {
  storeConfig: {
    nearExpiryOffersEnabled: boolean;
    nearExpiryWindowDays: number;
    nearExpiryMinCartPaise: number;
    nearExpiryDefaultDiscountPct: number;
    slowMovingOffersEnabled: boolean;
    slowMovingWindowDays: number;
    slowMovingMaxUnitsSold: number;
    slowMovingMinStock: number;
    slowMovingDefaultDiscountPct: number;
  };
  analytics: {
    totalPromoRevenuePaise: number;
    totalCustomerSavingsPaise: number;
    nearExpiryUnitsSold: number;
    slowMovingUnitsSold: number;
  };
  nearExpiryOffers: Array<{
    offerKey: string;
    productId: string;
    productName: string;
    expiryDate: string | null;
    daysRemaining: number | null;
    availableQty: number;
    originalPricePaise: number;
    promoPricePaise: number;
  }>;
  slowMovingOffers: Array<{
    offerKey: string;
    productId: string;
    productName: string;
    unitsSoldInWindow: number;
    availableQty: number;
    originalPricePaise: number;
    promoPricePaise: number;
  }>;
  expiredBatches: Array<{
    batchId: string;
    productName: string;
    batchNumber: string | null;
    expiryDate: string;
    quantityAvailable: number;
  }>;
  campaigns: Array<{
    id: string;
    name: string;
    promotionType: 'near_expiry' | 'slow_moving';
    productId: string | null;
    discountType: 'percentage' | 'fixed_price';
    discountValue: number;
    minCartSubtotalPaise: number;
    isActive: boolean;
  }>;
}

interface PromotionsPanelProps {
  products: Array<{ productId: string; name: string; pricePaise: number }>;
}

export function PromotionsPanel({ products }: PromotionsPanelProps) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['promotions', 'insights'] as const,
    queryFn: () => apiFetch<PromotionsInsightsResponse>('/promotions/insights'),
  });

  const [nearWindow, setNearWindow] = useState<string>('');
  const [nearMinRupees, setNearMinRupees] = useState<string>('');
  const [nearPct, setNearPct] = useState<string>('');
  const [slowWindow, setSlowWindow] = useState<string>('');
  const [slowMaxSold, setSlowMaxSold] = useState<string>('');
  const [slowMinStock, setSlowMinStock] = useState<string>('');
  const [slowPct, setSlowPct] = useState<string>('');

  const [campName, setCampName] = useState('');
  const [campType, setCampType] = useState<'near_expiry' | 'slow_moving'>('slow_moving');
  const [campProductId, setCampProductId] = useState('');
  const [campDiscountType, setCampDiscountType] = useState<'percentage' | 'fixed_price'>('percentage');
  const [campDiscountVal, setCampDiscountVal] = useState('25');
  const [campMinRupees, setCampMinRupees] = useState('0');

  const updateRulesMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiFetch('/store', { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success('Promotion rules updated');
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to update rules'),
  });

  const createCampaignMutation = useMutation({
    mutationFn: () =>
      apiFetch('/promotions/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: campName.trim() || `${campType === 'near_expiry' ? 'Clearance' : 'Special Price'} Offer`,
          promotionType: campType,
          productId: campProductId || null,
          discountType: campDiscountType,
          discountValue:
            campDiscountType === 'fixed_price'
              ? Math.round(Number(campDiscountVal) * 100)
              : Math.round(Number(campDiscountVal)),
          minCartSubtotalPaise: Math.round(Number(campMinRupees || 0) * 100),
          isActive: true,
        }),
      }),
    onSuccess: () => {
      toast.success('Promotional campaign created');
      setCampName('');
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to create campaign'),
  });

  const toggleCampaignMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/promotions/campaigns/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });

  const deleteCampaignMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/promotions/campaigns/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Campaign removed');
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });

  if (isLoading || !data) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Loading promotion rules &amp; insights…
        </CardContent>
      </Card>
    );
  }

  const cfg = data.storeConfig;

  return (
    <div className="space-y-4" data-testid="promotions-panel">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Promotional Revenue</p>
            <p className="text-xl font-bold font-mono mt-1">
              {formatInr(data.analytics.totalPromoRevenuePaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total Customer Savings</p>
            <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
              {formatInr(data.analytics.totalCustomerSavingsPaise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Near-Expiry Units Sold</p>
            <p className="text-xl font-bold font-mono mt-1">{data.analytics.nearExpiryUnitsSold}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Slow-Moving Units Sold</p>
            <p className="text-xl font-bold font-mono mt-1">{data.analytics.slowMovingUnitsSold}</p>
          </CardContent>
        </Card>
      </div>

      {/* Store Rules Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-amber-600" />
              Near-Expiry Clearance Rules
            </CardTitle>
            <Button
              size="sm"
              variant={cfg.nearExpiryOffersEnabled ? 'default' : 'outline'}
              onClick={() =>
                updateRulesMutation.mutate({
                  nearExpiryOffersEnabled: !cfg.nearExpiryOffersEnabled,
                })
              }
            >
              {cfg.nearExpiryOffersEnabled ? 'Enabled' : 'Disabled'}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-muted-foreground">Window (days)</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={1}
                  max={90}
                  defaultValue={cfg.nearExpiryWindowDays}
                  onChange={(e) => setNearWindow(e.target.value)}
                />
              </div>
              <div>
                <label className="text-muted-foreground">Min Cart (₹)</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={0}
                  defaultValue={Math.round(cfg.nearExpiryMinCartPaise / 100)}
                  onChange={(e) => setNearMinRupees(e.target.value)}
                />
              </div>
              <div>
                <label className="text-muted-foreground">Default Discount (%)</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={1}
                  max={90}
                  defaultValue={cfg.nearExpiryDefaultDiscountPct}
                  onChange={(e) => setNearPct(e.target.value)}
                />
              </div>
            </div>
            <Button
              size="sm"
              disabled={updateRulesMutation.isPending}
              onClick={() =>
                updateRulesMutation.mutate({
                  nearExpiryWindowDays: Number(nearWindow || cfg.nearExpiryWindowDays),
                  nearExpiryMinCartPaise:
                    Math.round(Number(nearMinRupees || cfg.nearExpiryMinCartPaise / 100) * 100),
                  nearExpiryDefaultDiscountPct: Number(
                    nearPct || cfg.nearExpiryDefaultDiscountPct,
                  ),
                })
              }
            >
              Save Near-Expiry Rules
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Tag className="h-4 w-4 text-primary" />
              Slow-Moving Discount Rules
            </CardTitle>
            <Button
              size="sm"
              variant={cfg.slowMovingOffersEnabled ? 'default' : 'outline'}
              onClick={() =>
                updateRulesMutation.mutate({
                  slowMovingOffersEnabled: !cfg.slowMovingOffersEnabled,
                })
              }
            >
              {cfg.slowMovingOffersEnabled ? 'Enabled' : 'Disabled'}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="text-muted-foreground">Period (days)</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={1}
                  defaultValue={cfg.slowMovingWindowDays}
                  onChange={(e) => setSlowWindow(e.target.value)}
                />
              </div>
              <div>
                <label className="text-muted-foreground">Max Sold</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={0}
                  defaultValue={cfg.slowMovingMaxUnitsSold}
                  onChange={(e) => setSlowMaxSold(e.target.value)}
                />
              </div>
              <div>
                <label className="text-muted-foreground">Min Stock</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={1}
                  defaultValue={cfg.slowMovingMinStock}
                  onChange={(e) => setSlowMinStock(e.target.value)}
                />
              </div>
              <div>
                <label className="text-muted-foreground">Discount (%)</label>
                <Input
                  className="mt-1 h-8 text-xs"
                  type="number"
                  min={1}
                  max={90}
                  defaultValue={cfg.slowMovingDefaultDiscountPct}
                  onChange={(e) => setSlowPct(e.target.value)}
                />
              </div>
            </div>
            <Button
              size="sm"
              disabled={updateRulesMutation.isPending}
              onClick={() =>
                updateRulesMutation.mutate({
                  slowMovingWindowDays: Number(slowWindow || cfg.slowMovingWindowDays),
                  slowMovingMaxUnitsSold: Number(slowMaxSold || cfg.slowMovingMaxUnitsSold),
                  slowMovingMinStock: Number(slowMinStock || cfg.slowMovingMinStock),
                  slowMovingDefaultDiscountPct: Number(
                    slowPct || cfg.slowMovingDefaultDiscountPct,
                  ),
                })
              }
            >
              Save Slow-Moving Rules
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Create Campaign / Manual Override */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-primary" />
            Create Promotional Offer / Manual Override
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <Input
              placeholder="Offer name (e.g. Biscuit Clearance)"
              value={campName}
              onChange={(e) => setCampName(e.target.value)}
              className="sm:col-span-2 h-8 text-xs"
            />
            <select
              className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
              value={campType}
              onChange={(e) => setCampType(e.target.value as 'near_expiry' | 'slow_moving')}
            >
              <option value="slow_moving">Slow Moving</option>
              <option value="near_expiry">Near Expiry</option>
            </select>
            <select
              className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
              value={campProductId}
              onChange={(e) => setCampProductId(e.target.value)}
            >
              <option value="">All qualifying products</option>
              {products.map((p) => (
                <option key={p.productId} value={p.productId}>
                  {p.name} ({formatInr(p.pricePaise)})
                </option>
              ))}
            </select>
            <select
              className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
              value={campDiscountType}
              onChange={(e) =>
                setCampDiscountType(e.target.value as 'percentage' | 'fixed_price')
              }
            >
              <option value="percentage">% Discount</option>
              <option value="fixed_price">Fixed Price (₹)</option>
            </select>
            <div className="flex gap-1.5">
              <Input
                type="number"
                min={1}
                placeholder={campDiscountType === 'percentage' ? '%' : '₹'}
                value={campDiscountVal}
                onChange={(e) => setCampDiscountVal(e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                type="number"
                min={0}
                placeholder="Min ₹"
                value={campMinRupees}
                onChange={(e) => setCampMinRupees(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>
          <Button
            size="sm"
            disabled={createCampaignMutation.isPending}
            onClick={() => createCampaignMutation.mutate()}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Offer Campaign
          </Button>

          {data.campaigns.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t">
              {data.campaigns.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant={c.isActive ? 'success' : 'secondary'}>
                      {c.isActive ? 'Active' : 'Paused'}
                    </Badge>
                    <span className="font-medium truncate">{c.name}</span>
                    <span className="text-muted-foreground">
                      ({c.promotionType === 'near_expiry' ? 'Near Expiry' : 'Slow Moving'}) •{' '}
                      {c.discountType === 'percentage'
                        ? `${c.discountValue}% off`
                        : `Offer ${formatInr(c.discountValue)}`}
                      {c.minCartSubtotalPaise > 0
                        ? ` • Min cart ${formatInr(c.minCartSubtotalPaise)}`
                        : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2"
                      onClick={() =>
                        toggleCampaignMutation.mutate({ id: c.id, isActive: !c.isActive })
                      }
                    >
                      {c.isActive ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-destructive"
                      onClick={() => deleteCampaignMutation.mutate(c.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
