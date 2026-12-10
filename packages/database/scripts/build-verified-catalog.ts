import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

interface CatalogSeedEntry {
  sku: string;
  categorySlug: string;
  categoryName: string;
  name: string;
  brand: string;
  description: string;
  unit: 'piece' | 'packet' | 'gram' | 'kilogram' | 'millilitre' | 'litre';
  packSize: string;
  pricePaise: number;
  costPricePaise: number;
  gstRateBps: number;
  stockQty: number;
  reorderLevel: number;
  targetStockQty: number;
  supplierGroup: 'metro' | 'dairy' | 'fmcg';
  offQuery: string;
  aliases: string[];
  imageUrl?: string;
  imageUrls?: string[];
  barcode?: string;
}

const CATALOG_SPEC: CatalogSeedEntry[] = [
  // 1. Instant Noodles & Pasta (5)
  { sku: 'DM-NOOD-001', categorySlug: 'noodles-instant', categoryName: 'Instant Noodles & Pasta', name: 'Maggi 2-Minute Masala Noodles', brand: 'Nestle', description: 'Classic 2-minute masala instant noodles', unit: 'packet', packSize: '70g', pricePaise: 1400, costPricePaise: 1180, gstRateBps: 1200, stockQty: 48, reorderLevel: 5, targetStockQty: 60, supplierGroup: 'fmcg', offQuery: 'Maggi masala noodles', aliases: ['maggi', 'maggie', 'noodles'] },
  { sku: 'DM-NOOD-002', categorySlug: 'noodles-instant', categoryName: 'Instant Noodles & Pasta', name: 'Yippee Magic Masala Noodles', brand: 'Sunfeast', description: 'Long non-sticky masala instant noodles', unit: 'packet', packSize: '70g', pricePaise: 1400, costPricePaise: 1180, gstRateBps: 1200, stockQty: 32, reorderLevel: 5, targetStockQty: 45, supplierGroup: 'fmcg', offQuery: 'Yippee magic masala', aliases: ['yippee', 'sunfeast noodles'] },
  { sku: 'DM-NOOD-003', categorySlug: 'noodles-instant', categoryName: 'Instant Noodles & Pasta', name: 'Maggi Atta Masala Noodles', brand: 'Nestle', description: 'Whole wheat atta masala noodles', unit: 'packet', packSize: '72.5g', pricePaise: 2500, costPricePaise: 2100, gstRateBps: 1200, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Maggi atta noodles', aliases: ['atta maggi', 'nutri licious'] },
  { sku: 'DM-NOOD-004', categorySlug: 'noodles-instant', categoryName: 'Instant Noodles & Pasta', name: 'Top Ramen Curry Noodles', brand: 'Nissin', description: 'Savory curry flavoured instant noodles', unit: 'packet', packSize: '70g', pricePaise: 1500, costPricePaise: 1250, gstRateBps: 1200, stockQty: 24, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'fmcg', offQuery: 'Top Ramen curry noodles', aliases: ['top ramen', 'curry noodles'] },
  { sku: 'DM-NOOD-005', categorySlug: 'noodles-instant', categoryName: 'Instant Noodles & Pasta', name: 'Chings Secret Schezwan Noodles', brand: 'Chings', description: 'Desi Chinese spicy Schezwan noodles', unit: 'packet', packSize: '60g', pricePaise: 1500, costPricePaise: 1250, gstRateBps: 1200, stockQty: 18, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Chings schezwan noodles', aliases: ['chings noodles', 'schezwan noodles'] },
  { sku: 'DM-NOOD-006', categorySlug: 'noodles-instant', categoryName: 'Instant Noodles & Pasta', name: 'Sunfeast Yippee Pasta Treat Masala', brand: 'Sunfeast', description: 'Instant masala penne pasta', unit: 'packet', packSize: '65g', pricePaise: 3000, costPricePaise: 2550, gstRateBps: 1200, stockQty: 16, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Yippee pasta treat', aliases: ['yippee pasta', 'instant pasta'] },

  // 2. Biscuits & Cookies (10)
  { sku: 'DM-BISC-001', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Parle-G Gold Biscuits', brand: 'Parle', description: 'Rich glucose biscuits with milk', unit: 'packet', packSize: '250g', pricePaise: 2500, costPricePaise: 2150, gstRateBps: 1800, stockQty: 30, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'fmcg', offQuery: 'Parle G biscuit', aliases: ['parle g gold', 'parle gold', 'parleg'] },
  { sku: 'DM-BISC-002', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Britannia Marie Gold Biscuit', brand: 'Britannia', description: 'Crisp light tea-time Marie biscuits', unit: 'packet', packSize: '250g', pricePaise: 3000, costPricePaise: 2550, gstRateBps: 1800, stockQty: 26, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'fmcg', offQuery: 'Britannia Marie Gold', aliases: ['marie gold', 'marie biscuit'] },
  { sku: 'DM-BISC-003', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Parle-G Original Glucose Biscuit', brand: 'Parle', description: 'India favourite original glucose biscuits', unit: 'packet', packSize: '200g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1800, stockQty: 45, reorderLevel: 5, targetStockQty: 60, supplierGroup: 'fmcg', offQuery: 'Parle G', aliases: ['parle g', 'parle-g', 'glucose biscuit'] },
  { sku: 'DM-BISC-004', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Britannia Good Day Cashew', brand: 'Britannia', description: 'Butter cookies with cashew bits', unit: 'packet', packSize: '100g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1800, stockQty: 34, reorderLevel: 5, targetStockQty: 45, supplierGroup: 'fmcg', offQuery: 'Britannia Good Day', aliases: ['good day', 'goodday cashew'] },
  { sku: 'DM-BISC-005', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Parle Hide & Seek Chocolate Chip Biscuit', brand: 'Parle', description: 'Moulded chocolate chip cookies', unit: 'packet', packSize: '100g', pricePaise: 3000, costPricePaise: 2550, gstRateBps: 1800, stockQty: 0, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Parle Hide and Seek', aliases: ['hide and seek', 'hide & seek'] },
  { sku: 'DM-BISC-006', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Britannia Bourbon Chocolate Biscuit', brand: 'Britannia', description: 'Chocolate cream sandwich biscuit with sugar crystals', unit: 'packet', packSize: '120g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1800, stockQty: 28, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'fmcg', offQuery: 'Britannia Bourbon', aliases: ['bourbon', 'chocolate biscuit'] },
  { sku: 'DM-BISC-007', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Cadbury Oreo Vanilla Creme', brand: 'Cadbury', description: 'Chocolate wafers with vanilla creme', unit: 'packet', packSize: '120g', pricePaise: 3500, costPricePaise: 2950, gstRateBps: 1800, stockQty: 24, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'fmcg', offQuery: 'Oreo biscuit', aliases: ['oreo', 'oreo vanilla'] },
  { sku: 'DM-BISC-008', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Sunfeast Dark Fantasy Choco Fills', brand: 'Sunfeast', description: 'Molten chocolate filled luxury cookies', unit: 'packet', packSize: '75g', pricePaise: 4000, costPricePaise: 3400, gstRateBps: 1800, stockQty: 18, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Dark Fantasy Choco Fills', aliases: ['dark fantasy', 'choco fills'] },
  { sku: 'DM-BISC-009', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Parle Monaco Classic Salted', brand: 'Parle', description: 'Light crispy salted crackers', unit: 'packet', packSize: '150g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1800, stockQty: 30, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'fmcg', offQuery: 'Parle Monaco', aliases: ['monaco', 'salted biscuit'] },
  { sku: 'DM-BISC-010', categorySlug: 'biscuits-cookies', categoryName: 'Biscuits & Cookies', name: 'Britannia NutriChoice Digestive', brand: 'Britannia', description: 'High-fibre whole wheat digestive biscuits', unit: 'packet', packSize: '200g', pricePaise: 4500, costPricePaise: 3800, gstRateBps: 1800, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'NutriChoice Digestive', aliases: ['digestive biscuit', 'nutrichoice'] },

  // 3. Snacks & Namkeen (8)
  { sku: 'DM-SNCK-001', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Haldiram Aloo Bhujia', brand: 'Haldiram', description: 'Crispy spiced potato and gram flour sev', unit: 'packet', packSize: '200g', pricePaise: 5500, costPricePaise: 4650, gstRateBps: 1200, stockQty: 18, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Haldiram Aloo Bhujia', aliases: ['bhujia', 'aloo bhujia', 'namkeen'] },
  { sku: 'DM-SNCK-002', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Haldiram Khatta Meetha', brand: 'Haldiram', description: 'Sweet and tangy Indian namkeen mix', unit: 'packet', packSize: '200g', pricePaise: 5500, costPricePaise: 4650, gstRateBps: 1200, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Haldiram Khatta Meetha', aliases: ['khatta meetha', 'haldiram mixture'] },
  { sku: 'DM-SNCK-003', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Lays Classic Salted Potato Chips', brand: 'Lays', description: 'Thin crispy classic salted potato chips', unit: 'packet', packSize: '50g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1200, stockQty: 40, reorderLevel: 5, targetStockQty: 50, supplierGroup: 'fmcg', offQuery: 'Lays Classic Salted', aliases: ['lays', 'lays salted', 'chips'] },
  { sku: 'DM-SNCK-004', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Lays India Magic Masala Chips', brand: 'Lays', description: 'Desi masala flavoured potato chips', unit: 'packet', packSize: '50g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1200, stockQty: 42, reorderLevel: 5, targetStockQty: 55, supplierGroup: 'fmcg', offQuery: 'Lays Magic Masala', aliases: ['blue lays', 'magic masala lays'] },
  { sku: 'DM-SNCK-005', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Kurkure Masala Munch', brand: 'Kurkure', description: 'Crunchy corn puffs with tangy Indian spices', unit: 'packet', packSize: '75g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1200, stockQty: 36, reorderLevel: 5, targetStockQty: 50, supplierGroup: 'fmcg', offQuery: 'Kurkure Masala Munch', aliases: ['kurkure', 'masala munch'] },
  { sku: 'DM-SNCK-006', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Bikaji Bikaneri Bhujia', brand: 'Bikaji', description: 'Authentic spicy moth bean Bikaneri bhujia', unit: 'packet', packSize: '200g', pricePaise: 5800, costPricePaise: 4900, gstRateBps: 1200, stockQty: 16, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Bikaji Bikaneri Bhujia', aliases: ['bikaneri bhujia', 'bikaji'] },
  { sku: 'DM-SNCK-007', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Bingo Mad Angles Achaari Masti', brand: 'Bingo', description: 'Crispy triangular corn chips with pickle spice', unit: 'packet', packSize: '66g', pricePaise: 2000, costPricePaise: 1700, gstRateBps: 1200, stockQty: 28, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'fmcg', offQuery: 'Bingo Mad Angles', aliases: ['mad angles', 'bingo chips'] },
  { sku: 'DM-SNCK-008', categorySlug: 'snacks-namkeen', categoryName: 'Snacks & Namkeen', name: 'Act II Golden Sizzle Popcorn', brand: 'Act II', description: 'Ready-to-cook buttery microwave/pan popcorn', unit: 'packet', packSize: '90g', pricePaise: 3500, costPricePaise: 2950, gstRateBps: 1800, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Act II Popcorn', aliases: ['popcorn', 'act 2 popcorn'] },

  // 4. Milk & Dairy (7)
  { sku: 'DM-DAIRY-001', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Amul Taaza Toned Milk', brand: 'Amul', description: 'Fresh pasteurised toned milk pouch', unit: 'litre', packSize: '1L', pricePaise: 5400, costPricePaise: 4900, gstRateBps: 0, stockQty: 30, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'dairy', offQuery: 'Amul Taaza Milk', aliases: ['doodh', 'milk', 'amul milk', 'taaza'] },
  { sku: 'DM-DAIRY-002', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Mother Dairy Full Cream Milk', brand: 'Mother Dairy', description: 'Rich creamy full cream fresh milk', unit: 'litre', packSize: '1L', pricePaise: 6600, costPricePaise: 6000, gstRateBps: 0, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'dairy', offQuery: 'Mother Dairy Milk', aliases: ['mother dairy doodh', 'full cream milk'] },
  { sku: 'DM-DAIRY-003', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Amul Pasteurised Butter', brand: 'Amul', description: 'Classic salted table butter', unit: 'packet', packSize: '100g', pricePaise: 5600, costPricePaise: 4900, gstRateBps: 1200, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'dairy', offQuery: 'Amul Butter', aliases: ['makhan', 'butter', 'amul butter'] },
  { sku: 'DM-DAIRY-004', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Harvest Gold Brown Bread', brand: 'Harvest Gold', description: 'Soft whole wheat brown sandwich bread', unit: 'packet', packSize: '400g', pricePaise: 4500, costPricePaise: 3900, gstRateBps: 0, stockQty: 14, reorderLevel: 5, targetStockQty: 20, supplierGroup: 'dairy', offQuery: 'Brown Bread', aliases: ['bread', 'brown bread', 'harvest bread'] },
  { sku: 'DM-DAIRY-005', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Amul Masti Dahi Cup', brand: 'Amul', description: 'Thick creamy fresh curd', unit: 'piece', packSize: '400g', pricePaise: 3500, costPricePaise: 3000, gstRateBps: 0, stockQty: 18, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'dairy', offQuery: 'Amul Dahi', aliases: ['dahi', 'curd', 'amul dahi'] },
  { sku: 'DM-DAIRY-006', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Amul Fresh Malai Paneer', brand: 'Amul', description: 'Soft fresh cottage cheese block', unit: 'packet', packSize: '200g', pricePaise: 9000, costPricePaise: 7800, gstRateBps: 0, stockQty: 15, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'dairy', offQuery: 'Amul Paneer', aliases: ['paneer', 'malai paneer'] },
  { sku: 'DM-DAIRY-007', categorySlug: 'dairy-bread', categoryName: 'Milk & Dairy', name: 'Amul Cheese Slices', brand: 'Amul', description: 'Processed cheddar cheese slices 10 pack', unit: 'packet', packSize: '200g', pricePaise: 14000, costPricePaise: 12200, gstRateBps: 1200, stockQty: 12, reorderLevel: 5, targetStockQty: 20, supplierGroup: 'dairy', offQuery: 'Amul Cheese Slices', aliases: ['cheese', 'cheese slice'] },

  // 5. Rice & Grains (6)
  { sku: 'DM-RICE-001', categorySlug: 'rice-grains', categoryName: 'Rice & Grains', name: 'India Gate Basmati Rice Classic', brand: 'India Gate', description: 'Aged long-grain aromatic basmati rice', unit: 'kilogram', packSize: '1kg', pricePaise: 13500, costPricePaise: 11500, gstRateBps: 500, stockQty: 25, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'metro', offQuery: 'India Gate Basmati Rice', aliases: ['basmati rice', 'chawal', 'india gate'] },
  { sku: 'DM-RICE-002', categorySlug: 'rice-grains', categoryName: 'Rice & Grains', name: 'Daawat Rozana Super Basmati Rice', brand: 'Daawat', description: 'Everyday medium-grain basmati rice', unit: 'kilogram', packSize: '1kg', pricePaise: 9800, costPricePaise: 8300, gstRateBps: 500, stockQty: 28, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'metro', offQuery: 'Daawat Basmati Rice', aliases: ['daawat rice', 'rozana chawal'] },
  { sku: 'DM-RICE-003', categorySlug: 'rice-grains', categoryName: 'Rice & Grains', name: 'Fortune Sona Masoori Rice', brand: 'Fortune', description: 'Lightweight daily steam Sona Masoori rice', unit: 'kilogram', packSize: '5kg', pricePaise: 32500, costPricePaise: 27800, gstRateBps: 500, stockQty: 16, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'metro', offQuery: 'Sona Masoori Rice', aliases: ['sona masoori', 'south indian rice'] },
  { sku: 'DM-RICE-004', categorySlug: 'rice-grains', categoryName: 'Rice & Grains', name: 'Rajdhani Poha Flattened Rice', brand: 'Rajdhani', description: 'Thick flattened rice poha for breakfast', unit: 'packet', packSize: '500g', pricePaise: 4200, costPricePaise: 3500, gstRateBps: 0, stockQty: 24, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'metro', offQuery: 'Poha flattened rice', aliases: ['poha', 'chivda'] },
  { sku: 'DM-RICE-005', categorySlug: 'rice-grains', categoryName: 'Rice & Grains', name: 'Tata Sampann Kabuli Chana', brand: 'Tata Sampann', description: 'Unpolished large white chickpeas', unit: 'packet', packSize: '500g', pricePaise: 8800, costPricePaise: 7400, gstRateBps: 0, stockQty: 18, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'metro', offQuery: 'Kabuli Chana', aliases: ['chole', 'kabuli chana'] },
  { sku: 'DM-RICE-006', categorySlug: 'rice-grains', categoryName: 'Rice & Grains', name: 'Tata Sampann Rajma Chitra', brand: 'Tata Sampann', description: 'Unpolished Chitra kidney beans', unit: 'packet', packSize: '500g', pricePaise: 9200, costPricePaise: 7800, gstRateBps: 0, stockQty: 16, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'metro', offQuery: 'Rajma beans', aliases: ['rajma', 'kidney beans'] },

  // 6. Atta & Flour (5)
  { sku: 'DM-ATTA-001', categorySlug: 'atta-flour', categoryName: 'Atta & Flour', name: 'Aashirvaad Shudh Chakki Atta', brand: 'Aashirvaad', description: '100% MP Sharbati whole wheat chakki atta', unit: 'kilogram', packSize: '5kg', pricePaise: 24500, costPricePaise: 21000, gstRateBps: 0, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Aashirvaad Atta', aliases: ['atta', 'aata', 'wheat flour'] },
  { sku: 'DM-ATTA-002', categorySlug: 'atta-flour', categoryName: 'Atta & Flour', name: 'Pillsbury Chakki Fresh Atta', brand: 'Pillsbury', description: 'Soft rotis whole wheat flour', unit: 'kilogram', packSize: '5kg', pricePaise: 24000, costPricePaise: 20500, gstRateBps: 0, stockQty: 15, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'metro', offQuery: 'Pillsbury Atta', aliases: ['pillsbury atta', 'chakki atta'] },
  { sku: 'DM-ATTA-003', categorySlug: 'atta-flour', categoryName: 'Atta & Flour', name: 'Fortune Besan Gram Flour', brand: 'Fortune', description: '100% chana dal fine besan flour', unit: 'packet', packSize: '500g', pricePaise: 5800, costPricePaise: 4900, gstRateBps: 0, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Fortune Besan', aliases: ['besan', 'gram flour'] },
  { sku: 'DM-ATTA-004', categorySlug: 'atta-flour', categoryName: 'Atta & Flour', name: 'Rajdhani Sooji Rava', brand: 'Rajdhani', description: 'Fine semolina rava for halwa and upma', unit: 'packet', packSize: '500g', pricePaise: 3400, costPricePaise: 2800, gstRateBps: 0, stockQty: 24, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Sooji rava', aliases: ['sooji', 'suji', 'rava'] },
  { sku: 'DM-ATTA-005', categorySlug: 'atta-flour', categoryName: 'Atta & Flour', name: 'Rajdhani Maida Refined Flour', brand: 'Rajdhani', description: 'Fine white all-purpose baking & cooking flour', unit: 'packet', packSize: '500g', pricePaise: 3200, costPricePaise: 2650, gstRateBps: 0, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Maida flour', aliases: ['maida', 'refined flour'] },

  // 7. Pulses & Dals (5)
  { sku: 'DM-DAL-001', categorySlug: 'pulses-dals', categoryName: 'Pulses & Dals', name: 'Tata Sampann Toor Dal', brand: 'Tata Sampann', description: 'Unpolished protein-rich arhar toor dal', unit: 'kilogram', packSize: '1kg', pricePaise: 16500, costPricePaise: 14200, gstRateBps: 0, stockQty: 18, reorderLevel: 5, targetStockQty: 28, supplierGroup: 'metro', offQuery: 'Tata Sampann Toor Dal', aliases: ['toor dal', 'arhar dal', 'dal'] },
  { sku: 'DM-DAL-002', categorySlug: 'pulses-dals', categoryName: 'Pulses & Dals', name: 'Tata Sampann Moong Dal', brand: 'Tata Sampann', description: 'Unpolished split yellow moong dal', unit: 'kilogram', packSize: '1kg', pricePaise: 14800, costPricePaise: 12600, gstRateBps: 0, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Tata Sampann Moong Dal', aliases: ['moong dal', 'yellow dal'] },
  { sku: 'DM-DAL-003', categorySlug: 'pulses-dals', categoryName: 'Pulses & Dals', name: 'Tata Sampann Chana Dal', brand: 'Tata Sampann', description: 'Unpolished split Bengal gram dal', unit: 'kilogram', packSize: '1kg', pricePaise: 11800, costPricePaise: 9900, gstRateBps: 0, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Tata Sampann Chana Dal', aliases: ['chana dal'] },
  { sku: 'DM-DAL-004', categorySlug: 'pulses-dals', categoryName: 'Pulses & Dals', name: 'Tata Sampann Masoor Dal', brand: 'Tata Sampann', description: 'Unpolished red split masoor lentils', unit: 'kilogram', packSize: '1kg', pricePaise: 12800, costPricePaise: 10800, gstRateBps: 0, stockQty: 18, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'metro', offQuery: 'Masoor Dal', aliases: ['masoor dal', 'red lentil'] },
  { sku: 'DM-DAL-005', categorySlug: 'pulses-dals', categoryName: 'Pulses & Dals', name: 'Tata Sampann Urad Dal Whole', brand: 'Tata Sampann', description: 'Whole black urad for dal makhani', unit: 'packet', packSize: '500g', pricePaise: 8500, costPricePaise: 7200, gstRateBps: 0, stockQty: 14, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'metro', offQuery: 'Urad Dal', aliases: ['urad dal', 'kali dal'] },

  // 8. Cooking Oil & Ghee (6)
  { sku: 'DM-OIL-001', categorySlug: 'oil-ghee', categoryName: 'Cooking Oil & Ghee', name: 'Fortune Sunlite Refined Sunflower Oil', brand: 'Fortune', description: 'Light healthy refined sunflower cooking oil', unit: 'litre', packSize: '1L', pricePaise: 14500, costPricePaise: 12400, gstRateBps: 500, stockQty: 24, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'metro', offQuery: 'Fortune Sunflower Oil', aliases: ['tel', 'cooking oil', 'fortune oil'] },
  { sku: 'DM-OIL-002', categorySlug: 'oil-ghee', categoryName: 'Cooking Oil & Ghee', name: 'Saffola Gold Blended Cooking Oil', brand: 'Saffola', description: 'Heart-healthy rice bran & corn oil blend', unit: 'litre', packSize: '1L', pricePaise: 16500, costPricePaise: 14100, gstRateBps: 500, stockQty: 18, reorderLevel: 5, targetStockQty: 28, supplierGroup: 'metro', offQuery: 'Saffola Gold Oil', aliases: ['saffola oil', 'saffola gold'] },
  { sku: 'DM-OIL-003', categorySlug: 'oil-ghee', categoryName: 'Cooking Oil & Ghee', name: 'Fortune Kachi Ghani Mustard Oil', brand: 'Fortune', description: 'Pure cold-pressed mustard cooking oil', unit: 'litre', packSize: '1L', pricePaise: 16800, costPricePaise: 14400, gstRateBps: 500, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Fortune Mustard Oil', aliases: ['sarso tel', 'mustard oil'] },
  { sku: 'DM-OIL-004', categorySlug: 'oil-ghee', categoryName: 'Cooking Oil & Ghee', name: 'Dhara Groundnut Cooking Oil', brand: 'Dhara', description: 'Filtered aromatic peanut cooking oil', unit: 'litre', packSize: '1L', pricePaise: 18500, costPricePaise: 15800, gstRateBps: 500, stockQty: 14, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'metro', offQuery: 'Dhara Oil', aliases: ['groundnut oil', 'moongfali tel'] },
  { sku: 'DM-OIL-005', categorySlug: 'oil-ghee', categoryName: 'Cooking Oil & Ghee', name: 'Amul Pure Cow Ghee', brand: 'Amul', description: 'Granular aromatic pure cow ghee', unit: 'millilitre', packSize: '500ml', pricePaise: 32500, costPricePaise: 28500, gstRateBps: 1200, stockQty: 16, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'dairy', offQuery: 'Amul Ghee', aliases: ['ghee', 'amul ghee', 'cow ghee'] },
  { sku: 'DM-OIL-006', categorySlug: 'oil-ghee', categoryName: 'Cooking Oil & Ghee', name: 'Patanjali Cow Desi Ghee', brand: 'Patanjali', description: 'Traditional bilona cow desi ghee', unit: 'millilitre', packSize: '500ml', pricePaise: 31000, costPricePaise: 27000, gstRateBps: 1200, stockQty: 12, reorderLevel: 5, targetStockQty: 20, supplierGroup: 'metro', offQuery: 'Patanjali Ghee', aliases: ['patanjali ghee', 'desi ghee'] },

  // 9. Tea & Coffee (6)
  { sku: 'DM-TEA-001', categorySlug: 'tea-coffee', categoryName: 'Tea & Coffee', name: 'Tata Tea Gold', brand: 'Tata', description: 'Rich Assam CTC with 15% long tea leaves', unit: 'packet', packSize: '250g', pricePaise: 14500, costPricePaise: 12400, gstRateBps: 500, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Tata Tea Gold', aliases: ['chai patti', 'tea', 'tata tea'] },
  { sku: 'DM-TEA-002', categorySlug: 'tea-coffee', categoryName: 'Tea & Coffee', name: 'Brooke Bond Red Label Tea', brand: 'Brooke Bond', description: 'Strong rich taste Assam leaf tea', unit: 'packet', packSize: '250g', pricePaise: 13500, costPricePaise: 11500, gstRateBps: 500, stockQty: 24, reorderLevel: 5, targetStockQty: 32, supplierGroup: 'fmcg', offQuery: 'Red Label Tea', aliases: ['red label', 'chai'] },
  { sku: 'DM-TEA-003', categorySlug: 'tea-coffee', categoryName: 'Tea & Coffee', name: 'Taj Mahal Rich Tea', brand: 'Brooke Bond', description: 'Premium aromatic Darjeeling & Assam blend', unit: 'packet', packSize: '250g', pricePaise: 16500, costPricePaise: 14100, gstRateBps: 500, stockQty: 16, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Taj Mahal Tea', aliases: ['taj mahal chai', 'taj tea'] },
  { sku: 'DM-TEA-004', categorySlug: 'tea-coffee', categoryName: 'Tea & Coffee', name: 'Nescafe Classic Instant Coffee', brand: 'Nescafe', description: '100% pure roasted coffee beans jar', unit: 'piece', packSize: '50g', pricePaise: 17500, costPricePaise: 14900, gstRateBps: 1800, stockQty: 18, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Nescafe Classic', aliases: ['coffee', 'nescafe'] },
  { sku: 'DM-TEA-005', categorySlug: 'tea-coffee', categoryName: 'Tea & Coffee', name: 'Bru Instant Coffee', brand: 'Bru', description: 'Roasted coffee & chicory aromatic blend', unit: 'packet', packSize: '50g', pricePaise: 11500, costPricePaise: 9800, gstRateBps: 1800, stockQty: 20, reorderLevel: 5, targetStockQty: 28, supplierGroup: 'fmcg', offQuery: 'Bru Instant Coffee', aliases: ['bru', 'bru coffee'] },
  { sku: 'DM-TEA-006', categorySlug: 'tea-coffee', categoryName: 'Tea & Coffee', name: 'Cadbury Bournvita Health Drink', brand: 'Cadbury', description: 'Malted chocolate nutrition drink jar', unit: 'piece', packSize: '500g', pricePaise: 24500, costPricePaise: 21000, gstRateBps: 1800, stockQty: 14, reorderLevel: 5, targetStockQty: 22, supplierGroup: 'fmcg', offQuery: 'Bournvita', aliases: ['bournvita', 'milk drink'] },

  // 10. Packaged Beverages (7)
  { sku: 'DM-BEV-001', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Coca-Cola PET Bottle', brand: 'Coca-Cola', description: 'Chilled classic sparkling cola bottle', unit: 'millilitre', packSize: '750ml', pricePaise: 4000, costPricePaise: 3400, gstRateBps: 2800, stockQty: 28, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'fmcg', offQuery: 'Coca Cola', aliases: ['coke', 'cold drink', 'coca cola'] },
  { sku: 'DM-BEV-002', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Sprite Lemon-Lime Drink', brand: 'Coca-Cola', description: 'Crisp refreshing lemon-lime soda', unit: 'millilitre', packSize: '750ml', pricePaise: 4000, costPricePaise: 3400, gstRateBps: 2800, stockQty: 26, reorderLevel: 5, targetStockQty: 36, supplierGroup: 'fmcg', offQuery: 'Sprite', aliases: ['sprite', 'lemon drink'] },
  { sku: 'DM-BEV-003', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Thums Up Strong Cola', brand: 'Coca-Cola', description: 'Strong fizzy Indian cola drink', unit: 'millilitre', packSize: '750ml', pricePaise: 4000, costPricePaise: 3400, gstRateBps: 2800, stockQty: 24, reorderLevel: 5, targetStockQty: 36, supplierGroup: 'fmcg', offQuery: 'Thums Up', aliases: ['thums up', 'thumbs up'] },
  { sku: 'DM-BEV-004', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Parle Frooti Mango Drink', brand: 'Parle Agro', description: 'Classic juicy mango tetra pack', unit: 'millilitre', packSize: '200ml', pricePaise: 1000, costPricePaise: 820, gstRateBps: 1200, stockQty: 40, reorderLevel: 5, targetStockQty: 60, supplierGroup: 'fmcg', offQuery: 'Frooti mango', aliases: ['frooti', 'mango juice'] },
  { sku: 'DM-BEV-005', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Real Mixed Fruit Juice', brand: 'Dabur', description: 'Natural mixed fruit juice 1L tetra pack', unit: 'litre', packSize: '1L', pricePaise: 12000, costPricePaise: 10200, gstRateBps: 1200, stockQty: 16, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'fmcg', offQuery: 'Real fruit juice', aliases: ['real juice', 'mixed fruit juice'] },
  { sku: 'DM-BEV-006', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Bisleri Mineral Water', brand: 'Bisleri', description: 'Pure packaged drinking water bottle', unit: 'litre', packSize: '1L', pricePaise: 2000, costPricePaise: 1500, gstRateBps: 1800, stockQty: 48, reorderLevel: 5, targetStockQty: 60, supplierGroup: 'fmcg', offQuery: 'Bisleri water', aliases: ['water bottle', 'paani', 'bisleri'] },
  { sku: 'DM-BEV-007', categorySlug: 'beverages', categoryName: 'Packaged Beverages', name: 'Amul Kool Elaichi Milk', brand: 'Amul', description: 'Flavoured cardamom milk bottle', unit: 'millilitre', packSize: '180ml', pricePaise: 2500, costPricePaise: 2100, gstRateBps: 1200, stockQty: 24, reorderLevel: 5, targetStockQty: 36, supplierGroup: 'dairy', offQuery: 'Amul Kool', aliases: ['amul kool', 'elaichi milk'] },

  // 11. Spices & Masalas (7)
  { sku: 'DM-SPIC-001', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'MDH Deggi Mirch Powder', brand: 'MDH', description: 'Mild red chilli powder for rich colour', unit: 'packet', packSize: '100g', pricePaise: 8500, costPricePaise: 7200, gstRateBps: 500, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'MDH Deggi Mirch', aliases: ['mirch powder', 'deggi mirch', 'lal mirch'] },
  { sku: 'DM-SPIC-002', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'MDH Garam Masala', brand: 'MDH', description: 'Aromatic blend of roasted whole spices', unit: 'packet', packSize: '100g', pricePaise: 8800, costPricePaise: 7400, gstRateBps: 500, stockQty: 18, reorderLevel: 5, targetStockQty: 28, supplierGroup: 'fmcg', offQuery: 'MDH Garam Masala', aliases: ['garam masala', 'mdh masala'] },
  { sku: 'DM-SPIC-003', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'Everest Turmeric Haldi Powder', brand: 'Everest', description: 'Pure golden turmeric powder', unit: 'packet', packSize: '100g', pricePaise: 3800, costPricePaise: 3200, gstRateBps: 500, stockQty: 26, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'fmcg', offQuery: 'Everest Turmeric Powder', aliases: ['haldi', 'turmeric'] },
  { sku: 'DM-SPIC-004', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'Everest Coriander Dhaniya Powder', brand: 'Everest', description: 'Fragrant ground coriander spice', unit: 'packet', packSize: '100g', pricePaise: 3600, costPricePaise: 3000, gstRateBps: 500, stockQty: 24, reorderLevel: 5, targetStockQty: 35, supplierGroup: 'fmcg', offQuery: 'Everest Coriander Powder', aliases: ['dhaniya powder', 'coriander'] },
  { sku: 'DM-SPIC-005', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'Maggi Masala-ae-Magic', brand: 'Nestle', description: 'All-in-one vegetable flavouring spice mix', unit: 'packet', packSize: '72g', pricePaise: 6000, costPricePaise: 5100, gstRateBps: 1200, stockQty: 30, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'fmcg', offQuery: 'Maggi Masala ae Magic', aliases: ['maggi masala', 'masala magic'] },
  { sku: 'DM-SPIC-006', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'Everest Chole Masala', brand: 'Everest', description: 'Tangy North Indian chickpea curry spice', unit: 'packet', packSize: '100g', pricePaise: 7800, costPricePaise: 6600, gstRateBps: 500, stockQty: 16, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Everest Chole Masala', aliases: ['chole masala', 'chana masala'] },
  { sku: 'DM-SPIC-007', categorySlug: 'spices-masalas', categoryName: 'Spices & Masalas', name: 'Kissan Fresh Tomato Ketchup', brand: 'Kissan', description: '100% real tomato squeezy ketchup pouch', unit: 'packet', packSize: '950g', pricePaise: 12500, costPricePaise: 10600, gstRateBps: 1200, stockQty: 18, reorderLevel: 5, targetStockQty: 26, supplierGroup: 'fmcg', offQuery: 'Kissan Tomato Ketchup', aliases: ['ketchup', 'tomato sauce', 'kissan'] },

  // 12. Sugar & Salt (4)
  { sku: 'DM-SALT-001', categorySlug: 'sugar-salt', categoryName: 'Sugar & Salt', name: 'Tata Salt Iodised', brand: 'Tata', description: 'Vacuum evaporated pure iodised table salt', unit: 'kilogram', packSize: '1kg', pricePaise: 2800, costPricePaise: 2350, gstRateBps: 0, stockQty: 40, reorderLevel: 5, targetStockQty: 55, supplierGroup: 'metro', offQuery: 'Tata Salt', aliases: ['namak', 'salt', 'tata namak'] },
  { sku: 'DM-SALT-002', categorySlug: 'sugar-salt', categoryName: 'Sugar & Salt', name: 'Uttam Sulphurfree White Sugar', brand: 'Uttam', description: 'Clean crystal refined white sugar', unit: 'kilogram', packSize: '1kg', pricePaise: 5200, costPricePaise: 4400, gstRateBps: 500, stockQty: 32, reorderLevel: 5, targetStockQty: 45, supplierGroup: 'metro', offQuery: 'White Sugar', aliases: ['cheeni', 'chini', 'sugar'] },
  { sku: 'DM-SALT-003', categorySlug: 'sugar-salt', categoryName: 'Sugar & Salt', name: 'Tata Rock Salt Sendha Namak', brand: 'Tata', description: 'Pure pink fasting rock salt', unit: 'packet', packSize: '1kg', pricePaise: 11000, costPricePaise: 9300, gstRateBps: 0, stockQty: 15, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'metro', offQuery: 'Tata Rock Salt', aliases: ['sendha namak', 'rock salt'] },
  { sku: 'DM-SALT-004', categorySlug: 'sugar-salt', categoryName: 'Sugar & Salt', name: 'Organic Tattva Jaggery Powder', brand: 'Organic Tattva', description: 'Natural chemical-free gur jaggery powder', unit: 'packet', packSize: '500g', pricePaise: 6500, costPricePaise: 5500, gstRateBps: 0, stockQty: 14, reorderLevel: 5, targetStockQty: 22, supplierGroup: 'metro', offQuery: 'Jaggery powder', aliases: ['gud', 'gur', 'jaggery'] },

  // 13. Breakfast Products (5)
  { sku: 'DM-BKFT-001', categorySlug: 'breakfast', categoryName: 'Breakfast Products', name: 'Kelloggs Corn Flakes Original', brand: 'Kelloggs', description: 'Crispy golden toasted corn breakfast cereal', unit: 'packet', packSize: '250g', pricePaise: 11500, costPricePaise: 9800, gstRateBps: 1800, stockQty: 16, reorderLevel: 5, targetStockQty: 25, supplierGroup: 'fmcg', offQuery: 'Kelloggs Corn Flakes', aliases: ['corn flakes', 'kelloggs'] },
  { sku: 'DM-BKFT-002', categorySlug: 'breakfast', categoryName: 'Breakfast Products', name: 'Quaker Oats Rolled Oats', brand: 'Quaker', description: '100% wholegrain quick-cooking oats', unit: 'packet', packSize: '400g', pricePaise: 8500, costPricePaise: 7200, gstRateBps: 0, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Quaker Oats', aliases: ['oats', 'quaker oats'] },
  { sku: 'DM-BKFT-003', categorySlug: 'breakfast', categoryName: 'Breakfast Products', name: 'Kissan Mixed Fruit Jam', brand: 'Kissan', description: 'Sweet spreadable real fruit jam jar', unit: 'piece', packSize: '500g', pricePaise: 16500, costPricePaise: 14000, gstRateBps: 1200, stockQty: 14, reorderLevel: 5, targetStockQty: 22, supplierGroup: 'fmcg', offQuery: 'Kissan Jam', aliases: ['jam', 'fruit jam'] },
  { sku: 'DM-BKFT-004', categorySlug: 'breakfast', categoryName: 'Breakfast Products', name: 'Dabur Pure Honey', brand: 'Dabur', description: '100% pure natural honey squeezable bottle', unit: 'piece', packSize: '250g', pricePaise: 13500, costPricePaise: 11500, gstRateBps: 500, stockQty: 16, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'fmcg', offQuery: 'Dabur Honey', aliases: ['shahad', 'honey', 'dabur honey'] },
  { sku: 'DM-BKFT-005', categorySlug: 'breakfast', categoryName: 'Breakfast Products', name: 'Pintola All Natural Peanut Butter', brand: 'Pintola', description: 'Unsweetened high-protein creamy peanut butter', unit: 'piece', packSize: '350g', pricePaise: 17500, costPricePaise: 14900, gstRateBps: 1200, stockQty: 12, reorderLevel: 5, targetStockQty: 20, supplierGroup: 'fmcg', offQuery: 'Peanut Butter', aliases: ['peanut butter', 'pintola'] },

  // 14. Personal Care (6)
  { sku: 'DM-CARE-001', categorySlug: 'personal-care', categoryName: 'Personal Care', name: 'Colgate Strong Teeth Toothpaste', brand: 'Colgate', description: 'Calcium boost anticavity toothpaste', unit: 'piece', packSize: '100g', pricePaise: 6200, costPricePaise: 5200, gstRateBps: 1800, stockQty: 28, reorderLevel: 5, targetStockQty: 38, supplierGroup: 'fmcg', offQuery: 'Colgate Toothpaste', aliases: ['colgate', 'toothpaste', 'manjan'] },
  { sku: 'DM-CARE-002', categorySlug: 'personal-care', categoryName: 'Personal Care', name: 'Head & Shoulders Cool Menthol Shampoo', brand: 'Head & Shoulders', description: 'Anti-dandruff cooling menthol shampoo', unit: 'millilitre', packSize: '180ml', pricePaise: 19500, costPricePaise: 16500, gstRateBps: 1800, stockQty: 16, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'fmcg', offQuery: 'Head and Shoulders Shampoo', aliases: ['shampoo', 'head and shoulders'] },
  { sku: 'DM-CARE-003', categorySlug: 'personal-care', categoryName: 'Personal Care', name: 'Parachute Pure Coconut Hair Oil', brand: 'Parachute', description: '100% pure edible-grade coconut oil', unit: 'millilitre', packSize: '200ml', pricePaise: 8800, costPricePaise: 7400, gstRateBps: 1800, stockQty: 24, reorderLevel: 5, targetStockQty: 34, supplierGroup: 'fmcg', offQuery: 'Parachute Coconut Oil', aliases: ['coconut oil', 'nariyal tel'] },
  { sku: 'DM-CARE-004', categorySlug: 'personal-care', categoryName: 'Personal Care', name: 'Nivea Soft Light Moisturising Cream', brand: 'Nivea', description: 'Everyday vitamin E & jojoba light cream', unit: 'piece', packSize: '100ml', pricePaise: 18500, costPricePaise: 15700, gstRateBps: 1800, stockQty: 14, reorderLevel: 5, targetStockQty: 22, supplierGroup: 'fmcg', offQuery: 'Nivea Soft Cream', aliases: ['nivea', 'face cream'] },
  { sku: 'DM-CARE-005', categorySlug: 'personal-care', categoryName: 'Personal Care', name: 'Dabur Red Ayurvedic Toothpaste', brand: 'Dabur', description: 'Herbal clove & pudina dental care paste', unit: 'piece', packSize: '100g', pricePaise: 6000, costPricePaise: 5100, gstRateBps: 1800, stockQty: 22, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'fmcg', offQuery: 'Dabur Red Toothpaste', aliases: ['dabur red', 'herbal toothpaste'] },
  { sku: 'DM-CARE-006', categorySlug: 'personal-care', categoryName: 'Personal Care', name: 'Vaseline Intensive Care Lotion', brand: 'Vaseline', description: 'Deep restore dry skin body lotion', unit: 'millilitre', packSize: '100ml', pricePaise: 12000, costPricePaise: 10200, gstRateBps: 1800, stockQty: 16, reorderLevel: 5, targetStockQty: 24, supplierGroup: 'fmcg', offQuery: 'Vaseline Body Lotion', aliases: ['body lotion', 'vaseline'] },

  // 15. Soaps & Detergents (6)
  { sku: 'DM-SOAP-001', categorySlug: 'soaps-detergents', categoryName: 'Soaps & Detergents', name: 'Dettol Original Germ Protection Soap', brand: 'Dettol', description: 'Trusted pine-scented antibacterial bathing bar', unit: 'piece', packSize: '75g', pricePaise: 3600, costPricePaise: 3000, gstRateBps: 1800, stockQty: 30, reorderLevel: 5, targetStockQty: 40, supplierGroup: 'fmcg', offQuery: 'Dettol Soap', aliases: ['sabun', 'soap', 'dettol soap'] },
  { sku: 'DM-SOAP-002', categorySlug: 'soaps-detergents', categoryName: 'Soaps & Detergents', name: 'Dove Cream Beauty Bathing Bar', brand: 'Dove', description: '1/4 moisturising milk gentle bathing bar', unit: 'piece', packSize: '100g', pricePaise: 6200, costPricePaise: 5250, gstRateBps: 1800, stockQty: 24, reorderLevel: 5, targetStockQty: 34, supplierGroup: 'fmcg', offQuery: 'Dove Soap', aliases: ['dove soap', 'dove'] },
  { sku: 'DM-SOAP-003', categorySlug: 'soaps-detergents', categoryName: 'Soaps & Detergents', name: 'Surf Excel Quick Wash Detergent', brand: 'Surf Excel', description: 'Stain removal washing powder', unit: 'packet', packSize: '1kg', pricePaise: 14500, costPricePaise: 12200, gstRateBps: 1800, stockQty: 18, reorderLevel: 5, targetStockQty: 28, supplierGroup: 'metro', offQuery: 'Surf Excel Detergent', aliases: ['surf', 'detergent', 'washing powder'] },
  { sku: 'DM-SOAP-004', categorySlug: 'soaps-detergents', categoryName: 'Soaps & Detergents', name: 'Ariel Matic Front Load Detergent', brand: 'Ariel', description: 'High-efficiency washing machine detergent', unit: 'packet', packSize: '1kg', pricePaise: 22500, costPricePaise: 19000, gstRateBps: 1800, stockQty: 14, reorderLevel: 5, targetStockQty: 22, supplierGroup: 'metro', offQuery: 'Ariel Detergent', aliases: ['ariel', 'matic detergent'] },
  { sku: 'DM-SOAP-005', categorySlug: 'soaps-detergents', categoryName: 'Soaps & Detergents', name: 'Lifebuoy Total 10 Soap', brand: 'Lifebuoy', description: 'Active silver formula germ protection soap', unit: 'piece', packSize: '125g', pricePaise: 3800, costPricePaise: 3200, gstRateBps: 1800, stockQty: 32, reorderLevel: 5, targetStockQty: 45, supplierGroup: 'fmcg', offQuery: 'Lifebuoy Soap', aliases: ['lifebuoy', 'bath soap'] },
  { sku: 'DM-SOAP-006', categorySlug: 'soaps-detergents', categoryName: 'Soaps & Detergents', name: 'Lux Velvet Glow Soap', brand: 'Lux', description: 'Jasmine & vitamin E fragrant soap', unit: 'piece', packSize: '100g', pricePaise: 3800, costPricePaise: 3200, gstRateBps: 1800, stockQty: 26, reorderLevel: 5, targetStockQty: 36, supplierGroup: 'fmcg', offQuery: 'Lux Soap', aliases: ['lux', 'lux soap'] },

  // 16. Household Cleaning (6)
  { sku: 'DM-CLEN-001', categorySlug: 'household-cleaning', categoryName: 'Household Cleaning', name: 'Vim Dishwash Lemon Gel', brand: 'Vim', description: 'Concentrated lemon grease-cutting dishwash liquid', unit: 'millilitre', packSize: '500ml', pricePaise: 11500, costPricePaise: 9700, gstRateBps: 1800, stockQty: 22, reorderLevel: 5, targetStockQty: 32, supplierGroup: 'metro', offQuery: 'Vim Dishwash Gel', aliases: ['vim', 'dishwash', 'bartan liquid'] },
  { sku: 'DM-CLEN-002', categorySlug: 'household-cleaning', categoryName: 'Household Cleaning', name: 'Harpic Power Plus Toilet Cleaner', brand: 'Harpic', description: '10x better stain & germ removal cleaner', unit: 'millilitre', packSize: '500ml', pricePaise: 10500, costPricePaise: 8900, gstRateBps: 1800, stockQty: 20, reorderLevel: 5, targetStockQty: 30, supplierGroup: 'metro', offQuery: 'Harpic Toilet Cleaner', aliases: ['harpic', 'toilet cleaner'] },
  { sku: 'DM-CLEN-003', categorySlug: 'household-cleaning', categoryName: 'Household Cleaning', name: 'Lizol Citrus Floor Cleaner', brand: 'Lizol', description: 'Disinfectant surface & floor cleaner', unit: 'millilitre', packSize: '500ml', pricePaise: 11500, costPricePaise: 9800, gstRateBps: 1800, stockQty: 18, reorderLevel: 5, targetStockQty: 28, supplierGroup: 'metro', offQuery: 'Lizol Floor Cleaner', aliases: ['lizol', 'phenyl', 'floor cleaner'] },
  { sku: 'DM-CLEN-004', categorySlug: 'household-cleaning', categoryName: 'Household Cleaning', name: 'Colin Glass & Surface Cleaner', brand: 'Colin', description: 'Sparkling shine spray cleaner for glass', unit: 'millilitre', packSize: '500ml', pricePaise: 10500, costPricePaise: 8900, gstRateBps: 1800, stockQty: 14, reorderLevel: 5, targetStockQty: 22, supplierGroup: 'metro', offQuery: 'Colin Glass Cleaner', aliases: ['colin', 'glass cleaner'] },
  { sku: 'DM-CLEN-005', categorySlug: 'household-cleaning', categoryName: 'Household Cleaning', name: 'Dettol Antiseptic Disinfectant Liquid', brand: 'Dettol', description: 'Multi-purpose antiseptic & first-aid liquid', unit: 'millilitre', packSize: '250ml', pricePaise: 13500, costPricePaise: 11500, gstRateBps: 1200, stockQty: 18, reorderLevel: 5, targetStockQty: 26, supplierGroup: 'fmcg', offQuery: 'Dettol Antiseptic Liquid', aliases: ['dettol liquid', 'antiseptic'] },
  { sku: 'DM-CLEN-006', categorySlug: 'household-cleaning', categoryName: 'Household Cleaning', name: 'Good Knight Gold Flash Liquid Refill', brand: 'Good Knight', description: 'Mosquito repellent vaporizer refill', unit: 'piece', packSize: '45ml', pricePaise: 8200, costPricePaise: 6900, gstRateBps: 1800, stockQty: 24, reorderLevel: 5, targetStockQty: 34, supplierGroup: 'fmcg', offQuery: 'Good Knight', aliases: ['good knight', 'mosquito refill'] },
];

const CATEGORY_FALLBACK_QUERY: Record<string, string> = {
  'noodles-instant': 'instant noodles',
  'biscuits-cookies': 'chocolate biscuits',
  'snacks-namkeen': 'potato chips snack',
  'dairy-bread': 'milk bottle butter',
  'rice-grains': 'basmati rice grain',
  'atta-flour': 'wheat flour',
  'pulses-dals': 'lentils',
  'oil-ghee': 'olive oil bottle',
  'tea-coffee': 'tea cup',
  'beverages': 'soda bottle',
  'spices-masalas': 'turmeric',
  'sugar-salt': 'sugar',
  'breakfast': 'cornflakes',
  'personal-care': 'toothpaste',
  'soaps-detergents': 'soap',
  'household-cleaning': 'detergent',
};

async function verifyImageUrl(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'DukaanMitra-Catalog-Seeder/1.0 (https://dukaanmitra.local; hackathon@dukaanmitra.local)',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') ?? '';
    return ct.startsWith('image/');
  } catch {
    return false;
  }
}

async function fetchWikimediaImages(query: string): Promise<string[]> {
  try {
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      query,
    )}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime&format=json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'DukaanMitra-Catalog-Seeder/1.0 (hackathon@dukaanmitra.local)' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            imageinfo?: Array<{
              url?: string;
              mime?: string;
            }>;
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages ?? {});
    const urls: string[] = [];
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (
        info?.url &&
        info.mime &&
        (info.mime === 'image/jpeg' || info.mime === 'image/png' || info.mime === 'image/webp')
      ) {
        const cleanUrl = info.url.split('?')[0]!;
        if (!urls.includes(cleanUrl)) urls.push(cleanUrl);
      }
      if (urls.length >= 3) break;
    }
    return urls;
  } catch {
    return [];
  }
}

async function main() {
  console.log(`Building & verifying ${CATALOG_SPEC.length} kirana products from Wikimedia Commons...`);
  const results: CatalogSeedEntry[] = [];
  let verifiedCount = 0;

  // Pre-verify category-level fallback images once per category
  const categoryFallbackCache = new Map<string, string[]>();
  for (const [slug, q] of Object.entries(CATEGORY_FALLBACK_QUERY)) {
    const candidates = await fetchWikimediaImages(q);
    const verified: string[] = [];
    for (const u of candidates) {
      if (await verifyImageUrl(u)) verified.push(u);
      if (verified.length >= 2) break;
    }
    categoryFallbackCache.set(slug, verified);
    await new Promise((r) => setTimeout(r, 150));
  }
  console.log(`Verified category fallback sets: ${categoryFallbackCache.size}`);

  for (let i = 0; i < CATALOG_SPEC.length; i += 4) {
    const batch = CATALOG_SPEC.slice(i, i + 4);
    const resolvedBatch = await Promise.all(
      batch.map(async (item) => {
        const specificCandidates = await fetchWikimediaImages(item.offQuery);
        const verifiedSpecific: string[] = [];
        for (const u of specificCandidates) {
          if (await verifyImageUrl(u)) verifiedSpecific.push(u);
          if (verifiedSpecific.length >= 2) break;
        }
        const catFallbacks = categoryFallbackCache.get(item.categorySlug) ?? [];
        const combined = [...new Set([...verifiedSpecific, ...catFallbacks])].slice(0, 3);
        if (combined.length > 0) verifiedCount++;
        return {
          ...item,
          imageUrl: combined[0],
          imageUrls: combined,
        };
      }),
    );
    results.push(...resolvedBatch);
    await new Promise((r) => setTimeout(r, 150));
    if (results.length % 20 === 0 || results.length === CATALOG_SPEC.length) {
      console.log(`Processed ${results.length}/${CATALOG_SPEC.length} (verified images: ${verifiedCount})`);
    }
  }

  const outDir = resolve(import.meta.dirname, '../data');
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, 'products.json');
  writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
  console.log(`Wrote ${results.length} products to ${outPath} (${verifiedCount} with verified live images)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
