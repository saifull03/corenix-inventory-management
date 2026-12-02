'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Cpu, Save, Search } from 'lucide-react';

interface Category {
  id: number;
  parent_id: number | null;
  name: string;
  slug: string;
  product_count?: number | string;
}

interface Selection {
  category_id: number;
  subcategory_id: number | null;
}

export default function PcBuilderConfigManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  // Selected top-level categories and selected subcategories (by id).
  const [selectedCategories, setSelectedCategories] = useState<Set<number>>(new Set());
  const [selectedSubcategories, setSelectedSubcategories] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/pc-builder', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Unable to load PC Builder configuration.');
      setCategories(
        (data.categories || []).map((c: any) => ({
          ...c,
          id: Number(c.id),
          parent_id: c.parent_id === null || c.parent_id === undefined ? null : Number(c.parent_id),
        }))
      );
      const selections: Selection[] = (data.selections || []).map((s: any) => ({
        category_id: Number(s.category_id),
        subcategory_id: s.subcategory_id === null || s.subcategory_id === undefined ? null : Number(s.subcategory_id),
      }));
      setSelectedCategories(new Set(selections.map((s) => s.category_id)));
      setSelectedSubcategories(
        new Set(selections.map((s) => s.subcategory_id).filter((id): id is number => id !== null))
      );
      setExpanded(new Set(selections.map((s) => s.category_id)));
    } catch (e: any) {
      setError(e.message || 'Unable to load PC Builder configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const topCategories = useMemo(
    () => categories.filter((c) => c.parent_id === null),
    [categories]
  );

  const subcategoriesOf = useCallback(
    (categoryId: number) => categories.filter((c) => c.parent_id === categoryId),
    [categories]
  );

  const toggleCategory = (categoryId: number) => {
    setMessage('');
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
        // Deselecting a category also deselects its subcategories.
        setSelectedSubcategories((subs) => {
          const nextSubs = new Set(subs);
          subcategoriesOf(categoryId).forEach((s) => nextSubs.delete(s.id));
          return nextSubs;
        });
      } else {
        next.add(categoryId);
        setExpanded((exp) => new Set(exp).add(categoryId));
      }
      return next;
    });
  };

  const toggleSubcategory = (categoryId: number, subcategoryId: number) => {
    setMessage('');
    // Selecting a subcategory implies its parent category is selected.
    setSelectedCategories((prev) => new Set(prev).add(categoryId));
    setSelectedSubcategories((prev) => {
      const next = new Set(prev);
      if (next.has(subcategoryId)) next.delete(subcategoryId);
      else next.add(subcategoryId);
      return next;
    });
  };

  const selectAllSubcategories = (categoryId: number) => {
    setMessage('');
    setSelectedCategories((prev) => new Set(prev).add(categoryId));
    setSelectedSubcategories((prev) => {
      const next = new Set(prev);
      subcategoriesOf(categoryId).forEach((s) => next.add(s.id));
      return next;
    });
  };

  const clearSubcategories = (categoryId: number) => {
    setMessage('');
    setSelectedSubcategories((prev) => {
      const next = new Set(prev);
      subcategoriesOf(categoryId).forEach((s) => next.delete(s.id));
      return next;
    });
  };

  const toggleExpanded = (categoryId: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  // One-click helper matching the builder's previous built-in slots.
  const applyDefaultSelection = () => {
    setMessage('');
    const bySlug = new Map(categories.map((c) => [c.slug, c]));
    const wanted: Array<[string, string[]]> = [
      ['components', ['processor', 'motherboard', 'cpu-cooler', 'ram', 'storage', 'graphics-card', 'power-supply', 'pc-case']],
      ['monitors', []],
      ['peripherals', ['keyboards', 'gaming-mouse']],
      ['networking', ['network-adapter']],
      ['ups', []],
    ];
    const cats = new Set<number>();
    const subs = new Set<number>();
    for (const [catSlug, subSlugs] of wanted) {
      const cat = bySlug.get(catSlug);
      if (!cat) continue;
      cats.add(cat.id);
      for (const subSlug of subSlugs) {
        const sub = subcategoriesOf(cat.id).find((s) => s.slug === subSlug);
        if (sub) subs.add(sub.id);
      }
    }
    setSelectedCategories(cats);
    setSelectedSubcategories(subs);
    setExpanded(new Set(cats));
  };

  const buildSelections = (): Selection[] => {
    const selections: Selection[] = [];
    selectedCategories.forEach((catId) => {
      const chosenSubs = subcategoriesOf(catId).filter((s) => selectedSubcategories.has(s.id));
      if (chosenSubs.length) {
        chosenSubs.forEach((s) => selections.push({ category_id: catId, subcategory_id: s.id }));
      } else {
        selections.push({ category_id: catId, subcategory_id: null });
      }
    });
    return selections;
  };

  const slotCount = buildSelections().length;

  const save = async () => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const selections = buildSelections();
      const res = await fetch('/api/admin/pc-builder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ selections }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Unable to save PC Builder configuration.');
      setMessage(
        selections.length
          ? `Saved. The PC Builder now shows ${selections.length} ${selections.length === 1 ? 'category' : 'categories'} and fills them automatically from the product catalogue.`
          : 'Saved. No categories are selected, so the PC Builder uses its built-in default slots.'
      );
    } catch (e: any) {
      setError(e.message || 'Unable to save PC Builder configuration.');
    } finally {
      setSaving(false);
    }
  };

  const visibleTopCategories = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return topCategories;
    return topCategories.filter((cat) => {
      if (cat.name.toLowerCase().includes(term) || cat.slug.toLowerCase().includes(term)) return true;
      return subcategoriesOf(cat.id).some(
        (s) => s.name.toLowerCase().includes(term) || s.slug.toLowerCase().includes(term)
      );
    });
  }, [topCategories, search, subcategoriesOf]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <header className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
          <Cpu className="w-4 h-4" />
          PC Builder settings
        </div>
        <h1 className="mt-2 text-3xl font-black text-slate-900 dark:text-white">PC Builder categories</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
          Choose which categories and subcategories appear in the PC Builder. Products are filled in
          automatically from the main catalogue by category — new products in a selected category or
          subcategory appear on their own, with no manual product assignment.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            {selectedCategories.size} {selectedCategories.size === 1 ? 'category' : 'categories'} selected
            {selectedSubcategories.size > 0 && (
              <> · {selectedSubcategories.size} {selectedSubcategories.size === 1 ? 'subcategory' : 'subcategories'}</>
            )}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {slotCount} builder {slotCount === 1 ? 'slot' : 'slots'} will be shown on the storefront
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={applyDefaultSelection}
            disabled={loading}
            className="inline-flex items-center gap-2 border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
          >
            Use default builder categories
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || loading}
            className="inline-flex items-center gap-2 bg-sky-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-600 active:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save configuration'}
          </button>
        </div>
      </div>

      {message && <p className="border-l-2 border-sky-600 px-3 py-2 text-sm text-slate-600 dark:text-slate-300">{message}</p>}
      {error && <p className="border-l-2 border-rose-600 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>}

      <label className="relative block max-w-xl">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search category or subcategory"
          className="w-full border border-slate-300 bg-transparent py-2 pl-9 pr-3 text-sm outline-none transition-colors focus:border-sky-600 focus:ring-2 focus:ring-sky-600/20 dark:border-slate-700"
        />
      </label>

      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading categories…</p>
      ) : visibleTopCategories.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500">No categories match your search.</p>
      ) : (
        <div className="border-t border-slate-200 dark:border-slate-800">
          {visibleTopCategories.map((cat) => {
            const subs = subcategoriesOf(cat.id);
            const isCatSelected = selectedCategories.has(cat.id);
            const chosenSubs = subs.filter((s) => selectedSubcategories.has(s.id));
            const isExpanded = expanded.has(cat.id) || search.trim().length > 0;
            return (
              <div key={cat.id} className="border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    aria-pressed={isCatSelected}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center border ${isCatSelected ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 dark:border-slate-600'}`}>
                      {isCatSelected && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-slate-800 dark:text-slate-100">{cat.name}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {subs.length} {subs.length === 1 ? 'subcategory' : 'subcategories'}
                        {Number(cat.product_count || 0) > 0 && <> · {Number(cat.product_count)} products directly in this category</>}
                        {isCatSelected && chosenSubs.length === 0 && subs.length > 0 && (
                          <> · whole category will be one builder slot</>
                        )}
                        {isCatSelected && chosenSubs.length > 0 && (
                          <> · {chosenSubs.length} of {subs.length} subcategories selected</>
                        )}
                      </span>
                    </span>
                  </button>
                  {subs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleExpanded(cat.id)}
                      className="inline-flex shrink-0 items-center gap-1 px-2 py-1 text-xs font-bold text-sky-700 hover:underline dark:text-sky-300"
                      aria-expanded={isExpanded}
                    >
                      {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      Subcategories
                    </button>
                  )}
                </div>

                {subs.length > 0 && isExpanded && (
                  <div className="mb-3 ml-8 border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Subcategories of {cat.name}
                      </p>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => selectAllSubcategories(cat.id)}
                          className="text-xs font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                        >
                          Select all
                        </button>
                        <button
                          type="button"
                          onClick={() => clearSubcategories(cat.id)}
                          className="text-xs font-semibold text-slate-500 underline-offset-2 hover:text-red-600 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                      Pick one, several, or all subcategories. If none are picked, the whole category is used as a single builder slot.
                    </p>
                    <div className="grid gap-x-6 md:grid-cols-2">
                      {subs.map((sub) => {
                        const isSubSelected = selectedSubcategories.has(sub.id);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => toggleSubcategory(cat.id, sub.id)}
                            aria-pressed={isSubSelected}
                            className={`flex items-center gap-3 border-b border-slate-200 py-2.5 text-left transition-colors hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-900 ${isSubSelected ? 'bg-sky-50 dark:bg-sky-950/30' : ''}`}
                          >
                            <span className={`flex h-5 w-5 shrink-0 items-center justify-center border ${isSubSelected ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 dark:border-slate-600'}`}>
                              {isSubSelected && <Check className="h-3.5 w-3.5" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{sub.name}</span>
                              <span className="block truncate text-xs text-slate-500">
                                {Number(sub.product_count || 0)} products directly in this subcategory · more in its sub-categories are included automatically
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
