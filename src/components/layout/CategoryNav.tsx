'use client';

import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { Menu as MenuIcon, X, ChevronDown } from 'lucide-react';
import { SubCategory } from '@/lib/categories-data';
import { useMenu } from '@/components/MenuProvider';

function BrandFlyout({
  sub,
  isRightSide,
  onClose,
}: {
  sub: SubCategory;
  isRightSide: boolean;
  onClose: () => void;
}) {
  if (!sub.children || sub.children.length === 0) return null;

  return (
    <div
      className={`absolute top-0 z-50 ${
        isRightSide ? 'right-full rounded-bl-xl' : 'left-full rounded-br-xl'
      } ${
        sub.children.length > 6
          ? 'w-[320px] sm:w-[350px] p-3'
          : 'w-[200px] sm:w-[220px] p-2.5'
      } bg-white dark:bg-navy-950 flex flex-col shadow-xl border border-slate-100 dark:border-slate-800`}
      onMouseEnter={(event) => event.stopPropagation()}
    >
      <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1.5 flex items-center justify-between">
        <span className="truncate max-w-[180px] text-slate-600 dark:text-slate-300 font-bold">{sub.name}</span>
        <Link
          href={`/categories/${sub.slug}`}
          onClick={onClose}
          className="text-[11px] text-red-600 dark:text-red-400 hover:underline lowercase font-medium"
        >
          all
        </Link>
      </div>
      <div className={sub.children.length > 6 ? 'grid grid-cols-2 gap-x-2 gap-y-0.5' : 'flex flex-col gap-0.5'}>
        {sub.children.map((child, childIdx) => (
          <Link
            key={`${child.slug}-${childIdx}`}
            href={child.href || `/categories/${sub.slug}?brand=${child.slug}`}
            onClick={onClose}
            className="block px-2.5 py-1.5 rounded-md text-[13px] text-slate-700 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors truncate"
            title={child.name}
          >
            {child.name}
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function CategoryNav() {
  const MEGA_CATEGORIES = useMenu();
  const [activeCategorySlug, setActiveCategorySlug] = useState<string | null>(null);
  const [activeSubSlug, setActiveSubSlug] = useState<string | null>(null);
  const leaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const handleCategoryHover = (slug: string) => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setActiveCategorySlug(slug);
    // Initially null: only show flyout when cursor is placed on a specific item with children
    setActiveSubSlug(null);
  };

  const handleMouseLeaveNav = () => {
    leaveTimerRef.current = setTimeout(() => {
      setActiveCategorySlug(null);
      setActiveSubSlug(null);
    }, 180);
  };

  const handleSubHover = (sub: SubCategory) => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (sub.children && sub.children.length > 0) {
      setActiveSubSlug(sub.slug);
    } else {
      setActiveSubSlug(null);
    }
  };

  const closeAll = () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    setActiveCategorySlug(null);
    setActiveSubSlug(null);
  };

  // ---- Menu display mode ----
  // If every category fits on ONE line, show the horizontal bar.
  // If not, the bar is replaced completely by a left sidebar menu.
  const barWrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const widthsRef = useRef<number[]>([]);
  const gapRef = useRef<number>(4);
  const [mode, setMode] = useState<'bar' | 'sidebar'>('bar');
  const [measured, setMeasured] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [expandedSide, setExpandedSide] = useState<string | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const wrap = barWrapRef.current;
      const ul = listRef.current;
      if (!wrap || !ul) return;
      const items = Array.from(ul.children) as HTMLElement[];
      if (items.length === 0) return;
      if (widthsRef.current.length !== items.length) {
        widthsRef.current = items.map((el) => el.getBoundingClientRect().width);
        if (items.length > 1) {
          gapRef.current = Math.max(
            0,
            items[1].getBoundingClientRect().left - items[0].getBoundingClientRect().right
          );
        }
      }
      const total =
        widthsRef.current.reduce((a, b) => a + b, 0) +
        gapRef.current * Math.max(0, items.length - 1);
      const available = wrap.getBoundingClientRect().width;
      setMode(total <= available ? 'bar' : 'sidebar');
      setMeasured(true);
    };
    measure();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => measure()).catch(() => {});
    }
    const ro = new ResizeObserver(measure);
    if (barWrapRef.current) ro.observe(barWrapRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [MEGA_CATEGORIES]);

  // Sidebar: lock body scroll + close on Escape while open
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [sidebarOpen]);

  const activeCategory = MEGA_CATEGORIES.find((c) => c.slug === activeCategorySlug);
  const allCurrentSubs = activeCategory
    ? activeCategory.columns
      ? activeCategory.columns.flat()
      : activeCategory.items || []
    : [];
  const activeSub = allCurrentSubs.find((s) => s.slug === activeSubSlug);

  return (
    <nav
      className="relative z-40 bg-white dark:bg-navy-950 border-t border-b border-slate-200/90 dark:border-slate-800/90 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hidden lg:block select-none"
      onMouseLeave={handleMouseLeaveNav}
    >
      <div
        ref={barWrapRef}
        className="max-w-[1440px] mx-auto px-4"
        style={measured ? undefined : { overflowX: 'clip' }}
      >
        <div className="flex items-center min-h-[45px] relative">
          {/* Sidebar-mode trigger — sits on the LEFT when the bar can't fit everything */}
          {mode === 'sidebar' && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="flex items-center gap-2 py-1.5 px-3.5 rounded-full text-xs font-bold text-white bg-red-600 hover:bg-red-500 whitespace-nowrap transition-colors flex-shrink-0 cursor-pointer shadow-sm"
            >
              <MenuIcon className="w-4 h-4" />
              <span>All Categories</span>
            </button>
          )}
          {/* Top-Level Categories — shown only when they ALL fit on one line.
              In sidebar mode the list stays mounted (invisible) purely for measuring. */}
          <ul
            ref={listRef}
            className={`flex items-center gap-1 xl:gap-2.5 py-1 flex-nowrap ${
              mode === 'sidebar' ? 'absolute invisible pointer-events-none' : ''
            }`}
          >
            {MEGA_CATEGORIES.map((cat, idx) => {
              const isActive = activeCategorySlug === cat.slug;
              const isRightSide = idx >= MEGA_CATEGORIES.length - 3;

              return (
                <li
                  key={cat.slug}
                  className="relative group flex-shrink-0"
                  onMouseEnter={() => handleCategoryHover(cat.slug)}
                >
                  <Link
                    href={`/categories/${cat.slug}`}
                    onClick={closeAll}
                    className={`inline-flex items-center px-2 py-2 text-[13px] font-semibold tracking-tight transition-colors duration-150 ${
                      isActive
                        ? 'text-red-600 dark:text-red-400 font-bold'
                        : 'text-slate-800 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400'
                    }`}
                  >
                    <span>{cat.name}</span>
                  </Link>

                  {/* Active Indicator Underline */}
                  {isActive && (
                    <span className="absolute bottom-0 left-2 right-2 h-0.5 bg-red-600 dark:bg-red-500 rounded-full" />
                  )}

                  {/* Dropdown Menu attached directly beneath this category */}
                  {isActive && (
                    <div
                      className={`absolute top-full z-50 pt-1 pointer-events-auto ${
                        isRightSide ? 'right-0' : 'left-0'
                      }`}
                      onMouseEnter={() => {
                        if (leaveTimerRef.current) {
                          clearTimeout(leaveTimerRef.current);
                          leaveTimerRef.current = null;
                        }
                      }}
                    >
                      <div
                        className={`bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 rounded-b-xl shadow-2xl flex relative overflow-visible ${
                          isRightSide ? 'flex-row-reverse divide-x-reverse' : 'flex-row'
                        } divide-x divide-slate-100 dark:divide-slate-800`}
                      >
                        {/* ========================================================= */}
                        {/* Case 1: Multi-Column Menu (e.g. Accessories - 2 Columns)  */}
                        {/* ========================================================= */}
                        {cat.isMultiColumn && cat.columns ? (
                          <>
                            {cat.columns.map((col, colIdx) => (
                              <div key={colIdx} className="w-[230px] p-2 flex flex-col gap-0.5">
                                {col.map((item) => {
                                  const isCurrentSub = activeSubSlug === item.slug;
                                  const hasChildren = item.children && item.children.length > 0;
                                  return (
                                    <div
                                      className="relative"
                                      key={item.slug}
                                      onMouseEnter={() => handleSubHover(item)}
                                    >
                                      <Link
                                        href={`/categories/${item.slug}`}
                                        onClick={closeAll}
                                        className={`flex items-center justify-between px-3 py-1.5 rounded-md text-[13px] transition-colors leading-tight ${
                                          isCurrentSub
                                            ? 'bg-slate-100/90 dark:bg-slate-800/90 text-emerald-600 dark:text-emerald-400 font-semibold'
                                            : 'text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                        }`}
                                      >
                                        <span className="truncate pr-2">{item.name}</span>
                                        <span className="flex items-center gap-1.5 flex-shrink-0">
                                          {hasChildren && (
                                            <svg
                                              className={`w-2.5 h-2.5 flex-shrink-0 ${
                                                isCurrentSub
                                                  ? 'text-emerald-600 fill-emerald-600'
                                                  : 'text-slate-400 fill-slate-400'
                                              }`}
                                              viewBox="0 0 6 10"
                                            >
                                              <polygon points="0,0 6,5 0,10" />
                                            </svg>
                                          )}
                                        </span>
                                      </Link>
                                      {isCurrentSub && (
                                        <BrandFlyout sub={item} isRightSide={isRightSide} onClose={closeAll} />
                                      )}
                                    </div>
                                  );
                                })}
                                {colIdx === (cat.columns?.length ?? 1) - 1 && (
                                  <Link
                                    href={`/categories/${cat.slug}`}
                                    onClick={closeAll}
                                    className="flex items-center px-3 py-1.5 rounded-md text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                                  >
                                    Show All {cat.name}
                                  </Link>
                                )}
                              </div>
                            ))}
                          </>
                        ) : (
                          /* ========================================================= */
                          /* Case 2: Single Column Menu (e.g. Components, Desktop, etc) */
                          /* ========================================================= */
                          <>
                            {/* Main Subcategories List (Whole list displayed, NO box scroll) */}
                            <div className="w-[230px] p-2 flex flex-col gap-0.5">
                              {cat.items?.map((item) => {
                                const isCurrentSub = activeSubSlug === item.slug;
                                const hasChildren = item.children && item.children.length > 0;
                                return (
                                  <div
                                    className="relative"
                                    key={item.slug}
                                    onMouseEnter={() => handleSubHover(item)}
                                  >
                                    <Link
                                      href={`/categories/${item.slug}`}
                                      onClick={closeAll}
                                      className={`flex items-center justify-between px-3 py-1.5 rounded-md text-[13px] transition-colors leading-tight ${
                                        isCurrentSub
                                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 font-semibold'
                                          : 'text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                      }`}
                                    >
                                      <span className="truncate pr-2">{item.name}</span>
                                      <span className="flex items-center gap-1.5 flex-shrink-0">
                                        {hasChildren && (
                                          <svg
                                            className={`w-2.5 h-2.5 flex-shrink-0 ${
                                              isCurrentSub
                                                ? 'text-emerald-600 fill-emerald-600'
                                                : 'text-slate-400 fill-slate-400'
                                            }`}
                                            viewBox="0 0 6 10"
                                          >
                                            <polygon points="0,0 6,5 0,10" />
                                          </svg>
                                        )}
                                      </span>
                                    </Link>
                                    {isCurrentSub && (
                                      <BrandFlyout sub={item} isRightSide={isRightSide} onClose={closeAll} />
                                    )}
                                  </div>
                                );
                              })}
                              <Link
                                href={`/categories/${cat.slug}`}
                                onClick={closeAll}
                                className="flex items-center px-3 py-1.5 rounded-md text-[13px] font-semibold text-slate-800 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                              >
                                Show All {cat.name}
                              </Link>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

        </div>
      </div>

      {/* Left sidebar menu — the complete category tree.
          Rendered through a portal to <body> so no page ancestor can
          constrain its fixed positioning, at any screen size. */}
      {sidebarOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100]">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
            <aside className="absolute left-0 top-0 h-full w-[330px] max-w-[88vw] bg-white dark:bg-navy-950 shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm font-black text-slate-900 dark:text-white">All Categories</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-2">
              {MEGA_CATEGORIES.map((cat) => {
                const subs = cat.columns ? cat.columns.flat() : cat.items || [];
                const expanded = expandedSide === cat.slug;
                return (
                  <div key={cat.slug} className="border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                    <div className="flex items-center">
                      <Link
                        href={`/categories/${cat.slug}`}
                        onClick={() => setSidebarOpen(false)}
                        className="flex-1 px-4 py-2.5 text-[13.5px] font-bold text-slate-800 dark:text-slate-100 hover:text-red-600 dark:hover:text-red-400"
                      >
                        {cat.name}
                      </Link>
                      {subs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedSide(expanded ? null : cat.slug)}
                          className="p-2 mr-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
                          aria-label={`Show ${cat.name} subcategories`}
                        >
                          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      )}
                    </div>
                    {expanded &&
                      subs.map((sub) => (
                        <div key={sub.slug} className="pb-1">
                          <Link
                            href={`/categories/${sub.slug}`}
                            onClick={() => setSidebarOpen(false)}
                            className="block pl-7 pr-4 py-1.5 text-[13px] font-semibold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400"
                          >
                            {sub.name}
                          </Link>
                          {sub.children &&
                            sub.children.map((child, ci) => (
                              <Link
                                key={`${child.slug}-${ci}`}
                                href={child.href || `/categories/${child.slug}`}
                                onClick={() => setSidebarOpen(false)}
                                className="block pl-11 pr-4 py-1 text-xs text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                {child.name}
                              </Link>
                            ))}
                        </div>
                      ))}
                  </div>
                );
              })}
              </div>
            </aside>
          </div>,
          document.body
        )}
    </nav>
  );
}
