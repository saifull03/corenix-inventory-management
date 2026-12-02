import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';

// Returns the spec field labels most used by products in a category, so the
// product form can offer proper input fields for categories that have no
// official spec template. Falls back to sibling categories (same parent)
// when the category itself has few products with specifications yet.
export async function GET(req: NextRequest) {
  const categoryId = Number(req.nextUrl.searchParams.get('category_id'));
  if (!categoryId) return NextResponse.json({ fields: [] });

  const fromCats = async (ids: number[]) => {
    if (!ids.length) return [] as any[];
    return query<any[]>(
      `SELECT ps.custom_label AS label, COUNT(*) AS uses
       FROM product_specifications ps
       JOIN products p ON p.id = ps.product_id
       WHERE p.category_id IN (${ids.map(() => '?').join(',')})
         AND ps.custom_label IS NOT NULL AND ps.custom_label <> ''
       GROUP BY ps.custom_label
       ORDER BY uses DESC
       LIMIT 30`,
      ids
    );
  };

  let rows = await fromCats([categoryId]);
  if (rows.length < 5) {
    const cat = await queryOne<any>('SELECT parent_id FROM categories WHERE id = ?', [categoryId]);
    if (cat?.parent_id) {
      const sibs = await query<any[]>('SELECT id FROM categories WHERE parent_id = ?', [cat.parent_id]);
      const ids = sibs.map((r: any) => Number(r.id));
      const more = await fromCats(ids);
      if (more.length > rows.length) rows = more;
    }
  }
  return NextResponse.json({ fields: rows.map((r: any) => String(r.label)) });
}
