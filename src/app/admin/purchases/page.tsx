'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus, Search, X, Printer, Eye, Trash2, Building2, RefreshCw,
  ArrowDownLeft, ArrowUpRight, Scale, FileText, Truck, CheckCircle2,
} from 'lucide-react';
import { showToast, confirmDialog } from '@/components/Toast';
import { useSiteName } from '@/components/SiteNameProvider';
import { canManagePurchases, canPurchaseProducts } from '@/lib/permissions';

// ---------------------------------------------------------------------------
// Purchases & Procurement — rebuilt on the invoice-header model.
// partner_invoices is the money record; line items hang off it; the ledger
// is derived from invoices + payments only, so it always foots.
// ---------------------------------------------------------------------------

type House = {
  id: number; name: string; contact_person?: string; phone?: string; address?: string; notes?: string;
  total_purchase_amount?: number; total_purchase_paid?: number; total_lend_due?: number;
  total_sales_amount?: number; total_sales_paid?: number; total_sales_due?: number;
  total_purchase_invoices?: number; total_sales_invoices?: number; total_transactions?: number;
};
type Line = {
  id: number; product_id?: number | null; product_name: string; product_brand?: string;
  product_category?: string; product_model?: string; serial_number: string; quantity: number;
  unit_cost?: number | string; total_cost?: number | string; cost_price?: number | string;
  unit_price?: number | string; total_amount?: number | string; status?: string; warranty_period?: string;
};
type Invoice = {
  id: number; invoice_no: string; type: 'purchase' | 'sale'; house_name: string;
  house_contact?: string; house_phone?: string; house_address?: string; branch_id: number;
  total_amount: number | string; paid_amount: number | string; due_amount: number | string;
  is_lend: number; payment_status: string; payment_method?: string; notes?: string;
  created_at: string; lines: Line[]; line_count: number;
};
type Payment = {
  id: number; type: string; reference_no?: string; amount: number | string;
  payment_method?: string; payment_reference?: string; notes?: string;
  created_at: string; received_by_name?: string; product_name?: string;
};
type StockItem = {
  id: number; invoice_no: string; product_id?: number | null; product_name: string;
  product_brand?: string; product_category?: string; product_model?: string;
  serial_number: string; quantity: number; unit_cost: number | string; branch_id: number; house_name: string;
};
type FormLine = {
  productId: number | null; productName: string; brand: string; category: string; model: string;
  serials: string[]; quantity: number; unitCost: number; unitPrice: number; costPrice: number; warranty: string;
};

