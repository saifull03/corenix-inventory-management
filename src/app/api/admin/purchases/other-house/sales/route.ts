import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getCurrentUser, canManagePurchases, canPurchaseProducts } from '@/lib/auth';
import {
  normName, deriveStatus, getInvoiceByNo, nextSaleInvoiceNo, applyInvoicePayment,
} from '@/lib/partner-invoices';

// Partner-house SALES on the invoice-header model:
// partner_invoices (type='sale') is the money record; other_house_sales rows
// are its line items (invoice_id). Collections go through applyInvoicePayment.

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canPurchaseProducts(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const invoices = await query<any[]>(
      `SELECT * FROM partner_invoices WHERE type = 'sale' ORDER BY created_at DESC, id DESC`
    );
    const lines = await query<any[]>(
      `SELECT * FROM other_house_sales WHERE invoice_id IS NOT NULL ORDER BY id ASC`
    );
    const byInvoice = new Map<number, any[]>();
    for (const l of lines || []) {
      if (!byInvoice.has(l.invoice_id)) byInvoice.set(l.invoice_id, []);
      byInvoice.get(l.invoice_id)!.push(l);
    }
    const withLines = (invoices || []).map((inv: any) => ({
      ...inv,
      lines: byInvoice.get(inv.id) || [],
      line_count: (byInvoice.get(inv.id) || []).length,
    }));
    // Stock available to sell: other-house purchase lines still in stock
    const stock = await query<any[]>(
      `SELECT id, invoice_no, product_id, product_name, product_brand, product_category, product_model,
              serial_number, quantity, unit_cost, branch_id, house_name
       FROM other_house_purchases WHERE status = 'in_stock' ORDER BY created_at DESC`
    );
    const branches = await query<any[]>(`SELECT id, name, code FROM branches WHERE is_active = 1 ORDER BY id`);
    return NextResponse.json({ success: true, invoices: withLines, stock: stock || [], branches: branches || [] });
  } catch (error: any) {
    console.error('Fetch other house sales error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch sales' }, { status: 500 });
  }
}

async function flipSerialSold(serialNumber: string, branchId: number) {
  const serialMatch = await queryOne<any>(
    `SELECT id, product_id FROM product_serials WHERE serial_number = ? AND branch_id = ? AND status = 'available'`,
    [serialNumber, branchId]
  );
  if (serialMatch) {
    await query(`UPDATE product_serials SET status = 'sold', updated_at = NOW() WHERE id = ?`, [serialMatch.id]);
    await query(
      `UPDATE inventory SET quantity = GREATEST(0, quantity - 1), updated_at = NOW() WHERE product_id = ? AND branch_id = ?`,
      [serialMatch.product_id, branchId]
    );
  }
  await query(
    `UPDATE other_house_purchases SET status = 'sold', updated_at = NOW() WHERE serial_number = ? AND branch_id = ? AND status = 'in_stock'`,
    [serialNumber, branchId]
  );
}

