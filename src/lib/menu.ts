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
    const brandRows = await query<any[]>(`SELECT name, slug FROM brands WHERE is_active = 1`);
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const brandByName = new Map<string, string>();
    for (const b of brandRows || []) brandByName.set(norm(b.name), b.slug);

    const tops = (rows || []).filter((c) => !c.parent_id && Number(c.is_featured ?? 1) === 1);
    const tree: TopCategory[] = tops.map((top) => {
      const subs = (rows || [])
        .filter((c) => c.parent_id === top.id)
        .map((s) => {
          const children = (rows || [])
            .filter((c) => c.parent_id === s.id)
            .map((ch) => {
              const brandSlug = brandByName.get(norm(ch.name));
              return {
                name: ch.name,
                slug: ch.slug,
                href: brandSlug ? `/categories/${s.slug}?brand=${brandSlug}` : `/categories/${ch.slug}`,
              };
            });
          return { name: s.name, slug: s.slug, children };
        });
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
