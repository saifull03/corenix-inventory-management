import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';

// Public: a visitor asks to be notified when an out-of-stock (or upcoming)
// product is available. Stored in stock_notification_requests; the request
// is confirmed instantly with an in-page toast (no browser alert).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const productId = Number(body?.product_id);
    const contact = String(body?.contact || '').trim();
    const kind = body?.kind === 'launch' ? 'launch' : 'restock';

    if (!Number.isInteger(productId) || productId < 1) {
      return NextResponse.json({ error: 'Invalid product.' }, { status: 400 });
    }
    const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
    const digits = contact.replace(/\D/g, '');
    const looksLikePhone = digits.length >= 10 && digits.length <= 15;
    if (!looksLikeEmail && !looksLikePhone) {
      return NextResponse.json(
        { error: 'Please enter a valid email address or mobile number.' },
        { status: 400 }
      );
    }

    const product = await queryOne<any>('SELECT id, name FROM products WHERE id = ?', [productId]);
    if (!product) {
      return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
    }

    const existing = await queryOne<any>(
      `SELECT id FROM stock_notification_requests
       WHERE product_id = ? AND contact = ? AND kind = ? AND status = 'pending'`,
      [productId, contact, kind]
    );
    if (!existing) {
      await query(
        'INSERT INTO stock_notification_requests (product_id, contact, kind) VALUES (?, ?, ?)',
        [productId, contact, kind]
      );
    }

    return NextResponse.json({ success: true, product_name: product.name });
  } catch (error: any) {
    console.error('stock-notifications error:', error);
    return NextResponse.json({ error: 'Could not save your request. Please try again.' }, { status: 500 });
  }
}
