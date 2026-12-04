import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { canPurchaseProducts } from '@/lib/permissions';

// GET /api/admin/purchases/other-house/invoice?type=purchase|sale&no=OHP-2026-1234
// Returns the full invoice behind an invoice number: header, every line item,
// invoice totals and its payment history. This is what the ledger's Voucher No
// links to.
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !canPurchaseProducts(user)) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const type = (searchParams.get('type') || '').toLowerCase();
    const no = (searchParams.get('no') || '').trim();

    if (!no || (type !== 'purchase' && type !== 'sale')) {
      return NextResponse.json(
        { success: false, error: 'Provide type=purchase|sale and the invoice number (no).' },
        { status: 400 }
      );
    }

    let lines: any[] = [];
    if (type === 'purchase') {
      lines = await query<any>(
        `SELECT * FROM other_house_purchases WHERE invoice_no = ? OR tracking_number = ? ORDER BY id ASC`,
        [no, no]
      );
    } else {
      lines = await query<any>(
        `SELECT * FROM other_house_sales WHERE invoice_no = ? ORDER BY id ASC`,
        [no]
      );
    }

    if (!lines || lines.length === 0) {
      return NextResponse.json({ success: false, error: 'Invoice not found.' }, { status: 404 });
    }

    const first = lines[0];
    const total = lines.reduce(
      (s, l) => s + Number(type === 'purchase' ? l.total_cost || 0 : l.total_amount || 0),
      0
    );
    const paid = lines.reduce((s, l) => s + Number(l.paid_amount || 0), 0);
    const due = Math.max(0, total - paid);
    const paymentStatus = due <= 0 ? 'paid' : paid > 0 ? 'partially_paid' : 'lend';

    const payments = await query<any>(
      `SELECT id, type, amount, payment_method, payment_reference, notes, received_by_name, created_at
       FROM partner_house_payments
       WHERE reference_no = ?
       ORDER BY created_at ASC, id ASC`,
      [no]
    );

    return NextResponse.json({
      success: true,
      invoice: {
        type,
        invoice_no: type === 'purchase' ? first.invoice_no || first.tracking_number : first.invoice_no,
        house_name: first.house_name,
        house_contact: first.house_contact,
        house_phone: first.house_phone,
        house_address: first.house_address,
        branch_id: first.branch_id,
        date: first.created_at,
        is_lend: first.is_lend,
        payment_status: paymentStatus,
        total,
        paid,
        due,
      },
      lines,
      payments: payments || [],
    });
  } catch (error: any) {
    console.error('Invoice detail error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to load invoice' }, { status: 500 });
  }
}
