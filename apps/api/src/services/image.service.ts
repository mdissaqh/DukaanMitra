import { and, eq, products, productCategories, type Database } from '@dukaanmitra/database';
import type { FastifyBaseLogger } from 'fastify';
import { NotFoundError, ValidationError } from '../lib/errors.js';

export interface ProductImageMatch {
  imageUrl: string | null;
  imageSource: 'openfoodfacts' | 'pexels' | 'unsplash' | 'manual' | null;
  imageAttribution: string | null;
  cached: boolean;
}

interface OffProduct {
  product_name?: string;
  brands?: string;
  image_front_url?: string;
  image_url?: string;
}

export class ProductImageService {
  constructor(
    private readonly db: Database,
    private readonly logger: FastifyBaseLogger,
    private readonly config: {
      pexelsApiKey?: string;
      unsplashAccessKey?: string;
    } = {},
  ) {}

  async resolveProductImage(params: {
    storeId: string;
    productId: string;
    forceRefresh?: boolean;
  }): Promise<ProductImageMatch> {
    const [row] = await this.db
      .select({
        id: products.id,
        name: products.name,
        brand: products.brand,
        barcode: products.barcode,
        packSize: products.packSize,
        imageUrl: products.imageUrl,
        imageSource: products.imageSource,
        imageAttribution: products.imageAttribution,
        categoryName: productCategories.name,
      })
      .from(products)
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .where(and(eq(products.id, params.productId), eq(products.storeId, params.storeId)))
      .limit(1);

    if (!row) {
      throw new NotFoundError('Product not found');
    }

    // Return cached PostgreSQL image unless forceRefresh is requested
    if (row.imageUrl && !params.forceRefresh) {
      return {
        imageUrl: row.imageUrl,
        imageSource: row.imageSource as ProductImageMatch['imageSource'],
        imageAttribution: row.imageAttribution,
        cached: true,
      };
    }

    // 1. Primary Source: Open Food Facts API (barcode first, then brand + name search)
    let matched: Omit<ProductImageMatch, 'cached'> | null = null;

    if (row.barcode) {
      matched = await this.lookupOpenFoodFactsByBarcode(row.barcode);
    }

    if (!matched) {
      matched = await this.lookupOpenFoodFactsBySearch({
        name: row.name,
        brand: row.brand,
        packSize: row.packSize,
      });
    }

    // 2. Secondary Source: Pexels or Unsplash for generic category imagery
    if (!matched && this.config.pexelsApiKey) {
      matched = await this.lookupPexels(row.categoryName, row.name);
    }

    if (!matched && this.config.unsplashAccessKey) {
      matched = await this.lookupUnsplash(row.categoryName, row.name);
    }

    if (matched?.imageUrl) {
      await this.db
        .update(products)
        .set({
          imageUrl: matched.imageUrl,
          imageSource: matched.imageSource,
          imageAttribution: matched.imageAttribution,
          imageUpdatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, row.id), eq(products.storeId, params.storeId)));

      return { ...matched, cached: false };
    }

