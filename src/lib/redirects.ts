import { query, queryOne } from '@/lib/db';

// URL redirects for deleted / archived products.
// When a product goes away, its public URL /product/<slug> would normally
// 404. An admin can instead leave a redirect so visitors and search engines
// land on a chosen page (homepage, the category page, or another product).

let tableEnsured = false;

export async function ensureRedirectsTable() {
  if (tableEnsured) return;
  await query(
    `CREATE TABLE IF NOT EXISTS product_redirects (
      id SERIAL PRIMARY KEY,
      source_slug VARCHAR(255) NOT NULL UNIQUE,
      target_url VARCHAR(500) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`
  );
  tableEnsured = true;
}

export function isValidRedirectTarget(target: unknown, sourceSlug?: string): target is string {
  if (typeof target !== 'string') return false;
  const t = target.trim();
  if (!t.startsWith('/') || t.startsWith('//') || t.length > 500) return false;
  if (sourceSlug && t === `/product/${sourceSlug}`) return false;
  return true;
}

export async function getRedirectTarget(slug: string): Promise<string | null> {
  try {
    await ensureRedirectsTable();
    const row = await queryOne<any>(
      `SELECT target_url FROM product_redirects WHERE source_slug = ? LIMIT 1`,
      [slug]
    );
    return row?.target_url || null;
  } catch {
    return null;
  }
}

export async function createRedirect(sourceSlug: string, targetUrl: string) {
  await ensureRedirectsTable();
  await query(
    `INSERT INTO product_redirects (source_slug, target_url) VALUES (?, ?)
     ON CONFLICT (source_slug) DO UPDATE SET target_url = EXCLUDED.target_url`,
    [sourceSlug, targetUrl]
  );
}

export async function removeRedirectForSlug(sourceSlug: string) {
  try {
    await ensureRedirectsTable();
    await query(`DELETE FROM product_redirects WHERE source_slug = ?`, [sourceSlug]);
  } catch {
    // Redirect cleanup must never break the main product flow.
  }
}

export async function listRedirects() {
  await ensureRedirectsTable();
  return query<any[]>(
    `SELECT id, source_slug, target_url, created_at FROM product_redirects ORDER BY id DESC`
  );
}

// ── Deleted products log ──────────────────────────────────────────────────
// A permanently deleted product leaves no row in `products`, so deletions
// are recorded here to power the admin "Archived & Deleted" list.

let deletedTableEnsured = false;

export async function ensureDeletedLogTable() {
  if (deletedTableEnsured) return;
  await query(
    `CREATE TABLE IF NOT EXISTS deleted_products_log (
      id SERIAL PRIMARY KEY,
      product_id INTEGER,
      name VARCHAR(500),
      sku VARCHAR(120),
      slug VARCHAR(255),
      redirect_target VARCHAR(500),
      deleted_at TIMESTAMPTZ DEFAULT NOW()
    )`
  );
  deletedTableEnsured = true;
}

export async function logDeletedProduct(entry: {
  productId: number;
  name?: string | null;
  sku?: string | null;
  slug?: string | null;
  redirectTarget?: string | null;
}) {
  try {
    await ensureDeletedLogTable();
    await query(
      `INSERT INTO deleted_products_log (product_id, name, sku, slug, redirect_target)
       VALUES (?, ?, ?, ?, ?)`,
      [entry.productId, entry.name ?? null, entry.sku ?? null, entry.slug ?? null, entry.redirectTarget ?? null]
    );
  } catch {
    // Logging must never break the delete itself.
  }
}

export async function deleteRedirectById(id: number) {
  await ensureRedirectsTable();
  await query(`DELETE FROM product_redirects WHERE id = ?`, [id]);
}
