'use client';
import React, { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, ChevronDown, ChevronUp } from 'lucide-react';

type Pill = { id: number | string; name: string; slug: string };

const PILL_CLASS =
  'px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 dark:text-slate-200 dark:hover:text-red-400 border border-slate-200/80 dark:border-slate-700 transition-all flex items-center gap-1.5 shadow-xs whitespace-nowrap';
const BTN_CLASS =
  'px-3.5 py-1.5 rounded-xl text-xs font-bold bg-sky-600 text-white hover:bg-sky-500 dark:bg-brand-500 dark:text-navy-950 dark:hover:bg-brand-400 border border-transparent transition-all flex items-center gap-1 shadow-xs whitespace-nowrap cursor-pointer';

/**
 * Subcategory quick pills kept to exactly ONE line at any viewport width.
 * An invisible measuring row holds every pill at its natural width; on mount
 * and on resize we count how many pills fit in the container (leaving room
 * for the See more button) and render only those. See more expands to the
 * full wrapped list; See less collapses back to one line.
 */
export default function SubcategoryPills({ items }: { items: Pill[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState<number>(Math.min(6, items.length));
  const [fitsAll, setFitsAll] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const meas = measureRef.current;
      if (!container || !meas) return;
      const avail = container.clientWidth;
      const kids = Array.from(meas.children) as HTMLElement[];
      if (kids.length < items.length + 1) return;
      const pillWs = kids.slice(0, items.length).map((el) => el.offsetWidth);
      const btnW = kids[kids.length - 1].offsetWidth || 96;
      const GAP = 8;
      const totalAll = pillWs.reduce((a, b) => a + b, 0) + GAP * Math.max(0, items.length - 1);
      if (totalAll <= avail) {
        setFitsAll(true);
        setCount(items.length);
        return;
      }
      setFitsAll(false);
      let used = 0;
      let n = 0;
      for (let i = 0; i < pillWs.length; i++) {
        const add = pillWs[i] + (n > 0 ? GAP : 0);
        if (used + add + GAP + btnW <= avail) {
          used += add;
          n++;
        } else break;
      }
      setCount(Math.max(1, n));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [items.length]);

  const visible = expanded ? items : items.slice(0, count);

  return (
    <div ref={containerRef} className="relative overflow-hidden">
      {/* Invisible measuring row: every pill at natural width + the button */}
      <div
        ref={measureRef}
        aria-hidden
        className="absolute invisible pointer-events-none flex flex-nowrap gap-2"
        style={{ top: 0, left: 0 }}
      >
        {items.map((p) => (
          <span key={p.id} className={PILL_CLASS}>
            <span>{p.name}</span>
            <ChevronRight className="w-3 h-3 text-slate-400" />
          </span>
        ))}
        <span className={BTN_CLASS}>
          See more
          <ChevronDown className="w-3.5 h-3.5" />
        </span>
      </div>

      <div className={`flex gap-2 ${expanded ? 'flex-wrap' : 'flex-nowrap overflow-hidden'}`}>
        {visible.map((sub) => (
          <Link key={sub.id} href={`/${sub.slug}`} className={PILL_CLASS}>
            <span>{sub.name}</span>
            <ChevronRight className="w-3 h-3 text-slate-400" />
          </Link>
        ))}
        {!fitsAll && (
          <button type="button" onClick={() => setExpanded((e) => !e)} className={BTN_CLASS}>
            {expanded ? (
              <>
                See less
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                See more
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
