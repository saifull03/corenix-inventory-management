import { query, queryOne } from './db';
import { createRedirect, isValidRedirectTarget, logDeletedProduct } from './redirects';
import { logAudit } from './audit';

// Permanent product deletion is restricted to the Super Admin. Everyone
// else files a delete request into the existing change_requests approvals
// system; when a Super Admin approves it there, the deletion is executed
// by permanentlyDeleteProduct() below.

interface ProductSnapshot {
  id: number;
  name: string;
  sku: string;
  slug: string;
  status?: string;
}

/**
 * Create (or reuse) a pending product_delete change request.
 * Returns the change request id.
 */
export async function createProductDeleteRequest(
  product: ProductSnapshot,
  redirectTo: string | null,
  requestedById: number
): Promise<number> {
  const existing = await queryOne<any>(
    `SELECT id FROM change_requests WHERE action_type = 'product_delete' AND record_id = ? AND status = 'pending'`,
    [product.id]
  );
  if (existing) return Number(existing.id);

  const oldValue = JSON.stringify({
    name: product.name,
    sku: product.sku,
    slug: product.slug,
    status: product.status || 'published',
  });
  const newValue = JSON.stringify({
    action: 'permanent_delete',
    name: product.name,
    sku: product.sku,
    slug: product.slug,
    redirect_to: redirectTo || null,
  });

  const res: any = await query(
    `INSERT INTO change_requests (module, record_id, action_type, old_value_json, new_value_json, reason, requested_by, status)
     VALUES ('Catalogue', ?, 'product_delete', ?, ?, 'Permanent product delete requested from admin', ?, 'pending')`,
    [product.id, oldValue, newValue, requestedById]
  );
  return Number(res?.insertId || 0);
}

/**
 * Hard-delete a product. Only the redirect (when a valid target is given)
 * and the deleted-products log entry remain afterwards.
 * Returns 'deleted', 'blocked' (FK history), or 'not_found'.
 */
export async function permanentlyDeleteProduct(
  productId: number,
  redirectTo: string | null
): Promise<'deleted' | 'blocked' | 'not_found'> {
  const product = await queryOne<any>(
    `SELECT id, name, sku, slug FROM products WHERE id = ?`,
    [productId]
  );
  if (!product) return 'not_found';

  try {
    await query(`DELETE FROM products WHERE id = ?`, [productId]);
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (error?.code === '23503' || msg.includes('violates foreign key constraint')) {
      return 'blocked';
    }
    throw error;
  }

  const appliedRedirect =
    redirectTo && isValidRedirectTarget(redirectTo, product.slug) ? redirectTo : null;
  if (appliedRedirect) {
    await createRedirect(product.slug, appliedRedirect);
  }
  await logDeletedProduct({
    productId: product.id,
    name: product.name,
    sku: product.sku,
    slug: product.slug,
    redirectTarget: appliedRedirect,
  });
  await logAudit({
    module: 'Catalogue',
    action: 'Delete Product (Permanent)',
    recordId: productId,
  });
  return 'deleted';
}
