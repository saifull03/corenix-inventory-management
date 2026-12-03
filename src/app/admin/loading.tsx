import React from 'react';

// Instant skeleton shown the moment an admin link is clicked, while the
// page's data loads — without this, admin navigation appeared frozen
// until the full server render finished.
export default function AdminLoading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <div className="h-7 w-52 rounded-lg bg-slate-200 dark:bg-navy-800" />
          <div className="mt-2 h-3.5 w-72 rounded bg-slate-200/80 dark:bg-navy-800/80" />
        </div>
        <div className="h-10 w-32 rounded-xl bg-slate-200 dark:bg-navy-800" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-800 dark:bg-navy-900">
            <div className="h-3.5 w-20 rounded bg-slate-200 dark:bg-navy-800" />
            <div className="mt-3 h-8 w-24 rounded-lg bg-slate-200 dark:bg-navy-800" />
            <div className="mt-3 h-3 w-28 rounded bg-slate-200/80 dark:bg-navy-800/80" />
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-navy-800 dark:bg-navy-900">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-4 border-b border-slate-100 py-3.5 last:border-0 dark:border-navy-800">
            <div className="h-10 w-10 rounded-xl bg-slate-200 dark:bg-navy-800" />
            <div className="flex-1">
              <div className="h-3.5 w-1/3 rounded bg-slate-200 dark:bg-navy-800" />
              <div className="mt-2 h-3 w-1/4 rounded bg-slate-200/80 dark:bg-navy-800/80" />
            </div>
            <div className="h-6 w-16 rounded-full bg-slate-200 dark:bg-navy-800" />
          </div>
        ))}
      </div>
    </div>
  );
}
