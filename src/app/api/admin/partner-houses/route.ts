import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { getCurrentUser, canManagePurchases, canPurchaseProducts } from '@/lib/auth';
import { normName } from '@/lib/partner-invoices';

// Partner Houses directory. Stats come from partner_invoices (the invoice
// headers), grouped by whitespace-normalized house name so a spacing variant
// can never split a house's totals.

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canPurchaseProducts(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const houses = await query<any[]>(`SELECT * FROM partner_houses ORDER BY name ASC`);
    const stats = await query<any[]>(`
      SELECT house_name, type,
        COUNT(*)::int AS invoices,
        COALESCE(SUM(total_amount), 0) AS total,
        COALESCE(SUM(paid_amount), 0) AS paid,
        COALESCE(SUM(due_amount), 0) AS due
      FROM partner_invoices GROUP BY house_name, type`);

    const byHouse = new Map<string, any>();
    for (const s of stats || []) {
      const key = normName(s.house_name);
      if (!byHouse.has(key)) byHouse.set(key, {});
      byHouse.get(key)[s.type] = s;
    }

    const merged = (houses || []).map((h: any) => {
      const st = byHouse.get(normName(h.name)) || {};
      const p = st.purchase || {};
      const s = st.sale || {};
      return {
        ...h,
        total_purchase_invoices: Number(p.invoices || 0),
        total_purchase_amount: Number(p.total || 0),
        total_purchase_paid: Number(p.paid || 0),
        total_lend_due: Number(p.due || 0),
        current_due: Number(p.due || 0),
        total_sales_invoices: Number(s.invoices || 0),
        total_sales_amount: Number(s.total || 0),
        total_sales_paid: Number(s.paid || 0),
        total_sales_due: Number(s.due || 0),
        total_transactions: Number(p.invoices || 0) + Number(s.invoices || 0),
      };
    });

    return NextResponse.json({ success: true, houses: merged });
  } catch (error: any) {
    console.error('Fetch partner houses error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch partner houses' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canManagePurchases(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const body = await req.json();
    const name = normName(body.name);
    if (!name) return NextResponse.json({ success: false, error: 'House name is required.' }, { status: 400 });

    const existing = await query<any[]>(`SELECT id, name FROM partner_houses`);
    if ((existing || []).some((h: any) => normName(h.name) === name)) {
      return NextResponse.json({ success: false, error: `A partner house named "${name}" already exists.` }, { status: 409 });
    }

    const result: any = await query(
      `INSERT INTO partner_houses (name, contact_person, phone, address, notes) VALUES (?, ?, ?, ?, ?)`,
      [name, body.contactPerson?.trim() || body.contact_person?.trim() || null, body.phone?.trim() || null, body.address?.trim() || null, body.notes?.trim() || null]
    );
    return NextResponse.json({ success: true, id: result.insertId, message: 'Partner house added' });
  } catch (error: any) {
    console.error('Create partner house error:', error);
    return NextResponse.json({ success: false, error: 'Failed to add partner house' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canManagePurchases(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'House ID is required.' }, { status: 400 });

    const house = await queryOne<any>(`SELECT * FROM partner_houses WHERE id = ?`, [id]);
    if (!house) return NextResponse.json({ success: false, error: 'House not found.' }, { status: 404 });

    const inv = await queryOne<any>(
      `SELECT COUNT(*)::int AS c FROM partner_invoices WHERE regexp_replace(house_name, '\\s+', ' ', 'g') = ?`,
      [normName(house.name)]
    );
    if (inv && inv.c > 0) {
      return NextResponse.json({ success: false, error: 'This house has invoices and cannot be deleted.' }, { status: 409 });
    }

    await query(`DELETE FROM partner_houses WHERE id = ?`, [id]);
    return NextResponse.json({ success: true, message: 'Partner house deleted' });
  } catch (error: any) {
    console.error('Delete partner house error:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete partner house' }, { status: 500 });
  }
}
