import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Package, Plus, Search, SlidersHorizontal, History, Image as ImageIcon, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { formatInr, formatUnitLabel, PRODUCT_UNITS, type ProductUnit } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { ProductImage } from '@/components/products/ProductImage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface InventoryItem {
  productId: string;
  sku: string;
  name: string;
  brand: string | null;
  categoryId: string;
  categoryName: string;
  unit: ProductUnit;
  packSize: string | null;
  pricePaise: number;
  gstRateBps: number;
  imageUrl?: string | null;
  imageUrls?: string[] | null;
  imageSource?: string | null;
  quantityOnHand: number;
  reorderLevel: number;
  supplierId?: string | null;
  supplierName?: string | null;
  supplierPhone?: string | null;
}

const addProductFormSchema = z.object({
  categoryId: z.string().uuid('Select a category'),
  sku: z.string().min(2),
  name: z.string().min(2),
  brand: z.string().optional(),
  unit: z.enum(PRODUCT_UNITS),
  packSize: z.string().optional(),
  priceRupees: z.coerce.number().min(0),
  gstRatePercent: z.coerce.number().min(0).max(28).default(0),
  initialStock: z.coerce.number().int().min(0).default(10),
  reorderLevel: z.coerce.number().int().min(0).default(5),
});

type AddProductFormValues = z.infer<typeof addProductFormSchema>;

