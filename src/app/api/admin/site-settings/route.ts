import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { getSiteName, setSiteName } from '@/lib/site-settings';

export const dynamic = 'force-dynamic';

// Staff only (middleware protects /api/admin/*).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ success: true, name: await getSiteName() });
}

// Columns whose stored copy carries the company name (SEO titles, meta
// descriptions, category/brand copy, product overviews). On a rename these
// are rewritten from the old name to the new one so stored SEO follows the
// central setting instead of keeping the old brand forever.
const RENAME_TARGETS: Array<{ table: string; columns: string[] }> = [
  { table: 'product_seo', columns: ['meta_title', 'meta_desc', 'og_title', 'og_desc', 'twitter_title', 'twitter_desc', 'seo_description'] },
  { table: 'categories', columns: ['meta_title', 'meta_desc', 'og_title', 'og_desc', 'long_desc', 'short_desc'] },
  { table: 'brands', columns: ['meta_title', 'meta_desc', 'og_title', 'og_desc', 'description', 'short_desc'] },
  { table: 'product_descriptions', columns: ['overview', 'warranty_info', 'rich_content'] },
  { table: 'seo_landing_pages', columns: ['meta_title', 'meta_desc'] },
];

function caseForms(name: string): string[] {
  const forms = new Set<string>();
  forms.add(name);
  forms.add(name.toUpperCase());
  forms.add(name.charAt(0).toUpperCase() + name.slice(1).toLowerCase());
  return [...forms].filter(Boolean);
}

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  if (!['super-admin', 'admin'].includes((user as any).role_slug || '')) {
    return NextResponse.json(
      { success: false, error: 'Only Super Admin / Admin can change the company name.' },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const newName = String(body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (newName.length < 2) {
    return NextResponse.json({ success: false, error: 'Please enter a company name (at least 2 characters).' }, { status: 400 });
  }

  const oldName = await getSiteName();
  if (newName === oldName) {
    return NextResponse.json({ success: true, name: newName, renamed: false, message: 'That is already the current name.' });
  }

  await setSiteName(newName);

  // Rewrite stored copy from the old name to the new one.
  let rowsTouched = 0;
  const oldForms = caseForms(oldName).filter((f) => f !== newName);
  for (const target of RENAME_TARGETS) {
    try {
      const exists = await queryOne<any>(
        `SELECT 1 AS ok FROM information_schema.tables WHERE table_name = ?`,
        [target.table]
      );
      if (!exists) continue;
      const cols = await query<any[]>(
        `SELECT column_name FROM information_schema.columns WHERE table_name = ?`,
        [target.table]
      );
      const present = target.columns.filter((c) => (cols || []).some((r: any) => r.column_name === c));
      if (!present.length) continue;
      for (const form of oldForms) {
        const like = `%${form}%`;
        const where = present.map((c) => `"${c}" LIKE ?`).join(' OR ');
        const countRow = await queryOne<{ c: string }>(
          `SELECT COUNT(*) AS c FROM "${target.table}" WHERE ${where}`,
          present.map(() => like)
        );
        rowsTouched += Number(countRow?.c || 0);
        for (const c of present) {
          await query(
            `UPDATE "${target.table}" SET "${c}" = REPLACE("${c}", ?, ?) WHERE "${c}" LIKE ?`,
            [form, newName, like]
          );
        }
      }
    } catch {
      // A missing/odd table must never block the rename itself.
    }
  }

  return NextResponse.json({
    success: true,
    name: newName,
    renamed: true,
    rowsTouched,
    message: `Company name changed from ${oldName} to ${newName}. ${rowsTouched} stored SEO/content rows were updated to match.`,
  });
}
