import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { ensureReviewsTable } from '@/lib/reviews';

export const dynamic = 'force-dynamic';

// Staff only (middleware protects /api/admin/*). List reviews for moderation.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  await ensureReviewsTable();
  const status = req.nextUrl.searchParams.get('status') || 'pending';
  const rows = await query<any[]>(
    `SELECT r.id, r.product_id, p.name AS product_name, p.slug AS product_slug,
            r.author_name, r.author_email, r.rating, r.title, r.body, r.status, r.created_at
     FROM product_reviews r JOIN products p ON p.id = r.product_id
     WHERE r.status = ?
     ORDER BY r.created_at DESC LIMIT 200`,
    [status]
  );
  return NextResponse.json({ success: true, reviews: rows });
}

// Approve / reject / delete a review.
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const id = Number(body?.id);
  const action = String(body?.action || '');
  if (!id || !['approve', 'reject', 'delete'].includes(action)) {
    return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
  }
  await ensureReviewsTable();
  if (action === 'delete') {
    await query(`DELETE FROM product_reviews WHERE id = ?`, [id]);
  } else {
    await query(
      `UPDATE product_reviews SET status = ?, reviewed_at = NOW() WHERE id = ?`,
      [action === 'approve' ? 'approved' : 'rejected', id]
    );
  }
  return NextResponse.json({ success: true });
}
