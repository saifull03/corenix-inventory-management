import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { query, withTransaction } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import {
  ensurePcBuilderConfigTable,
  getPcBuilderSelections,
  type PcBuilderSelection,
} from '@/lib/pc-builder-config';

// Admin PC Builder configuration: which categories / subcategories are
// available in the frontend PC Builder. Category/subcategory selection
// only — products are never assigned individually; the frontend fetches
// them automatically from the catalogue by category.

export async function GET() {
  try {
    await ensurePcBuilderConfigTable();
    const [categories, selections] = await Promise.all([
      query<any[]>(
        `SELECT c.id, c.parent_id, c.name, c.slug, c.image, c.order_index,
                (SELECT COUNT(*) FROM products WHERE category_id = c.id) as product_count
         FROM categories c
         ORDER BY c.order_index ASC, c.name ASC`
      ),
      getPcBuilderSelections(),
    ]);

    const categoryIds = [...new Set(selections.map((s) => s.category_id))];
    const subcategoryIds = [
      ...new Set(selections.map((s) => s.subcategory_id).filter((id): id is number => id !== null)),
    ];

    return NextResponse.json(
      { success: true, categories, selections, categoryIds, subcategoryIds },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('Fetch PC Builder config error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load PC Builder configuration.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    await ensurePcBuilderConfigTable();
    const body = await req.json();

    // Accept either an explicit selections list
    //   [{ category_id, subcategory_id|null }]
    // or { categoryIds: number[], subcategoryIds: number[] }.
    let selections: PcBuilderSelection[] = [];

    // Only allow safe image references: absolute paths, http(s) URLs, and
    // small data:image URLs (the admin converts uploaded icons to data
    // URLs in the browser because the hosted filesystem is read-only).
    // Anything else (javascript:, data:text/html, ...) is dropped.
    const cleanImageUrl = (value: any): string | null => {
      if (typeof value !== 'string') return null;
      const url = value.trim();
      if (!url) return null;
      if (url.startsWith('data:image/')) {
        const ok =
          /^data:image\/(png|webp|jpeg|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/.test(url) &&
          url.length <= 500_000;
        return ok ? url : null;
      }
      const short = url.slice(0, 1000);
      if (short.startsWith('/') && !short.startsWith('//')) return short;
      if (/^https?:\/\//i.test(short)) return short;
      return null;
    };

    if (Array.isArray(body.selections)) {
      selections = body.selections
        .map((s: any, index: number) => ({
          category_id: Number(s?.category_id ?? s?.categoryId),
          subcategory_id:
            s?.subcategory_id === null || s?.subcategory_id === undefined
              ? null
              : Number(s.subcategory_id),
          image_url: cleanImageUrl(s?.image_url ?? s?.imageUrl),
          // Array position is the display order unless one is supplied.
          display_order:
            s?.display_order === null || s?.display_order === undefined
              ? index
              : Number(s.display_order),
        }))
        .filter(
          (s: PcBuilderSelection) =>
            Number.isInteger(s.category_id) && s.category_id > 0 &&
            (s.subcategory_id === null || (Number.isInteger(s.subcategory_id) && s.subcategory_id > 0))
        );
    } else if (Array.isArray(body.categoryIds)) {
      const categoryIds: number[] = [...new Set<number>(
        body.categoryIds.map(Number).filter((id: number) => Number.isInteger(id) && id > 0)
      )];
      const subcategoryIds: number[] = [...new Set<number>(
        (Array.isArray(body.subcategoryIds) ? body.subcategoryIds : [])
          .map(Number)
          .filter((id: number) => Number.isInteger(id) && id > 0)
      )];

      // Resolve each selected subcategory's parent so selections stay valid.
      if (subcategoryIds.length) {
        const subRows = await query<any[]>(
          `SELECT id, parent_id FROM categories WHERE id = ANY(?::int[])`,
          [subcategoryIds]
        );
        const parentById = new Map<number, number | null>(
          (subRows || []).map((r: any) => [Number(r.id), r.parent_id === null ? null : Number(r.parent_id)])
        );
        // Fallback if the array param did not bind (driver differences):
        if (parentById.size === 0) {
          const all = await query<any[]>(`SELECT id, parent_id FROM categories`);
          for (const r of all || []) {
            if (subcategoryIds.includes(Number(r.id))) {
              parentById.set(Number(r.id), r.parent_id === null ? null : Number(r.parent_id));
            }
          }
        }
        for (const subId of subcategoryIds) {
          const parentId = parentById.get(subId);
          if (parentId) {
            selections.push({ category_id: parentId, subcategory_id: subId, image_url: null, display_order: selections.length });
          }
        }
      }
      // Categories selected with no subcategory selected under them are
      // saved as a whole-category selection.
      const coveredCategories = new Set(selections.map((s) => s.category_id));
      for (const catId of categoryIds) {
        if (!coveredCategories.has(catId)) {
          selections.push({ category_id: catId, subcategory_id: null, image_url: null, display_order: selections.length });
        }
      }
    }

    // Validate every id against the real categories table and enforce
    // that a subcategory really belongs to its category.
    if (selections.length) {
      const allCats = await query<any[]>(`SELECT id, parent_id FROM categories`);
      const parentById = new Map<number, number | null>(
        (allCats || []).map((r: any) => [
          Number(r.id),
          r.parent_id === null || r.parent_id === undefined ? null : Number(r.parent_id),
        ])
      );
      selections = selections.filter((s) => {
        if (!parentById.has(s.category_id)) return false;
        if (s.subcategory_id === null) return true;
        return parentById.get(s.subcategory_id) === s.category_id;
      });
    }

    // De-duplicate, then normalise display order to 0..n-1 following the
    // order the admin arranged the selections in.
    const seen = new Set<string>();
    selections = selections.filter((s) => {
      const key = `${s.category_id}:${s.subcategory_id ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    selections = [...selections]
      .sort((a, b) => a.display_order - b.display_order)
      .map((s, index) => ({ ...s, display_order: index }));

    const saved = await withTransaction(async (connection) => {
      await connection.query(`DELETE FROM pc_builder_category_selections`, []);
      for (const sel of selections) {
        await connection.query(
          `INSERT INTO pc_builder_category_selections (category_id, subcategory_id, image_url, display_order) VALUES (?, ?, ?, ?)`,
          [sel.category_id, sel.subcategory_id, sel.image_url, sel.display_order]
        );
      }
      const [rows] = await connection.query<any[]>(
        `SELECT category_id, subcategory_id, image_url, display_order FROM pc_builder_category_selections ORDER BY display_order ASC, id ASC`,
        []
      );
      return (rows || []).map((r: any) => ({
        category_id: Number(r.category_id),
        subcategory_id: r.subcategory_id === null || r.subcategory_id === undefined ? null : Number(r.subcategory_id),
        image_url: r.image_url ? String(r.image_url) : null,
        display_order: Number(r.display_order ?? 0),
      }));
    });

    if (
      saved.length !== selections.length ||
      saved.some(
        (s, i) =>
          s.category_id !== selections[i].category_id ||
          s.subcategory_id !== selections[i].subcategory_id ||
          s.image_url !== selections[i].image_url
      )
    ) {
      throw new Error('The selected categories could not be verified after saving.');
    }

    await logAudit({
      module: 'pc_builder',
      action: 'update_category_configuration',
      newData: { selections: saved },
    });
    revalidatePath('/pc-builder', 'page');

    return NextResponse.json(
      {
        success: true,
        message: 'PC Builder categories updated.',
        selections: saved,
        categoryIds: [...new Set(saved.map((s) => s.category_id))],
        subcategoryIds: [
          ...new Set(saved.map((s) => s.subcategory_id).filter((id): id is number => id !== null)),
        ],
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('Update PC Builder config error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update PC Builder configuration.' },
      { status: 500 }
    );
  }
}
