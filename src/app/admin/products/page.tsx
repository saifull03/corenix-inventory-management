import React from 'react';
import { query } from '@/lib/db';
import ProductsManager, { ProductItem } from '@/components/admin/ProductsManager';

export const dynamic = 'force-dynamic';

// The catalogue can hold thousands of products — shipping all of them in
// the page payload made Admin → Products slow to open. The server now
// renders only the first page (48 rows, slim columns); ProductsManager
// background-loads the full slim list from /api/products?fields=list so
// search, filters and bulk actions still work over the whole catalogue.
export default async function AdminProductsPage() {
  const products = await query<ProductItem[]>(
    `SELECT p.id, p.name, p.slug, p.sku, p.barcode, p.model, p.mpn,
            p.brand_id, p.category_id, p.purchase_cost, p.selling_price,
            p.discount_price, p.stock_status, p.status, p.is_featured,
            p.is_hot, p.is_new, p.is_sale, p.is_pc_builder, p.created_at,
            b.name as brand_name, c.name as category_name,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.id ASC LIMIT 1) as primary_image,
            (SELECT SUM(quantity) FROM inventory WHERE product_id = p.id) as total_stock,
            CASE WHEN pd.overview IS NULL OR LENGTH(TRIM(pd.overview)) = 0 THEN '' ELSE 'has-description' END as overview,
            pd.key_features_json,
            (SELECT COUNT(*) FROM product_specifications ps WHERE ps.product_id = p.id) as specification_count,
            seo.meta_title, seo.meta_desc, seo.focus_keyword
     FROM products p
     JOIN brands b ON p.brand_id = b.id
     JOIN categories c ON p.category_id = c.id
     LEFT JOIN product_descriptions pd ON pd.product_id = p.id
     LEFT JOIN product_seo seo ON seo.product_id = p.id
     WHERE p.status != 'archived'
     ORDER BY p.id DESC
     LIMIT 48`
  );

  return <ProductsManager initialProducts={products} />;
}
