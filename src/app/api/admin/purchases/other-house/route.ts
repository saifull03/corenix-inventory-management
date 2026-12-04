import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { getCurrentUser, canManagePurchases, canPurchaseProducts } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!canPurchaseProducts(user)) {
      return NextResponse.json({ success: false, error: 'Forbidden: You do not have permission to access purchases' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || '';
    const paymentStatus = searchParams.get('payment_status') || 'all'; // 'all', 'lend', 'paid', 'partially_paid'
    let branchId = searchParams.get('branch_id');

    // If Store Manager, lock/filter to their assigned branch if requested
    if (!canManagePurchases(user) && user.branch_id && !branchId) {
      branchId = String(user.branch_id);
    }

    let sql = `
      SELECT ohp.*,
             b.name as branch_name, b.code as branch_code
      FROM other_house_purchases ohp
      LEFT JOIN branches b ON ohp.branch_id = b.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (paymentStatus && paymentStatus !== 'all') {
      sql += ` AND ohp.payment_status = ?`;
      params.push(paymentStatus);
    }

    if (branchId) {
      sql += ` AND ohp.branch_id = ?`;
      params.push(branchId);
    }

    if (search.trim()) {
      sql += ` AND (
        ohp.tracking_number LIKE ? OR
        ohp.house_name LIKE ? OR
        ohp.product_name LIKE ? OR
        ohp.serial_number LIKE ? OR
        ohp.house_contact LIKE ? OR
        ohp.house_phone LIKE ?
      )`;
      const s = `%${search.trim()}%`;
      params.push(s, s, s, s, s, s);
    }

    sql += ` ORDER BY ohp.created_at DESC`;

    const purchases = await query<any[]>(sql, params);

    // Compute metrics
    const [metricsRow] = await query<any[]>(`
      SELECT 
        COUNT(*) as total_count,
        COALESCE(SUM(total_cost), 0) as total_value,
        COALESCE(SUM(CASE WHEN payment_status = 'lend' OR payment_status = 'partially_paid' THEN due_amount ELSE 0 END), 0) as total_lend_due,
        COUNT(CASE WHEN payment_status = 'lend' OR payment_status = 'partially_paid' THEN 1 END) as lend_count,
        COUNT(CASE WHEN payment_status = 'paid' THEN 1 END) as paid_count,
        COALESCE(SUM(paid_amount), 0) as total_paid
      FROM other_house_purchases
    `);

    // Fetch active branches
    const branches = await query<any[]>(`SELECT id, name, code FROM branches WHERE is_active = 1 ORDER BY id ASC`);

    // Fetch existing catalog products for easy selection
    const products = await query<any[]>(`
      SELECT p.id, p.name, p.sku, p.selling_price, p.purchase_cost, p.warranty_period,
             b.name as brand_name, c.name as category_name
      FROM products p
      LEFT JOIN brands b ON p.brand_id = b.id
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.status = 'published'
      ORDER BY p.name ASC
      LIMIT 200
    `);

    // Fetch known other house names for autocomplete
    const knownHouses = await query<any[]>(`
      SELECT DISTINCT house_name, house_contact, house_phone, house_address 
      FROM other_house_purchases 
      ORDER BY house_name ASC
    `);

    return NextResponse.json({
      success: true,
      purchases: purchases || [],
      metrics: metricsRow || {
        total_count: 0,
        total_value: 0,
        total_lend_due: 0,
        lend_count: 0,
        paid_count: 0,
        total_paid: 0,
      },
      branches: branches || [],
      products: products || [],
      knownHouses: knownHouses || [],
    });
  } catch (error: any) {
    console.error('Fetch other house purchases error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch other house purchases' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!canPurchaseProducts(user)) {
      return NextResponse.json({ success: false, error: 'Forbidden: You do not have permission to record purchases' }, { status: 403 });
    }

    const body = await req.json();
    let {
      houseName,
      houseContact = '',
      housePhone = '',
      houseAddress = '',
      supplierId = null,
      branchId,
      isLend = true,
      paidAmount = 0,
      paymentMethod = null,
      paymentReference = null,
      paidByName = null,
      paymentNotes = null,
      notes = '',
      addToInventory = true,
    } = body;

    // If Store Manager, lock branch to their assigned branch
    if (!canManagePurchases(user) && user.branch_id) {
      branchId = user.branch_id;
    }

    // Line items: one invoice can hold many products (any category).
    // body.items[] is the multi-line form; the legacy single-product body is one line.
    const rawItems: any[] = Array.isArray(body.items) && body.items.length > 0 ? body.items : [body];
    const items = rawItems.map((it: any) => ({
      productId: it.productId ?? null,
      productName: (it.productName || '').toString().trim(),
      productBrand: (it.productBrand || '').toString().trim(),
      productCategory: (it.productCategory || '').toString().trim(),
      productModel: (it.productModel || '').toString().trim(),
      serialNumber: (it.serialNumber || '').toString().trim(),
      quantity: Number(it.quantity) || 1,
      unitCost: Number(it.unitCost),
      sellingPrice: Number(it.sellingPrice) || 0,
      warrantyPeriod: it.warrantyPeriod || '1 Year Official Warranty',
    }));

    if (!houseName || !branchId) {
      return NextResponse.json(
        { success: false, error: 'House Name and Branch are required.' },
        { status: 400 }
      );
    }
    for (const it of items) {
      if (!it.productName || !it.serialNumber || it.unitCost === undefined || isNaN(it.unitCost)) {
        return NextResponse.json(
          { success: false, error: 'Every invoice line needs a Product Name, Serial Number, and Unit Cost.' },
          { status: 400 }
        );
      }
    }

    const invoiceTotal = items.reduce((s, it) => s + it.unitCost * it.quantity, 0);
    const initialPaid = Math.min(Number(paidAmount) || 0, invoiceTotal);
    const invoiceDue = Math.max(0, invoiceTotal - initialPaid);
    const paymentStatus: 'lend' | 'paid' | 'partially_paid' =
      !isLend || invoiceDue <= 0 ? 'paid' : initialPaid > 0 ? 'partially_paid' : 'lend';

    // One invoice number for the whole invoice — every line shares it.
    let trackingNumber = '';
    for (let attempt = 0; attempt < 8 && !trackingNumber; attempt++) {
      const cand = `OHP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const exists = await queryOne<any>(`SELECT id FROM other_house_purchases WHERE invoice_no = ?`, [cand]);
      if (!exists) trackingNumber = cand;
    }
    if (!trackingNumber) {
      trackingNumber = `OHP-${new Date().getFullYear()}-${Date.now() % 100000}`;
    }

    // Allocate the upfront payment across the lines in order, so each line's
    // paid/due stays consistent and invoice totals are simple sums.
    let remainingPaid = initialPaid;
    const insertedIds: number[] = [];

    for (const it of items) {
      const lineTotal = it.unitCost * it.quantity;
      const linePaid = Math.min(remainingPaid, lineTotal);
      remainingPaid -= linePaid;
      const lineDue = Math.max(0, lineTotal - linePaid);

      let lineStatus: 'lend' | 'paid' | 'partially_paid' = 'lend';
      let linePaidAt: Date | null = null;
      if (!isLend || lineDue <= 0) {
        lineStatus = 'paid';
        linePaidAt = new Date();
      } else if (linePaid > 0) {
        lineStatus = 'partially_paid';
        linePaidAt = new Date();
      }

      const insertResult = await query<any>(
        `INSERT INTO other_house_purchases (
          tracking_number, invoice_no, house_name, house_contact, house_phone, house_address,
          supplier_id, branch_id, product_id, product_name, product_brand,
          product_category, product_model, serial_number, quantity,
          unit_cost, total_cost, selling_price, warranty_period,
          is_lend, payment_status, paid_amount, due_amount,
          payment_method, payment_reference, paid_at, paid_by_name, payment_notes,
          status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_stock', ?, 1)`,
        [
          trackingNumber,
          trackingNumber,
          houseName.trim(),
          houseContact.trim() || null,
          housePhone.trim() || null,
          houseAddress.trim() || null,
          supplierId || null,
          branchId,
          it.productId || null,
          it.productName,
          it.productBrand || null,
          it.productCategory || null,
          it.productModel || null,
          it.serialNumber,
          it.quantity,
          it.unitCost,
          lineTotal,
          it.sellingPrice || 0,
          it.warrantyPeriod || '1 Year Official Warranty',
          isLend ? 1 : 0,
          lineStatus,
          linePaid,
          lineDue,
          linePaid > 0 ? (paymentMethod || 'Cash') : null,
          linePaid > 0 ? paymentReference : null,
          linePaidAt,
          linePaid > 0 ? (paidByName || 'Admin') : null,
          paymentNotes || null,
          notes || null,
        ]
      );

      const newId = (insertResult as any).insertId;
      if (!newId) {
        // A line failed to save (DB errors are swallowed by the query layer).
        // Roll back the lines of this invoice that did save — plus their
        // inventory adjustments — so a partial invoice never silently stands.
        for (let j = 0; j < insertedIds.length; j++) {
          const prev = items[j];
          if (addToInventory && prev.productId) {
            await query(
              `UPDATE inventory SET quantity = GREATEST(0, quantity - ?) WHERE product_id = ? AND branch_id = ?`,
              [prev.quantity, prev.productId, branchId]
            );
            await query(
              `DELETE FROM inventory_transactions WHERE reference_type = 'other_house_purchase' AND reference_id = ?`,
              [insertedIds[j]]
            );
          }
        }
        await query(`DELETE FROM other_house_purchases WHERE invoice_no = ?`, [trackingNumber]);
        return NextResponse.json(
          { success: false, error: 'Failed to save every product on this invoice — nothing was recorded. Please try again.' },
          { status: 500 }
        );
      }
      insertedIds.push(newId);

      // Optional inventory adjustment if linked to a registered product
      if (addToInventory && it.productId) {
        try {
          await query(
            `INSERT INTO inventory (product_id, branch_id, quantity)
             VALUES (?, ?, ?)
             ON CONFLICT (product_id, branch_id) DO UPDATE SET quantity = inventory.quantity + EXCLUDED.quantity`,
            [it.productId, branchId, it.quantity]
          );

          await query(
            `INSERT INTO inventory_transactions (
               product_id, branch_id, transaction_type, quantity, reference_type, reference_id, unit_cost, notes, created_by
             ) VALUES (?, ?, 'purchase_receipt', ?, 'other_house_purchase', ?, ?, ?, 1)`,
            [
              it.productId,
              branchId,
              it.quantity,
              newId,
              it.unitCost,
              `Procured from Other House (${houseName}) - SN: ${it.serialNumber}`,
            ]
          );
        } catch (invErr) {
          console.warn('Inventory sync error (non-fatal):', invErr);
        }
      }
    }

    // One payment-log row for the whole invoice's upfront payment
    if (initialPaid > 0 && insertedIds.length > 0) {
      try {
        await query(
          `INSERT INTO partner_house_payments (
            house_name, branch_id, type, purchase_id, reference_no,
            product_name, serial_number, amount, payment_method, payment_reference,
            notes, received_by_name, recorded_by, created_at
          ) VALUES (?, ?, 'purchase_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          [
            houseName.trim(),
            branchId,
            insertedIds[0],
            trackingNumber,
            items.length > 1 ? `${items[0].productName} +${items.length - 1} more items` : items[0].productName,
            items[0].serialNumber,
            initialPaid,
            paymentMethod || 'Cash',
            paymentReference?.trim() || null,
            paymentNotes?.trim() || 'Initial payment on purchase',
            paidByName?.trim() || user.name || 'Accounts Officer',
            user.id || 1,
          ]
        );
      } catch (phpErr) {
        console.warn('partner_house_payments logging error:', phpErr);
      }
    }

    await logAudit({
      module: 'purchases',
      action: 'other_house_purchase_created',
      recordId: insertedIds[0],
      newData: {
        trackingNumber,
        houseName,
        items: items.length,
        totalCost: invoiceTotal,
        isLend,
        paymentStatus,
      },
    });

    return NextResponse.json({
      success: true,
      message: items.length > 1
        ? `Purchase invoice ${trackingNumber} recorded with ${items.length} products`
        : 'Other House Purchase recorded successfully',
      id: insertedIds[0],
      ids: insertedIds,
      trackingNumber,
      invoiceNo: trackingNumber,
      paymentStatus,
    });
  } catch (error: any) {
    console.error('Create other house purchase error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to record purchase' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!canManagePurchases(user)) {
      return NextResponse.json({ success: false, error: 'Forbidden: Only Accounts Manager, Admin, and HR can manage lend settlements' }, { status: 403 });
    }

    const body = await req.json();
    const { action, id } = body;

    let resolvedId = id;
    if (!resolvedId && (body.invoiceNo || body.trackingNumber)) {
      const invKey = body.invoiceNo || body.trackingNumber;
      const firstLine = await queryOne<any>(
        `SELECT id FROM other_house_purchases WHERE invoice_no = ? OR tracking_number = ? ORDER BY id ASC LIMIT 1`,
        [invKey, invKey]
      );
      if (firstLine) resolvedId = firstLine.id;
    }

    if (!resolvedId) {
      return NextResponse.json({ success: false, error: 'Purchase ID required' }, { status: 400 });
    }

    const current = await queryOne<any>(`SELECT * FROM other_house_purchases WHERE id = ?`, [resolvedId]);
    if (!current) {
      return NextResponse.json({ success: false, error: 'Record not found' }, { status: 404 });
    }

    // Action A: Settle or Make Payment for Lend — settles the WHOLE invoice.
    // All lines sharing the invoice number are loaded; the payment is allocated
    // across lines with outstanding due, in order. Single-line invoices behave as before.
    if (action === 'settle_payment') {
      const {
        paymentAmount,
        paymentMethod = 'Cash',
        paymentReference = '',
        paidByName = user.name || 'Accounts Officer',
        paymentNotes = '',
        paidAtDate,
      } = body;

      const invNo = body.invoiceNo || body.trackingNumber || current.invoice_no || current.tracking_number;
      let lines: any[] = [current];
      if (invNo) {
        const group = await query<any>(
          `SELECT * FROM other_house_purchases WHERE invoice_no = ? OR tracking_number = ? ORDER BY id ASC`,
          [invNo, invNo]
        );
        if (group && group.length > 0) lines = group;
      }

      const invTotal = lines.reduce((s, l) => s + Number(l.total_cost || 0), 0);
      const invPaidBefore = lines.reduce((s, l) => s + Number(l.paid_amount || 0), 0);
      const invDueBefore = Math.max(0, invTotal - invPaidBefore);

      const amountToPay = Number(paymentAmount) || invDueBefore;
      if (amountToPay <= 0) {
        return NextResponse.json({ success: false, error: 'Payment amount must be greater than zero.' }, { status: 400 });
      }

      const paymentDate = paidAtDate ? new Date(paidAtDate) : new Date();
      const noteText = `[${paymentDate.toLocaleString()}] Paid ৳${amountToPay.toLocaleString()} via ${paymentMethod}${paymentReference ? ` (Ref: ${paymentReference})` : ''}. Settled by: ${paidByName || user.name}. ${paymentNotes || ''}`.trim();

      let remaining = amountToPay;
      for (const l of lines) {
        if (remaining <= 0) break;
        const lineDue = Math.max(0, Number(l.total_cost || 0) - Number(l.paid_amount || 0));
        if (lineDue <= 0) continue;
        const alloc = Math.min(remaining, lineDue);
        remaining -= alloc;
        const newLinePaid = Number(l.paid_amount || 0) + alloc;
        const newLineDue = Math.max(0, Number(l.total_cost || 0) - newLinePaid);
        const newLineStatus = newLineDue <= 0 ? 'paid' : 'partially_paid';
        await query(
          `UPDATE other_house_purchases
           SET paid_amount = ?, due_amount = ?, payment_status = ?,
               payment_method = ?, payment_reference = ?, paid_at = ?,
               paid_by_name = ?, payment_notes = CONCAT(COALESCE(CONCAT(payment_notes, '\n---\n'), ''), ?::text)
           WHERE id = ?`,
          [
            newLinePaid,
            newLineDue,
            newLineStatus,
            paymentMethod,
            paymentReference || null,
            paymentDate,
            paidByName || user.name || 'Accounts Officer',
            noteText,
            l.id,
          ]
        );
      }

      const newPaidTotal = invPaidBefore + amountToPay;
      const newDue = Math.max(0, invTotal - newPaidTotal);
      const newStatus = newDue <= 0 ? 'paid' : 'partially_paid';

      // One payment-log row for the whole invoice settlement
      try {
        await query(
          `INSERT INTO partner_house_payments (
            house_name, branch_id, type, purchase_id, reference_no,
            product_name, serial_number, amount, payment_method, payment_reference,
            notes, received_by_name, recorded_by, created_at
          ) VALUES (?, ?, 'purchase_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            lines[0].house_name,
            lines[0].branch_id,
            lines[0].id,
            invNo,
            lines.length > 1 ? `${lines[0].product_name} +${lines.length - 1} more items` : lines[0].product_name,
            lines[0].serial_number,
            amountToPay,
            paymentMethod,
            paymentReference || null,
            paymentNotes || 'Lend settlement payment',
            paidByName || user.name || 'Accounts Officer',
            user.id || 1,
            paymentDate,
          ]
        );
      } catch (phpErr) {
        console.warn('Failed to log settle payment in partner_house_payments:', phpErr);
      }

      await logAudit({
        module: 'purchases',
        action: 'other_house_lend_settled',
        recordId: lines[0].id,
        oldData: { paid_amount: invPaidBefore, due_amount: invDueBefore },
        newData: { paid_amount: newPaidTotal, due_amount: newDue, payment_status: newStatus, invoice_no: invNo, lines: lines.length },
      });

      return NextResponse.json({
        success: true,
        message: newDue <= 0 ? 'Invoice fully settled' : 'Partial payment recorded',
        paymentStatus: newStatus,
        paidAt: paymentDate,
        dueAmount: newDue,
      });
    }

    // Action B: Update Product / Inventory Status
    if (action === 'update_status') {
      const { status, notes } = body;
      if (!status) {
        return NextResponse.json({ success: false, error: 'Status is required' }, { status: 400 });
      }

      await query(
        `UPDATE other_house_purchases SET status = ?, notes = COALESCE(?, notes) WHERE id = ?`,
        [status, notes || null, id]
      );

      await logAudit({
        module: 'purchases',
        action: 'other_house_status_updated',
        recordId: id,
        newData: { status, notes, updatedBy: user.id },
      });

      return NextResponse.json({ success: true, message: `Status updated to ${status}` });
    }

    return NextResponse.json({ success: false, error: 'Invalid action provided' }, { status: 400 });
  } catch (error: any) {
    console.error('Update other house purchase error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to update record' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (!canManagePurchases(user)) {
      return NextResponse.json({ success: false, error: 'Forbidden: Only Accounts Manager, Admin, and HR can delete purchase records' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID required' }, { status: 400 });
    }

    const current = await queryOne<any>(`SELECT * FROM other_house_purchases WHERE id = ?`, [id]);
    if (!current) {
      return NextResponse.json({ success: false, error: 'Record not found' }, { status: 404 });
    }

    await query(`DELETE FROM other_house_purchases WHERE id = ?`, [id]);

    await logAudit({
      module: 'purchases',
      action: 'other_house_purchase_deleted',
      recordId: Number(id),
      oldData: current,
      newData: { deletedBy: user.id },
    });

    return NextResponse.json({ success: true, message: 'Record deleted successfully' });
  } catch (error: any) {
    console.error('Delete other house purchase error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to delete' }, { status: 500 });
  }
}
