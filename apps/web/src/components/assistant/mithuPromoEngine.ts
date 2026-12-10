export interface PromoCandidateProduct {
  id: string;
  name: string;
  brand?: string | null;
  categoryName?: string | null;
  packSize?: string | null;
  unit: string;
  pricePaise: number;
  quantityOnHand: number;
  imageUrl?: string | null;
  imageUrls?: string[] | null;
}

export interface PromoCartItem {
  productId: string;
  productName: string;
  quantity: number;
}

export interface PromoHistoryItem {
  productId?: string;
  productName: string;
  purchaseCount: number;
}

export interface MithuPromoRecommendation {
  product: PromoCandidateProduct;
  title?: string;
  message: string;
  messageIndex: number;
}

export const MITHU_FLIRTY_MESSAGES: readonly string[] = [
  'Your cart looks cute, but this little treat could make it even better 😉',
  "Not saying you need this... but your taste buds might disagree ❤️",
  'A little snack? Because you deserve a little happiness.',
  'I found something that might steal your heart... and maybe a spot in your cart!',
  'One more treat won’t hurt, right? 😉',
  "Psst... this one's a customer favourite. Just saying!",
  'Your next favourite snack might be right here.',
  'Your cart called — it said it’s feeling a little lonely without this.',
  'Good taste looks great on you. Want to add this one too?',
  'Your usual favourite is waiting for you. Should I save you one?',
];

const COMPLEMENTARY_PAIRS: Array<{
  triggerKeywords: string[];
  targetKeywords: string[];
}> = [
  {
    triggerKeywords: ['maggi', 'noodle', 'pasta'],
    targetKeywords: ['chips', 'bhujia', 'lays', 'kurkure', 'coke', 'pepsi', 'juice', 'tea', 'biscuit'],
  },
  {
    triggerKeywords: ['biscuit', 'cookie', 'hide & seek', 'bourbon', 'good day', 'parle'],
    targetKeywords: ['milk', 'doodh', 'tea', 'chai', 'coffee'],
  },
  {
    triggerKeywords: ['milk', 'dairy', 'curd', 'paneer'],
    targetKeywords: ['biscuit', 'bread', 'tea', 'coffee', 'cornflakes', 'sugar'],
  },
  {
    triggerKeywords: ['oil', 'atta', 'rice', 'dal', 'flour'],
    targetKeywords: ['salt', 'namak', 'sugar', 'masala', 'turmeric', 'chilli', 'dal', 'ghee'],
  },
  {
    triggerKeywords: ['chips', 'snack', 'bhujia', 'namkeen'],
    targetKeywords: ['coke', 'pepsi', 'frooti', 'juice', 'tea', 'biscuit'],
  },
];

function matchesAnyKeyword(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw));
}

export function selectMithuPromoProduct(params: {
  catalogue: PromoCandidateProduct[];
  cartItems: PromoCartItem[];
  customerHistory: PromoHistoryItem[];
  excludedProductIds: Set<string>;
  lastMessageIndex?: number;
}): MithuPromoRecommendation | null {
  const inCartIds = new Set(params.cartItems.map((it) => it.productId));

  const eligible = params.catalogue.filter(
    (p) =>
      Boolean(p.id) &&
      Boolean(p.name?.trim()) &&
      p.pricePaise > 0 &&
      p.quantityOnHand > 0 &&
      !inCartIds.has(p.id) &&
      !params.excludedProductIds.has(p.id),
  );

  if (eligible.length === 0) return null;

  const historyMap = new Map<string, number>();
  for (const h of params.customerHistory) {
    if (h.productId) {
      historyMap.set(h.productId, h.purchaseCount);
    } else {
      historyMap.set(h.productName.toLowerCase(), h.purchaseCount);
    }
  }

  const cartNames = params.cartItems.map((c) => c.productName.toLowerCase());

  let bestProduct: PromoCandidateProduct | null = null;
  let bestScore = -1;
  let isHistoryMatch = false;

  for (const prod of eligible) {
    let score = 0;
    const prodSearchText = `${prod.name} ${prod.brand ?? ''} ${prod.categoryName ?? ''}`.toLowerCase();

    // 1. Complementary pairing to items currently in cart (highest priority)
    for (const pair of COMPLEMENTARY_PAIRS) {
      const cartTriggers = cartNames.some((cn) => matchesAnyKeyword(cn, pair.triggerKeywords));
      if (cartTriggers && matchesAnyKeyword(prodSearchText, pair.targetKeywords)) {
        score += 60;
      }
    }

    // 2. Customer previous/frequent purchases
    const histCount =
      historyMap.get(prod.id) ?? historyMap.get(prod.name.toLowerCase()) ?? 0;
    if (histCount > 0) {
      score += 35 + Math.min(20, histCount * 4);
    }

    // 3. Healthy stock preference
    if (prod.quantityOnHand >= 5) {
      score += 10;
    }

    // Slight tie-breaker by stock
    score += Math.min(5, Math.floor(prod.quantityOnHand / 10));

    if (score > bestScore) {
      bestScore = score;
      bestProduct = prod;
      isHistoryMatch = histCount > 0;
    }
  }

  if (!bestProduct) return null;

  // Pick an English witty message without repeating the previous one
  let msgIdx: number;
  if (isHistoryMatch && params.lastMessageIndex !== 9) {
    msgIdx = 9; // "Your usual favourite is waiting for you. Should I save you one?"
  } else {
    const poolSize = MITHU_FLIRTY_MESSAGES.length - 1;
    const seed = bestProduct.name.length + params.cartItems.length + params.excludedProductIds.size;
    msgIdx = seed % poolSize;
    if (msgIdx === params.lastMessageIndex) {
      msgIdx = (msgIdx + 1) % poolSize;
    }
  }

  return {
    product: bestProduct,
    title: "Mithu's little pick 😉",
    message: MITHU_FLIRTY_MESSAGES[msgIdx]!,
    messageIndex: msgIdx,
  };
}
