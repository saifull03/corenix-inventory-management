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
        `SELECT c.id, c.parent_id, c.name, c.slug, c.order_index,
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

    if (Array.isArray(body.selections)) {
      selections = body.selections
        .map((s: any) => ({
          category_id: Number(s?.category_id ?? s?.categoryId),
          subcategory_id:
            s?.subcategory_id === null || s?.subcategory_id === undefined
              ? null
              : Number(s.subcategory_id),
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
          if (parentId) selections.push({ category_id: parentId, subcategory_id: subId });
        }
      }
      // Categories selected with no subcategory selected under them are
      // saved as a whole-category selection.
      const coveredCategories = new Set(selections.map((s) => s.category_id));
      for (const catId of categoryIds) {
        if (!coveredCategories.has(catId)) {
          selections.push({ category_id: catId, subcategory_id: null });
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

    // De-duplicate.
    const seen = new Set<string>();
    selections = selections.filter((s) => {
      const key = `${s.category_id}:${s.subcategory_id ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const saved = await withTransaction(async (connection) => {
      await connection.query(`DELETE FROM pc_builder_category_selections`, []);
      for (const sel of selections) {
        await connection.query(
          `INSERT INTO pc_builder_category_selections (category_id, subcategory_id) VALUES (?, ?)`,
          [sel.category_id, sel.subcategory_id]
        );
      }
      const [rows] = await connection.query<any[]>(
        `SELECT category_id, subcategory_id FROM pc_builder_category_selections ORDER BY category_id ASC, subcategory_id ASC NULLS FIRST, id ASC`,
        []
      );
      return (rows || []).map((r: any) => ({
        category_id: Number(r.category_id),
        subcategory_id: r.subcategory_id === null || r.subcategory_id === undefined ? null : Number(r.subcategory_id),
      }));
    });

    if (saved.length !== selections.length) {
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
