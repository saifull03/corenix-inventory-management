import { unstable_cache } from 'next/cache';
import { query, queryOne } from './db';
import { getProductOptions } from './product-options';
import { getApprovedReviews, getReviewSummary } from './reviews';

// Server-side data cache for the storefront's heaviest read queries.
// Repeat visits within the TTL are served from the cache instead of
// hitting Neon again; admin edits become visible within ~2 minutes.
// Only plain DB rows are cached — nothing per-visitor lives here.

export const getProductPageData = unstable_cache(
  async (slug: string) => {
    const product = await queryOne<any>(
      `SELECT p.*,
              b.name as brand_name, b.slug as brand_slug,
              c.name as category_name, c.slug as category_slug,
              pd.overview, pd.key_features_json, pd.what_in_box, pd.warranty_info, pd.faq_json,
              pi.image_url as primary_image
       FROM products p
       JOIN brands b ON p.brand_id = b.id
       JOIN categories c ON p.category_id = c.id
       LEFT JOIN product_descriptions pd ON p.id = pd.product_id
       LEFT JOIN product_images pi ON p.id = pi.product_id AND pi.is_primary = 1
       WHERE p.slug = ? AND p.status = 'published'`,
      [slug]
    );
    if (!product) return null;

    const [allImages, specs, inventory, productOptions, reviewSummary, approvedReviews, rawRelated] =
      await Promise.all([
        query<any[]>(
          `SELECT image_url, alt_text, is_primary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, id ASC`,
          [product.id]
        ),
        query<any[]>(
          `SELECT ps.id, ps.attribute_id, ps.attribute_value, ps.custom_label,
                  a.name as attribute_name, a.code as attribute_code,
                  ag.name as group_name
           FROM product_specifications ps
           JOIN attributes a ON ps.attribute_id = a.id
           LEFT JOIN attribute_groups ag ON a.group_id = ag.id
           WHERE ps.product_id = ?
           ORDER BY ag.order_index ASC, ps.order_index ASC`,
          [product.id]
        ),
        query<any[]>(
          `SELECT inv.branch_id, b.name as branch_name, b.code as branch_code,
                  inv.quantity, inv.reserved_qty, inv.rma_qty
           FROM inventory inv
           JOIN branches b ON inv.branch_id = b.id
           WHERE inv.product_id = ?
           ORDER BY b.type = 'shop' DESC, b.name ASC`,
          [product.id]
        ),
        getProductOptions(product.id).catch(() => []),
        getReviewSummary(product.id).catch(() => ({ count: 0, average: 0 })),
        getApprovedReviews(product.id).catch(() => []),
        query<any[]>(
          `SELECT p.*,
                  b.name as brand_name, b.slug as brand_slug,
                  c.name as category_name, c.slug as category_slug,
                  (SELECT image_url FROM product_images WHERE product_id = p.id AND is_primary = 1 LIMIT 1) as primary_image,
                  (SELECT SUM(quantity - reserved_qty) FROM inventory WHERE product_id = p.id) as total_stock
           FROM products p
           JOIN brands b ON p.brand_id = b.id
           JOIN categories c ON p.category_id = c.id
           WHERE p.category_id = ? AND p.id != ? AND p.status = 'published'
           LIMIT 4`,
          [product.category_id, product.id]
        ),
      ]);

    return { product, allImages, specs, inventory, productOptions, reviewSummary, approvedReviews, rawRelated };
  },
  ['product-page-data-v1'],
  { revalidate: 120, tags: ['storefront-products'] }
);

export const getProductMeta = unstable_cache(
  async (slug: string) => {
    return queryOne<any>(
      `SELECT p.name, p.slug, b.name as brand_name,
              ps.meta_title, ps.meta_desc, ps.canonical_url, ps.og_title, ps.og_desc, ps.og_image,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id AND pi.is_primary = 1 LIMIT 1) as primary_image
       FROM products p
       JOIN brands b ON p.brand_id = b.id
       LEFT JOIN product_seo ps ON p.id = ps.product_id
       WHERE p.slug = ? AND p.status = 'published'`,
      [slug]
    );
  },
  ['product-meta-v1'],
  { revalidate: 120, tags: ['storefront-products'] }
);

export const getCategoryFacets = unstable_cache(
  async (treeRootId: number) => {
    return query<any[]>(
      `SELECT a.code as code, a.name as name, ps.attribute_value as value, COUNT(DISTINCT ps.product_id) as n
       FROM product_specifications ps
       JOIN attributes a ON a.id = ps.attribute_id
       JOIN products p ON p.id = ps.product_id
       WHERE p.status = 'published' AND p.category_id IN (
         WITH RECURSIVE cat_tree AS (
           SELECT id FROM categories WHERE id = ?
           UNION ALL
           SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
         )
         SELECT id FROM cat_tree
       )
       GROUP BY a.code, a.name, ps.attribute_value`,
      [treeRootId]
    );
  },
  ['category-facets-v1'],
  { revalidate: 120, tags: ['storefront-categories'] }
);

export const getCategoryAvailability = unstable_cache(
  async (treeRootId: number) => {
    return query<any[]>(
      `SELECT p.stock_status as stock_status,
              (SELECT COALESCE(SUM(quantity - reserved_qty), 0) FROM inventory WHERE product_id = p.id) as stock,
              COUNT(*) as n
       FROM products p
       WHERE p.status = 'published' AND p.category_id IN (
         WITH RECURSIVE cat_tree AS (
           SELECT id FROM categories WHERE id = ?
           UNION ALL
           SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
         )
         SELECT id FROM cat_tree
       )
       GROUP BY p.stock_status, stock`,
      [treeRootId]
    );
  },
  ['category-availability-v1'],
  { revalidate: 120, tags: ['storefront-categories'] }
);

export const getCategorySidebar = unstable_cache(
  async (treeRootId: number, categoryId: number) => {
    const [availableBrands, priceBounds, subcategories] = await Promise.all([
      query<any[]>(
        `SELECT b.id, b.name, b.slug, COUNT(DISTINCT p.id) as product_count
         FROM products p
         JOIN brands b ON p.brand_id = b.id
         WHERE p.category_id IN (
           WITH RECURSIVE cat_tree AS (
             SELECT id FROM categories WHERE id = ?
             UNION ALL
             SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
           )
           SELECT id FROM cat_tree
         ) AND p.status = 'published'
         GROUP BY b.id, b.name, b.slug
         ORDER BY b.name ASC`,
        [treeRootId]
      ),
      queryOne<any>(
        `SELECT COUNT(*) as n, MIN(CASE WHEN p.discount_price > 0 AND p.discount_price < p.selling_price THEN p.discount_price ELSE p.selling_price END) as lo,
                MAX(CASE WHEN p.discount_price > 0 AND p.discount_price < p.selling_price THEN p.discount_price ELSE p.selling_price END) as hi
         FROM products p
         WHERE p.status = 'published' AND p.selling_price > 0 AND p.category_id IN (
           WITH RECURSIVE cat_tree AS (
             SELECT id FROM categories WHERE id = ?
             UNION ALL
             SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
           )
           SELECT id FROM cat_tree
         )`,
        [treeRootId]
      ),
      query<any[]>(
        `SELECT id, name, slug FROM categories WHERE parent_id = ? AND is_active = 1 ORDER BY order_index ASC, name ASC`,
        [categoryId]
      ),
    ]);
    return { availableBrands, priceBounds, subcategories };
  },
  ['category-sidebar-v1'],
  { revalidate: 120, tags: ['storefront-categories'] }
);
