import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { getCurrentUser, canPurchaseProducts } from '@/lib/auth';
import { getInvoiceByNo } from '@/lib/partner-invoices';

// One invoice, whole: header (the money) + line items + payment history.
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canPurchaseProducts(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const no = new URL(req.url).searchParams.get('no') || '';
    if (!no) return NextResponse.json({ success: false, error: 'Invoice number is required.' }, { status: 400 });

    const invoice = await getInvoiceByNo(no);
    if (!invoice) return NextResponse.json({ success: false, error: 'Invoice not found.' }, { status: 404 });

    const lineTable = invoice.type === 'purchase' ? 'other_house_purchases' : 'other_house_sales';
    const lines = await query<any[]>(
      `SELECT * FROM ${lineTable} WHERE invoice_id = ? ORDER BY id ASC`,
      [invoice.id]
    );
    const payments = await query<any[]>(
      `SELECT * FROM partner_house_payments WHERE invoice_id = ? ORDER BY created_at ASC, id ASC`,
      [invoice.id]
    );

    return NextResponse.json({ success: true, invoice, lines: lines || [], payments: payments || [] });
  } catch (error: any) {
    console.error('Fetch invoice error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch invoice' }, { status: 500 });
  }
}
