import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { formatInr } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function AnalyticsPage() {
  const { data } = useQuery({
    queryKey: ['dashboard-insights', false],
    queryFn: () =>
      apiFetch<{
        analytics: {
          sales: { dailyPaise: number; weeklyPaise: number; monthlyPaise: number };
          orderVolume: { totalOrders: number; confirmedOrders: number; draftOrders: number };
          customerRetention: { totalCustomers: number; repeatCustomers: number };
          bestSelling: Array<{ productId: string; productName: string; unitsSold: number; revenuePaise: number }>;
          slowMoving: Array<{ productId: string; productName: string; stockQty: number; soldUnits: number }>;
          categorySales: Array<{ categoryName: string; revenueRupees: number; unitsSold: number }>;
        };
      }>('/dashboard/insights'),
  });

  const a = data?.analytics;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-primary" />
          Business Analytics
        </h1>
        <p className="text-sm text-muted-foreground">
          Deterministic PostgreSQL aggregations across sales, categories, and inventory velocity.
        </p>
      </div>

      {a && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5">
                <p className="text-xs uppercase text-muted-foreground font-medium">Daily Sales</p>
                <p className="mt-2 text-2xl font-bold tabular-nums">{formatInr(a.sales.dailyPaise)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs uppercase text-muted-foreground font-medium">Weekly Sales</p>
                <p className="mt-2 text-2xl font-bold tabular-nums">{formatInr(a.sales.weeklyPaise)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs uppercase text-muted-foreground font-medium">Monthly Sales</p>
                <p className="mt-2 text-2xl font-bold tabular-nums">{formatInr(a.sales.monthlyPaise)}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs uppercase text-muted-foreground font-medium">Repeat Buyers</p>
                <p className="mt-2 text-2xl font-bold tabular-nums">
                  {a.customerRetention.repeatCustomers} / {a.customerRetention.totalCustomers}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle>Category-Wise Revenue (₹)</CardTitle>
                <CardDescription>Confirmed sales grouped by product category</CardDescription>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={a.categorySales}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="categoryName" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: number) => [`₹${v.toFixed(2)}`, 'Revenue']} />
                    <Bar dataKey="revenueRupees" fill="#059669" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle>Slow-Moving Inventory</CardTitle>
                <CardDescription>High stock with lowest recent unit movement</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {a.slowMoving.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between text-xs border-b last:border-0 pb-2"
                  >
                    <span className="font-medium truncate pr-2">{item.productName}</span>
                    <span className="font-mono text-muted-foreground shrink-0">
                      {item.stockQty} in stock • {item.soldUnits} sold
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
