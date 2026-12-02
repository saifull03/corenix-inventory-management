'use client';

import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { adminAlert } from '@/lib/admin-events';

interface Review {
  id: number;
  author_name: string;
  rating: number;
  title?: string | null;
  body: string;
  created_at: string;
}

function Stars({ value, size = 'w-4 h-4' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`${size} ${i <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'}`}
        />
      ))}
    </span>
  );
}

export default function ProductReviews({
  productId,
  initialReviews,
  summary,
}: {
  productId: number;
  initialReviews: Review[];
  summary: { count: number; average: number };
}) {
  const [form, setForm] = useState({ author_name: '', author_email: '', rating: 5, title: '', body: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/products/${productId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not submit your review.');
      adminAlert({ type: 'success', title: 'Review submitted', message: 'It will appear here after a quick moderation check.' });
      setForm({ author_name: '', author_email: '', rating: 5, title: '', body: '' });
    } catch (err: any) {
      setError(err.message || 'Could not submit your review.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
      <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Customer Reviews</h2>
      {summary.count > 0 ? (
        <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 mb-4">
          <Stars value={summary.average} /> <strong>{summary.average} / 5</strong> from {summary.count} verified review{summary.count === 1 ? '' : 's'}
        </p>
      ) : (
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">No reviews yet — be the first to review this product.</p>
      )}

      <div className="space-y-4 mb-6">
        {initialReviews.map((r) => (
          <article key={r.id} className="border-b border-slate-100 dark:border-slate-800 pb-4 last:border-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-sm text-slate-800 dark:text-slate-100">{r.author_name}</span>
              <Stars value={r.rating} size="w-3.5 h-3.5" />
              <span className="text-xs text-slate-400">{new Date(r.created_at).toLocaleDateString('en-GB')}</span>
            </div>
            {r.title && <p className="font-medium text-sm mt-1 text-slate-800 dark:text-slate-100">{r.title}</p>}
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 whitespace-pre-line">{r.body}</p>
          </article>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-3">
        <h3 className="font-semibold text-slate-900 dark:text-white">Write a review</h3>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Your rating">
          {[1, 2, 3, 4, 5].map((i) => (
            <button key={i} type="button" onClick={() => setForm({ ...form, rating: i })} aria-label={`${i} stars`}>
              <Star className={`w-6 h-6 ${i <= form.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <input required value={form.author_name} onChange={(e) => setForm({ ...form, author_name: e.target.value })} placeholder="Your name *" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          <input value={form.author_email} onChange={(e) => setForm({ ...form, author_email: e.target.value })} placeholder="Email (optional, never shown)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </div>
        <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Review title (optional)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        <textarea required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="How is this product working for you? *" rows={3} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button type="submit" disabled={submitting} className="px-5 py-2.5 rounded-lg bg-[#2340D0] text-white text-sm font-semibold disabled:opacity-50">
          {submitting ? 'Submitting…' : 'Submit Review'}
        </button>
      </form>
    </section>
  );
}