async function flipSerialBack(serialNumber: string, branchId: number, productId: number | null) {
  await query(
    `UPDATE product_serials SET status = 'available', updated_at = NOW() WHERE serial_number = ? AND branch_id = ? AND status = 'sold'`,
    [serialNumber, branchId]
  );
  await query(
    `UPDATE other_house_purchases SET status = 'in_stock', updated_at = NOW() WHERE serial_number = ? AND branch_id = ? AND status = 'sold'`,
    [serialNumber, branchId]
  );
  if (productId) {
    await query(
      `UPDATE inventory SET quantity = quantity + 1, updated_at = NOW() WHERE product_id = ? AND branch_id = ?`,
      [productId, branchId]
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canPurchaseProducts(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const body = await req.json();
    const houseName = normName(body.houseName);
    const branchId = Number(body.branchId) || 1;
    const rawItems = Array.isArray(body.items) && body.items.length > 0 ? body.items : [body];
    const items = rawItems.map((it: any) => ({
      productId: it.productId ? Number(it.productId) : null,
      productName: String(it.productName || '').trim(),
      productBrand: it.productBrand?.trim() || null,
      productCategory: it.productCategory?.trim() || null,
      productModel: it.productModel?.trim() || null,
      serialNumber: String(it.serialNumber || '').trim(),
      quantity: Math.max(1, Number(it.quantity) || 1),
      costPrice: Number(it.costPrice) || 0,
      unitPrice: Number(it.unitPrice) || 0,
      warrantyPeriod: it.warrantyPeriod?.trim() || '1 Year Official Warranty',
    }));
    if (!houseName) return NextResponse.json({ success: false, error: 'Partner house is required.' }, { status: 400 });
    if (items.some((it: any) => !it.productName || !it.serialNumber)) {
      return NextResponse.json({ success: false, error: 'Every product needs a name and a serial number.' }, { status: 400 });
    }

    const isLend = body.isLend !== false;
    const invoiceTotal = items.reduce((s: number, it: any) => s + it.unitPrice * it.quantity, 0);
    const initialPaid = isLend ? Math.min(Number(body.paidAmount) || 0, invoiceTotal) : invoiceTotal;
    const invoiceNo = await nextSaleInvoiceNo();

    const headerResult: any = await query(
      `INSERT INTO partner_invoices (invoice_no, type, house_name, house_contact, house_phone, house_address, branch_id, total_amount, paid_amount, due_amount, is_lend, payment_status, payment_method, payment_reference, notes, created_by)
       VALUES (?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceNo, houseName,
        body.houseContact?.trim() || null, body.housePhone?.trim() || null, body.houseAddress?.trim() || null,
        branchId, invoiceTotal, initialPaid, invoiceTotal - initialPaid,
        isLend ? 1 : 0, deriveStatus(initialPaid, invoiceTotal - initialPaid),
        initialPaid > 0 ? (body.paymentMethod || 'Cash') : null,
        body.paymentReference?.trim() || null,
        body.notes?.trim() || null, user.id,
      ]
    );
    const invoiceId = headerResult?.insertId;
    if (!invoiceId) {
      return NextResponse.json({ success: false, error: 'Failed to create the invoice. Please try again.' }, { status: 500 });
    }

    let remainingPaid = initialPaid;
    const insertedIds: number[] = [];
    const rollback = async () => {
      for (let j = 0; j < insertedIds.length; j++) {
        const prev = items[j];
        if (prev.serialNumber) await flipSerialBack(prev.serialNumber, branchId, prev.productId);
      }
      await query(`DELETE FROM other_house_sales WHERE invoice_id = ?`, [invoiceId]);
      await query(`DELETE FROM partner_invoices WHERE id = ?`, [invoiceId]);
    };

    for (const it of items) {
      const lineTotal = it.unitPrice * it.quantity;
      const linePaid = Math.min(remainingPaid, lineTotal);
      remainingPaid -= linePaid;
      const lineDue = lineTotal - linePaid;
      const insertResult: any = await query(
        `INSERT INTO other_house_sales (
          invoice_no, invoice_id, house_name, house_contact, house_phone, house_address,
          branch_id, product_id, product_name, product_brand, product_category, product_model,
          serial_number, quantity, cost_price, unit_price, total_amount, warranty_period,
          is_lend, payment_status, paid_amount, due_amount,
          payment_method, payment_reference, paid_at, received_by_name, payment_notes,
          status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
        [
          invoiceNo, invoiceId, houseName,
          body.houseContact?.trim() || null, body.housePhone?.trim() || null, body.houseAddress?.trim() || null,
          branchId, it.productId, it.productName, it.productBrand, it.productCategory, it.productModel,
          it.serialNumber, it.quantity, it.costPrice, it.unitPrice, lineTotal, it.warrantyPeriod,
          isLend ? 1 : 0, deriveStatus(linePaid, lineDue), linePaid, lineDue,
          linePaid > 0 ? (body.paymentMethod || 'Cash') : null,
          body.paymentReference?.trim() || null,
          linePaid > 0 ? new Date() : null,
          body.receivedByName?.trim() || user.name || 'Manager',
          body.paymentNotes?.trim() || null,
          body.notes?.trim() || null, user.id,
        ]
      );
      const newId = insertResult?.insertId;
      if (!newId) {
        await rollback();
        return NextResponse.json({ success: false, error: 'Failed to save every product on this invoice — nothing was recorded. Please try again.' }, { status: 500 });
      }
      insertedIds.push(newId);
      if (it.serialNumber) await flipSerialSold(it.serialNumber, branchId);
    }

    if (initialPaid > 0) {
      await query(
        `INSERT INTO partner_house_payments (house_name, branch_id, type, sale_id, invoice_id, reference_no, product_name, serial_number, amount, payment_method, payment_reference, notes, received_by_name, recorded_by, created_at)
         VALUES (?, ?, 'sale_collection', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          houseName, branchId, insertedIds[0], invoiceId, invoiceNo,
          items.length > 1 ? `${items[0].productName} +${items.length - 1} more items` : items[0].productName,
          items[0].serialNumber, initialPaid, body.paymentMethod || 'Cash',
          body.paymentReference?.trim() || null, body.paymentNotes?.trim() || null,
          body.receivedByName?.trim() || user.name || 'Manager', user.id,
        ]
      );
    }

    await logAudit({ module: 'purchases', action: 'other_house_sale_created', recordId: invoiceId, newData: { invoiceNo, houseName, items: items.length, totalAmount: invoiceTotal } });
    return NextResponse.json({
      success: true,
      message: items.length > 1 ? `Sale invoice ${invoiceNo} recorded with ${items.length} products` : 'Sale recorded successfully',
      id: invoiceId, invoiceNo,
    });
  } catch (error: any) {
    console.error('Create other house sale error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to record sale' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canManagePurchases(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const body = await req.json();
    if (body.action !== 'collect_payment') {
      return NextResponse.json({ success: false, error: 'Invalid action specified.' }, { status: 400 });
    }
    const invoiceNo = body.invoiceNo;
    if (!invoiceNo) return NextResponse.json({ success: false, error: 'Invoice number is required.' }, { status: 400 });
    const invoice = await getInvoiceByNo(invoiceNo);
    if (!invoice || invoice.type !== 'sale') return NextResponse.json({ success: false, error: 'Sale invoice not found.' }, { status: 404 });

    const amount = Number(body.amount) || 0;
    if (amount <= 0) return NextResponse.json({ success: false, error: 'Collection amount must be greater than zero.' }, { status: 400 });
    if (amount > Number(invoice.due_amount) + 0.001) {
      return NextResponse.json({ success: false, error: `Amount exceeds the invoice due of ${invoice.due_amount}.` }, { status: 400 });
    }

    const result = await applyInvoicePayment({
      invoice, amount, kind: 'sale_collection',
      paymentMethod: body.paymentMethod || 'Cash',
      paymentReference: body.paymentReference?.trim() || null,
      notes: body.notes?.trim() || null,
      actorName: body.receivedByName?.trim() || user.name || 'Manager', actorId: user.id,
    });
    await logAudit({ module: 'purchases', action: 'other_house_sale_collected', recordId: invoice.id, newData: { invoiceNo, amount } });
    return NextResponse.json({ success: true, message: 'Collection recorded', ...result });
  } catch (error: any) {
    console.error('Collect other house sale error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to collect payment' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canManagePurchases(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const invoiceNo = new URL(req.url).searchParams.get('invoice_no') || '';
    if (!invoiceNo) return NextResponse.json({ success: false, error: 'Invoice number is required.' }, { status: 400 });
    const invoice = await getInvoiceByNo(invoiceNo);
    if (!invoice || invoice.type !== 'sale') return NextResponse.json({ success: false, error: 'Sale invoice not found.' }, { status: 404 });

    const lines = await query<any[]>(`SELECT * FROM other_house_sales WHERE invoice_id = ?`, [invoice.id]);
    for (const line of lines || []) {
      if (line.serial_number) await flipSerialBack(line.serial_number, line.branch_id, line.product_id);
    }
    await query(`DELETE FROM partner_house_payments WHERE invoice_id = ?`, [invoice.id]);
    await query(`DELETE FROM other_house_sales WHERE invoice_id = ?`, [invoice.id]);
    await query(`DELETE FROM partner_invoices WHERE id = ?`, [invoice.id]);
    await logAudit({ module: 'purchases', action: 'other_house_sale_deleted', recordId: invoice.id, oldData: { invoiceNo } });
    return NextResponse.json({ success: true, message: `Sale invoice ${invoiceNo} deleted. Serial numbers restored to stock.` });
  } catch (error: any) {
    console.error('Delete other house sale error:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete sale invoice' }, { status: 500 });
  }
}
