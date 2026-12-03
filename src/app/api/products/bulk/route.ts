import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { revalidateStorefront } from '@/lib/revalidate-storefront';
import { query, queryOne } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { createRedirect, isValidRedirectTarget, logDeletedProduct, removeRedirectForSlug } from '@/lib/redirects';
import { getCurrentUser } from '@/lib/auth';
import { createProductDeleteRequest } from '@/lib/delete-requests';

// POST /api/products/bulk  { action: 'archive' | 'delete', ids: number[], redirectTo?: string }
// Bulk actions for the admin product list multi-select.
// - archive: soft delete (status = 'archived') for all ids in one update.
// - delete: permanent delete per product. Child rows cascade; products with
//   order/purchase/RMA/transfer history fail the FK check and are reported
//   back in `blocked` so the admin can archive those instead.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body?.action;
    const rawIds: unknown[] = Array.isArray(body?.ids) ? body.ids : [];
    const ids = Array.from(
      new Set(rawIds.map((v) => parseInt(String(v), 10)).filter((n) => !isNaN(n) && n > 0))
    ).slice(0, 500);

    if (action !== 'archive' && action !== 'delete' && action !== 'restore') {
      return NextResponse.json({ error: 'Invalid bulk action' }, { status: 400 });
    }
    if (ids.length === 0) {
      return NextResponse.json({ error: 'No products selected' }, { status: 400 });
    }

    const redirectToRaw: unknown = body?.redirectTo;
    const redirectTo = typeof redirectToRaw === 'string' ? redirectToRaw.trim() : null;

    if (action === 'restore') {
      // Only products that are actually archived can be restored. Their URL
      // redirects are removed because the product URL is live again.
      const placeholders = ids.map(() => '?').join(', ');
      const slugRows = await query<any[]>(
        `SELECT id, slug FROM products WHERE id IN (${placeholders}) AND status = 'archived'`,
        ids
      );
      const restorableIds = slugRows.map((r) => r.id);
      if (restorableIds.length > 0) {
        const rp = restorableIds.map(() => '?').join(', ');
        await query(
          `UPDATE products SET status = 'published', updated_at = NOW() WHERE id IN (${rp})`,
          restorableIds
        );
        for (const row of slugRows) {
          await removeRedirectForSlug(row.slug);
        }
      }
      await logAudit({
        module: 'Catalogue',
        action: 'Bulk Restore Products',
        recordId: restorableIds[0],
        newData: { count: restorableIds.length, ids: restorableIds },
      });
      revalidatePath('/', 'page');
      revalidateStorefront(slugRows.map((r) => r.slug));
      return NextResponse.json({ success: true, action, processedIds: restorableIds, blocked: [] });
    }

    if (action === 'archive') {
      const placeholders = ids.map(() => '?').join(', ');
      const slugRows = await query<any[]>(
        `SELECT id, slug FROM products WHERE id IN (${placeholders})`,
        ids
      );
      await query(
        `UPDATE products SET status = 'archived', updated_at = NOW() WHERE id IN (${placeholders})`,
        ids
      );
      if (redirectTo) {
        for (const row of slugRows) {
          if (isValidRedirectTarget(redirectTo, row.slug)) {
            await createRedirect(row.slug, redirectTo);
          }
        }
      }
      await logAudit({
        module: 'Catalogue',
        action: 'Bulk Archive Products',
        recordId: ids[0],
        newData: { count: ids.length, ids },
      });
      const archiveSlugRows = await query<any[]>(
        `SELECT slug FROM products WHERE id IN (${ids.map(() => '?').join(', ')})`,
        ids
      );
      revalidatePath('/', 'page');
      revalidateStorefront(archiveSlugRows.map((r) => r.slug));
      return NextResponse.json({ success: true, action, processedIds: ids, blocked: [] });
    }

    // Permanent deletion is Super Admin only. Other staff members file
    // delete requests into the approvals system instead.
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: 'You must be signed in as staff to delete products permanently.' },
        { status: 401 }
      );
    }
    if ((currentUser as any).role_slug !== 'super-admin') {
      const requestedIds: number[] = [];
      for (const productId of ids) {
        const product = await queryOne<any>(
          `SELECT id, name, slug, sku, status FROM products WHERE id = ?`,
          [productId]
        );
        if (!product) continue;
        const validRedirect =
          redirectTo && isValidRedirectTarget(redirectTo, product.slug) ? redirectTo : null;
        await createProductDeleteRequest(product, validRedirect, currentUser.id);
        requestedIds.push(productId);
      }
      return NextResponse.json(
        {
          success: true,
          action,
          approvalRequired: true,
          requestedIds,
          processedIds: [],
          blocked: [],
          message: 'Delete requests sent to the Super Admin for approval.',
        },
        { status: 202 }
      );
    }

    // Permanent delete, one by one so history-protected products are reported
    // instead of failing the whole batch.
    const deletedIds: number[] = [];
    const blocked: { id: number; name: string }[] = [];
    for (const productId of ids) {
      const product = await queryOne<any>(`SELECT id, name, slug, sku FROM products WHERE id = ?`, [productId]);
      if (!product) continue;
      try {
        await query(`DELETE FROM products WHERE id = ?`, [productId]);
        deletedIds.push(productId);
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
      } catch (error: any) {
        const msg = String(error?.message || '');
        if (error?.code === '23503' || msg.includes('violates foreign key constraint')) {
          blocked.push({ id: product.id, name: product.name });
        } else {
          throw error;
        }
      }
    }

    await logAudit({
      module: 'Catalogue',
      action: 'Bulk Delete Products (Permanent)',
      recordId: deletedIds[0] ?? ids[0],
      newData: { deleted: deletedIds.length, blocked: blocked.length, ids: deletedIds },
    });
    const deletedSlugRows = await query<any[]>(
      `SELECT slug FROM products WHERE id IN (${ids.map(() => '?').join(', ')})`,
      ids
    );
    revalidatePath('/', 'page');
    revalidateStorefront(deletedSlugRows.map((r) => r.slug));
    return NextResponse.json({ success: true, action, processedIds: deletedIds, blocked });
  } catch (error: any) {
    console.error('Bulk products error:', error);
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}