const tk = (n: any) => '৳' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const tk2 = (n: any) => '৳' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d: any) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtStmtDate = (d: any) => {
  if (!d) return '—';
  const dt = new Date(d);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(dt.getDate()).padStart(2, '0')}-${months[dt.getMonth()]}-${String(dt.getFullYear()).slice(2)}`;
};

// A purchase line holds its quantity plus every unit's serial as a list.
// Expand that field for display: a stored list, a range (GEN-X-001-010),
// or a single serial.
function expandSerials(serialField: string | null | undefined, qty: number): string[] {
  const raw = String(serialField || '').trim();
  if (!raw) return [];
  if (raw.includes(',')) return raw.split(',').map((s) => s.trim()).filter(Boolean);
  const m = raw.match(/^(.*-)(\d+)-(\d+)$/);
  if (m) {
    const start = parseInt(m[2], 10);
    const end = parseInt(m[3], 10);
    if (end - start + 1 === qty && qty > 1) {
      const width = m[2].length;
      return Array.from({ length: qty }, (_, i) => `${m[1]}${String(start + i).padStart(width, '0')}`);
    }
  }
  return [raw];
}

const blankLine = (): FormLine => ({
  productId: null, productName: '', brand: '', category: '', model: '', serials: [''],
  quantity: 1, unitCost: 0, unitPrice: 0, costPrice: 0, warranty: '1 Year Official Warranty',
});

function StatusPill({ inv }: { inv: Invoice }) {
  const due = Number(inv.due_amount);
  if (due <= 0) return <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">Paid</span>;
  if (Number(inv.paid_amount) > 0) return <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">Partial</span>;
  return <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700">Lend / Due</span>;
}

export default function PurchasesPage() {
  const siteName = useSiteName();
  const [user, setUser] = useState<any>(null);
  const [tab, setTab] = useState<'purchases' | 'sales' | 'houses' | 'ledger' | 'pos'>('purchases');
  const [loading, setLoading] = useState(true);
  const [houses, setHouses] = useState<House[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<Invoice[]>([]);
  const [saleInvoices, setSaleInvoices] = useState<Invoice[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [pos, setPos] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<any[]>([]);

  // modals
  const [formMode, setFormMode] = useState<'purchase' | 'sale' | null>(null);
  const [payFor, setPayFor] = useState<Invoice | null>(null);
  const [viewInvoice, setViewInvoice] = useState<{ invoice: Invoice; lines: Line[]; payments: Payment[] } | null>(null);
  const [houseForm, setHouseForm] = useState(false);
  const [printDoc, setPrintDoc] = useState<any>(null);

  // ledger
  const [ledgerHouse, setLedgerHouse] = useState('');
  const [ledgerFrom, setLedgerFrom] = useState('');
  const [ledgerTo, setLedgerTo] = useState('');
  const [ledgerData, setLedgerData] = useState<any>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const canManage = user ? canManagePurchases(user) : false;
  const canBuy = user ? canPurchaseProducts(user) : false;

  const loadAll = useCallback(async () => {
    try {
      const [hRes, pRes, sRes, poRes] = await Promise.all([
        fetch('/api/admin/partner-houses'),
        fetch('/api/admin/purchases/other-house'),
        fetch('/api/admin/purchases/other-house/sales'),
        fetch('/api/admin/purchases'),
      ]);
      const [h, p, s, po] = await Promise.all([hRes.json(), pRes.json(), sRes.json(), poRes.json()]);
      if (h.success) setHouses(h.houses || []);
      if (p.success) { setPurchaseInvoices(p.invoices || []); if (p.branches?.length) setBranches(p.branches); }
      if (s.success) { setSaleInvoices(s.invoices || []); setStock(s.stock || []); if (s.branches?.length) setBranches(s.branches); }
      if (po.success) { setPos(po.purchaseOrders || []); setSuppliers(po.suppliers || []); if (po.branches?.length) setBranches(po.branches); }
    } catch {
      showToast('Failed to load purchases data', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/auth/me').then((r) => r.json()).then((d) => setUser(d.user || null)).catch(() => {});
    loadAll();
  }, [loadAll]);

  const loadProducts = useCallback(async () => {
    if (products.length) return;
    try {
      const r = await fetch('/api/products?fields=list&limit=5000');
      const d = await r.json();
      setProducts(d.products || []);
    } catch { /* picker is optional */ }
  }, [products.length]);

  const openInvoice = async (inv: Invoice) => {
    try {
      const r = await fetch(`/api/admin/purchases/other-house/invoice?no=${encodeURIComponent(inv.invoice_no)}`);
      const d = await r.json();
      if (!d.success) { showToast(d.error || 'Failed to load invoice', 'error'); return; }
      setViewInvoice({ invoice: d.invoice, lines: d.lines || [], payments: d.payments || [] });
    } catch { showToast('Failed to load invoice', 'error'); }
  };

  const deleteInvoice = async (inv: Invoice) => {
    const ok = await confirmDialog(`Delete invoice ${inv.invoice_no} (${inv.house_name})? Its products and payments will be removed and stock restored. This cannot be undone.`);
    if (!ok) return;
    const base = inv.type === 'purchase' ? '/api/admin/purchases/other-house' : '/api/admin/purchases/other-house/sales';
    const r = await fetch(`${base}?invoice_no=${encodeURIComponent(inv.invoice_no)}`, { method: 'DELETE' });
    const d = await r.json();
    if (d.success) { showToast(d.message || 'Invoice deleted', 'success'); setViewInvoice(null); loadAll(); }
    else showToast(d.error || 'Delete failed', 'error');
  };

  const loadLedger = async (house?: string) => {
    const h = house != null ? house : ledgerHouse;
    setLedgerLoading(true);
    try {
      const qs = new URLSearchParams();
      if (h) qs.set('house_name', h);
      if (ledgerFrom) qs.set('from_date', ledgerFrom);
      if (ledgerTo) qs.set('to_date', ledgerTo);
      const r = await fetch(`/api/admin/purchases/other-house/ledger?${qs.toString()}`);
      const d = await r.json();
      if (!d.success) { setLedgerData(null); showToast('Failed to load the ledger — please try again', 'error'); return; }
      setLedgerData(d);
    } catch {
      setLedgerData(null);
      showToast('Failed to load the ledger — please try again', 'error');
    } finally { setLedgerLoading(false); }
  };

  const doPrint = (doc: any) => {
    setPrintDoc(doc);
    setTimeout(() => window.print(), 80);
  };

  const totalPayable = purchaseInvoices.reduce((s, i) => s + Number(i.due_amount || 0), 0);
  const totalReceivable = saleInvoices.reduce((s, i) => s + Number(i.due_amount || 0), 0);

  const matchSearch = (inv: Invoice) =>
    !search || inv.invoice_no.toLowerCase().includes(search.toLowerCase()) ||
    inv.house_name.toLowerCase().includes(search.toLowerCase()) ||
    (inv.lines || []).some((l) => l.product_name.toLowerCase().includes(search.toLowerCase()));

  const branchName = (id: number) => branches.find((b) => b.id === id)?.name || `Branch ${id}`;

  if (loading) {
    return <div className="p-8 text-slate-500 flex items-center gap-2"><RefreshCw className="animate-spin" size={18} /> Loading Purchases & Procurement…</div>;
  }

  return (
    <div id="pp-page-root" className="p-4 md:p-6 space-y-5">
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-semibold uppercase tracking-wide"><ArrowDownLeft size={14} /> We Owe (Payable)</div>
          <div className="text-2xl font-bold text-red-600 mt-1">{tk(totalPayable)}</div>
          <div className="text-xs text-slate-400">{purchaseInvoices.filter((i) => Number(i.due_amount) > 0).length} purchase invoices open</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-semibold uppercase tracking-wide"><ArrowUpRight size={14} /> Houses Owe Us (Receivable)</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{tk(totalReceivable)}</div>
          <div className="text-xs text-slate-400">{saleInvoices.filter((i) => Number(i.due_amount) > 0).length} sale invoices open</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-semibold uppercase tracking-wide"><Building2 size={14} /> Partner Houses</div>
          <div className="text-2xl font-bold text-slate-800 mt-1">{houses.length}</div>
          <div className="text-xs text-slate-400">{stock.length} products in partner stock</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-semibold uppercase tracking-wide"><FileText size={14} /> Total Invoices</div>
          <div className="text-2xl font-bold text-slate-800 mt-1">{purchaseInvoices.length + saleInvoices.length}</div>
          <div className="text-xs text-slate-400">{purchaseInvoices.length} purchases · {saleInvoices.length} sales</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {([
          ['purchases', 'Purchases'], ['sales', 'Sales'], ['houses', 'Partner Houses'], ['ledger', 'Ledger'], ['pos', 'Distributor POs'],
        ] as const).map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold ${tab === key ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {label}
          </button>
        ))}
        <div className="flex-1" />
        {(tab === 'purchases' || tab === 'sales') && (
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search invoice, house, product…"
              className="pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm w-64 bg-white" />
          </div>
        )}
        {tab === 'purchases' && canBuy && (
          <button onClick={() => { setFormMode('purchase'); loadProducts(); }} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold flex items-center gap-1.5"><Plus size={16} /> New Purchase</button>
        )}
        {tab === 'sales' && canBuy && (
          <button onClick={() => setFormMode('sale')} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold flex items-center gap-1.5"><Plus size={16} /> New Sale</button>
        )}
        {tab === 'houses' && canManage && (
          <button onClick={() => setHouseForm(true)} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold flex items-center gap-1.5"><Plus size={16} /> Add House</button>
        )}
      </div>

      {/* Invoice tables */}
      {(tab === 'purchases' || tab === 'sales') && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Invoice</th>
                  <th className="px-4 py-3 font-semibold">House</th>
                  <th className="px-4 py-3 font-semibold">Products</th>
                  <th className="px-4 py-3 font-semibold text-right">Total</th>
                  <th className="px-4 py-3 font-semibold text-right">Paid</th>
                  <th className="px-4 py-3 font-semibold text-right">Due</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(tab === 'purchases' ? purchaseInvoices : saleInvoices).filter(matchSearch).map((inv) => (
                  <tr key={inv.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">{fmtDate(inv.created_at)}</td>
                    <td className="px-4 py-3">
                      <button onClick={() => openInvoice(inv)} className="font-semibold text-blue-600 hover:underline">{inv.invoice_no}</button>
                      <div className="text-xs text-slate-400">{branchName(inv.branch_id)}</div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-700">{inv.house_name}</td>
                    <td className="px-4 py-3 text-slate-500">
                      {inv.line_count} product{inv.line_count === 1 ? '' : 's'}
                      <div className="text-xs text-slate-400 truncate max-w-[240px]">{[...new Set((inv.lines || []).map((l) => l.product_name))].join(', ')}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{tk(inv.total_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-600">{tk(inv.paid_amount)}</td>
                    <td className="px-4 py-3 text-right text-red-600 font-semibold">{tk(inv.due_amount)}</td>
                    <td className="px-4 py-3"><StatusPill inv={inv} /></td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button onClick={() => openInvoice(inv)} title="View invoice" className="p-1.5 rounded-md hover:bg-slate-100 text-slate-500"><Eye size={16} /></button>
                        {Number(inv.due_amount) > 0 && canManage && (
                          <button onClick={() => setPayFor(inv)} title={inv.type === 'purchase' ? 'Settle payment' : 'Collect payment'}
                            className="px-2 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold">
                            {inv.type === 'purchase' ? 'Settle' : 'Collect'}
                          </button>
                        )}
                        {canManage && (
                          <button onClick={() => deleteInvoice(inv)} title="Delete invoice" className="p-1.5 rounded-md hover:bg-red-50 text-red-500"><Trash2 size={16} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {(tab === 'purchases' ? purchaseInvoices : saleInvoices).filter(matchSearch).length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">No invoices found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Partner Houses */}
      {tab === 'houses' && (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
          {houses.map((h) => (
            <div key={h.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-800">{h.name}</div>
                  <div className="text-xs text-slate-400">{h.contact_person || '—'} · {h.phone || '—'}</div>
                  <div className="text-xs text-slate-400">{h.address || ''}</div>
                </div>
                <button onClick={() => { setTab('ledger'); setLedgerHouse(h.name); setLedgerData(null); setTimeout(() => loadLedger(h.name), 30); }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold flex items-center gap-1"><Scale size={13} /> Ledger</button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="bg-slate-50 rounded-lg p-2">
                  <div className="text-[11px] uppercase tracking-wide text-slate-400">Purchases ({h.total_purchase_invoices || 0})</div>
                  <div className="font-semibold">{tk(h.total_purchase_amount)}</div>
                  <div className="text-xs text-red-600">Due {tk(h.total_lend_due)}</div>
                </div>
                <div className="bg-slate-50 rounded-lg p-2">
                  <div className="text-[11px] uppercase tracking-wide text-slate-400">Sales ({h.total_sales_invoices || 0})</div>
                  <div className="font-semibold">{tk(h.total_sales_amount)}</div>
                  <div className="text-xs text-red-600">Due {tk(h.total_sales_due)}</div>
                </div>
              </div>
              {canManage && (
                <button onClick={async () => {
                  const ok = await confirmDialog(`Delete partner house "${h.name}"? Houses with invoices cannot be deleted.`);
                  if (!ok) return;
                  const r = await fetch(`/api/admin/partner-houses?id=${h.id}`, { method: 'DELETE' });
                  const d = await r.json();
                  if (d.success) { showToast('House deleted', 'success'); loadAll(); } else showToast(d.error || 'Delete failed', 'error');
                }} className="text-xs text-red-500 hover:underline">Delete house</button>
              )}
            </div>
          ))}
          {houses.length === 0 && <div className="text-slate-400 bg-white border border-slate-200 rounded-xl p-8 text-center col-span-full">No partner houses yet.</div>}
        </div>
      )}

      {/* Ledger */}
      {tab === 'ledger' && (
        <div className="space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="block text-xs font-semibold text-slate-500 mb-1">Partner House</span>
              <select value={ledgerHouse} onChange={(e) => setLedgerHouse(e.target.value)} className="border border-slate-200 rounded-lg px-3 py-2 text-sm min-w-[220px]">
                <option value="">All Houses</option>
                {houses.map((h) => <option key={h.id} value={h.name}>{h.name}</option>)}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-xs font-semibold text-slate-500 mb-1">From</span>
              <input type="date" value={ledgerFrom} onChange={(e) => setLedgerFrom(e.target.value)} className="border border-slate-200 rounded-lg px-3 py-2 text-sm" />
            </label>
            <label className="text-sm">
              <span className="block text-xs font-semibold text-slate-500 mb-1">To</span>
              <input type="date" value={ledgerTo} onChange={(e) => setLedgerTo(e.target.value)} className="border border-slate-200 rounded-lg px-3 py-2 text-sm" />
            </label>
            <button onClick={() => loadLedger()} disabled={ledgerLoading} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">
              {ledgerLoading ? 'Loading…' : 'Show Ledger'}
            </button>
            {ledgerData && (
              <button onClick={() => doPrint({ kind: 'ledger', data: ledgerData, houseName: ledgerHouse, from: ledgerFrom, to: ledgerTo })}
                className="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm font-semibold flex items-center gap-1.5"><Printer size={15} /> Print Statement</button>
            )}
          </div>

          {ledgerData && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap gap-4 text-sm border-b border-slate-100">
                <span>Opening Balance: <b>{tk2(Math.abs(ledgerData.opening_balance))} {ledgerData.opening_balance >= 0 ? 'Dr' : 'Cr'}</b></span>
                <span>Total Debit: <b>{tk2(ledgerData.total_debit)}</b></span>
                <span>Total Credit: <b>{tk2(ledgerData.total_credit)}</b></span>
                <span>Closing Balance: <b>{tk2(Math.abs(ledgerData.closing_balance))} {ledgerData.closing_balance >= 0 ? 'Dr' : 'Cr'}</b></span>
                <span className="text-slate-400 text-xs self-center">Dr = house owes {siteName} · Cr = {siteName} owes the house</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <th className="px-4 py-2.5 font-semibold">Type</th>
                      <th className="px-4 py-2.5 font-semibold">Date</th>
                      <th className="px-4 py-2.5 font-semibold">Voucher No</th>
                      {(!ledgerHouse) && <th className="px-4 py-2.5 font-semibold">House</th>}
                      <th className="px-4 py-2.5 font-semibold text-right">Debit (৳)</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Credit (৳)</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-slate-100 bg-slate-50/60">
                      <td className="px-4 py-2 text-slate-500" colSpan={(!ledgerHouse ? 4 : 3)}>Opening Balance</td>
                      <td className="px-4 py-2 text-right text-slate-400">—</td>
                      <td className="px-4 py-2 text-right text-slate-400">—</td>
                      <td className="px-4 py-2 text-right font-semibold">{tk2(Math.abs(ledgerData.opening_balance))} {ledgerData.opening_balance >= 0 ? 'Dr' : 'Cr'}</td>
                    </tr>
                    {(ledgerData.activities || []).map((a: any, i: number) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="px-4 py-2 font-medium">{a.type_display}</td>
                        <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{fmtStmtDate(a.date)}</td>
                        <td className="px-4 py-2">
                          {(a.type === 'sale_invoice' || a.type === 'purchase_invoice') ? (
                            <button className="text-blue-600 hover:underline font-medium" onClick={() => {
                              const inv = [...purchaseInvoices, ...saleInvoices].find((x) => x.invoice_no === a.doc_no);
                              if (inv) openInvoice(inv);
                            }}>{a.doc_no}</button>
                          ) : <span className="text-slate-600">{a.doc_no}</span>}
                        </td>
                        {(!ledgerHouse) && <td className="px-4 py-2 text-slate-500">{a.house_name}</td>}
                        <td className="px-4 py-2 text-right">{a.debit ? tk2(a.debit) : '—'}</td>
                        <td className="px-4 py-2 text-right">{a.credit ? tk2(a.credit) : '—'}</td>
                        <td className="px-4 py-2 text-right font-medium">{tk2(Math.abs(a.balance))} {a.balance >= 0 ? 'Dr' : 'Cr'}</td>
                      </tr>
                    ))}
                    {(ledgerData.activities || []).length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No transactions recorded for the selected house and date period</td></tr>
                    )}
                    <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold">
                      <td className="px-4 py-2.5 text-right" colSpan={(!ledgerHouse ? 4 : 3)}>Total</td>
                      <td className="px-4 py-2.5 text-right">{tk2(ledgerData.total_debit)}</td>
                      <td className="px-4 py-2.5 text-right">{tk2(ledgerData.total_credit)}</td>
                      <td className="px-4 py-2.5 text-right">{tk2(Math.abs(ledgerData.closing_balance))} {ledgerData.closing_balance >= 0 ? 'Dr' : 'Cr'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {!ledgerData && !ledgerLoading && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-slate-400">Choose a house and press “Show Ledger”.</div>
          )}
        </div>
      )}

      {/* Distributor POs */}
      {tab === 'pos' && (
        <PoSection pos={pos} suppliers={suppliers} branches={branches} canManage={canManage} reload={loadAll} />
      )}

      {/* Modals */}
      {formMode && (
        <InvoiceFormModal
          mode={formMode}
          houses={houses}
          branches={branches}
          stock={stock}
          products={products}
          onClose={() => setFormMode(null)}
          onSaved={() => { setFormMode(null); loadAll(); }}
        />
      )}
      {payFor && (
        <PaymentModal
          invoice={payFor}
          onClose={() => setPayFor(null)}
          onSaved={() => { setPayFor(null); setViewInvoice(null); loadAll(); }}
        />
      )}
      {viewInvoice && (
        <InvoiceViewModal
          data={viewInvoice}
          siteName={siteName}
          canManage={canManage}
          onClose={() => setViewInvoice(null)}
          onPay={() => { setPayFor(viewInvoice.invoice); }}
          onDelete={() => deleteInvoice(viewInvoice.invoice)}
          onPrint={() => doPrint({ kind: 'invoice', ...viewInvoice })}
        />
      )}
      {houseForm && (
        <HouseFormModal onClose={() => setHouseForm(false)} onSaved={() => { setHouseForm(false); loadAll(); }} />
      )}

      {/* Print area (page level, print only) */}
      {printDoc && (
        <div id="pp-print-area" className="hidden print:block">
          {printDoc.kind === 'invoice'
            ? <InvoicePrint doc={printDoc} siteName={siteName} />
            : <LedgerPrint doc={printDoc} siteName={siteName} />}
        </div>
      )}
      <style jsx global>{`
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        @media print {
          /* Uniform 12mm/10mm page margins: every page, including
             continuation pages, gets the same top margin (nothing sits
             flush against the top edge), and the bottom margin holds our
             own page counter ("1 / 1") in the @bottom-center margin box.
             The frame's own padding is now 0 — the @page margins do the
             spacing on all pages. */
          @page { size: A4 portrait; margin: 12mm 10mm;
            @bottom-center { content: counter(page) ' / ' counter(pages); font-family: Arial, sans-serif; font-size: 11px; color: #444444; }
          }
          html, body { width: 100%; height: 100%; margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
          /* Root cause of the gray page area: globals.css harmonization rule
             html:not(.dark) body { background-color: var(--bg) !important }
             (specificity 0,1,2) outranked the html,body white rule above
             (0,0,2), so the body kept painting the light-gray theme
             background (--bg = #F3F5F8) across the page in print. The rule
             below ties that specificity and comes later, so white wins. */
          html:not(.dark) body, html.dark body { background: #ffffff !important; background-color: #ffffff !important; }
          body * { visibility: hidden !important; background: transparent !important; background-color: transparent !important; box-shadow: none !important; }
          /* Root cause of the phantom second page: visibility:hidden keeps
             the whole admin page in the layout, so its height paginated.
             Remove the page's screen blocks from layout entirely and
             collapse ancestor min-heights (the admin shell is min-h-screen,
             whose height plus padding also spilled past one page). */
          #pp-page-root { padding: 0 !important; margin: 0 !important; }
          #pp-page-root > *:not(#pp-print-area) { display: none !important; }
          body div:not(#pp-print-area), body main, body section, body article { min-height: 0 !important; }
          header, aside, nav, footer { display: none !important; }
          #pp-print-area, #pp-print-area * { visibility: visible !important; }
          #pp-print-area { position: absolute !important; left: 0; top: 0; width: 100%; margin: 0 !important; box-shadow: none !important; min-height: 100vh !important; display: block !important; background: #ffffff !important; }
          /* The print area is a full-page opaque white sheet (min-height:
             100vh = the full page area inside the @page margins — verified
             no second page). This is what guarantees the whole page is
             white: the app shell's own page background is light gray
             (body { background: var(--bg) } in globals.css), and before
             this it painted the page area outside/below the invoice box. */
          #pp-print-area::before { content: ''; position: fixed; inset: 0; background: #ffffff; z-index: -1; }
          /* The ::before above is a fixed full-page white backdrop printed on
             every page behind the document — an independent guarantee that
             the whole A4 sheet is white even if any other background rule
             fails to apply in the printing browser. Verified standalone in a
             print test rig (page still pure white with the area min-height
             and body background rules removed). */
          #pp-print-area table { border-collapse: collapse; }
          #pp-print-area tr { break-inside: avoid; page-break-inside: avoid; }
          #pp-print-area thead { display: table-header-group; }
          /* Totals + payment history + signatures travel as one unit. */
          #pp-print-area .invoice-summary-block { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Invoice view modal
// ---------------------------------------------------------------------------
function InvoiceViewModal({ data, siteName, canManage, onClose, onPay, onDelete, onPrint }: any) {
  const inv: Invoice = data.invoice;
  const lines: Line[] = data.lines || [];
  const payments: Payment[] = data.payments || [];
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-start justify-center overflow-y-auto p-4 print:hidden">
      <div className="bg-white rounded-2xl w-full max-w-3xl my-6 shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div>
            <div className="font-bold text-lg">{inv.type === 'purchase' ? 'Purchase' : 'Sale'} Invoice {inv.invoice_no}</div>
            <div className="text-xs text-slate-400">{fmtDate(inv.created_at)} · {inv.house_name}</div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div><div className="text-xs text-slate-400">House</div><div className="font-semibold">{inv.house_name}</div></div>
            <div><div className="text-xs text-slate-400">Contact</div><div>{inv.house_contact || '—'} {inv.house_phone ? `· ${inv.house_phone}` : ''}</div></div>
            <div><div className="text-xs text-slate-400">Status</div><StatusPill inv={inv} /></div>
            <div><div className="text-xs text-slate-400">Type</div><div>{Number(inv.is_lend) === 1 ? 'Lend (Credit)' : 'Cash'}</div></div>
          </div>
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 font-semibold">Product</th>
                  <th className="px-3 py-2 font-semibold text-right">Qty</th>
                  <th className="px-3 py-2 font-semibold text-right">Unit</th>
                  <th className="px-3 py-2 font-semibold text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const serials = expandSerials(l.serial_number, Number(l.quantity || 1));
                  const unit = Number(l.unit_cost != null ? l.unit_cost : l.unit_price || 0);
                  const amount = Number(l.total_cost != null ? l.total_cost : l.total_amount || 0);
                  return (
                    <tr key={l.id} className="border-t border-slate-100 align-top">
                      <td className="px-3 py-2">
                        <div className="font-medium">{l.product_name}</div>
                        <div className="text-xs text-slate-400">{[l.product_brand, l.product_category, l.product_model].filter(Boolean).join(' · ')}</div>
                        {serials.length > 0 && (
                          <div className="mt-1 space-y-0.5">
                            {serials.map((s, si) => (
                              <div key={si} className="text-xs text-slate-500">Serial {si + 1}: <span className="font-mono">{s}</span></div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{l.quantity}</td>
                      <td className="px-3 py-2 text-right">{tk(unit)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{tk(amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end">
            <div className="w-64 space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Total</span><b>{tk2(inv.total_amount)}</b></div>
              <div className="flex justify-between"><span className="text-slate-500">Paid</span><span className="text-emerald-600 font-semibold">{tk2(inv.paid_amount)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-1"><span className="text-slate-500">Due</span><span className="text-red-600 font-bold">{tk2(inv.due_amount)}</span></div>
            </div>
          </div>
          {payments.length > 0 && (
            <div>
              <div className="text-sm font-semibold mb-1.5">Payment History</div>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                {payments.map((p) => (
                  <div key={p.id} className="px-3 py-2 text-sm flex justify-between gap-3">
                    <span className="text-slate-500">{fmtDate(p.created_at)} · {p.type === 'sale_collection' ? 'Collection' : 'Payment'} · {p.payment_method || 'Cash'}{p.payment_reference ? ` · ${p.payment_reference}` : ''}</span>
                    <b>{tk2(p.amount)}</b>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex flex-wrap justify-end gap-2">
          {canManage && <button onClick={onDelete} className="px-3.5 py-2 rounded-lg border border-red-200 text-red-600 text-sm font-semibold mr-auto">Delete Invoice</button>}
          <button onClick={onPrint} className="px-3.5 py-2 rounded-lg bg-slate-800 text-white text-sm font-semibold flex items-center gap-1.5"><Printer size={15} /> Print Invoice</button>
          {Number(inv.due_amount) > 0 && canManage && (
            <button onClick={onPay} className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold">
              {inv.type === 'purchase' ? 'Settle Payment' : 'Collect Payment'}
            </button>
          )}
          <button onClick={onClose} className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-semibold">Close</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settle / Collect modal
// ---------------------------------------------------------------------------
function PaymentModal({ invoice, onClose, onSaved }: any) {
  const inv: Invoice = invoice;
  const [amount, setAmount] = useState(String(Number(inv.due_amount)));
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const isPurchase = inv.type === 'purchase';

  const submit = async () => {
    const amt = Number(amount);
    if (!amt || amt <= 0) { showToast('Enter a valid amount', 'error'); return; }
    if (amt > Number(inv.due_amount) + 0.001) { showToast('Amount exceeds the invoice due', 'error'); return; }
    setSaving(true);
    try {
      const r = await fetch(isPurchase ? '/api/admin/purchases/other-house' : '/api/admin/purchases/other-house/sales', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isPurchase ? 'settle_payment' : 'collect_payment',
          invoiceNo: inv.invoice_no, amount: amt,
          paymentMethod: method, paymentReference: reference, notes,
        }),
      });
      const d = await r.json();
      if (d.success) { showToast(isPurchase ? 'Payment recorded' : 'Collection recorded', 'success'); onSaved(); }
      else showToast(d.error || 'Failed to record payment', 'error');
    } catch { showToast('Failed to record payment', 'error'); }
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 print:hidden">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="font-bold">{isPurchase ? 'Settle Payment' : 'Collect Payment'} — {inv.invoice_no}</div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3 text-sm">
          <div className="bg-slate-50 rounded-lg p-3 flex justify-between">
            <span className="text-slate-500">{inv.house_name}</span>
            <span>Due: <b className="text-red-600">{tk2(inv.due_amount)}</b></span>
          </div>
          <label className="block">
            <span className="text-xs font-semibold text-slate-500">Amount (৳)</span>
            <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-500">Method</span>
              <select value={method} onChange={(e) => setMethod(e.target.value)} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2">
                <option>Cash</option><option>Bank Transfer</option><option>bKash</option><option>Nagad</option><option>Cheque</option><option>Card</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-500">Reference</span>
              <input value={reference} onChange={(e) => setReference(e.target.value)} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2" placeholder="Txn / cheque no" />
            </label>
          </div>
          <label className="block">
            <span className="text-xs font-semibold text-slate-500">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2" />
          </label>
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button onClick={onClose} className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-semibold">Cancel</button>
          <button onClick={submit} disabled={saving} className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold disabled:opacity-50">
            {saving ? 'Saving…' : isPurchase ? 'Record Payment' : 'Record Collection'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add partner house modal
// ---------------------------------------------------------------------------
function HouseFormModal({ onClose, onSaved }: any) {
  const [f, setF] = useState({ name: '', contactPerson: '', phone: '', address: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!f.name.trim()) { showToast('House name is required', 'error'); return; }
    setSaving(true);
    try {
      const r = await fetch('/api/admin/partner-houses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) });
      const d = await r.json();
      if (d.success) { showToast('Partner house added', 'success'); onSaved(); }
      else showToast(d.error || 'Failed to add house', 'error');
    } catch { showToast('Failed to add house', 'error'); }
    setSaving(false);
  };
  const field = (key: keyof typeof f, label: string, ph = '') => (
    <label className="block">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <input value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} placeholder={ph} className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 print:hidden">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="font-bold">Add Partner House</div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          {field('name', 'House Name *', 'e.g. Ryans Computers Ltd (IDB Bhaban)')}
          {field('contactPerson', 'Contact Person')}
          {field('phone', 'Phone')}
          {field('address', 'Address')}
          {field('notes', 'Notes')}
        </div>
        <div className="px-5 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button onClick={onClose} className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-semibold">Cancel</button>
          <button onClick={submit} disabled={saving} className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">{saving ? 'Saving…' : 'Add House'}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// New purchase / sale invoice form
// ---------------------------------------------------------------------------
function InvoiceFormModal({ mode, houses, branches, stock, products, onClose, onSaved }: any) {
  const isPurchase = mode === 'purchase';
  const [houseMode, setHouseMode] = useState<'existing' | 'new'>('existing');
  const [houseName, setHouseName] = useState('');
  const [newHouse, setNewHouse] = useState({ name: '', contactPerson: '', phone: '', address: '' });
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [branchId, setBranchId] = useState<number>(branches[0]?.id || 1);
  const [lines, setLines] = useState<FormLine[]>([blankLine()]);
  const [isLend, setIsLend] = useState(true);
  const [paidAmount, setPaidAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [pickerFor, setPickerFor] = useState<number | null>(null);

  const pickHouse = (name: string) => {
    setHouseName(name);
    const h = houses.find((x: House) => x.name === name);
    if (h) { setContact(h.contact_person || ''); setPhone(h.phone || ''); setAddress(h.address || ''); }
  };

  const setLine = (i: number, patch: Partial<FormLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const lineTotal = (l: FormLine) => (isPurchase ? l.unitCost : l.unitPrice) * l.quantity;
  const invoiceTotal = lines.reduce((s, l) => s + lineTotal(l), 0);

  const pickProduct = (i: number, p: any) => {
    setLine(i, {
      productId: p.id, productName: p.name, brand: p.brand_name || '', category: p.category_name || '',
      model: p.model || '', unitCost: Number(p.purchase_cost || p.selling_price || 0),
    });
    setPickerFor(null);
  };

  const pickStock = (i: number, s: StockItem) => {
    setLine(i, {
      productId: s.product_id || null, productName: s.product_name, brand: s.product_brand || '',
      category: s.product_category || '', model: s.product_model || '', serials: [s.serial_number],
      quantity: 1, costPrice: Number(s.unit_cost || 0),
    });
    setBranchId(s.branch_id);
  };

  const usedSerials = new Set(lines.flatMap((l) => l.serials).filter(Boolean));

  const submit = async () => {
    let finalHouse = houseName;
    let hc = contact, hp = phone, ha = address;
    if (houseMode === 'new') {
      if (!newHouse.name.trim()) { showToast('Enter the new house name', 'error'); return; }
      finalHouse = newHouse.name.trim(); hc = newHouse.contactPerson; hp = newHouse.phone; ha = newHouse.address;
    }
    if (!finalHouse) { showToast('Select a partner house', 'error'); return; }
    if (lines.some((l) => !l.productName.trim() || l.serials.some((s) => !s.trim()))) {
      showToast('Every product needs a name and a serial number for every unit', 'error'); return;
    }
    setSaving(true);
    try {
      if (houseMode === 'new') {
        await fetch('/api/admin/partner-houses', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newHouse),
        }).catch(() => {});
      }
      const body = {
        houseName: finalHouse, houseContact: hc, housePhone: hp, houseAddress: ha,
        branchId, isLend, paidAmount: isLend ? Number(paidAmount) || 0 : invoiceTotal,
        paymentMethod: method, paymentReference: reference, paymentNotes: '', notes,
        items: lines.map((l) => ({
          productId: l.productId, productName: l.productName, productBrand: l.brand,
          productCategory: l.category, productModel: l.model, serialNumber: l.serials[0] || '', serialNumbers: l.serials.map((s) => s.trim()),
          quantity: l.quantity, unitCost: l.unitCost, unitPrice: l.unitPrice, costPrice: l.costPrice,
          warrantyPeriod: l.warranty,
        })),
      };
      const r = await fetch(isPurchase ? '/api/admin/purchases/other-house' : '/api/admin/purchases/other-house/sales', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const d = await r.json();
      if (d.success) { showToast(d.message || 'Invoice recorded', 'success'); onSaved(); }
      else showToast(d.error || 'Failed to save invoice', 'error');
    } catch { showToast('Failed to save invoice', 'error'); }
    setSaving(false);
  };

  const inputCls = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm';
  const labelCls = 'block text-xs font-semibold text-slate-500 mb-1';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-start justify-center overflow-y-auto p-4 print:hidden">
      <div className="bg-white rounded-2xl w-full max-w-4xl my-6 shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="font-bold text-lg">{isPurchase ? 'New Purchase Invoice' : 'New Sale Invoice'}</div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-4">
          {/* House + branch */}
          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <span className={labelCls}>Partner House *</span>
              {houseMode === 'existing' ? (
                <select value={houseName} onChange={(e) => {
                  if (e.target.value === '__new__') { setHouseMode('new'); setHouseName(''); }
                  else pickHouse(e.target.value);
                }} className={inputCls}>
                  <option value="">— Choose from Registered Houses ({houses.length}) —</option>
                  {houses.map((h: House) => <option key={h.id} value={h.name}>{h.name}</option>)}
                  <option value="__new__">+ Add New House</option>
                </select>
              ) : (
                <div className="space-y-2">
                  <input value={newHouse.name} onChange={(e) => setNewHouse({ ...newHouse, name: e.target.value })} placeholder="New house name *" className={inputCls} />
                  <button onClick={() => setHouseMode('existing')} className="text-xs text-blue-600 hover:underline">← Back to registered houses</button>
                </div>
              )}
            </div>
            {houseMode === 'new' ? (
              <>
                <div><span className={labelCls}>Contact Person</span><input value={newHouse.contactPerson} onChange={(e) => setNewHouse({ ...newHouse, contactPerson: e.target.value })} className={inputCls} /></div>
                <div><span className={labelCls}>Phone</span><input value={newHouse.phone} onChange={(e) => setNewHouse({ ...newHouse, phone: e.target.value })} className={inputCls} /></div>
              </>
            ) : (
              <>
                <div><span className={labelCls}>Contact Person</span><input value={contact} onChange={(e) => setContact(e.target.value)} className={inputCls} /></div>
                <div><span className={labelCls}>Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} /></div>
              </>
            )}
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            <div className="md:col-span-2"><span className={labelCls}>Address</span>
              <input value={houseMode === 'new' ? newHouse.address : address} onChange={(e) => houseMode === 'new' ? setNewHouse({ ...newHouse, address: e.target.value }) : setAddress(e.target.value)} className={inputCls} /></div>
            <div><span className={labelCls}>Branch</span>
              <select value={branchId} onChange={(e) => setBranchId(Number(e.target.value))} className={inputCls}>
                {branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></div>
          </div>

          {/* Lines */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-bold">Products on this Invoice</span>
              <button onClick={() => setLines([...lines, blankLine()])} className="text-sm text-blue-600 font-semibold flex items-center gap-1"><Plus size={15} /> Add Another Product</button>
            </div>
            <div className="space-y-3">
              {lines.map((l, i) => (
                <div key={i} className="border border-slate-200 rounded-xl p-3 space-y-2 bg-slate-50/50">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-400">#{i + 1}</span>
                    {!isPurchase && (
                      <select value="" onChange={(e) => {
                        const s = stock.find((x: StockItem) => String(x.id) === e.target.value);
                        if (s) pickStock(i, s);
                      }} className="flex-1 border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white">
                        <option value="">Pick from partner stock (in-stock serials)…</option>
                        {stock.filter((s: StockItem) => !usedSerials.has(s.serial_number) || s.serial_number === l.serials[0]).map((s: StockItem) => (
                          <option key={s.id} value={s.id}>{s.product_name} — SN: {s.serial_number} (from {s.house_name})</option>
                        ))}
                      </select>
                    )}
                    {lines.length > 1 && (
                      <button onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-1.5 rounded-md hover:bg-red-50 text-red-500 ml-auto"><Trash2 size={15} /></button>
                    )}
                  </div>
                  <div className="grid md:grid-cols-12 gap-2">
                    <div className="md:col-span-5 relative">
                      <input value={l.productName} placeholder="Product name *"
                        onChange={(e) => { setLine(i, { productName: e.target.value, productId: null }); if (isPurchase) setPickerFor(i); }}
                        onFocus={() => isPurchase && setPickerFor(i)} className={inputCls} />
                      {isPurchase && pickerFor === i && l.productName && (
                        <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-auto">
                          {products.filter((p: any) => p.name.toLowerCase().includes(l.productName.toLowerCase()) || (p.sku || '').toLowerCase().includes(l.productName.toLowerCase())).slice(0, 8).map((p: any) => (
                            <button key={p.id} onClick={() => pickProduct(i, p)} className="block w-full text-left px-3 py-2 text-sm hover:bg-slate-50">
                              <span className="font-medium">{p.name}</span>
                              <span className="block text-xs text-slate-400">{p.brand_name} · {p.category_name} · Cost {tk(p.purchase_cost || p.selling_price)}</span>
                            </button>
                          ))}
                          {products.length === 0 && <div className="px-3 py-2 text-xs text-slate-400">Loading catalogue…</div>}
                        </div>
                      )}
                    </div>
                    {isPurchase ? (
                      <input value={l.serials[0] || ''} placeholder={l.quantity > 1 ? 'Serial 1 *' : 'Serial number *'} onChange={(e) => {
                        const serials = [...l.serials]; serials[0] = e.target.value; setLine(i, { serials });
                      }} className="md:col-span-3 border border-slate-200 rounded-lg px-3 py-2 text-sm" />
                    ) : (
                      <input value={l.serials[0] || ''} placeholder="Serial number *" onChange={(e) => setLine(i, { serials: [e.target.value] })} className="md:col-span-3 border border-slate-200 rounded-lg px-3 py-2 text-sm" />
                    )}
                    <input type="number" min={1} value={l.quantity} onChange={(e) => {
                      const q = Math.max(1, Number(e.target.value) || 1);
                      const serials = Array.from({ length: q }, (_, k) => l.serials[k] || '');
                      setLine(i, { quantity: q, serials });
                    }} className="md:col-span-1 border border-slate-200 rounded-lg px-3 py-2 text-sm" title="Quantity" />
                    {isPurchase ? (
                      <input type="number" min={0} value={l.unitCost || ''} placeholder="Unit cost" onChange={(e) => setLine(i, { unitCost: Number(e.target.value) || 0 })} className="md:col-span-2 border border-slate-200 rounded-lg px-3 py-2 text-sm" />
                    ) : (
                      <input type="number" min={0} value={l.unitPrice || ''} placeholder="Sale price" onChange={(e) => setLine(i, { unitPrice: Number(e.target.value) || 0 })} className="md:col-span-2 border border-slate-200 rounded-lg px-3 py-2 text-sm" />
                    )}
                    <div className="md:col-span-1 self-center text-right font-semibold text-sm">{tk(lineTotal(l))}</div>
                  </div>
                  {isPurchase && l.quantity > 1 && (
                    <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-slate-500">Serial numbers — one per unit ({l.quantity})</span>
                        <button type="button" onClick={() => {
                          const code = (l.productName || 'ITEM').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).join('-').toUpperCase() || 'ITEM';
                          const serials = Array.from({ length: l.quantity }, (_, k) => `GEN-${code}-${String(k + 1).padStart(3, '0')}`);
                          setLine(i, { serials });
                        }} className="text-xs font-semibold text-blue-600 hover:underline">Generate serials</button>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                        {l.serials.map((s, k) => (
                          <input key={k} value={s} placeholder={`Serial ${k + 1} *`} onChange={(e) => {
                            const serials = [...l.serials]; serials[k] = e.target.value; setLine(i, { serials });
                          }} className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-mono" />
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="grid md:grid-cols-3 gap-2">
                    <input value={l.brand} placeholder="Brand" onChange={(e) => setLine(i, { brand: e.target.value })} className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs" />
                    <input value={l.category} placeholder="Category" onChange={(e) => setLine(i, { category: e.target.value })} className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs" />
                    <input value={l.warranty} placeholder="Warranty" onChange={(e) => setLine(i, { warranty: e.target.value })} className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payment */}
          <div className="grid md:grid-cols-4 gap-3 items-end">
            <label className="flex items-center gap-2 text-sm font-medium pb-2">
              <input type="checkbox" checked={isLend} onChange={(e) => setIsLend(e.target.checked)} className="w-4 h-4" />
              On Lend (credit)
            </label>
            <div><span className={labelCls}>{isPurchase ? 'Paid Now (৳)' : 'Collected Now (৳)'}</span>
              <input type="number" min={0} value={paidAmount} disabled={!isLend} placeholder={isLend ? '0' : 'Full payment'} onChange={(e) => setPaidAmount(e.target.value)} className={inputCls} /></div>
            <div><span className={labelCls}>Method</span>
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
                <option>Cash</option><option>Bank Transfer</option><option>bKash</option><option>Nagad</option><option>Cheque</option><option>Card</option>
              </select></div>
            <div><span className={labelCls}>Reference</span>
              <input value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} placeholder="Txn / cheque no" /></div>
          </div>
          <div><span className={labelCls}>Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} /></div>

          <div className="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-3">
            <div className="text-sm">Invoice Total: <b className="text-lg">{tk(invoiceTotal)}</b>
              {isLend && <span className="text-slate-500"> · Due after this payment: <b className="text-red-600">{tk(Math.max(0, invoiceTotal - (Number(paidAmount) || 0)))}</b></span>}
            </div>
            <div className="flex gap-2">
              <button onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold">Cancel</button>
              <button onClick={submit} disabled={saving} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">
                {saving ? 'Saving…' : isPurchase ? 'Record Purchase' : 'Record Sale'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Distributor purchase orders (existing /api/admin/purchases route)
// ---------------------------------------------------------------------------
function PoSection({ pos, suppliers, branches, canManage, reload }: any) {
  const [form, setForm] = useState({ supplierId: '', branchId: '', totalAmount: '', paidAmount: '', transportCost: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const create = async () => {
    if (!form.supplierId || !form.branchId || !form.totalAmount) { showToast('Supplier, branch and total amount are required', 'error'); return; }
    setSaving(true);
    try {
      const r = await fetch('/api/admin/purchases', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ supplierId: Number(form.supplierId), branchId: Number(form.branchId), totalAmount: Number(form.totalAmount), paidAmount: Number(form.paidAmount) || 0, transportCost: Number(form.transportCost) || 0, notes: form.notes }),
      });
      const d = await r.json();
      if (d.success) { showToast(`Purchase order ${d.poNumber} created`, 'success'); setForm({ supplierId: '', branchId: '', totalAmount: '', paidAmount: '', transportCost: '', notes: '' }); reload(); }
      else showToast(d.error || 'Failed to create PO', 'error');
    } catch { showToast('Failed to create PO', 'error'); }
    setSaving(false);
  };
  const setStatus = async (id: number, status: string) => {
    const r = await fetch('/api/admin/purchases', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) });
    const d = await r.json();
    if (d.success) { showToast('PO status updated', 'success'); reload(); } else showToast(d.error || 'Update failed', 'error');
  };
  const inputCls = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm';
  return (
    <div className="space-y-3">
      {canManage && (
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="font-bold mb-3 flex items-center gap-2"><Truck size={16} /> New Distributor Purchase Order</div>
          <div className="grid md:grid-cols-6 gap-3">
            <select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className={inputCls}>
              <option value="">Supplier…</option>
              {suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className={inputCls}>
              <option value="">Branch…</option>
              {branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <input type="number" placeholder="Total amount" value={form.totalAmount} onChange={(e) => setForm({ ...form, totalAmount: e.target.value })} className={inputCls} />
            <input type="number" placeholder="Paid amount" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} className={inputCls} />
            <input type="number" placeholder="Transport cost" value={form.transportCost} onChange={(e) => setForm({ ...form, transportCost: e.target.value })} className={inputCls} />
            <button onClick={create} disabled={saving} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">{saving ? 'Saving…' : 'Create PO'}</button>
          </div>
          <input placeholder="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={`${inputCls} mt-3`} />
        </div>
      )}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3 font-semibold">PO No</th>
                <th className="px-4 py-3 font-semibold">Supplier</th>
                <th className="px-4 py-3 font-semibold">Branch</th>
                <th className="px-4 py-3 font-semibold text-right">Total</th>
                <th className="px-4 py-3 font-semibold text-right">Paid</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Date</th>
              </tr>
            </thead>
            <tbody>
              {pos.map((po: any) => (
                <tr key={po.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-semibold">{po.po_number}</td>
                  <td className="px-4 py-3">{po.supplier_name}</td>
                  <td className="px-4 py-3 text-slate-500">{po.branch_name}</td>
                  <td className="px-4 py-3 text-right font-semibold">{tk(po.total_amount)}</td>
                  <td className="px-4 py-3 text-right text-emerald-600">{tk(po.paid_amount)}</td>
                  <td className="px-4 py-3">
                    {canManage ? (
                      <select value={po.status} onChange={(e) => setStatus(po.id, e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1 text-xs">
                        <option value="ordered">Ordered</option>
                        <option value="partially_received">Partially Received</option>
                        <option value="received">Received</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    ) : <span className="capitalize">{String(po.status).replace('_', ' ')}</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-500">{fmtDate(po.created_at)}</td>
                </tr>
              ))}
              {pos.length === 0 && <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No distributor purchase orders yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Print documents (rendered into #pp-print-area, page level)
// ---------------------------------------------------------------------------
const printFrame: React.CSSProperties = { padding: '0', fontFamily: 'Arial, sans-serif', color: '#111', width: '100%', boxSizing: 'border-box' };
const printCell: React.CSSProperties = { border: '1px solid #666', padding: '4px 7px', fontSize: '12px' };
const printHead: React.CSSProperties = { ...printCell, background: '#ffffff', fontWeight: 700, textAlign: 'left' };

function CompanyBlock({ siteName }: { siteName: string }) {
  return (
    <div style={{ textAlign: 'center', marginBottom: '10px' }}>
      <div style={{ fontSize: '24px', fontWeight: 800, letterSpacing: '0.5px' }}>{siteName}</div>
      <div style={{ fontSize: '12px' }}>Sector 3, Uttara Model Town, Dhaka-1230, Bangladesh</div>
      <div style={{ fontSize: '12px' }}>Mobile: +880 9600-267364 | Email: support@corenix.com.bd</div>
    </div>
  );
}

function InvoicePrint({ doc, siteName }: any) {
  const inv: Invoice = doc.invoice;
  const lines: Line[] = doc.lines || [];
  const payments: Payment[] = doc.payments || [];
  return (
    <div style={printFrame}>
      <CompanyBlock siteName={siteName} />
      <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '15px', borderTop: '1px solid #111', borderBottom: '1px solid #111', padding: '4px 0', marginBottom: '10px' }}>
        {inv.type === 'purchase' ? 'PURCHASE INVOICE' : 'SALE INVOICE'}
      </div>
      <table style={{ width: '100%', fontSize: '12px', marginBottom: '10px', borderCollapse: 'collapse' }}>
        <tbody>
          <tr>
            <td style={{ width: '55%', verticalAlign: 'top' }}>
              <div><b>{inv.type === 'purchase' ? 'Purchased From' : 'Sold To'}:</b> {inv.house_name}</div>
              {inv.house_contact && <div><b>Attn:</b> {inv.house_contact}</div>}
              {inv.house_phone && <div><b>Phone:</b> {inv.house_phone}</div>}
              {inv.house_address && <div><b>Address:</b> {inv.house_address}</div>}
            </td>
            <td style={{ verticalAlign: 'top' }}>
              <div><b>Invoice No:</b> {inv.invoice_no}</div>
              <div><b>Date:</b> {fmtStmtDate(inv.created_at)}</div>
              <div><b>Terms:</b> {Number(inv.is_lend) === 1 ? 'Lend (Credit)' : 'Cash'}</div>
            </td>
          </tr>
        </tbody>
      </table>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={printHead}>#</th>
            <th style={printHead}>Product</th>
            <th style={{ ...printHead, textAlign: 'right' }}>Qty</th>
            <th style={{ ...printHead, textAlign: 'right' }}>Unit Price</th>
            <th style={{ ...printHead, textAlign: 'right' }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const serials = expandSerials(l.serial_number, Number(l.quantity || 1));
            const unit = Number(l.unit_cost != null ? l.unit_cost : l.unit_price || 0);
            const amount = Number(l.total_cost != null ? l.total_cost : l.total_amount || 0);
            const glue = i >= lines.length - 3 ? { breakAfter: 'avoid' as const, pageBreakAfter: 'avoid' as const } : {};
            return (
              <tr key={l.id} style={glue}>
                <td style={{ ...printCell, verticalAlign: 'top' }}>{i + 1}</td>
                <td style={printCell}>
                  <div style={{ fontWeight: 600 }}>{l.product_name}{l.product_brand ? ` (${l.product_brand})` : ''}</div>
                  {serials.map((s, si) => (
                    <div key={si} style={{ fontSize: '11px', color: '#333' }}>Serial {si + 1}: {s}</div>
                  ))}
                </td>
                <td style={{ ...printCell, textAlign: 'right', verticalAlign: 'top' }}>{l.quantity}</td>
                <td style={{ ...printCell, textAlign: 'right', verticalAlign: 'top' }}>{tk2(unit)}</td>
                <td style={{ ...printCell, textAlign: 'right', verticalAlign: 'top' }}>{tk2(amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="invoice-summary-block" style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '-1px' }}>
          <tbody>
            <tr>
              <td style={{ ...printCell, textAlign: 'right', fontWeight: 700 }}>Total</td>
              <td style={{ ...printCell, textAlign: 'right', fontWeight: 700, width: '26mm' }}>{tk2(inv.total_amount)}</td>
            </tr>
            <tr>
              <td style={{ ...printCell, textAlign: 'right' }}>Paid</td>
              <td style={{ ...printCell, textAlign: 'right' }}>{tk2(inv.paid_amount)}</td>
            </tr>
            <tr>
              <td style={{ ...printCell, textAlign: 'right', fontWeight: 700 }}>Due</td>
              <td style={{ ...printCell, textAlign: 'right', fontWeight: 700 }}>{tk2(inv.due_amount)}</td>
            </tr>
          </tbody>
        </table>
        {payments.length > 0 && (
          <div style={{ fontSize: '12px', marginTop: '10px', marginBottom: '12px' }}>
            <b>Payment History:</b>{' '}
            {payments.map((p) => `${fmtStmtDate(p.created_at)} — ${p.type === 'sale_collection' ? 'Collected' : 'Paid'} ${tk2(p.amount)} (${p.payment_method || 'Cash'})`).join('  ·  ')}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '46px', fontSize: '12px' }}>
          <div style={{ borderTop: '1px solid #111', paddingTop: '4px', width: '180px', textAlign: 'center' }}>Received By</div>
          <div style={{ borderTop: '1px solid #111', paddingTop: '4px', width: '180px', textAlign: 'center' }}>For {siteName}</div>
        </div>
      </div>
    </div>
  );
}

function LedgerPrint({ doc, siteName }: any) {
  const data = doc.data;
  const house = data.house || { name: doc.houseName || 'All Houses' };
  const bal = (v: number) => `${tk2(Math.abs(v))} ${v >= 0 ? 'Dr' : 'Cr'}`;
  const period = doc.from || doc.to ? `${doc.from ? fmtStmtDate(doc.from) : 'Start'} to ${doc.to ? fmtStmtDate(doc.to) : 'Today'}` : fmtStmtDate(new Date());
  return (
    <div style={printFrame}>
      <CompanyBlock siteName={siteName} />
      <table style={{ width: '100%', fontSize: '12px', marginBottom: '10px', borderCollapse: 'collapse' }}>
        <tbody>
          <tr>
            <td style={{ width: '58%', verticalAlign: 'top' }}>
              <div><b>Party Name:</b> {house.name}</div>
              <div><b>Address:</b> {house.address || '—'}</div>
              <div><b>Phone:</b> {house.phone || '—'}{house.contact_person ? ` (Attn: ${house.contact_person})` : ''}</div>
            </td>
            <td style={{ verticalAlign: 'top' }}>
              <div><b>Date:</b> {period}</div>
              <div><b>Opening Bal:</b> {bal(Number(data.opening_balance || 0))}</div>
              <div><b>Closing Bal:</b> {bal(Number(data.closing_balance || 0))}</div>
            </td>
          </tr>
        </tbody>
      </table>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ ...printHead, width: '13%' }}>Type</th>
            <th style={{ ...printHead, width: '14%' }}>Date</th>
            <th style={{ ...printHead, width: '19%' }}>Voucher No</th>
            <th style={{ ...printHead, width: '17%', textAlign: 'right' }}>Debit (৳)</th>
            <th style={{ ...printHead, width: '17%', textAlign: 'right' }}>Credit (৳)</th>
            <th style={{ ...printHead, width: '20%', textAlign: 'right' }}>Balance</th>
          </tr>
        </thead>
        <tbody>
          {(data.activities || []).map((a: any, i: number) => (
            <tr key={i} style={i >= (data.activities || []).length - 3 ? { breakAfter: 'avoid', pageBreakAfter: 'avoid' } : undefined}>
              <td style={printCell}>{a.type_display}</td>
              <td style={printCell}>{fmtStmtDate(a.date)}</td>
              <td style={printCell}>{a.doc_no}</td>
              <td style={{ ...printCell, textAlign: 'right' }}>{a.debit ? tk2(a.debit) : ''}</td>
              <td style={{ ...printCell, textAlign: 'right' }}>{a.credit ? tk2(a.credit) : ''}</td>
              <td style={{ ...printCell, textAlign: 'right' }}>{bal(Number(a.balance))}</td>
            </tr>
          ))}
          {(data.activities || []).length === 0 && (
            <tr><td style={{ ...printCell, textAlign: 'center' }} colSpan={6}>No transactions recorded for the selected house and date period</td></tr>
          )}
          <tr>
            <td style={{ ...printCell, textAlign: 'right', fontWeight: 700, background: '#ffffff' }} colSpan={3}>Total</td>
            <td style={{ ...printCell, textAlign: 'right', fontWeight: 700, background: '#ffffff' }}>{tk2(data.total_debit)}</td>
            <td style={{ ...printCell, textAlign: 'right', fontWeight: 700, background: '#ffffff' }}>{tk2(data.total_credit)}</td>
            <td style={{ ...printCell, textAlign: 'right', fontWeight: 700, background: '#ffffff' }}>{bal(Number(data.closing_balance || 0))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
