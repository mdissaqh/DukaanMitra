import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Send,
  Sparkles,
  User,
  RotateCcw,
  CheckCheck,
  History,
  Heart,
  Loader2,
  Truck,
  Globe,
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  UserX,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatInr } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { useChatStore } from '@/stores/chatStore';
import { useAppStore } from '@/stores/appStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  McpInspectorPanel,
  type HistoricalMcpActivityItem,
} from '@/components/assistant/McpInspectorPanel';
import { MithuPromoPopup } from '@/components/assistant/MithuPromoPopup';
import {
  CartOffersSection,
  type CartPromotionsSummary,
} from '@/components/assistant/CartOffersSection';
import {
  selectMithuPromoProduct,
  type MithuPromoRecommendation,
} from '@/components/assistant/mithuPromoEngine';
import { ProductImage } from '@/components/products/ProductImage';
import { InvoiceCard, type InvoiceCardData } from '@/components/billing/InvoiceCard';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MarkdownMessage } from '@/components/chat/MarkdownMessage';

interface CustomerItem {
  id: string;
  name: string;
  phone: string;
  nickname: string | null;
  preferredLanguage: string;
  totalOrders: number;
  totalSpentPaise: number;
}

interface CustomerDetailResponse {
  customer: CustomerItem;
  history: Array<{
    historyId: string;
    productName: string;
    packSize: string | null;
    purchaseCount: number;
    lastQuantity: number;
  }>;
  preferences: Array<{
    id: string;
    key: string;
    value: string;
  }>;
  memorySummary?: {
    lastPurchasedProduct: {
      productId: string;
      productName: string;
      packSize: string | null;
      lastQuantity: number;
      quantityOnHand: number;
    } | null;
    lastPurchasedBiscuit: {
      productId: string;
      productName: string;
      packSize: string | null;
      lastQuantity: number;
      quantityOnHand: number;
    } | null;
    frequentProducts: Array<{
      productId: string;
      productName: string;
      packSize: string | null;
      purchaseCount: number;
    }>;
    favouriteBrands: Array<{ brand: string; purchaseCount: number }>;
    favouriteCategories: Array<{ categoryName: string; purchaseCount: number }>;
  };
}

interface AssistantRichMetadata {
  detectedLanguage?: string;
  productCards?: Array<{
    productId: string;
    name: string;
    brand?: string | null;
    categoryName?: string | null;
    sku?: string | null;
    packSize?: string | null;
    unit: string;
    pricePaise: number;
    quantityOnHand: number;
    availabilityStatus?: 'in_stock' | 'low_stock' | 'out_of_stock';
    imageUrl?: string | null;
    imageUrls?: string[] | null;
  }>;
  substituteCards?: Array<{
    productId: string;
    name: string;
    packSize?: string | null;
    pricePaise: number;
    quantityOnHand: number;
    imageUrl?: string | null;
    reason?: string;
  }>;
  billPreview?: {
    subtotalPaise: number;
    taxPaise: number;
    discountPaise: number;
    totalPaise: number;
    items: Array<{
      productId: string;
      productName: string;
      quantity: number;
      unit: string;
      unitPricePaise: number;
      lineTotalPaise: number;
    }>;
  };
  finalizedBillId?: string;
  finalizedBillNumber?: string;
  triggeredReorders?: Array<{
    purchaseOrderId: string;
    poNumber: string;
    productName: string;
    supplierName: string;
    reorderQty: number;
  }>;
}

interface InventoryProductItem {
  id: string;
  productId?: string;
  name: string;
  brand: string | null;
  packSize: string | null;
  unit: string;
  pricePaise: number;
  quantityOnHand: number;
  imageUrl: string | null;
  imageUrls?: string[] | null;
  categoryName: string | null;
}

interface RawInventoryResponse {
  items?: Array<Omit<InventoryProductItem, 'id'> & { id?: string; productId?: string }>;
  products?: Array<Omit<InventoryProductItem, 'id'> & { id?: string; productId?: string }>;
}

function normalizeInventoryProducts(res: RawInventoryResponse | undefined): InventoryProductItem[] {
  const list = res?.items ?? res?.products ?? [];
  return list
    .map((item) => ({
      ...item,
      id: item.id ?? item.productId ?? '',
    }))
    .filter((item) => Boolean(item.id));
}

interface CartStateView {
  orderId: string | null;
  conversationId: string;
  customerId: string | null;
  items: Array<{
    productId: string;
    productName: string;
    brand: string | null;
    packSize: string | null;
    unit: string;
    quantity: number;
    unitPricePaise: number;
    originalUnitPricePaise?: number;
    promoDiscountPerUnitPaise?: number;
    totalPromoDiscountPaise?: number;
    finalUnitPricePaise?: number;
    promotionType?: 'near_expiry' | 'slow_moving' | null;
    lineTotalPaise: number;
    availableQty: number;
    imageUrl: string | null;
    imageUrls?: string[] | null;
  }>;
  subtotalPaise: number;
  taxPaise: number;
  promoSavingsPaise?: number;
  totalPaise: number;
  promotions?: CartPromotionsSummary;
}

interface OptimisticChatMessage {
  clientId: string;
  content: string;
  status: 'sending' | 'failed';
  errorMessage?: string;
  createdAt: string;
}

const ROTATING_AI_STATUSES = [
  'Got it! Let me check that for you…',
  'Looking through the store inventory…',
  'Almost there! Getting everything ready…',
  "Just a moment, I'm on it…",
];

function getContextualLoadingMessage(
  liveTools: Array<{ tool: string; status: string }>,
  rotateIdx: number,
): string {
  const activeTool =
    [...liveTools].reverse().find((t) => t.status === 'running') ?? liveTools[liveTools.length - 1];
  if (activeTool) {
    if (activeTool.tool === 'search_products') return 'Finding the products…';
    if (activeTool.tool === 'check_stock' || activeTool.tool === 'get_inventory_by_product_id') {
      return 'Checking availability…';
    }
    if (activeTool.tool === 'update_cart_item' || activeTool.tool === 'get_cart') {
      return 'Updating your shopping cart…';
    }
    if (activeTool.tool === 'calculate_bill_preview' || activeTool.tool === 'create_draft_order') {
      return 'Calculating your bill…';
    }
    if (activeTool.tool === 'finalize_checkout') return 'Confirming your order…';
  }
  return ROTATING_AI_STATUSES[rotateIdx % ROTATING_AI_STATUSES.length]!;
}

