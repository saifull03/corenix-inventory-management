'use client';

import { useRouter } from 'next/navigation';
import { FormEvent } from 'react';

type HiddenField = { name: string; value: string };

export default function PriceFilterForm({
  slug,
  hiddenFields,
  minPlaceholder,
  maxPlaceholder,
  minValue,
  maxValue,
  rangeLabel,
}: {
  slug: string;
  hiddenFields: HiddenField[];
  minPlaceholder: string;
  maxPlaceholder: string;
  minValue: string;
  maxValue: string;
  rangeLabel: string;
}) {
  const router = useRouter();

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const params = new URLSearchParams();
    hiddenFields.forEach((f) => params.set(f.name, f.value));
    const min = String(fd.get('min') || '').trim();
    const max = String(fd.get('max') || '').trim();
    if (min) params.set('min', min);
    if (max) params.set('max', max);
    const qs = params.toString();
    // scroll: false — stay exactly where the shopper is, like every other filter
    router.push(qs ? `/${slug}?${qs}` : `/${slug}`, { scroll: false });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          type="number"
          name="min"
          min={0}
          defaultValue={minValue}
          placeholder={minPlaceholder}
          className="w-full min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
        />
        <span className="text-slate-400 text-xs">—</span>
        <input
          type="number"
          name="max"
          min={0}
          defaultValue={maxValue}
          placeholder={maxPlaceholder}
          className="w-full min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500"
        />
      </div>
      <button
        type="submit"
        className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-brand-500 dark:hover:bg-brand-400 text-white dark:text-navy-950 text-xs font-bold transition-colors"
      >
        Apply Price Filter
      </button>
      <p className="text-[10px] text-slate-400">{rangeLabel}</p>
    </form>
  );
}
