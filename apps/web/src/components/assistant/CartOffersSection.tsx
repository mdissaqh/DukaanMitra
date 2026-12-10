import { Clock, Lock, Plus, Sparkles, Tag, Unlock } from 'lucide-react';
import { formatInr } from '@dukaanmitra/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ProductImage } from '@/components/products/ProductImage';

export interface CartOfferCardData {
  offerKey: string;
  promotionId: string | null;
  promotionType: 'near_expiry' | 'slow_moving';
  productId: string;
  productName: string;
  brand: string | null;
  categoryName: string | null;
  packSize: string | null;
  unit: string;
  imageUrl: string | null;
  imageUrls: string[];
  batchId: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
  daysRemaining: number | null;
  unitsSoldInWindow: number;
  availableQty: number;
  originalPricePaise: number;
  promoPricePaise: number;
  savingsPaise: number;
  discountPercent: number;
  minCartSubtotalPaise: number;
  locked: boolean;
  amountToUnlockPaise: number;
}

export interface CartPromotionsSummary {
  qualifyingSubtotalPaise: number;
  nearExpiryMinCartPaise: number;
  nearExpiryUnlocked: boolean;
  amountToUnlockPaise: number;
  nearExpiryOffers: CartOfferCardData[];
  slowMovingOffers: CartOfferCardData[];
}

interface CartOffersSectionProps {
  promotions?: CartPromotionsSummary | null;
  cartProductIds?: string[];
  isMutating?: boolean;
  onAddOfferProduct: (productId: string) => void;
}

export function CartOffersSection({
  promotions,
  cartProductIds = [],
  isMutating = false,
  onAddOfferProduct,
}: CartOffersSectionProps) {
  if (!promotions) return null;
  const {
    nearExpiryOffers = [],
    slowMovingOffers = [],
    nearExpiryUnlocked = false,
    amountToUnlockPaise = 0,
  } = promotions;

  if (nearExpiryOffers.length === 0 && slowMovingOffers.length === 0) {
    return null;
  }

  const cartIdSet = new Set(cartProductIds);
  const hasLockedNearInCart =
    !nearExpiryUnlocked && nearExpiryOffers.some((o) => cartIdSet.has(o.productId));

  return (
    <div className="space-y-3 pt-2 border-t" data-testid="cart-offers-section">
      {nearExpiryOffers.length > 0 && (
        <div className="space-y-2">
          <div
            className={`rounded-lg border px-2.5 py-2 text-xs ${
              nearExpiryUnlocked
                ? 'border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                : 'border-amber-300 bg-amber-50/70 text-amber-950 dark:bg-amber-950/30 dark:text-amber-200'
            }`}
            data-testid="near-expiry-banner"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {nearExpiryUnlocked ? (
                <>
                  <Unlock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span>Offers unlocked!</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span>Special Near-Expiry Offers</span>
                </>
              )}
            </div>
            <p className="text-[11px] mt-0.5 opacity-90">
              {nearExpiryUnlocked
                ? 'Near-expiry clearance prices are active on your cart.'
                : hasLockedNearInCart
                  ? `Near-expiry offer locked: add ${formatInr(amountToUnlockPaise)} more in regular items to keep the discount (currently billed at regular price).`
                  : `Add ${formatInr(amountToUnlockPaise)} more to unlock these deals.`}
            </p>
          </div>

          <div className="space-y-1.5">
            {nearExpiryOffers.map((offer) => (
              <div
                key={offer.offerKey}
                data-testid={`near-expiry-offer-${offer.productId}`}
                className="flex flex-col gap-2 rounded-lg border bg-card p-2.5 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <ProductImage
                    src={offer.imageUrl}
                    fallbackUrls={offer.imageUrls}
                    alt={offer.productName}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug line-clamp-2">
                      {offer.productName}
                      {offer.packSize ? ` (${offer.packSize})` : ''}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="line-through text-muted-foreground font-mono text-[11px]">
                        {formatInr(offer.originalPricePaise)}
                      </span>
                      <span className="font-mono font-bold text-primary">
                        {formatInr(offer.promoPricePaise)}
                      </span>
                      <Badge variant="success" className="h-4 px-1.5 text-[10px]">
                        Save {formatInr(offer.savingsPaise)}
                      </Badge>
                    </div>
                    {offer.expiryDate && (
                      <p className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1 mt-1">
                        <Clock className="h-2.5 w-2.5 shrink-0" />
                        <span>
                          Expiry: {offer.expiryDate}
                          {offer.daysRemaining !== null
                            ? offer.daysRemaining === 0
                              ? ' (Today)'
                              : ` (${offer.daysRemaining}d left)`
                            : ''}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant={offer.locked ? 'outline' : 'default'}
                  className="h-7 w-full text-[11px]"
                  disabled={offer.locked || isMutating}
                  onClick={() => onAddOfferProduct(offer.productId)}
                >
                  {offer.locked ? (
                    <>
                      <Lock className="h-3 w-3 mr-1" />
                      Locked
                    </>
                  ) : (
                    <>
                      <Plus className="h-3 w-3 mr-1" />
                      Add at {formatInr(offer.promoPricePaise)}
                    </>
                  )}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {slowMovingOffers.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
            <Tag className="h-3 w-3" />
            <span>Special Price Deals</span>
          </div>
          {slowMovingOffers.map((offer) => (
            <div
              key={offer.offerKey}
              data-testid={`slow-moving-offer-${offer.productId}`}
              className="flex flex-col gap-2 rounded-lg border bg-card p-2.5 text-xs"
            >
              <div className="flex items-start gap-2 min-w-0">
                <ProductImage
                  src={offer.imageUrl}
                  fallbackUrls={offer.imageUrls}
                  alt={offer.productName}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium leading-snug line-clamp-2">
                    {offer.productName}
                    {offer.packSize ? ` (${offer.packSize})` : ''}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    <span className="line-through text-muted-foreground font-mono text-[11px]">
                      {formatInr(offer.originalPricePaise)}
                    </span>
                    <span className="font-mono font-bold text-primary">
                      {formatInr(offer.promoPricePaise)}
                    </span>
                    <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                      <Sparkles className="h-2.5 w-2.5 mr-0.5 text-primary" />
                      Save {formatInr(offer.savingsPaise)}
                    </Badge>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 w-full text-[11px] border-primary/30 hover:bg-primary/10"
                disabled={offer.locked || isMutating}
                onClick={() => onAddOfferProduct(offer.productId)}
              >
                <Plus className="h-3 w-3 mr-1" />
                Add to Cart
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
