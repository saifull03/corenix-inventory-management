import { query, queryOne } from '@/lib/db';

// Real customer reviews. A review is stored as 'pending' when submitted and
// only counts publicly (display + AggregateRating schema) once a staff member
// approves it. AggregateRating is therefore always backed by real reviews —
// it is never emitted for a product with no approved reviews.
let ensured = false;

export async function ensureReviewsTable(): Promise<void> {
  if (ensured) return;
  await query(
    `CREATE TABLE IF NOT EXISTS product_reviews (
       id SERIAL PRIMARY KEY,
       product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
       author_name VARCHAR(120) NOT NULL,
       author_email VARCHAR(190),
       rating SMALLINT NOT NULL,
       title VARCHAR(190),
       body TEXT NOT NULL,
       status VARCHAR(20) NOT NULL DEFAULT 'pending',
       created_at TIMESTAMP NOT NULL DEFAULT NOW(),
       reviewed_at TIMESTAMP
     )`
  );
  await query(
    `CREATE INDEX IF NOT EXISTS idx_product_reviews_product ON product_reviews (product_id, status)`
  ).catch(() => undefined);
  ensured = true;
}

export interface ReviewSummary {
  count: number;
  average: number;
}

export async function getReviewSummary(productId: number): Promise<ReviewSummary> {
  try {
    await ensureReviewsTable();
    const row = await queryOne<{ c: string; avg: string | null }>(
      `SELECT COUNT(*) AS c, AVG(rating) AS avg FROM product_reviews WHERE product_id = ? AND status = 'approved'`,
      [productId]
    );
    const count = Number(row?.c || 0);
    return { count, average: count > 0 ? Math.round(Number(row?.avg || 0) * 10) / 10 : 0 };
  } catch {
    return { count: 0, average: 0 };
  }
}

export async function getApprovedReviews(productId: number, limit = 20) {
  try {
    await ensureReviewsTable();
    return await query<any[]>(
      `SELECT id, author_name, rating, title, body, created_at
       FROM product_reviews
       WHERE product_id = ? AND status = 'approved'
       ORDER BY created_at DESC LIMIT ?`,
      [productId, limit]
    );
  } catch {
    return [];
  }
}

export function cleanReviewInput(input: any) {
  const name = String(input?.author_name || '').trim().slice(0, 120);
  const email = String(input?.author_email || '').trim().slice(0, 190);
  const rating = Math.round(Number(input?.rating));
  const title = String(input?.title || '').trim().slice(0, 190);
  const body = String(input?.body || '').trim().slice(0, 2000);
  if (!name) return { error: 'Your name is required.' };
  if (!body) return { error: 'Please write a short review.' };
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return { error: 'Rating must be between 1 and 5.' };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'Email looks invalid.' };
  return { value: { author_name: name, author_email: email || null, rating, title: title || null, body } };
}