interface MessageItem {
  id: string;
  role: 'customer' | 'assistant' | 'system';
  content: string;
  toolCallsJson?: Array<{
    toolName: string;
    server: string;
    ok: boolean;
    durationMs: number;
    summary: string;
  }>;
  metadataJson?: AssistantRichMetadata | null;
  createdAt: string;
}

const QUICK_PROMPTS = [
  'I need two Maggi packets and one litre of milk.',
  'Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha.',
  'मुझे दो मैगी और एक लीटर दूध चाहिए।',
  'Haan, Bourbon daal do aur UPI se order confirm kar do.',
];

function ChatInvoicePreview({ billId }: { billId: string }) {
  const navigate = useNavigate();
  const { data } = useQuery({
    queryKey: queryKeys.billDetail(billId),
    queryFn: () => apiFetch<InvoiceCardData>(`/bills/${billId}`),
  });
  if (!data) return null;
  return (
    <div className="mt-2">
      <InvoiceCard
        data={data}
        compact
        showPrintActions={false}
        onViewFull={() => navigate('/bills')}
      />
    </div>
  );
}

export function AssistantPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const mithuMode = useAppStore((s) => s.mithuMode);
  const {
    activeConversationId,
    setActiveConversationId,
    agentStatus,
    streamingText,
    liveTools,
    needsConfirmation,
    resetLiveState,
  } = useChatStore();

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    searchParams.get('customerId') ?? '',
  );
  const [draftInput, setDraftInput] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [resetCustomerOpen, setResetCustomerOpen] = useState(false);
  const [cartHighlight, setCartHighlight] = useState(false);
  const [cartEditedAfterPreview, setCartEditedAfterPreview] = useState(false);
  const [cartExpanded, setCartExpanded] = useState(false);
  const [optimisticMessages, setOptimisticMessages] = useState<OptimisticChatMessage[]>([]);
  const [loadingTick, setLoadingTick] = useState(0);
  const [mobileTab, setMobileTab] = useState<'chat' | 'customer' | 'mcp'>('chat');
  const [activePromo, setActivePromo] = useState<MithuPromoRecommendation | null>(null);
  const [promoAdding, setPromoAdding] = useState(false);
  const [promoChanging, setPromoChanging] = useState(false);
  const [promoDismissed, setPromoDismissed] = useState(false);
  const promoChangeReqRef = useRef(0);
  const promoMetaRef = useRef<{
    shownIds: Set<string>;
    lastMessageIndex?: number;
  }>({
    shownIds: new Set(),
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const prevCartSignature = useRef<string>('');

  const { data: customersData } = useQuery({
    queryKey: queryKeys.customers(''),
    queryFn: () => apiFetch<{ customers: CustomerItem[] }>('/customers'),
  });

  useEffect(() => {
    const paramId = searchParams.get('customerId');
    if (paramId && paramId !== selectedCustomerId) {
      setSelectedCustomerId(paramId);
      createConvMutation.mutate(paramId);
      return;
    }
    if (!selectedCustomerId && customersData?.customers.length) {
      const aarav = customersData.customers.find((c) => c.name.includes('Aarav'));
      const rohan = customersData.customers.find((c) => c.name.includes('Rohan'));
      setSelectedCustomerId((aarav ?? rohan ?? customersData.customers[0]!).id);
    }
  }, [customersData, selectedCustomerId, searchParams]);

  const { data: customerDetail } = useQuery({
    queryKey: queryKeys.customerDetail(selectedCustomerId),
    queryFn: () => apiFetch<CustomerDetailResponse>(`/customers/${selectedCustomerId}`),
    enabled: Boolean(selectedCustomerId),
  });

  const { data: conversationData } = useQuery({
    queryKey: queryKeys.conversation(activeConversationId ?? ''),
    queryFn: () =>
      apiFetch<{
        conversation: { id: string; personalityMode: string; detectedLanguage?: string };
        messages: MessageItem[];
      }>(`/chat/conversations/${activeConversationId}`),
    enabled: Boolean(activeConversationId),
  });

  const { data: fullCatalogData } = useQuery({
    queryKey: queryKeys.inventory({}),
    queryFn: async () => ({
      products: normalizeInventoryProducts(await apiFetch<RawInventoryResponse>('/inventory')),
    }),
    staleTime: 30_000,
  });

  const { data: inventoryData } = useQuery({
    queryKey: queryKeys.inventory({ query: productQuery.trim() || undefined }),
    queryFn: async () => ({
      products: normalizeInventoryProducts(
        await apiFetch<RawInventoryResponse>(
          productQuery.trim()
            ? `/inventory?query=${encodeURIComponent(productQuery.trim())}`
            : '/inventory',
        ),
      ),
    }),
  });

  const { data: cartData } = useQuery({
    queryKey: queryKeys.cart(activeConversationId ?? ''),
    queryFn: async () => {
      const res = await apiFetch<{ cart: CartStateView }>(`/cart/${activeConversationId}`);
      return res.cart;
    },
    enabled: Boolean(activeConversationId),
  });

  const { data: emptyCartOffers } = useQuery({
    queryKey: ['promotions', 'offers', 'empty'] as const,
    queryFn: () => apiFetch<CartPromotionsSummary>('/promotions/offers'),
    enabled: !activeConversationId,
    staleTime: 20_000,
  });

  const { data: mcpHistoryData } = useQuery({
    queryKey: queryKeys.activity,
    queryFn: () =>
      apiFetch<{ activities: HistoricalMcpActivityItem[] }>('/activity/mcp'),
    staleTime: 10_000,
  });

  const activeCartPromotions = cartData?.promotions ?? emptyCartOffers ?? null;

  const mutateCartMutation = useMutation({
    mutationFn: async (params: {
      operation: 'INCREMENT_QUANTITY' | 'DECREMENT_QUANTITY' | 'REMOVE_ITEM' | 'SET_QUANTITY';
      productId: string;
      quantity?: number;
    }) => {
      let convId = activeConversationId;
      if (!convId) {
        const created = await apiFetch<{ conversation: { id: string } }>('/chat/conversations', {
          method: 'POST',
          body: JSON.stringify({
            customerId: selectedCustomerId || undefined,
            personalityMode: mithuMode,
            channel: 'whatsapp_sim',
          }),
        });
        convId = created.conversation.id;
        setActiveConversationId(convId);
      }
      const res = await apiFetch<{ cart: CartStateView }>(`/cart/${convId}/mutate`, {
        method: 'POST',
        body: JSON.stringify(params),
      });
      return res.cart;
    },
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(queryKeys.cart(updated.conversationId), updated);
      setCartHighlight(true);
      setCartEditedAfterPreview(true);
      setTimeout(() => setCartHighlight(false), 1600);
      const changedItem = updated.items.find((i) => i.productId === vars.productId);
      if (vars.operation === 'REMOVE_ITEM' || !changedItem) {
        toast.info('Item removed from cart');
      } else {
        toast.success(`${changedItem.productName} quantity updated to ${changedItem.quantity}`);
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update cart');
    },
  });

  const directCheckoutMutation = useMutation({
    mutationFn: async () => {
      if (!activeConversationId || !cartData) {
        throw new Error('No active cart to checkout');
      }
      return apiFetch<{
        checkout: {
          orderId: string;
          orderNumber: string;
          billId: string;
          billNumber: string;
          totalPaise: number;
          promoSavingsPaise?: number;
        };
      }>(`/cart/${activeConversationId}/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: 'upi',
          customerConfirmed: true,
          expectedTotalPaise: cartData.totalPaise,
          idempotencyKey: `ui-checkout-${activeConversationId}-${Date.now()}`,
        }),
      });
    },
    onSuccess: (res) => {
      toast.success(
        `Order ${res.checkout.orderNumber} confirmed! Bill ${res.checkout.billNumber} (${formatInr(res.checkout.totalPaise)})`,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.cart(activeConversationId ?? '') });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['bills'] });
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Checkout failed');
      void queryClient.invalidateQueries({ queryKey: queryKeys.cart(activeConversationId ?? '') });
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
      setResetCustomerOpen(false);
      resetLiveState();
      setSelectedCustomerId(res.customer.id);
      setActiveConversationId(res.conversationId);
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-detail'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      void queryClient.invalidateQueries({ queryKey: ['conversation'] });
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast.success(
        `Customer Reset: ${res.customer.name} now has a clean profile & conversation (store inventory & financials preserved).`,
      );
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Customer reset failed'),
  });

  const createConvMutation = useMutation({
    mutationFn: (customerId?: string) =>
      apiFetch<{ conversation: { id: string } }>('/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({
          customerId: customerId || undefined,
          personalityMode: mithuMode,
          channel: 'whatsapp_sim',
        }),
      }),
    onSuccess: (res) => {
      resetLiveState();
      setActiveConversationId(res.conversation.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to start conversation');
    },
  });

  const resetDemoMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        ok: boolean;
        customer: { id: string; name: string };
        conversationId: string;
      }>('/demo/reset', { method: 'POST' }),
    onSuccess: (res) => {
      resetLiveState();
      setSelectedCustomerId(res.customer.id);
      setActiveConversationId(res.conversationId);
      void queryClient.invalidateQueries();
      toast.success(
        `Judge Demo Reset: ${res.customer.name} selected • Hide & Seek (0 stock) → Bourbon (₹20)`,
      );
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Demo reset failed'),
  });

  useEffect(() => {
    if (selectedCustomerId && !activeConversationId && !createConvMutation.isPending) {
      createConvMutation.mutate(selectedCustomerId);
    }
  }, [selectedCustomerId, activeConversationId]);

  const sendMutation = useMutation({
    mutationFn: async ({ content }: { content: string; clientId: string }) => {
      let convId = activeConversationId;
      if (!convId) {
        const created = await apiFetch<{ conversation: { id: string } }>('/chat/conversations', {
          method: 'POST',
          body: JSON.stringify({
            customerId: selectedCustomerId || undefined,
            personalityMode: mithuMode,
          }),
        });
        convId = created.conversation.id;
        setActiveConversationId(convId);
      }

      return apiFetch<{
        userMessage: MessageItem;
        assistantMessage: MessageItem;
      }>(`/chat/conversations/${convId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
    },
    onSuccess: (_data, vars) => {
      setOptimisticMessages((prev) => prev.filter((m) => m.clientId !== vars.clientId));
      setCartEditedAfterPreview(false);
      if (activeConversationId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversation(activeConversationId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.cart(activeConversationId),
        });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bills });
      void queryClient.invalidateQueries({ queryKey: queryKeys.suppliers });
    },
    onError: (err, vars) => {
      const msg = err instanceof Error ? err.message : 'Failed to send message';
      setOptimisticMessages((prev) =>
        prev.map((m) =>
          m.clientId === vars.clientId ? { ...m, status: 'failed', errorMessage: msg } : m,
        ),
      );
      toast.error(msg);
    },
  });

  useEffect(() => {
    if (!sendMutation.isPending && agentStatus === 'idle') return;
    const timer = setInterval(() => setLoadingTick((t) => t + 1), 2200);
    return () => clearInterval(timer);
  }, [sendMutation.isPending, agentStatus]);

  useEffect(() => {
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [conversationData?.messages.length, optimisticMessages.length, streamingText, sendMutation.isPending]);

  const cartItemCount = (cartData?.items ?? []).reduce((s, i) => s + i.quantity, 0);
  useEffect(() => {
    const sig = (cartData?.items ?? [])
      .map((i) => `${i.productId}:${i.quantity}`)
      .join('|');
    if (prevCartSignature.current && prevCartSignature.current !== sig) {
      setCartHighlight(true);
      const t = setTimeout(() => setCartHighlight(false), 1600);
      prevCartSignature.current = sig;
      return () => clearTimeout(t);
    }
    prevCartSignature.current = sig;
  }, [cartData]);

  const handleSend = (text?: string) => {
    const content = (text ?? draftInput).trim();
    if (!content || sendMutation.isPending) return;
    if (!text) setDraftInput('');
    const clientId = `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    isNearBottomRef.current = true;
    setOptimisticMessages((prev) => [
      ...prev,
      { clientId, content, status: 'sending', createdAt: new Date().toISOString() },
    ]);
    sendMutation.mutate({ content, clientId });
  };

  const retryOptimistic = (clientId: string) => {
    const target = optimisticMessages.find((m) => m.clientId === clientId);
    if (!target || sendMutation.isPending) return;
    setOptimisticMessages((prev) =>
      prev.map((m) =>
        m.clientId === clientId ? { ...m, status: 'sending', errorMessage: undefined } : m,
      ),
    );
    sendMutation.mutate({ content: target.content, clientId });
  };

  const messages = conversationData?.messages ?? [];
  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');
  const lastAssistantTools = lastAssistantMsg?.toolCallsJson;
  const currentBillPreview = [...messages]
    .reverse()
    .find((m) => m.metadataJson?.billPreview)?.metadataJson?.billPreview;

  // Show initial Mithu promotional card immediately when catalogue loads (zero Gemini calls)
  useEffect(() => {
    if (promoDismissed || activePromo) return;
    const catalogue = fullCatalogData?.products ?? inventoryData?.products ?? [];
    if (catalogue.length === 0) return;

    const candidate = selectMithuPromoProduct({
      catalogue,
      cartItems: cartData?.items ?? [],
      customerHistory: customerDetail?.history ?? [],
      excludedProductIds: promoMetaRef.current.shownIds,
      lastMessageIndex: promoMetaRef.current.lastMessageIndex,
    });

    if (candidate) {
      promoMetaRef.current.shownIds.add(candidate.product.id);
      promoMetaRef.current.lastMessageIndex = candidate.messageIndex;
      setActivePromo(candidate);
    }
  }, [
    promoDismissed,
    activePromo,
    fullCatalogData?.products,
    inventoryData?.products,
    cartData?.items,
    customerDetail?.history,
  ]);

  const handleChangePromoSuggestion = async (currentPromo: MithuPromoRecommendation) => {
    if (promoChanging) return;
    const reqId = ++promoChangeReqRef.current;
    setPromoChanging(true);
    try {
      const res = await apiFetch<{
        product: MithuPromoRecommendation['product'] | null;
        title: string;
        message: string;
        usedFallback: boolean;
        rateLimited: boolean;
      }>('/chat/promo-suggestion', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomerId || undefined,
          cartProductIds: (cartData?.items ?? []).map((it) => it.productId),
          excludeProductIds: [...promoMetaRef.current.shownIds],
          currentProductId: currentPromo.product.id,
        }),
      });

      if (reqId !== promoChangeReqRef.current) return;

      if (res.rateLimited) {
        toast.info("Mithu's AI is taking a quick breather — keeping your current pick!");
        return;
      }

      if (res.product) {
        promoMetaRef.current.shownIds.add(res.product.id);
        setActivePromo({
          product: res.product,
          title: res.title,
          message: res.message,
          messageIndex: -1,
        });
      }
    } catch {
      if (reqId === promoChangeReqRef.current) {
        toast.info('Could not refresh suggestion right now — keeping your current pick.');
      }
    } finally {
      if (reqId === promoChangeReqRef.current) {
        setPromoChanging(false);
      }
    }
  };

  return (
    <div className="space-y-4 no-print">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Mithu AI Assistant
          </h1>
          <p className="text-sm text-muted-foreground">
            Multilingual store assistant (English, Hinglish, Hindi, Kannada) backed by 4 MCP servers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className="h-9 rounded-lg border border-input bg-card px-3 text-sm"
            value={selectedCustomerId}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedCustomerId(nextId);
              createConvMutation.mutate(nextId);
            }}
            aria-label="Select demo customer"
          >
            {customersData?.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.phone})
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => createConvMutation.mutate(selectedCustomerId)}
            disabled={createConvMutation.isPending}
          >
            <RotateCcw className="h-4 w-4" />
            New Chat
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cartHighlight ? 'ring-2 ring-primary bg-primary/10 transition-all' : 'transition-all'}
            onClick={() => {
              setMobileTab('mcp');
              setCartHighlight(true);
              setTimeout(() => setCartHighlight(false), 1200);
            }}
          >
            <ShoppingCart className="h-4 w-4 text-primary" />
            <span>Cart</span>
            <Badge variant={cartItemCount > 0 ? 'default' : 'secondary'} className="h-5 px-1.5 text-[10px]">
              {cartItemCount}
            </Badge>
            {cartItemCount > 0 && (
              <span className="font-mono text-xs text-primary font-semibold">
                {formatInr(cartData?.totalPaise ?? 0)}
              </span>
            )}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setResetCustomerOpen(true)}
            disabled={resetCustomerMutation.isPending}
          >
            <UserX className="h-4 w-4" />
            Reset Customer
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => resetDemoMutation.mutate()}
            disabled={resetDemoMutation.isPending}
          >
            <Sparkles className="h-4 w-4" />
            {resetDemoMutation.isPending ? 'Resetting…' : 'Reset Judge Demo'}
          </Button>
        </div>
      </div>

      {/* Mobile View Switcher */}
      <div className="grid grid-cols-3 gap-2 lg:hidden">
        {(['chat', 'customer', 'mcp'] as const).map((tab) => (
          <Button
            key={tab}
            variant={mobileTab === tab ? 'default' : 'outline'}
            size="sm"
            onClick={() => setMobileTab(tab)}
            className="capitalize"
          >
            {tab === 'mcp' ? 'Order & MCP' : tab}
          </Button>
        ))}
      </div>

      {/* 3-Pane Desktop Split Workspace */}
      <div className="grid gap-4 lg:grid-cols-12 lg:h-[calc(100vh-13rem)]">
        {/* Left: Customer Profile & Memory */}
        <div
          className={`lg:col-span-3 space-y-4 overflow-y-auto ${
            mobileTab === 'customer' ? 'block' : 'hidden lg:block'
          }`}
        >
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <User className="h-4 w-4 text-primary" />
                Customer Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {customerDetail ? (
                <>
                  <div>
                    <p className="font-semibold text-base">{customerDetail.customer.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">
                      {customerDetail.customer.phone}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="rounded-lg bg-secondary/50 p-2.5">
                      <p className="text-[11px] text-muted-foreground">Orders</p>
                      <p className="font-bold tabular-nums">{customerDetail.customer.totalOrders}</p>
                    </div>
                    <div className="rounded-lg bg-secondary/50 p-2.5">
                      <p className="text-[11px] text-muted-foreground">Total Spent</p>
                      <p className="font-bold tabular-nums">
                        {formatInr(customerDetail.customer.totalSpentPaise)}
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Select a customer to view profile.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Heart className="h-4 w-4 text-primary" />
                Mithu Memory
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {customerDetail?.memorySummary?.lastPurchasedProduct && (
                <div className="rounded-lg border bg-primary/5 border-primary/20 p-2 text-xs">
                  <span className="font-semibold">Last Purchased:</span>{' '}
                  <span className="text-foreground">
                    {customerDetail.memorySummary.lastPurchasedProduct.productName}
                    {customerDetail.memorySummary.lastPurchasedProduct.packSize
                      ? ` (${customerDetail.memorySummary.lastPurchasedProduct.packSize})`
                      : ''}
                  </span>
                </div>
              )}
              {customerDetail?.memorySummary?.lastPurchasedBiscuit && (
                <div className="rounded-lg border bg-secondary/30 p-2 text-xs">
                  <span className="font-semibold">Last Biscuit:</span>{' '}
                  <span className="text-foreground">
                    {customerDetail.memorySummary.lastPurchasedBiscuit.productName}
                    {customerDetail.memorySummary.lastPurchasedBiscuit.packSize
                      ? ` (${customerDetail.memorySummary.lastPurchasedBiscuit.packSize})`
                      : ''}
                  </span>
                </div>
              )}
              {(customerDetail?.memorySummary?.favouriteBrands?.length ?? 0) > 0 && (
                <div className="rounded-lg border bg-secondary/20 p-2 text-xs">
                  <span className="font-semibold">Favourite Brands:</span>{' '}
                  <span className="text-muted-foreground">
                    {customerDetail!.memorySummary!.favouriteBrands
                      .map((b) => `${b.brand} (${b.purchaseCount}×)`)
                      .join(', ')}
                  </span>
                </div>
              )}
              {customerDetail?.preferences.length ? (
                customerDetail.preferences.map((pref) => (
                  <div key={pref.id} className="rounded-lg border bg-secondary/20 p-2 text-xs">
                    <span className="font-semibold capitalize">{pref.key.replace(/_/g, ' ')}:</span>{' '}
                    <span className="text-muted-foreground">{pref.value}</span>
                  </div>
                ))
              ) : !customerDetail?.memorySummary?.lastPurchasedProduct ? (
                <p className="text-xs text-muted-foreground">
                  No purchase memory yet. Completed orders will appear here automatically.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Search className="h-4 w-4 text-primary" />
                Quick Product Selector
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <Input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Search Maggi, milk, biscuit…"
                className="h-8 text-xs"
              />
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {(inventoryData?.products ?? []).slice(0, 8).map((p) => {
                  const inCart = cartData?.items.find((it) => it.productId === p.id)?.quantity ?? 0;
                  const outOfStock = p.quantityOnHand <= 0;
                  const atMax = inCart >= p.quantityOnHand;
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-lg border p-2 bg-card"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <ProductImage
                          src={p.imageUrl}
                          fallbackUrls={p.imageUrls}
                          alt={p.name}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{p.name}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatInr(p.pricePaise)} •{' '}
                            <span className={outOfStock ? 'text-destructive font-medium' : ''}>
                              {outOfStock ? 'Out of stock' : `${p.quantityOnHand} ${p.unit}`}
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-6 w-6"
                          aria-label={`Decrease ${p.name}`}
                          disabled={inCart <= 0 || mutateCartMutation.isPending}
                          onClick={() =>
                            mutateCartMutation.mutate({
                              operation: 'DECREMENT_QUANTITY',
                              productId: p.id,
                              quantity: 1,
                            })
                          }
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <span className="w-5 text-center text-xs font-mono font-semibold">
                          {inCart}
                        </span>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-6 w-6"
                          aria-label={`Increase ${p.name}`}
                          disabled={outOfStock || atMax || mutateCartMutation.isPending}
                          title={
                            outOfStock
                              ? 'Out of stock'
                              : atMax
                                ? `Only ${p.quantityOnHand} available`
                                : 'Add 1'
                          }
                          onClick={() =>
                            mutateCartMutation.mutate({
                              operation: 'INCREMENT_QUANTITY',
                              productId: p.id,
                              quantity: 1,
                            })
                          }
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <History className="h-4 w-4 text-primary" />
                Recent Purchases
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {customerDetail?.history.slice(0, 5).map((h) => (
                <div
                  key={h.historyId}
                  className="flex items-center justify-between text-xs border-b last:border-0 pb-1.5"
                >
                  <span className="font-medium truncate pr-2">{h.productName}</span>
                  <Badge variant="secondary" className="shrink-0">
                    {h.purchaseCount}×
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Center: Conversation + Product/Substitute/Invoice Cards */}
        <Card
          className={`lg:col-span-6 flex flex-col overflow-hidden h-[580px] lg:h-full ${
            mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex items-center justify-between border-b px-4 py-3 bg-secondary/30">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm">
                M
              </div>
              <div>
                <p className="text-sm font-semibold">Mithu • Store Assistant</p>
                <p className="text-[11px] text-muted-foreground capitalize">
                  {agentStatus === 'idle'
                    ? `${mithuMode} mode • Ready`
                    : agentStatus === 'calling_tools'
                      ? 'Querying MCP servers…'
                      : agentStatus === 'streaming'
                        ? 'Typing reply…'
                        : 'Thinking…'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {conversationData?.conversation.detectedLanguage && (
                <Badge variant="secondary" className="capitalize text-[11px] gap-1">
                  <Globe className="h-3 w-3" />
                  {conversationData.conversation.detectedLanguage}
                </Badge>
              )}
              <Badge variant="outline" className="capitalize text-[11px]">
                {mithuMode}
              </Badge>
            </div>
          </div>

          <div
            ref={chatScrollRef}
            onScroll={() => {
              const el = chatScrollRef.current;
              if (!el) return;
              isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            }}
            className="flex-1 overflow-y-auto p-4 space-y-4 bg-background/50"
          >
            {messages.length === 0 && !streamingText && (
              <div className="py-10 text-center space-y-3">
                <Sparkles className="h-8 w-8 mx-auto text-primary/60" />
                <p className="text-sm font-medium">
                  Chat in English, Hinglish, Hindi, or Kannada
                </p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Mithu automatically matches your language, shows real product images, suggests
                  substitutes, and generates downloadable PDF invoices.
                </p>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className="space-y-2">
                <div
                  className={`flex ${msg.role === 'customer' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                      msg.role === 'customer'
                        ? 'bg-primary text-primary-foreground rounded-br-sm whitespace-pre-wrap'
                        : 'bg-card border text-foreground rounded-bl-sm'
                    }`}
                  >
                    {msg.role === 'assistant' ? (
                      <MarkdownMessage content={msg.content} />
                    ) : (
                      <p>{msg.content}</p>
                    )}
                  </div>
                </div>

                {/* Product Cards */}
                {msg.role === 'assistant' &&
                  msg.metadataJson?.productCards &&
                  msg.metadataJson.productCards.length > 0 && (
                    <div className="grid gap-2.5 sm:grid-cols-2 pl-2">
                      {msg.metadataJson.productCards.map((p) => {
                        const inCart =
                          cartData?.items.find((it) => it.productId === p.productId)?.quantity ?? 0;
                        const outOfStock = p.quantityOnHand <= 0;
                        const atMax = inCart >= p.quantityOnHand;
                        const subtitle = [p.brand, p.packSize].filter(Boolean).join(' • ');
                        return (
                          <div
                            key={p.productId}
                            data-testid={`ai-product-card-${p.productId}`}
                            className="flex flex-col justify-between gap-2.5 rounded-xl border bg-card p-3 shadow-xs"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <ProductImage
                                src={p.imageUrl}
                                fallbackUrls={p.imageUrls}
                                alt={p.name}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold truncate">{p.name}</p>
                                {subtitle && (
                                  <p className="text-[11px] text-muted-foreground truncate">
                                    {subtitle}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  <span className="font-mono text-xs font-bold text-primary">
                                    {formatInr(p.pricePaise)}
                                  </span>
                                  <Badge
                                    variant={outOfStock ? 'destructive' : 'success'}
                                    className="text-[10px]"
                                  >
                                    {outOfStock
                                      ? 'Out of stock'
                                      : `${p.quantityOnHand} ${p.unit} in stock`}
                                  </Badge>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-7 w-7"
                                  aria-label={`Decrease ${p.name}`}
                                  disabled={inCart <= 0 || mutateCartMutation.isPending}
                                  onClick={() =>
                                    mutateCartMutation.mutate({
                                      operation: 'DECREMENT_QUANTITY',
                                      productId: p.productId,
                                      quantity: 1,
                                    })
                                  }
                                >
                                  <Minus className="h-3 w-3" />
                                </Button>
                                <span className="w-6 text-center text-xs font-mono font-semibold">
                                  {inCart}
                                </span>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="h-7 w-7"
                                  aria-label={`Increase ${p.name}`}
                                  disabled={outOfStock || atMax || mutateCartMutation.isPending}
                                  onClick={() =>
                                    mutateCartMutation.mutate({
                                      operation: 'INCREMENT_QUANTITY',
                                      productId: p.productId,
                                      quantity: 1,
                                    })
                                  }
                                >
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </div>
                              {inCart === 0 ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="default"
                                  className="h-7 text-[11px] px-2.5"
                                  disabled={outOfStock || mutateCartMutation.isPending}
                                  onClick={() =>
                                    mutateCartMutation.mutate({
                                      operation: 'INCREMENT_QUANTITY',
                                      productId: p.productId,
                                      quantity: 1,
                                    })
                                  }
                                >
                                  Add to Cart
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-[11px] px-2 text-destructive hover:text-destructive"
                                  aria-label={`Remove ${p.name} from cart`}
                                  disabled={mutateCartMutation.isPending}
                                  onClick={() =>
                                    mutateCartMutation.mutate({
                                      operation: 'REMOVE_ITEM',
                                      productId: p.productId,
                                    })
                                  }
                                >
                                  <Trash2 className="h-3 w-3 mr-1" />
                                  Remove
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                {/* Substitute Recommendation Cards */}
                {msg.role === 'assistant' &&
                  msg.metadataJson?.substituteCards &&
                  msg.metadataJson.substituteCards.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-2 pl-2">
                      {msg.metadataJson.substituteCards.map((s) => (
                        <div
                          key={s.productId}
                          className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/40 p-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ProductImage src={s.imageUrl} alt={s.name} size="sm" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{s.name}</p>
                              <p className="font-mono text-xs text-foreground">
                                {formatInr(s.pricePaise)}
                              </p>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px] shrink-0"
                            onClick={() => handleSend(`Yes, add ${s.name}`)}
                          >
                            Choose
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Finalized Invoice Card */}
                {msg.role === 'assistant' && msg.metadataJson?.finalizedBillId && (
                  <ChatInvoicePreview billId={msg.metadataJson.finalizedBillId} />
                )}

                {/* Automated Supplier Reorder Notification */}
                {msg.role === 'assistant' &&
                  msg.metadataJson?.triggeredReorders &&
                  msg.metadataJson.triggeredReorders.length > 0 && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 flex items-center justify-between gap-3">
                      <div className="text-xs">
                        <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                          <Truck className="h-3.5 w-3.5" />
                          Automated Supplier Reorder Created
                        </p>
                        <p className="text-emerald-800 mt-0.5">
                          {msg.metadataJson.triggeredReorders
                            .map((r) => `${r.poNumber}: ${r.reorderQty}× ${r.productName} → ${r.supplierName}`)
                            .join(' • ')}
                        </p>
                      </div>
                      <Button asChild size="sm" variant="default" className="h-7 text-xs shrink-0">
                        <Link to="/reorder-activity">View Supplier Order</Link>
                      </Button>
                    </div>
                  )}
              </div>
            ))}

            {optimisticMessages.map((om) => (
              <div key={om.clientId} className="flex flex-col items-end gap-1">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary text-primary-foreground px-4 py-2.5 text-sm shadow-xs whitespace-pre-wrap">
                  <p>{om.content}</p>
                </div>
                {om.status === 'failed' && (
                  <div className="flex items-center gap-2 text-xs text-destructive">
                    <span>{om.errorMessage ?? 'Failed to send'}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 text-[11px]"
                      onClick={() => retryOptimistic(om.clientId)}
                    >
                      Retry
                    </Button>
                  </div>
                )}
              </div>
            ))}

            {streamingText && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-card border px-4 py-2.5 text-sm shadow-xs">
                  <MarkdownMessage content={streamingText} />
                  <span className="inline-block w-1.5 h-4 ml-1 bg-primary animate-pulse align-middle" />
                </div>
              </div>
            )}

            {(sendMutation.isPending || agentStatus !== 'idle') && !streamingText && (
              <div className="flex justify-start items-end gap-2">
                <div className="h-7 w-7 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                  M
                </div>
                <div className="rounded-2xl rounded-bl-sm bg-card border px-4 py-2.5 shadow-xs space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-primary/70 animate-bounce [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 rounded-full bg-primary/70 animate-bounce [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 rounded-full bg-primary/70 animate-bounce" />
                    <span className="text-xs font-medium text-muted-foreground ml-1.5">
                      {getContextualLoadingMessage(liveTools, loadingTick)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Mithu Promotional Product Card directly above Message Composer / Cart */}
          <MithuPromoPopup
            promo={activePromo}
            adding={promoAdding}
            changing={promoChanging}
            onChangeSuggestion={handleChangePromoSuggestion}
            onAddToCart={async (promo) => {
              setPromoAdding(true);
              try {
                await mutateCartMutation.mutateAsync({
                  operation: 'INCREMENT_QUANTITY',
                  productId: promo.product.id,
                  quantity: 1,
                });
                promoMetaRef.current.shownIds.add(promo.product.id);
                setActivePromo(null);
                toast.success(`Added ${promo.product.name} to your cart`);
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unable to add item';
                toast.info(
                  msg.toLowerCase().includes('stock') || msg.toLowerCase().includes('available')
                    ? `Oops! ${promo.product.name} just went out of stock.`
                    : msg,
                );
                promoMetaRef.current.shownIds.add(promo.product.id);
                setActivePromo(null);
              } finally {
                setPromoAdding(false);
              }
            }}
            onDismiss={(productId) => {
              promoMetaRef.current.shownIds.add(productId);
              setPromoDismissed(true);
              setActivePromo(null);
            }}
          />

          {/* Integrated Cart Confirmation Panel directly above Message Composer */}
          {cartData && cartData.items.length > 0 && (
            <div
              className={`border-t px-4 py-3 transition-colors duration-300 ${
                cartHighlight
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-300'
                  : 'bg-secondary/35 border-border'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShoppingCart className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wide">Your Cart</span>
                  <Badge variant="default" className="h-5 px-1.5 text-[10px]">
                    {cartItemCount} {cartItemCount === 1 ? 'item' : 'items'}
                  </Badge>
                  {(needsConfirmation || Boolean(currentBillPreview)) && !cartEditedAfterPreview && (
                    <Badge variant="success" className="h-5 px-1.5 text-[10px] hidden sm:inline-flex">
                      Ready to confirm
                    </Badge>
                  )}
                  {cartEditedAfterPreview && (
                    <Badge variant="warning" className="h-5 px-1.5 text-[10px]">
                      Updated
                    </Badge>
                  )}
                </div>
                <span className="font-mono text-sm font-bold text-primary">
                  {formatInr(cartData.totalPaise)}
                </span>
              </div>

              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] rounded-lg bg-card/80 border px-3 py-1.5">
                <div className="flex justify-between sm:block">
                  <span className="text-muted-foreground">Subtotal</span>
                  <p className="font-mono font-medium">{formatInr(cartData.subtotalPaise)}</p>
                </div>
                <div className="flex justify-between sm:block">
                  <span className="text-muted-foreground">GST</span>
                  <p className="font-mono font-medium">{formatInr(cartData.taxPaise)}</p>
                </div>
                <div className="flex justify-between sm:block text-right">
                  <span className="text-muted-foreground">Total</span>
                  <p className="font-mono font-bold text-foreground">{formatInr(cartData.totalPaise)}</p>
                  {(cartData.promoSavingsPaise ?? 0) > 0 && (
                    <p className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                      Saved {formatInr(cartData.promoSavingsPaise ?? 0)}
                    </p>
                  )}
                </div>
              </div>

              {cartExpanded && (
                <div className="mt-2 max-h-36 overflow-y-auto space-y-1.5 rounded-lg border bg-card p-2.5 text-xs">
                  {cartData.items.map((it) => (
                    <div key={it.productId} className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{it.productName}</p>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          {it.quantity} × {formatInr(it.unitPricePaise)} = {formatInr(it.lineTotalPaise)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-6 w-6"
                          disabled={mutateCartMutation.isPending}
                          onClick={() =>
                            mutateCartMutation.mutate({
                              operation: 'DECREMENT_QUANTITY',
                              productId: it.productId,
                              quantity: 1,
                            })
                          }
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <span className="w-5 text-center font-mono font-semibold">{it.quantity}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-6 w-6"
                          disabled={it.quantity >= it.availableQty || mutateCartMutation.isPending}
                          onClick={() =>
                            mutateCartMutation.mutate({
                              operation: 'INCREMENT_QUANTITY',
                              productId: it.productId,
                              quantity: 1,
                            })
                          }
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            mutateCartMutation.mutate({
                              operation: 'REMOVE_ITEM',
                              productId: it.productId,
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-2.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 sm:h-8 text-xs bg-card"
                  onClick={() => setCartExpanded((v) => !v)}
                >
                  {cartExpanded ? 'Hide Cart Items' : 'View / Edit Cart'}
                </Button>

                {(needsConfirmation || Boolean(currentBillPreview)) && !cartEditedAfterPreview ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    className="h-10 sm:h-8 text-xs font-semibold gap-1.5 flex-1 sm:flex-initial"
                    disabled={sendMutation.isPending}
                    onClick={() => handleSend('Yes, confirm the order and pay via UPI.')}
                  >
                    {sendMutation.isPending ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Confirming…
                      </>
                    ) : (
                      <>
                        <CheckCheck className="h-3.5 w-3.5" />
                        Confirm Order →
                      </>
                    )}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    className="h-10 sm:h-8 text-xs font-semibold gap-1.5 flex-1 sm:flex-initial"
                    disabled={sendMutation.isPending}
                    onClick={() =>
                      handleSend(
                        'Please review my cart items, verify stock, and show the bill preview so I can confirm.',
                      )
                    }
                  >
                    {sendMutation.isPending ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Preparing Preview…
                      </>
                    ) : (
                      <>
                        <CheckCheck className="h-3.5 w-3.5" />
                        {cartEditedAfterPreview ? 'Refresh & Confirm Order →' : 'Review & Confirm Order →'}
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Quick Demo Prompts */}
          <div className="px-3 pt-2 flex gap-1.5 overflow-x-auto border-t bg-card">
            {QUICK_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => handleSend(p)}
                disabled={sendMutation.isPending}
                className="shrink-0 rounded-full border bg-secondary/40 hover:bg-accent px-2.5 py-1 text-[11px] text-foreground transition-colors"
              >
                {p.length > 42 ? `${p.slice(0, 42)}…` : p}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 bg-card flex items-end gap-2"
          >
            <textarea
              rows={1}
              value={draftInput}
              onChange={(e) => setDraftInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Type in English, Hinglish, Hindi, or Kannada… (Enter to send, Shift+Enter for newline)"
              disabled={sendMutation.isPending}
              className="flex-1 min-h-[40px] max-h-28 resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
            <Button type="submit" disabled={sendMutation.isPending || !draftInput.trim()}>
              {sendMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </form>
        </Card>

        {/* Right: Shared Cart + Current Order Summary + Live MCP Activity Inspector */}
        <div
          className={`lg:col-span-3 flex flex-col gap-4 lg:h-full overflow-y-auto pr-1 ${
            mobileTab === 'mcp' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <Card
            className={`shrink-0 ${
              cartHighlight
                ? 'ring-2 ring-primary bg-primary/5 transition-all duration-300'
                : 'transition-all duration-300'
            }`}
          >
            <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <ShoppingCart className="h-4 w-4 text-primary" />
                Shared Cart
                <Badge variant={cartItemCount > 0 ? 'default' : 'secondary'} className="h-5 px-1.5 text-[10px]">
                  {cartItemCount}
                </Badge>
              </CardTitle>
              <span className="text-xs font-mono font-bold text-primary">
                {formatInr(cartData?.totalPaise ?? 0)}
              </span>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {!cartData || cartData.items.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">
                  Your cart is empty. Use the product selector or ask Mithu to add items.
                </p>
              ) : (
                <>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {cartData.items.map((it) => (
                      <div key={it.productId} className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{it.productName}</p>
                          <p className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-1">
                            <span>
                              {it.quantity} ×{' '}
                              {(it.promoDiscountPerUnitPaise ?? 0) > 0 &&
                              it.originalUnitPricePaise ? (
                                <>
                                  <span className="line-through mr-1">
                                    {formatInr(it.originalUnitPricePaise)}
                                  </span>
                                  <span className="text-primary font-semibold">
                                    {formatInr(it.unitPricePaise)}
                                  </span>
                                </>
                              ) : (
                                formatInr(it.unitPricePaise)
                              )}{' '}
                              = <span className="font-mono">{formatInr(it.lineTotalPaise)}</span>
                            </span>
                            {(it.totalPromoDiscountPaise ?? 0) > 0 && (
                              <Badge variant="success" className="h-4 px-1 text-[9px]">
                                Save {formatInr(it.totalPromoDiscountPaise ?? 0)}
                              </Badge>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-6 w-6"
                            aria-label={`Decrease ${it.productName}`}
                            disabled={mutateCartMutation.isPending}
                            onClick={() =>
                              mutateCartMutation.mutate({
                                operation: 'DECREMENT_QUANTITY',
                                productId: it.productId,
                                quantity: 1,
                              })
                            }
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span className="w-4 text-center text-xs font-mono font-semibold">
                            {it.quantity}
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-6 w-6"
                            aria-label={`Increase ${it.productName}`}
                            disabled={it.quantity >= it.availableQty || mutateCartMutation.isPending}
                            onClick={() =>
                              mutateCartMutation.mutate({
                                operation: 'INCREMENT_QUANTITY',
                                productId: it.productId,
                                quantity: 1,
                              })
                            }
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            aria-label={`Remove ${it.productName}`}
                            onClick={() =>
                              mutateCartMutation.mutate({
                                operation: 'REMOVE_ITEM',
                                productId: it.productId,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      className="w-full h-7 text-xs"
                      disabled={directCheckoutMutation.isPending}
                      onClick={() => directCheckoutMutation.mutate()}
                    >
                      <CheckCheck className="h-3.5 w-3.5 mr-1" />
                      {directCheckoutMutation.isPending
                        ? 'Completing Checkout…'
                        : `Checkout Now (${formatInr(cartData.totalPaise)})`}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full h-7 text-xs"
                      disabled={sendMutation.isPending}
                      onClick={() =>
                        handleSend(
                          'Please review my selected cart items, calculate the bill preview, and ask for confirmation.',
                        )
                      }
                    >
                      Ask Mithu to Bill Cart
                    </Button>
                  </div>
                </>
              )}

              <CartOffersSection
                promotions={activeCartPromotions}
                cartProductIds={(cartData?.items ?? []).map((i) => i.productId)}
                isMutating={mutateCartMutation.isPending}
                onAddOfferProduct={(productId) =>
                  mutateCartMutation.mutate({
                    operation: 'INCREMENT_QUANTITY',
                    productId,
                    quantity: 1,
                  })
                }
              />
            </CardContent>
          </Card>

          {currentBillPreview && (
            <Card className="shrink-0">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Current Bill Estimate</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {currentBillPreview.items.map((it) => (
                  <div key={it.productId} className="flex justify-between">
                    <span className="truncate pr-2">
                      {it.productName} × {it.quantity}
                    </span>
                    <span className="font-mono">{formatInr(it.lineTotalPaise)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-bold text-sm pt-1.5 border-t">
                  <span>Total</span>
                  <span className="font-mono text-primary">
                    {formatInr(currentBillPreview.totalPaise)}
                  </span>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="shrink-0">
            <McpInspectorPanel
              liveTools={liveTools}
              persistedTools={lastAssistantTools}
              historicalTools={mcpHistoryData?.activities ?? []}
              agentStatus={agentStatus}
            />
          </div>
        </div>
      </div>

      {/* Reset Customer Confirmation Dialog */}
      <Dialog open={resetCustomerOpen} onOpenChange={setResetCustomerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Active Demo Customer?</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm text-muted-foreground pt-2">
            <p>
              This clears only the active demo customer&apos;s personal state so a judge can start
              with a fresh profile:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li>Conversation history and Mithu memory</li>
              <li>Recorded customer preferences &amp; purchase history</li>
              <li>Active shared cart &amp; draft orders</li>
            </ul>
            <p className="text-xs font-medium text-foreground">
              Store inventory, products, suppliers, and completed store invoices/revenue remain
              completely intact.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setResetCustomerOpen(false)}>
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
    </div>
  );
}