export function InventoryPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('5');
  const [adjustReason, setAdjustReason] = useState('Manual restock');
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [supplierItem, setSupplierItem] = useState<InventoryItem | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');

  const { data: catData } = useQuery({
    queryKey: queryKeys.inventoryCategories,
    queryFn: () =>
      apiFetch<{ categories: Array<{ id: string; name: string }> }>('/inventory/categories'),
  });

  const { data: suppliersData } = useQuery({
    queryKey: ['suppliers', 'all'],
    queryFn: () =>
      apiFetch<{
        suppliers: Array<{ id: string; name: string; phone: string; contactName: string }>;
      }>('/suppliers'),
  });

  const assignSupplierMutation = useMutation({
    mutationFn: ({ productId, supplierId }: { productId: string; supplierId: string }) =>
      apiFetch<{
        assignment: { productName: string; supplierName: string };
      }>(`/inventory/products/${productId}/supplier`, {
        method: 'PUT',
        body: JSON.stringify({ supplierId }),
      }),
    onSuccess: (res) => {
      toast.success(`Assigned ${res.assignment.supplierName} to ${res.assignment.productName}`);
      setSupplierItem(null);
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Supplier assignment failed'),
  });

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.inventory({ query: search, categoryId, lowStockOnly }),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set('query', search);
      if (categoryId) qs.set('categoryId', categoryId);
      if (lowStockOnly) qs.set('lowStockOnly', 'true');
      return apiFetch<{
        items: InventoryItem[];
        summary: {
          totalSkus: number;
          totalUnits: number;
          lowStockCount: number;
          outOfStockCount: number;
          totalValuationPaise: number;
        };
      }>(`/inventory?${qs.toString()}`);
    },
  });

  const { data: movementsData } = useQuery({
    queryKey: queryKeys.inventoryMovements(historyItem?.productId ?? ''),
    queryFn: () =>
      apiFetch<{
        movements: Array<{
          id: string;
          deltaQuantity: number;
          balanceAfter: number;
          reason: string;
          createdAt: string;
        }>;
        substitutes: Array<{
          productId: string;
          name: string;
          pricePaise: number;
          quantityOnHand: number;
        }>;
      }>(`/inventory/${historyItem?.productId}/movements`),
    enabled: Boolean(historyItem),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddProductFormValues>({
    resolver: zodResolver(addProductFormSchema),
    defaultValues: { unit: 'packet', gstRatePercent: 0, initialStock: 10, reorderLevel: 5 },
  });

  const createMutation = useMutation({
    mutationFn: (vals: AddProductFormValues) =>
      apiFetch('/inventory/products', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: vals.categoryId,
          sku: vals.sku,
          name: vals.name,
          brand: vals.brand,
          unit: vals.unit,
          packSize: vals.packSize,
          pricePaise: Math.round(vals.priceRupees * 100),
          gstRateBps: Math.round(vals.gstRatePercent * 100),
          initialStock: vals.initialStock,
          reorderLevel: vals.reorderLevel,
        }),
      }),
    onSuccess: () => {
      toast.success('Product added to inventory');
      setAddOpen(false);
      reset();
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to create product'),
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/inventory/${adjustItem!.productId}/adjust`, {
        method: 'POST',
        body: JSON.stringify({
          deltaQuantity: Number(adjustDelta),
          reason: adjustReason,
        }),
      }),
    onSuccess: () => {
      toast.success('Stock updated');
      setAdjustItem(null);
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Adjustment failed'),
  });

  const enrichImagesMutation = useMutation({
    mutationFn: () => apiFetch<{ updatedCount: number }>('/inventory/enrich-images', { method: 'POST' }),
    onSuccess: (res) => {
      toast.success(`Resolved ${res.updatedCount} product image(s) from Open Food Facts`);
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Image lookup failed'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Package className="h-5 w-5 text-primary" />
            Inventory
          </h1>
          <p className="text-sm text-muted-foreground">
            {data?.summary
              ? `${data.summary.totalSkus} SKUs • ${data.summary.totalUnits} units • Valuation ${formatInr(data.summary.totalValuationPaise)}`
              : 'Manage products, Hindi/Hinglish aliases, and stock levels'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => enrichImagesMutation.mutate()}
            disabled={enrichImagesMutation.isPending}
          >
            <ImageIcon className="h-4 w-4" />
            {enrichImagesMutation.isPending ? 'Fetching…' : 'Fetch Images'}
          </Button>
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Product
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by English name, Hinglish alias (e.g. doodh, maggie), or SKU…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="h-10 rounded-lg border border-input bg-card px-3 text-sm"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">All Categories</option>
          {catData?.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Button
          variant={lowStockOnly ? 'default' : 'outline'}
          onClick={() => setLowStockOnly((v) => !v)}
        >
          Low Stock Only
        </Button>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                    Loading inventory…
                  </TableCell>
                </TableRow>
              ) : !data?.items.length ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                    No matching products found.
                  </TableCell>
                </TableRow>
              ) : (
                data.items.map((item) => (
                  <TableRow key={item.productId}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <ProductImage
                          src={item.imageUrl}
                          fallbackUrls={item.imageUrls}
                          alt={item.name}
                          size="sm"
                        />
                        <div>
                          <div className="font-medium">
                            {item.name}{' '}
                            {item.packSize && (
                              <span className="text-xs text-muted-foreground">
                                ({item.packSize})
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-mono text-muted-foreground">{item.sku}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.categoryName}
                    </TableCell>
                    <TableCell className="text-xs">
                      {item.supplierName ? (
                        <div>
                          <p className="font-medium">{item.supplierName}</p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {item.supplierPhone}
                          </p>
                        </div>
                      ) : (
                        <Badge variant="destructive" className="text-[10px]">
                          Unassigned
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">
                      {formatInr(item.pricePaise)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">
                      {item.quantityOnHand} {formatUnitLabel(item.unit, item.quantityOnHand)}
                    </TableCell>
                    <TableCell>
                      {item.quantityOnHand === 0 ? (
                        <Badge variant="destructive">Out of Stock</Badge>
                      ) : item.quantityOnHand <= item.reorderLevel ? (
                        <Badge variant="warning">Low Stock</Badge>
                      ) : (
                        <Badge variant="success">In Stock</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSupplierItem(item);
                          setSelectedSupplierId(
                            item.supplierId ?? suppliersData?.suppliers[0]?.id ?? '',
                          );
                        }}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        Supplier
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAdjustItem(item);
                          setAdjustDelta('5');
                          setAdjustReason('Manual stock adjustment');
                        }}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Adjust
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setHistoryItem(item)}>
                        <History className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Add Product Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Product</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={handleSubmit((v) => createMutation.mutate(v))}
            className="space-y-3 pt-2"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium">Category</label>
                <select
                  className="mt-1 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                  {...register('categoryId')}
                >
                  <option value="">Select…</option>
                  {catData?.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {errors.categoryId && (
                  <p className="text-xs text-destructive">{errors.categoryId.message}</p>
                )}
              </div>
              <div>
                <label className="text-xs font-medium">SKU</label>
                <Input className="mt-1" placeholder="DM-NEW-001" {...register('sku')} />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium">Product Name</label>
              <Input className="mt-1" placeholder="Amul Gold Milk" {...register('name')} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium">Unit</label>
                <select
                  className="mt-1 h-10 w-full rounded-lg border border-input bg-card px-2 text-sm"
                  {...register('unit')}
                >
                  {PRODUCT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium">Price (₹)</label>
                <Input className="mt-1" type="number" step="0.01" {...register('priceRupees')} />
              </div>
              <div>
                <label className="text-xs font-medium">Initial Stock</label>
                <Input className="mt-1" type="number" {...register('initialStock')} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                Save Product
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Adjust Stock Dialog */}
      <Dialog open={Boolean(adjustItem)} onOpenChange={() => setAdjustItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Stock — {adjustItem?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <p className="text-xs text-muted-foreground">
              Current stock: <strong>{adjustItem?.quantityOnHand}</strong>
            </p>
            <div>
              <label className="text-xs font-medium">Delta Quantity (use negative to deduct)</label>
              <Input
                className="mt-1"
                type="number"
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(e.target.value)}
              />
            </div>
            <div>
              <label className="text-xs font-medium">Reason (required for audit log)</label>
              <Input
                className="mt-1"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setAdjustItem(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => adjustMutation.mutate()}
                disabled={adjustMutation.isPending || !adjustReason.trim()}
              >
                Apply Adjustment
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Movements & Substitutes Dialog */}
      <Dialog open={Boolean(historyItem)} onOpenChange={() => setHistoryItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{historyItem?.name} — Ledger &amp; Substitutes</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-2 max-h-96 overflow-y-auto text-xs">
            <div>
              <p className="font-semibold mb-1.5">Configured &amp; Category Substitutes</p>
              {movementsData?.substitutes.length ? (
                <div className="space-y-1">
                  {movementsData.substitutes.map((s) => (
                    <div
                      key={s.productId}
                      className="flex justify-between rounded border px-2.5 py-1.5"
                    >
                      <span>{s.name}</span>
                      <span className="font-mono">
                        {formatInr(s.pricePaise)} ({s.quantityOnHand} in stock)
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground">No substitutes found.</p>
              )}
            </div>

            <div>
              <p className="font-semibold mb-1.5">Recent Stock Movements</p>
              <div className="space-y-1">
                {movementsData?.movements.map((m) => (
                  <div key={m.id} className="flex justify-between rounded border px-2.5 py-1.5">
                    <span>
                      {m.reason} ({m.deltaQuantity > 0 ? `+${m.deltaQuantity}` : m.deltaQuantity})
                    </span>
                    <span className="font-mono">Bal: {m.balanceAfter}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign / Change Supplier Dialog */}
      <Dialog open={Boolean(supplierItem)} onOpenChange={() => setSupplierItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign Supplier — {supplierItem?.name}</DialogTitle>
          </DialogHeader>
          {supplierItem && (
            <div className="space-y-4 pt-2 text-sm">
              <div className="rounded-lg border bg-secondary/20 p-3 text-xs space-y-1">
                <p>
                  Current Supplier:{' '}
                  <strong>{supplierItem.supplierName ?? 'None assigned'}</strong>
                </p>
                {supplierItem.supplierPhone && (
                  <p className="text-muted-foreground font-mono">
                    Contact: {supplierItem.supplierPhone}
                  </p>
                )}
              </div>
              <div>
                <label className="text-xs font-medium">Primary / Preferred Supplier</label>
                <select
                  value={selectedSupplierId}
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                >
                  <option value="">Select supplier…</option>
                  {(suppliersData?.suppliers ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.contactName} • {s.phone})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setSupplierItem(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={!selectedSupplierId || assignSupplierMutation.isPending}
                  onClick={() =>
                    assignSupplierMutation.mutate({
                      productId: supplierItem.productId,
                      supplierId: selectedSupplierId,
                    })
                  }
                >
                  {assignSupplierMutation.isPending ? 'Saving…' : 'Save Supplier Assignment'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
