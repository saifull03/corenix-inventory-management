import { query, queryOne } from '@/lib/db';

// Shared helpers for the Partner House (Purchases & Procurement) module.
// Model: partner_invoices is the invoice HEADER and the single source of
// truth for money (total / paid / due / status). other_house_purchases and
// other_house_sales hold the line items. partner_house_payments is the
// payment log, one row per payment, tied to the header via invoice_id.

export const normName = (s: any) => String(s || '').replace(/\s+/g, ' ').trim();

export function deriveStatus(paid: number, due: number): string {
  if (due <= 0) return 'paid';
  if (paid > 0) return 'partially_paid';
  return 'lend';
}

export async function getInvoiceByNo(invoiceNo: string) {
  return queryOne<any>(`SELECT * FROM partner_invoices WHERE invoice_no = ?`, [invoiceNo]);
}

export async function nextPurchaseInvoiceNo(): Promise<string> {
  const year = new Date().getFullYear();
  for (let i = 0; i < 20; i++) {
    const candidate = `OHP-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
    const exists = await queryOne<any>(`SELECT id FROM partner_invoices WHERE invoice_no = ?`, [candidate]);
    if (!exists) return candidate;
  }
  return `OHP-${year}-${Date.now() % 100000}`;
}

export async function nextSaleInvoiceNo(): Promise<string> {
  const now = new Date();
  const prefix = `OHS-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const row = await queryOne<any>(
    `SELECT COUNT(*)::int AS c FROM partner_invoices WHERE type = 'sale' AND invoice_no LIKE ?`,
    [`${prefix}-%`]
  );
  return `${prefix}-${String((row?.c || 0) + 1).padStart(4, '0')}`;
}

// Distribute a payment across an invoice's lines in id order, keeping each
// line's paid/due/status in step with the header. Returns nothing; the
// caller updates the header itself.
export async function allocateToLines(
  table: 'other_house_purchases' | 'other_house_sales',
  invoiceId: number,
  amount: number
) {
  const lines = await query<any[]>(
    `SELECT id, due_amount FROM ${table} WHERE invoice_id = ? AND due_amount > 0 ORDER BY id ASC`,
    [invoiceId]
  );
  let remaining = amount;
  for (const line of lines || []) {
    if (remaining <= 0) break;
    const pay = Math.min(remaining, Number(line.due_amount));
    remaining -= pay;
    await query(
      `UPDATE ${table}
       SET paid_amount = paid_amount + ?, due_amount = due_amount - ?,
           payment_status = CASE WHEN due_amount - ? <= 0 THEN 'paid' ELSE 'partially_paid' END,
           paid_at = NOW(), updated_at = NOW()
       WHERE id = ?`,
      [pay, pay, pay, line.id]
    );
  }
}

// Apply a payment (or collection) to an invoice header + lines + log.
// kind: 'purchase_payment' (we pay the house) | 'sale_collection' (house pays us)
export async function applyInvoicePayment(opts: {
  invoice: any;
  amount: number;
  kind: 'purchase_payment' | 'sale_collection';
  paymentMethod?: string | null;
  paymentReference?: string | null;
  notes?: string | null;
  actorName?: string | null;
  actorId: number;
}) {
  const { invoice, amount, kind } = opts;
  const newPaid = Number(invoice.paid_amount) + amount;
  const newDue = Math.max(0, Number(invoice.total_amount) - newPaid);
  const status = deriveStatus(newPaid, newDue);
  await query(
    `UPDATE partner_invoices SET paid_amount = ?, due_amount = ?, payment_status = ?,
       payment_method = COALESCE(?, payment_method), updated_at = NOW() WHERE id = ?`,
    [newPaid, newDue, status, opts.paymentMethod || null, invoice.id]
  );
  await allocateToLines(kind === 'purchase_payment' ? 'other_house_purchases' : 'other_house_sales', invoice.id, amount);
  await query(
    `INSERT INTO partner_house_payments (
       house_name, branch_id, type, purchase_id, sale_id, invoice_id, reference_no,
       product_name, serial_number, amount, payment_method, payment_reference,
       notes, received_by_name, recorded_by, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      invoice.house_name,
      invoice.branch_id,
      kind,
      null,
      null,
      invoice.id,
      invoice.invoice_no,
      null,
      null,
      amount,
      opts.paymentMethod || 'Cash',
      opts.paymentReference || null,
      opts.notes || null,
      opts.actorName || null,
      opts.actorId,
    ]
  );
  return { paid_amount: newPaid, due_amount: newDue, payment_status: status };
}

// Expand a purchased product into one serial per unit. Purchases are stored
// as one line per unit (quantity 1, its own serial), grouped under the
// product on the invoice. Accepts an explicit serial list, a single serial
// for quantity 1, or a range like 'GEN-X-001-010'.
export function resolveUnitSerials(serialNumber: string, serialNumbers: string[], quantity: number): string[] {
  if (serialNumbers.length === quantity) return serialNumbers;
  if (quantity === 1) return [serialNumber || serialNumbers[0] || ''];
  const m = (serialNumber || '').match(/^(.*-)(\d+)-(\d+)$/);
  if (m) {
    const start = parseInt(m[2], 10);
    const end = parseInt(m[3], 10);
    if (end - start + 1 === quantity) {
      const width = m[2].length;
      return Array.from({ length: quantity }, (_, i) => `${m[1]}${String(start + i).padStart(width, '0')}`);
    }
  }
  const base = serialNumbers[0] || serialNumber;
  return Array.from({ length: quantity }, (_, i) => serialNumbers[i] || `${base}-${i + 1}`);
}

// Expand a stored serial field back into the per-unit serial list: a stored
// comma list, a range (GEN-X-001-010), or a single serial.
export function expandSerialField(serialField: string | null | undefined, quantity: number): string[] {
  const raw = String(serialField || '').trim();
  if (!raw) return [];
  if (raw.includes(',')) return raw.split(',').map((s) => s.trim()).filter(Boolean);
  return resolveUnitSerials(raw, [], Math.max(1, quantity || 1));
}

// Register purchased units in the central serial registry (product_serials)
// so they appear in the Inventory Serial Directory, POS serial pickers and
// transfers — a partner purchase used to record serials only as text on the
// invoice line, which left them invisible to the rest of the system.
export async function registerPurchaseSerials(productId: number, branchId: number, serials: string[], status: string = 'available') {
  for (const s of serials) {
    if (!s) continue;
    await query(
      `INSERT INTO product_serials (product_id, branch_id, serial_number, status)
       VALUES (?, ?, ?, ?) ON CONFLICT (serial_number) DO NOTHING`,
      [productId, branchId, s, status]
    );
  }
}

// Remove still-available serials that a deleted purchase had registered.
export async function unregisterPurchaseSerials(serials: string[]) {
  for (const s of serials) {
    if (!s) continue;
    await query(`DELETE FROM product_serials WHERE serial_number = ? AND status = 'available'`, [s]);
  }
}
