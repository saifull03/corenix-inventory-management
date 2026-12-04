import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getCurrentUser, canManagePurchases, canPurchaseProducts } from '@/lib/auth';
import {
  normName, deriveStatus, getInvoiceByNo, nextPurchaseInvoiceNo, applyInvoicePayment, resolveUnitSerials,
  expandSerialField, registerPurchaseSerials, unregisterPurchaseSerials,
} from '@/lib/partner-invoices';

// Partner-house PURCHASES on the invoice-header model:
// partner_invoices (type='purchase') is the money record; other_house_purchases
// rows are its line items (invoice_id). Payments go through applyInvoicePayment.

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canPurchaseProducts(user)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

    const invoices = await query<any[]>(
      `SELECT * FROM partner_invoices WHERE type = 'purchase' ORDER BY created_at DESC, id DESC`
    );
    const lines = await query<any[]>(
      `SELECT * FROM other_house_purchases WHERE invoice_id IS NOT NULL ORDER BY id ASC`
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
    const branches = await query<any[]>(`SELECT id, name, code FROM branches WHERE is_active = 1 ORDER BY id`);
    return NextResponse.json({ success: true, invoices: withLines, branches: branches || [] });
  } catch (error: any) {
    console.error('Fetch other house purchases error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch purchases' }, { status: 500 });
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
      serialNumbers: Array.isArray(it.serialNumbers) ? it.serialNumbers.map((s: any) => String(s || '').trim()).filter(Boolean) : [],
      quantity: Math.max(1, Number(it.quantity) || 1),
      unitCost: Number(it.unitCost) || 0,
      sellingPrice: it.sellingPrice != null ? Number(it.sellingPrice) : null,
      warrantyPeriod: it.warrantyPeriod?.trim() || '1 Year Official Warranty',
    }));
    if (!houseName) return NextResponse.json({ success: false, error: 'Partner house is required.' }, { status: 400 });
    if (items.some((it: any) => !it.productName || (!it.serialNumber && it.serialNumbers.length === 0))) {
      return NextResponse.json({ success: false, error: 'Every product needs a name and serial numbers (one per unit).' }, { status: 400 });
    }

    const addToInventory = body.addToInventory !== false;
    const isLend = body.isLend !== false;
    const invoiceTotal = items.reduce((s: number, it: any) => s + it.unitCost * it.quantity, 0);
    const initialPaid = isLend ? Math.min(Number(body.paidAmount) || 0, invoiceTotal) : invoiceTotal;
    const invoiceNo = await nextPurchaseInvoiceNo();

    const headerResult: any = await query(
      `INSERT INTO partner_invoices (invoice_no, type, house_name, house_contact, house_phone, house_address, branch_id, total_amount, paid_amount, due_amount, is_lend, payment_status, payment_method, payment_reference, notes, created_by)
       VALUES (?, 'purchase', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

    // Insert lines — ONE LINE PER PRODUCT with its quantity; every unit's
    // serial number is stored as a list on that line (Serial 1..N under the
    // product on the invoice). The upfront payment is allocated across the
    // product lines in order.
    let remainingPaid = initialPaid;
    const insertedIds: number[] = [];
    const rollback = async () => {
      for (let j = 0; j < insertedIds.length; j++) {
        const prev = items[j];
        if (addToInventory && prev.productId) {
          await query(`UPDATE inventory SET quantity = GREATEST(0, quantity - ?) WHERE product_id = ? AND branch_id = ?`, [prev.quantity, prev.productId, branchId]);
          await query(`DELETE FROM inventory_transactions WHERE reference_type = 'other_house_purchase' AND reference_id = ?`, [insertedIds[j]]);
        }
      }
      await query(`DELETE FROM other_house_purchases WHERE invoice_id = ?`, [invoiceId]);
      await query(`DELETE FROM partner_invoices WHERE id = ?`, [invoiceId]);
    };

    for (const it of items) {
      const serials = resolveUnitSerials(it.serialNumber, it.serialNumbers, it.quantity);
      const serialField = serials.join(', ');
      const lineTotal = it.unitCost * it.quantity;
      const linePaid = Math.min(remainingPaid, lineTotal);
      remainingPaid -= linePaid;
      const lineDue = lineTotal - linePaid;
      const insertResult: any = await query(
        `INSERT INTO other_house_purchases (
          tracking_number, invoice_no, invoice_id, house_name, house_contact, house_phone, house_address,
          branch_id, product_id, product_name, product_brand, product_category, product_model,
          serial_number, quantity, unit_cost, total_cost, selling_price, warranty_period,
          is_lend, payment_status, paid_amount, due_amount,
          payment_method, payment_reference, paid_at, paid_by_name, payment_notes,
          status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_stock', ?, ?)`,
        [
          invoiceNo, invoiceNo, invoiceId, houseName,
          body.houseContact?.trim() || null, body.housePhone?.trim() || null, body.houseAddress?.trim() || null,
          branchId, it.productId, it.productName, it.productBrand, it.productCategory, it.productModel,
          serialField, it.quantity, it.unitCost, lineTotal, it.sellingPrice, it.warrantyPeriod,
          isLend ? 1 : 0, deriveStatus(linePaid, lineDue), linePaid, lineDue,
          linePaid > 0 ? (body.paymentMethod || 'Cash') : null,
          body.paymentReference?.trim() || null,
          linePaid > 0 ? new Date() : null,
          linePaid > 0 ? (user.name || 'Manager') : null,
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

      if (addToInventory && it.productId) {
        try {
          await query(
            `INSERT INTO inventory (product_id, branch_id, quantity) VALUES (?, ?, ?)
             ON CONFLICT (product_id, branch_id) DO UPDATE SET quantity = inventory.quantity + EXCLUDED.quantity`,
            [it.productId, branchId, it.quantity]
          );
          await query(
            `INSERT INTO inventory_transactions (product_id, branch_id, transaction_type, quantity, reference_type, reference_id, unit_cost, notes, created_by)
             VALUES (?, ?, 'purchase_receipt', ?, 'other_house_purchase', ?, ?, ?, ?)`,
            [it.productId, branchId, it.quantity, newId, it.unitCost, `Procured from Other House (${houseName}) - SN: ${serials[0]}${serials.length > 1 ? ` +${serials.length - 1} more` : ''}`, user.id]
          );
        } catch (invErr) {
          console.warn('Inventory sync error (non-fatal):', invErr);
        }
        // Register every unit's serial in the central serial registry so it
        // is findable in Inventory / POS (previously serials lived only as
        // text on the invoice line and could not be found anywhere).
        try {
          await registerPurchaseSerials(it.productId, branchId, serials);
        } catch (serErr) {
          console.warn('Serial registration error (non-fatal):', serErr);
        }
      }
    }

    if (initialPaid > 0) {
      await query(
        `INSERT INTO partner_house_payments (house_name, branch_id, type, purchase_id, invoice_id, reference_no, product_name, serial_number, amount, payment_method, payment_reference, notes, received_by_name, recorded_by, created_at)
         VALUES (?, ?, 'purchase_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          houseName, branchId, insertedIds[0], invoiceId, invoiceNo,
          items.length > 1 ? `${items[0].productName} +${items.length - 1} more items` : items[0].productName,
          resolveUnitSerials(items[0].serialNumber, items[0].serialNumbers, items[0].quantity)[0], initialPaid, body.paymentMethod || 'Cash',
          body.paymentReference?.trim() || null, body.paymentNotes?.trim() || null,
          user.name || 'Manager', user.id,
        ]
      );
    }

    await logAudit({ module: 'purchases', action: 'other_house_purchase_created', recordId: invoiceId, newData: { invoiceNo, houseName, items: items.length, totalCost: invoiceTotal } });
    return NextResponse.json({
      success: true,
      message: items.length > 1 ? `Purchase invoice ${invoiceNo} recorded with ${items.length} products` : 'Purchase recorded successfully',
      id: invoiceId, invoiceNo, trackingNumber: invoiceNo,
    });
  } catch (error: any) {
    console.error('Create other house purchase error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to record purchase' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canManagePurchases(user)) return NextResponse.json({ success: false, error: 'Forbidden: Only Accounts Manager, Admin, and HR can manage lend settlements' }, { status: 403 });

    const body = await req.json();
    if (body.action !== 'settle_payment') {
      return NextResponse.json({ success: false, error: 'Invalid action specified.' }, { status: 400 });
    }
    const invoiceNo = body.invoiceNo || body.trackingNumber;
    if (!invoiceNo) return NextResponse.json({ success: false, error: 'Invoice number is required.' }, { status: 400 });
    const invoice = await getInvoiceByNo(invoiceNo);
    if (!invoice || invoice.type !== 'purchase') return NextResponse.json({ success: false, error: 'Purchase invoice not found.' }, { status: 404 });

    const amount = Number(body.amount) || 0;
    if (amount <= 0) return NextResponse.json({ success: false, error: 'Payment amount must be greater than zero.' }, { status: 400 });
    if (amount > Number(invoice.due_amount) + 0.001) {
      return NextResponse.json({ success: false, error: `Amount exceeds the invoice due of ${invoice.due_amount}.` }, { status: 400 });
    }

    const result = await applyInvoicePayment({
      invoice, amount, kind: 'purchase_payment',
      paymentMethod: body.paymentMethod || 'Cash',
      paymentReference: body.paymentReference?.trim() || null,
      notes: body.notes?.trim() || null,
      actorName: user.name || 'Manager', actorId: user.id,
    });
    await logAudit({ module: 'purchases', action: 'other_house_purchase_settled', recordId: invoice.id, newData: { invoiceNo, amount } });
    return NextResponse.json({ success: true, message: 'Payment recorded', ...result });
  } catch (error: any) {
    console.error('Settle other house purchase error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to settle payment' }, { status: 500 });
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
    if (!invoice || invoice.type !== 'purchase') return NextResponse.json({ success: false, error: 'Purchase invoice not found.' }, { status: 404 });

    const lines = await query<any[]>(`SELECT * FROM other_house_purchases WHERE invoice_id = ?`, [invoice.id]);
    for (const line of lines || []) {
      if (line.status === 'in_stock' && line.product_id) {
        await query(`UPDATE inventory SET quantity = GREATEST(0, quantity - ?) WHERE product_id = ? AND branch_id = ?`, [line.quantity, line.product_id, line.branch_id]);
        await query(`DELETE FROM inventory_transactions WHERE reference_type = 'other_house_purchase' AND reference_id = ?`, [line.id]);
        await unregisterPurchaseSerials(expandSerialField(line.serial_number, Number(line.quantity || 1)));
      }
    }
    await query(`DELETE FROM partner_house_payments WHERE invoice_id = ?`, [invoice.id]);
    await query(`DELETE FROM other_house_purchases WHERE invoice_id = ?`, [invoice.id]);
    await query(`DELETE FROM partner_invoices WHERE id = ?`, [invoice.id]);
    await logAudit({ module: 'purchases', action: 'other_house_purchase_deleted', recordId: invoice.id, oldData: { invoiceNo } });
    return NextResponse.json({ success: true, message: `Purchase invoice ${invoiceNo} deleted` });
  } catch (error: any) {
    console.error('Delete other house purchase error:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete purchase invoice' }, { status: 500 });
  }
}
