import { query } from '@/lib/db';
import type { TopCategory } from '@/lib/categories-data';

// The storefront mega menu is built from the categories managed in
// Admin → Categories — nothing is hardcoded. Top-level categories ticked
// "Featured" appear in the menu bar, their active subcategories form the
// dropdown, and the third-level flyout lists the brands that actually have
// published products in each subcategory (the Star Tech pattern).
let cache: { tree: TopCategory[]; at: number } | null = null;
const TTL_MS = 60_000;

export function invalidateMenuCache() {
  cache = null;
}

export async function getMenuTree(): Promise<TopCategory[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.tree;
  try {
    const rows = await query<any[]>(
      `SELECT id, name, slug, parent_id, is_featured FROM categories
       WHERE is_active = 1 ORDER BY order_index ASC, name ASC`
    );
    const brandRows = await query<any[]>(
      `SELECT DISTINCT p.category_id, b.name AS brand_name, b.slug AS brand_slug
       FROM products p JOIN brands b ON b.id = p.brand_id
       WHERE p.status = 'published'
       ORDER BY b.name ASC`
    );
    const brandsByCat = new Map<number, { name: string; slug: string }[]>();
    for (const r of brandRows || []) {
      const list = brandsByCat.get(r.category_id) || [];
      list.push({ name: r.brand_name, slug: r.brand_slug });
      brandsByCat.set(r.category_id, list);
    }

    const tops = (rows || []).filter((c) => !c.parent_id && Number(c.is_featured ?? 1) === 1);
    // is_featured is not selected above for brevity of the row type; fetch it:
    const tree: TopCategory[] = tops.map((top) => {
      const subs = (rows || [])
        .filter((c) => c.parent_id === top.id)
        .map((s) => ({
          name: s.name,
          slug: s.slug,
          children: brandsByCat.get(s.id) || [],
        }));
      const result: TopCategory = { name: top.name, slug: top.slug, items: subs };
      if (subs.length > 8) {
        const cols = subs.length > 14 ? 3 : 2;
        const per = Math.ceil(subs.length / cols);
        result.columns = Array.from({ length: cols }, (_, i) => subs.slice(i * per, (i + 1) * per)).filter((c) => c.length);
        result.isMultiColumn = true;
        delete result.items;
      }
      return result;
    });
    cache = { tree, at: Date.now() };
    return tree;
  } catch {
    return cache?.tree || [];
  }
}
