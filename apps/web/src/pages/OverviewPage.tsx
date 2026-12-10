import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IndianRupee,
  ShoppingBag,
  TrendingUp,
  Package,
  AlertTriangle,
  Clock,
  Truck,
  Activity,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Sparkles, Bot, Play, Eye, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  LiveReorderDemoModal,
  type ReplayPoData,
} from '@/components/suppliers/LiveReorderDemoModal';
import { SOCKET_EVENTS, type AiCommunicationMessage } from '@dukaanmitra/shared';
import { getSocket } from '@/lib/socket';
import { formatInr, formatUnitLabel, type ProductUnit } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

interface DashboardResponse {
  store: { name: string; address: string | null; mithuMode: string };
  kpis: {
    todaySalesPaise: number;
    todayOrdersCount: number;
    avgOrderValuePaise: number;
    totalProducts: number;
    lowStockCount: number;
    pendingOrdersCount: number;
  };
  revenueTrend: Array<{
    date: string;
    label: string;
    revenueRupees: number;
    ordersCount: number;
  }>;
  topSellingProducts: Array<{
    productId: string;
    productName: string;
    unitsSold: number;
    revenuePaise: number;
  }>;
  lowStockItems: Array<{
    productId: string;
    name: string;
    unit: ProductUnit;
    quantityOnHand: number;
    reorderLevel: number;
  }>;
  supplierAlerts: Array<{
    supplierName: string;
    productName: string;
    quantityOnHand: number;
    suggestedOrderQty: number;
    unit: ProductUnit;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    actorType: string;
    entityType: string;
    createdAt: string;
  }>;
}

interface ReorderNotificationItem {
  purchaseOrderId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  productId: string | null;
  productName: string;
  unit: string;
  currentStock: number | null;
  reorderThreshold: number;
  requestedQuantity: number;
  approvedQuantity: number | null;
  unfulfilledQuantity: number | null;
  status: string;
  workflowStatus: string;
  approvalStatus: string | null;
  approvalReason: string | null;
  aiCommunicationJson: AiCommunicationMessage[] | null;
  createdAt: string;
}

