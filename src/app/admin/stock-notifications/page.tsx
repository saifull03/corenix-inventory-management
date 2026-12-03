'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Check, RotateCcw, Trash2, ExternalLink, Mail, Phone } from 'lucide-react';
import { adminAlert } from '@/lib/admin-events';
import { confirmDialog } from '@/components/Toast';

interface StockRequest {
  id: number;
  product_id: number;
  contact: string;
  kind: 'restock' | 'launch';
  status: string;
  created_at: string;
  notified_at: string | null;
  product_name: string | null;
  product_slug: string | null;
}

const TABS = ['pending', 'notified'] as const;

export default function AdminStockNotificationsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('pending');
  const [requests, setRequests] = useState<StockRequest[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/stock-notifications?status=${tab}`);
      const data = await res.json();
      setRequests(data.success ? data.requests : []);
      const c: Record<string, number> = {};
      (data.counts || []).forEach((row: { status: string; n: number }) => { c[row.status] = row.n; });
      setCounts(c);
    } catch {
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  const setStatus = async (id: number, status: 'pending' | 'notified') => {
    const res = await fetch('/api/admin/stock-notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      adminAlert({ type: 'success', title: status === 'notified' ? 'Marked as notified' : 'Moved back to pending' });
      load();
    } else {
      adminAlert({ type: 'error', title: data.error || 'Could not update the request' });
    }
  };

  const remove = async (id: number) => {
    if (!(await confirmDialog('Delete this notification request? The customer will no longer be on the list.'))) return;
    const res = await fetch(`/api/admin/stock-notifications?id=${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      adminAlert({ type: 'success', title: 'Request deleted' });
      load();
    } else {
      adminAlert({ type: 'error', title: data.error || 'Could not delete the request' });
    }
  };

  const isEmail = (c: string) => c.includes('@');

  return (
    <div className="space-y-6">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider text-brand-400">Customer Requests</span>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Bell className="w-6 h-6" /> Stock Notifications
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Customers who asked to be told when an out-of-stock product is back, or when an upcoming product launches.
          Call or email them, then mark the request notified.
        </p>
      </div>

      <div className="flex gap-2">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-xl text-xs font-bold capitalize transition-colors ${
              tab === t
                ? 'bg-brand-500 text-navy-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {t === 'pending' ? 'Waiting' : 'Notified'} ({counts[t] || 0})
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-slate-400">Loading requests…</p>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 p-10 text-center">
          <Bell className="w-8 h-8 mx-auto text-slate-500" />
          <p className="mt-3 text-sm font-bold text-slate-300">
            {tab === 'pending' ? 'No one is waiting right now.' : 'No notified requests yet.'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            When a customer taps Notify Me on an out-of-stock product, their contact shows up here.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-100 dark:bg-navy-900 text-left text-xs text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 font-bold">Product</th>
                <th className="px-4 py-3 font-bold">Contact</th>
                <th className="px-4 py-3 font-bold">Type</th>
                <th className="px-4 py-3 font-bold">Asked On</th>
                <th className="px-4 py-3 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id} className="border-t border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-navy-900/50">
                  <td className="px-4 py-3">
                    {r.product_slug ? (
                      <Link href={`/product/${r.product_slug}`} target="_blank" className="font-bold text-slate-800 dark:text-slate-100 hover:text-brand-500 inline-flex items-center gap-1">
                        {r.product_name || `Product #${r.product_id}`}
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    ) : (
                      <span className="font-bold text-slate-500">{r.product_name || `Product #${r.product_id}`}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {isEmail(r.contact) ? (
                      <a href={`mailto:${r.contact}`} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:text-brand-500">
                        <Mail className="w-3.5 h-3.5" /> {r.contact}
                      </a>
                    ) : (
                      <a href={`tel:${r.contact.replace(/[^0-9+]/g, '')}`} className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:text-brand-500">
                        <Phone className="w-3.5 h-3.5" /> {r.contact}
                      </a>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-[11px] font-bold ${r.kind === 'launch' ? 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'}`}>
                      {r.kind === 'launch' ? 'Launch' : 'Restock'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {tab === 'pending' ? (
                        <button
                          onClick={() => setStatus(r.id, 'notified')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold"
                        >
                          <Check className="w-3.5 h-3.5" /> Mark Notified
                        </button>
                      ) : (
                        <button
                          onClick={() => setStatus(r.id, 'pending')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-bold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Reopen
                        </button>
                      )}
                      <button
                        onClick={() => remove(r.id)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="Delete request"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
