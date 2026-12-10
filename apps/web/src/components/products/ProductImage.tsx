import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ProductImageProps {
  src?: string | null;
  fallbackUrls?: string[] | null;
  alt: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'h-10 w-10 rounded-lg',
  md: 'h-14 w-14 rounded-xl',
  lg: 'h-20 w-20 rounded-xl',
};

export function ProductImage({
  src,
  fallbackUrls,
  alt,
  className,
  size = 'md',
}: ProductImageProps) {
  const candidates = [src, ...(fallbackUrls ?? [])].filter(
    (u): u is string => typeof u === 'string' && u.trim().length > 0,
  );
  const candidateKey = candidates.join('|');
  const [attemptIdx, setAttemptIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setAttemptIdx(0);
    setLoaded(false);
  }, [candidateKey]);

  const activeSrc = candidates[attemptIdx];
  const showFallback = !activeSrc;

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden border bg-white flex items-center justify-center',
        SIZE_CLASSES[size],
        className,
      )}
    >
      {showFallback ? (
        <div className="flex flex-col items-center justify-center text-muted-foreground/60 bg-secondary/40 h-full w-full">
          <Package className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
        </div>
      ) : (
        <>
          {!loaded && <div className="absolute inset-0 animate-pulse bg-muted" />}
          <img
            key={activeSrc}
            src={activeSrc}
            alt={alt}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => {
              setLoaded(false);
              setAttemptIdx((idx) => idx + 1);
            }}
            className={cn(
              'h-full w-full object-contain p-1 transition-opacity duration-200',
              loaded ? 'opacity-100' : 'opacity-0',
            )}
          />
        </>
      )}
    </div>
  );
}