export function OverviewPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [explainWithAi, setExplainWithAi] = useState(false);
  const [liveDemoOpen, setLiveDemoOpen] = useState(false);
  const [selectedNotificationPo, setSelectedNotificationPo] = useState<ReplayPoData | null>(null);

  // Navigate Store Dashboard to /reorder-activity automatically when a new automatic reorder is triggered
  useEffect(() => {
    const socket = getSocket();
    const onReorderCreated = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
      void queryClient.invalidateQueries({ queryKey: ['reorder-notifications'] });
      navigate('/reorder-activity');
    };
    socket.on(SOCKET_EVENTS.REORDER_CREATED, onReorderCreated);
    return () => {
      socket.off(SOCKET_EVENTS.REORDER_CREATED, onReorderCreated);
    };
  }, [navigate, queryClient]);

  const { data: notificationsData } = useQuery({
    queryKey: ['reorder-notifications'],
    queryFn: () =>
      apiFetch<{ notifications: ReorderNotificationItem[] }>('/suppliers/reorder-notifications'),
  });

  const dismissNotificationMutation = useMutation({
    mutationFn: (purchaseOrderId: string) =>
      apiFetch(`/suppliers/purchase-orders/${purchaseOrderId}/dismiss-notification`, {
        method: 'POST',
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reorder-notifications'] });
    },
  });

  const { data, isLoading, isError } = useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: () => apiFetch<DashboardResponse>('/dashboard'),
  });

  const { data: insightsData } = useQuery({
    queryKey: ['dashboard-insights', explainWithAi],
    queryFn: () =>
      apiFetch<{
        insights: Array<{ id: string; category: string; title: string; summary: string }>;
        geminiNarrative: string | null;
        analytics: {
          sales: { dailyPaise: number; weeklyPaise: number; monthlyPaise: number };
          categorySales: Array<{ categoryName: string; revenueRupees: number; unitsSold: number }>;
          slowMoving: Array<{ productId: string; productName: string; stockQty: number; soldUnits: number }>;
        };
      }>(`/dashboard/insights${explainWithAi ? '?explain=true' : ''}`),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Unable to load dashboard metrics. Please check API and PostgreSQL connectivity.
        </CardContent>
      </Card>
    );
  }

  const kpis = [
    {
      label: "Today's Sales",
      value: formatInr(data.kpis.todaySalesPaise),
      icon: IndianRupee,
      tone: 'text-success',
    },
    {
      label: "Today's Orders",
      value: data.kpis.todayOrdersCount,
      icon: ShoppingBag,
      tone: 'text-primary',
    },
    {
      label: 'Avg Order Value',
      value: formatInr(data.kpis.avgOrderValuePaise),
      icon: TrendingUp,
      tone: 'text-primary',
    },
    {
      label: 'Total Products',
      value: data.kpis.totalProducts,
      icon: Package,
      tone: 'text-foreground',
    },
    {
      label: 'Low-Stock Alerts',
      value: data.kpis.lowStockCount,
      icon: AlertTriangle,
      tone: 'text-destructive',
    },
    {
      label: 'Pending Drafts',
      value: data.kpis.pendingOrdersCount,
      icon: Clock,
      tone: 'text-amber-600',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{data.store.name}</h1>
          <p className="text-sm text-muted-foreground">
            {data.store.address ?? 'Live Kirana Store Command Center'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setLiveDemoOpen(true)} className="gap-1.5">
            <Play className="h-3.5 w-3.5" />
            GO – Watch Live Reorder
          </Button>
          <Badge variant="default" className="w-fit capitalize">
            Mithu: {data.store.mithuMode}
          </Badge>
        </div>
      </div>

      {/* Persistent Automatic Reorder Notifications */}
      {(notificationsData?.notifications?.length ?? 0) > 0 && (
        <div className="space-y-3" data-testid="reorder-notifications-section">
          {notificationsData!.notifications.map((notif) => {
            const isAwaitingDemo = notif.workflowStatus === 'AWAITING_DEMO_START';
            const isEvaluating =
              notif.workflowStatus === 'IN_PROGRESS' ||
              notif.workflowStatus === 'SUPPLIER_EVALUATING';
            const statusText = isAwaitingDemo
              ? 'AWAITING LIVE DEMONSTRATION'
              : isEvaluating
                ? 'AI Supplier negotiation in progress'
                : notif.approvalStatus === 'PARTIALLY_APPROVED'
                  ? `Partially Approved (${notif.approvedQuantity ?? 0}/${notif.requestedQuantity})`
                  : notif.approvalStatus === 'APPROVED'
                    ? `Approved (${notif.approvedQuantity ?? notif.requestedQuantity}/${notif.requestedQuantity})`
                    : notif.approvalStatus === 'REJECTED'
                      ? 'Supplier Rejected'
                      : notif.status.replace(/_/g, ' ');
            return (
              <Card
                key={notif.purchaseOrderId}
                data-testid={`reorder-notification-${notif.purchaseOrderId}`}
                className="border-amber-300/80 bg-amber-50/50 shadow-xs"
              >
                <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span className="text-sm font-bold">Automatic Reorder Triggered</span>
                      <Badge
                        variant={
                          isEvaluating
                            ? 'default'
                            : notif.approvalStatus === 'REJECTED'
                              ? 'destructive'
                              : notif.approvalStatus === 'PARTIALLY_APPROVED'
                                ? 'warning'
                                : 'success'
                        }
                        className="text-[11px]"
                      >
                        {statusText}
                      </Badge>
                    </div>
                    <p className="text-xs font-medium text-foreground">
                      {notif.productName} is running low.
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {notif.currentStock !== null && (
                        <span>
                          Current stock: <strong>{notif.currentStock}</strong> {notif.unit}
                        </span>
                      )}
                      <span>
                        Reorder threshold: <strong>{notif.reorderThreshold}</strong> {notif.unit}
                      </span>
                      <span>
                        Requested: <strong>{notif.requestedQuantity}</strong> {notif.unit}
                      </span>
                      <span>
                        Supplier: <strong>{notif.supplierName}</strong>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="default"
                      onClick={() => {
                        setSelectedNotificationPo({
                          id: notif.purchaseOrderId,
                          poNumber: notif.poNumber,
                          supplierName: notif.supplierName,
                          productName: notif.productName,
                          requestedQuantity: notif.requestedQuantity,
                          approvedQuantity: notif.approvedQuantity,
                          rejectedQuantity: notif.unfulfilledQuantity,
                          status: notif.status,
                          approvalStatus: notif.approvalStatus,
                          approvalReason: notif.approvalReason,
                          workflowStatus: notif.workflowStatus,
                          aiCommunicationJson: notif.aiCommunicationJson,
                        });
                        setLiveDemoOpen(true);
                      }}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      See Live
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={dismissNotificationMutation.isPending}
                      onClick={() => dismissNotificationMutation.mutate(notif.purchaseOrderId)}
                    >
                      <X className="h-3.5 w-3.5" />
                      Dismiss
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* AI-to-AI Supplier Communication Spotlight */}
      <Card className="border-primary/25 bg-primary/5">
        <CardContent className="py-3.5 px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">AI-to-AI Supplier Communication</p>
              <p className="text-xs text-muted-foreground">
                When stock drops below 10, the AI Store Agent autonomously sends a Purchase Order to
                the AI Supplier Agent for live approval &amp; receipt.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="default"
            onClick={() => {
              setSelectedNotificationPo(null);
              setLiveDemoOpen(true);
            }}
            className="shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            GO – Watch Live Reorder
          </Button>
        </CardContent>
      </Card>

      <LiveReorderDemoModal
        open={liveDemoOpen}
        onOpenChange={(open) => {
          setLiveDemoOpen(open);
          if (!open) setSelectedNotificationPo(null);
        }}
        targetPo={selectedNotificationPo}
        onWorkflowFinished={() => {
          void queryClient.invalidateQueries({ queryKey: ['reorder-notifications'] });
          void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
        }}
      />

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label}>
              <CardContent className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    {kpi.label}
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums">{kpi.value}</p>
                </div>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary">
                  <Icon className={`h-5 w-5 ${kpi.tone}`} />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Revenue Chart + Top Selling */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>7-Day Revenue Trend</CardTitle>
            <CardDescription>Confirmed daily bill totals in ₹ (INR)</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenueTrend}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#d97706" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#d97706" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5dfd5" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: number) => [`₹${value.toFixed(2)}`, 'Revenue']}
                />
                <Area
                  type="monotone"
                  dataKey="revenueRupees"
                  stroke="#d97706"
                  strokeWidth={2}
                  fill="url(#revGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Top Selling Products</CardTitle>
            <CardDescription>Ranked by confirmed bill revenue</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.topSellingProducts.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                No completed bills yet. Place an order via Mithu to see top sellers.
              </p>
            ) : (
              data.topSellingProducts.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between text-sm border-b last:border-0 pb-2"
                >
                  <div className="min-w-0 pr-2">
                    <p className="font-medium truncate">{item.productName}</p>
                    <p className="text-xs text-muted-foreground">{item.unitsSold} sold</p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatInr(item.revenuePaise)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Smart Owner Insights + Category Sales */}
      {insightsData && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Smart Owner Insights
                </CardTitle>
                <CardDescription>
                  Data-backed observations from PostgreSQL ({formatInr(insightsData.analytics.sales.weeklyPaise)} weekly • {formatInr(insightsData.analytics.sales.monthlyPaise)} monthly)
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setExplainWithAi(true)}
                disabled={explainWithAi}
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                {explainWithAi ? 'Narrated' : 'Explain with Mithu'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {insightsData.geminiNarrative && (
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-foreground">
                  <span className="font-semibold text-primary">Mithu Summary: </span>
                  {insightsData.geminiNarrative}
                </div>
              )}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {insightsData.insights.map((ins) => (
                  <div key={ins.id} className="rounded-lg border bg-secondary/25 p-3 space-y-1">
                    <p className="text-xs font-semibold">{ins.title}</p>
                    <p className="text-[11px] text-muted-foreground">{ins.summary}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="text-base">Category-Wise Sales</CardTitle>
              <CardDescription>Confirmed revenue by store category (₹)</CardDescription>
            </CardHeader>
            <CardContent className="h-56">
              {insightsData.analytics.categorySales.length === 0 ? (
                <p className="text-xs text-muted-foreground py-12 text-center">
                  No category sales recorded yet.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={insightsData.analytics.categorySales}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5dfd5" />
                    <XAxis dataKey="categoryName" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: number) => [`₹${v.toFixed(2)}`, 'Revenue']} />
                    <Bar dataKey="revenueRupees" fill="#d97706" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Supplier Reorder Alerts + Recent Activity */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-primary" />
              Supplier Reorder Alerts
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.supplierAlerts.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No supplier reorders needed right now.
              </p>
            ) : (
              data.supplierAlerts.map((alert, i) => (
                <div
                  key={`${alert.productName}-${i}`}
                  className="flex items-center justify-between rounded-lg border bg-secondary/25 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold">{alert.productName}</p>
                    <p className="text-muted-foreground">Supplier: {alert.supplierName}</p>
                  </div>
                  <Badge variant="warning">
                    {alert.quantityOnHand} left • Order {alert.suggestedOrderQty}{' '}
                    {formatUnitLabel(alert.unit, alert.suggestedOrderQty)}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-primary" />
              Recent Store Activity
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.recentActivity.map((act) => (
              <div
                key={act.id}
                className="flex items-center justify-between text-xs border-b last:border-0 pb-2"
              >
                <div>
                  <p className="font-mono font-semibold">{act.action}</p>
                  <p className="text-muted-foreground capitalize">
                    {act.actorType} • {act.entityType}
                  </p>
                </div>
                <span className="text-muted-foreground">
                  {new Date(act.createdAt).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
