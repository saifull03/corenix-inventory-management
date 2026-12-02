'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Star, Check, X, Trash2 } from 'lucide-react';
import { adminAlert } from '@/lib/admin-events';

interface Review {
  id: number;
  product_name: string;
  product_slug: string;
  author_name: string;
  rating: number;
  title?: string | null;
  body: string;
  status: string;
  created_at: string;
}

const TABS = ['pending', 'approved', 'rejected'] as const;

export default function AdminReviewsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('pending');
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/reviews?status=${tab}`);
      const data = await res.json();
      setReviews(data.success ? data.reviews : []);
    } catch {
      setReviews([]);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  const act = async (id: number, action: 'approve' | 'reject' | 'delete') => {
    const res = await fetch('/api/admin/reviews', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      adminAlert({ type: 'success', title: action === 'approve' ? 'Review approved' : action === 'reject' ? 'Review rejected' : 'Review deleted' });
      load();
    } else {
      adminAlert({ type: 'error', title: 'Action failed', message: data.error || 'Please try again.' });
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Product Reviews</h1>
      <p className="text-sm text-slate-500 mt-1 mb-5">
        Only approved reviews appear on product pages and count in the Google star-rating (AggregateRating) schema.
      </p>
      <div className="flex gap-2 mb-5">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium capitalize ${tab === t ? 'bg-[#2340D0] text-white' : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-700'}`}
          >
            {t}
          </button>
        ))}
      </div>
      {loading ? (
        <p className="text-slate-500 text-sm">Loading…</p>
      ) : reviews.length === 0 ? (
        <p className="text-slate-500 text-sm">No {tab} reviews.</p>
      ) : (
        <div className="space-y-3">
          {reviews.map((r) => (
            <div key={r.id} className="bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <p className="font-semibold text-sm">{r.author_name}
                    <span className="inline-flex items-center gap-0.5 ml-2 align-middle">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <Star key={i} className={`w-3.5 h-3.5 ${i <= r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                      ))}
                    </span>
                  </p>
                  <p className="text-xs text-slate-400">on {r.product_name} · {new Date(r.created_at).toLocaleString('en-GB')}</p>
                  {r.title && <p className="font-medium text-sm mt-1">{r.title}</p>}
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-line">{r.body}</p>
                </div>
                <div className="flex gap-2">
                  {r.status !== 'approved' && (
                    <button onClick={() => act(r.id, 'approve')} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"><Check className="w-3.5 h-3.5" /> Approve</button>
                  )}
                  {r.status !== 'rejected' && (
                    <button onClick={() => act(r.id, 'reject')} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-semibold"><X className="w-3.5 h-3.5" /> Reject</button>
                  )}
                  <button onClick={() => act(r.id, 'delete')} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
