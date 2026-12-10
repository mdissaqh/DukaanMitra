import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Plus, Sparkles, X } from 'lucide-react';
import { formatInr } from '@dukaanmitra/shared';
import { Button } from '@/components/ui/button';
import { ProductImage } from '@/components/products/ProductImage';
import type { MithuPromoRecommendation } from './mithuPromoEngine';

interface MithuPromoPopupProps {
  promo: MithuPromoRecommendation | null;
  adding?: boolean;
  changing?: boolean;
  onAddToCart: (promo: MithuPromoRecommendation) => void;
  onChangeSuggestion?: (promo: MithuPromoRecommendation) => void;
  onDismiss: (productId: string) => void;
}

export function MithuPromoPopup({
  promo,
  adding = false,
  changing = false,
  onAddToCart,
  onChangeSuggestion,
  onDismiss,
}: MithuPromoPopupProps) {
  const metaSubtitle = promo
    ? [promo.product.brand, promo.product.packSize].filter(Boolean).join(' • ')
    : '';

  return (
    <AnimatePresence>
      {promo && (
        <motion.div
          key={promo.product.id}
          initial={{ opacity: 0, y: 8, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.99 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          role="region"
          aria-label="Mithu product recommendation"
          data-testid="mithu-promo-popup"
          className="border-t border-primary/20 bg-gradient-to-r from-primary/8 via-card to-amber-50/70 px-3.5 py-2.5 shadow-xs"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
              <ProductImage
                src={promo.product.imageUrl}
                fallbackUrls={promo.product.imageUrls}
                alt={promo.product.name}
                size="sm"
              />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-semibold text-primary shrink-0">
                    <Sparkles className="h-2.5 w-2.5" />
                    {promo.title ?? "Mithu's little pick 😉"}
                  </span>
                  <span className="text-xs font-semibold truncate text-foreground">
                    {promo.product.name}
                  </span>
                  {metaSubtitle && (
                    <span className="text-[11px] text-muted-foreground truncate">
                      ({metaSubtitle})
                    </span>
                  )}
                  <span className="font-mono text-xs font-bold text-primary shrink-0">
                    {formatInr(promo.product.pricePaise)}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                  {changing ? (
                    <span className="inline-flex items-center gap-1.5 text-primary font-medium">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Mithu is finding something special...
                    </span>
                  ) : (
                    promo.message
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5 shrink-0">
              {onChangeSuggestion && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-[11px] border-primary/30 hover:bg-primary/10"
                  disabled={adding || changing}
                  onClick={() => onChangeSuggestion(promo)}
                >
                  {changing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <>
                      <Sparkles className="h-3 w-3 mr-1 text-primary" />
                      Change Suggestion
                    </>
                  )}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                className="h-7 px-2.5 text-[11px]"
                disabled={adding || changing || promo.product.quantityOnHand <= 0}
                onClick={() => onAddToCart(promo)}
              >
                {adding ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <>
                    <Plus className="h-3 w-3 mr-0.5" />
                    Add to Cart
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                aria-label="Dismiss Mithu recommendation"
                onClick={() => onDismiss(promo.product.id)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
