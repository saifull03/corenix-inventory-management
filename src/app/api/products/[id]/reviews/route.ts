import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { cleanReviewInput, ensureReviewsTable, getApprovedReviews, getReviewSummary } from '@/lib/reviews';

export const dynamic = 'force-dynamic';

// Public: approved reviews + summary for a product.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const productId = Number(id);
  if (!productId) return NextResponse.json({ success: false, error: 'Invalid product' }, { status: 400 });
  const [reviews, summary] = await Promise.all([getApprovedReviews(productId), getReviewSummary(productId)]);
  return NextResponse.json({ success: true, reviews, summary });
}

// Public: submit a review. Stored as 'pending' until a staff member approves
// it under Admin → Reviews; only approved reviews are displayed and counted
// in AggregateRating schema.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const productId = Number(id);
  if (!productId) return NextResponse.json({ success: false, error: 'Invalid product' }, { status: 400 });

  const product = await queryOne<any>(`SELECT id FROM products WHERE id = ? AND status = 'published'`, [productId]);
  if (!product) return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }
  const cleaned = cleanReviewInput(body);
  if ('error' in cleaned) return NextResponse.json({ success: false, error: cleaned.error }, { status: 400 });
  const v = cleaned.value!;

  await ensureReviewsTable();
  const res: any = await query(
    `INSERT INTO product_reviews (product_id, author_name, author_email, rating, title, body, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    [productId, v.author_name, v.author_email, v.rating, v.title, v.body]
  );
  return NextResponse.json({
    success: true,
    reviewId: res?.insertId,
    message: 'Thanks! Your review was submitted and will appear after a quick moderation check.',
  });
}