    return {
      imageUrl: null,
      imageSource: null,
      imageAttribution: null,
      cached: false,
    };
  }

  async setManualProductImage(params: {
    storeId: string;
    productId: string;
    imageUrl: string;
  }) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(params.imageUrl);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        throw new Error('Invalid protocol');
      }
    } catch {
      throw new ValidationError('imageUrl must be a valid http/https URL');
    }

    const [updated] = await this.db
      .update(products)
      .set({
        imageUrl: parsedUrl.toString(),
        imageSource: 'manual',
        imageAttribution: 'Uploaded/configured by store staff',
        imageUpdatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(products.id, params.productId), eq(products.storeId, params.storeId)))
      .returning();

    if (!updated) throw new NotFoundError('Product not found');
    return updated;
  }

  async enrichMissingImagesForStore(storeId: string, limit = 10): Promise<number> {
    const missing = await this.db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.isActive, true)))
      .limit(50);

    let updatedCount = 0;
    for (const item of missing.slice(0, limit)) {
      try {
        const res = await this.resolveProductImage({ storeId, productId: item.id });
        if (res.imageUrl && !res.cached) updatedCount += 1;
      } catch (err) {
        this.logger.warn({ err, productId: item.id }, 'Image enrichment skipped for product');
      }
    }
    return updatedCount;
  }

  private async lookupOpenFoodFactsByBarcode(
    barcode: string,
  ): Promise<Omit<ProductImageMatch, 'cached'> | null> {
    try {
      const res = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
        {
          headers: { 'User-Agent': 'DukaanMitra/1.0 (hackathon-kirana-app)' },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { status?: number; product?: OffProduct };
      const img = data.product?.image_front_url ?? data.product?.image_url;
      if (data.status === 1 && img) {
        return {
          imageUrl: img,
          imageSource: 'openfoodfacts',
          imageAttribution: 'Open Food Facts (ODbL)',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private async lookupOpenFoodFactsBySearch(params: {
    name: string;
    brand: string | null;
    packSize: string | null;
  }): Promise<Omit<ProductImageMatch, 'cached'> | null> {
    try {
      const searchTerms = [params.brand, params.name].filter(Boolean).join(' ');
      const url = new URL('https://world.openfoodfacts.org/cgi/search.pl');
      url.searchParams.set('search_terms', searchTerms);
      url.searchParams.set('search_simple', '1');
      url.searchParams.set('action', 'process');
      url.searchParams.set('json', '1');
      url.searchParams.set('page_size', '6');

      const res = await fetch(url.toString(), {
        headers: { 'User-Agent': 'DukaanMitra/1.0 (hackathon-kirana-app)' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;

      const data = (await res.json()) as { products?: OffProduct[] };
      const candidates = data.products ?? [];
      const brandLower = (params.brand ?? '').toLowerCase();
      const nameTokens = params.name
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 3);

      let bestImg: string | null = null;
      let bestScore = 0;

      for (const c of candidates) {
        const img = c.image_front_url ?? c.image_url;
        if (!img) continue;

        const cName = (c.product_name ?? '').toLowerCase();
        const cBrand = (c.brands ?? '').toLowerCase();

        // Prevent cross-brand mismatch when brand is known
        if (brandLower && cBrand && !cBrand.includes(brandLower) && !cName.includes(brandLower)) {
          continue;
        }

        let score = 0;
        if (brandLower && (cBrand.includes(brandLower) || cName.includes(brandLower))) {
          score += 50;
        }
        for (const tok of nameTokens) {
          if (cName.includes(tok)) score += 15;
        }

        if (score > bestScore && score >= 30) {
          bestScore = score;
          bestImg = img;
        }
      }

      if (!bestImg) return null;
      return {
        imageUrl: bestImg,
        imageSource: 'openfoodfacts',
        imageAttribution: 'Open Food Facts (ODbL)',
      };
    } catch {
      return null;
    }
  }

  private async lookupPexels(
    categoryName: string,
    productName: string,
  ): Promise<Omit<ProductImageMatch, 'cached'> | null> {
    if (!this.config.pexelsApiKey) return null;
    try {
      const q = `${categoryName} ${productName}`.slice(0, 60);
      const res = await fetch(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=1`,
        {
          headers: { Authorization: this.config.pexelsApiKey },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        photos?: Array<{ src?: { medium?: string }; photographer?: string }>;
      };
      const photo = data.photos?.[0];
      if (!photo?.src?.medium) return null;
      return {
        imageUrl: photo.src.medium,
        imageSource: 'pexels',
        imageAttribution: photo.photographer ? `Photo by ${photo.photographer} on Pexels` : 'Pexels',
      };
    } catch {
      return null;
    }
  }

  private async lookupUnsplash(
    categoryName: string,
    productName: string,
  ): Promise<Omit<ProductImageMatch, 'cached'> | null> {
    if (!this.config.unsplashAccessKey) return null;
    try {
      const q = `${categoryName} ${productName}`.slice(0, 60);
      const res = await fetch(
        `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=1`,
        {
          headers: { Authorization: `Client-ID ${this.config.unsplashAccessKey}` },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        results?: Array<{ urls?: { small?: string }; user?: { name?: string } }>;
      };
      const photo = data.results?.[0];
      if (!photo?.urls?.small) return null;
      return {
        imageUrl: photo.urls.small,
        imageSource: 'unsplash',
        imageAttribution: photo.user?.name ? `Photo by ${photo.user.name} on Unsplash` : 'Unsplash',
      };
    } catch {
      return null;
    }
  }
}
