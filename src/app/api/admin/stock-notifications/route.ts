// Admin view of Notify-Me requests (staff only, protected by the admin
// middleware like every /api/admin route).
//
// Customers leave these from the Notify Me / Notify on Release dialog on
// out-of-stock and upcoming product pages; the rows are saved by the
// public POST /api/stock-notifications endpoint.
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const status = req.nextUrl.searchParams.get('status') || 'pending';
    const rows = await query(
      `SELECT r.id, r.product_id, r.contact, r.kind, r.status, r.created_at, r.notified_at,
              p.name AS product_name, p.slug AS product_slug
       FROM stock_notification_requests r
       LEFT JOIN products p ON p.id = r.product_id
       WHERE r.status = ?
       ORDER BY r.created_at DESC
       LIMIT 200`,
      [status]
    );
    const counts = await query(
      `SELECT status, COUNT(*)::int AS n FROM stock_notification_requests GROUP BY status`
    );
    return NextResponse.json({ success: true, requests: rows, counts });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || 'Failed to load requests' }, { status: 500 });
  }
}

// Mark a request notified (or reopen it to pending).
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const id = Number(body?.id);
    const status = String(body?.status || '');
    if (!id || !['pending', 'notified'].includes(status)) {
      return NextResponse.json({ success: false, error: 'Invalid id or status' }, { status: 400 });
    }
    if (status === 'notified') {
      await query(`UPDATE stock_notification_requests SET status = 'notified', notified_at = NOW() WHERE id = ?`, [id]);
    } else {
      await query(`UPDATE stock_notification_requests SET status = 'pending', notified_at = NULL WHERE id = ?`, [id]);
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || 'Failed to update request' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get('id'));
    if (!id) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    await query(`DELETE FROM stock_notification_requests WHERE id = ?`, [id]);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message || 'Failed to delete request' }, { status: 500 });
  }
}
