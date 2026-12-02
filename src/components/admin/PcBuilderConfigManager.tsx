'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminAlert } from '@/lib/admin-events';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  GripVertical,
  ImagePlus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';

interface Category {
  id: number;
  parent_id: number | null;
  name: string;
  slug: string;
  image?: string | null;
  product_count?: number | string;
}

interface Selection {
  category_id: number;
  subcategory_id: number | null;
}

interface SlotState extends Selection {
  image_url: string | null;
}

const slotKeyOf = (s: Selection) => `${s.category_id}:${s.subcategory_id ?? 'whole'}`;

export default function PcBuilderConfigManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  // Selected top-level categories and selected subcategories (by id).
  const [selectedCategories, setSelectedCategories] = useState<Set<number>>(new Set());
  const [selectedSubcategories, setSelectedSubcategories] = useState<Set<number>>(new Set());
  // Ordered visual state for the selected slots: display order + image.
  // This is what the drag-and-drop preview edits, and what Save persists.
  const [slotsState, setSlotsState] = useState<SlotState[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetKeyRef = useRef<string | null>(null);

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
      const selections: SlotState[] = (data.selections || []).map((s: any) => ({
        category_id: Number(s.category_id),
        subcategory_id: s.subcategory_id === null || s.subcategory_id === undefined ? null : Number(s.subcategory_id),
        image_url: s.image_url ? String(s.image_url) : null,
      }));
      setSelectedCategories(new Set(selections.map((s) => s.category_id)));
      setSelectedSubcategories(
        new Set(selections.map((s) => s.subcategory_id).filter((id): id is number => id !== null))
      );
      // Server returns selections in saved display order — keep it exactly.
      setSlotsState(selections);
      setExpanded(new Set(selections.map((s) => s.category_id)));
    } catch (e: any) {
      setError(e.message || 'Unable to load PC Builder configuration.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const topCategories = useMemo(
    () => categories.filter((c) => c.parent_id === null),
    [categories]
  );

  const subcategoriesOf = useCallback(
    (categoryId: number) => categories.filter((c) => c.parent_id === categoryId),
    [categories]
  );

  const buildSelectionsFromSets = useCallback((): Selection[] => {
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
  }, [selectedCategories, selectedSubcategories, subcategoriesOf]);

  // Keep the visual slot list in sync with the checkbox selection:
  // surviving slots keep their arranged order and image, newly selected
  // ones are appended, deselected ones are removed.
  const desiredSelections = useMemo(() => buildSelectionsFromSets(), [buildSelectionsFromSets]);
  const desiredKeysSignature = desiredSelections.map(slotKeyOf).join(',');
  useEffect(() => {
    setSlotsState((prev) => {
      const desiredByKey = new Map(desiredSelections.map((s) => [slotKeyOf(s), s]));
      const prevKeys = prev.map(slotKeyOf);
      const sameSet =
        prevKeys.length === desiredSelections.length &&
        prevKeys.every((k) => desiredByKey.has(k));
      if (sameSet) return prev;
      const survivors = prev.filter((s) => desiredByKey.has(slotKeyOf(s)));
      const survivorKeys = new Set(survivors.map(slotKeyOf));
      const additions = desiredSelections
        .filter((s) => !survivorKeys.has(slotKeyOf(s)))
        .map((s) => ({ ...s, image_url: null }));
      return [...survivors, ...additions];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desiredKeysSignature]);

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
    setSlotsState([]);
    setSelectedCategories(cats);
    setSelectedSubcategories(subs);
    setExpanded(new Set(cats));
  };

  // ---- Visual arrangement (drag-and-drop + arrow buttons) ----

  const reorderSlots = (sourceKey: string, targetKey: string) => {
    if (sourceKey === targetKey) return;
    setSlotsState((prev) => {
      const sourceIndex = prev.findIndex((s) => slotKeyOf(s) === sourceKey);
      const targetIndex = prev.findIndex((s) => slotKeyOf(s) === targetKey);
      if (sourceIndex < 0 || targetIndex < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const moveSlot = (key: string, direction: -1 | 1) => {
    setMessage('');
    setSlotsState((prev) => {
      const index = prev.findIndex((s) => slotKeyOf(s) === key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  // ---- Per-slot image upload / replace / remove ----

  const setSlotImage = (key: string, imageUrl: string | null) => {
    setSlotsState((prev) =>
      prev.map((s) => (slotKeyOf(s) === key ? { ...s, image_url: imageUrl } : s))
    );
  };

  const startUploadFor = (key: string) => {
    uploadTargetKeyRef.current = key;
    fileInputRef.current?.click();
  };

  // Convert a picked image into a compact data URL entirely in the
  // browser. The hosted site's filesystem is read-only, so the file-upload
  // endpoint cannot store files there; a small data URL saved with the
  // configuration works everywhere and needs no file storage. Slot icons
  // are displayed at 32–40px, so 256px is plenty.
  const fileToIconDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      if (file.type === 'image/svg+xml') {
        const reader = new FileReader();
        reader.onload = () => {
          const url = String(reader.result || '');
          if (url.length > 300_000) reject(new Error('That SVG is too large. Please use a smaller icon file.'));
          else resolve(url);
        };
        reader.onerror = () => reject(new Error('Could not read that file.'));
        reader.readAsDataURL(file);
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing is not available in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL('image/webp', 0.85);
        if (url.length > 500_000) {
          reject(new Error('That image is too large even after resizing. Please use a smaller icon.'));
          return;
        }
        resolve(url);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not read that image file.'));
      };
      img.src = objectUrl;
    });

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const key = uploadTargetKeyRef.current;
    event.target.value = '';
    uploadTargetKeyRef.current = null;
    if (!file || !key) return;
    setUploadingKey(key);
    setError('');
    setMessage('');
    try {
      const dataUrl = await fileToIconDataUrl(file);
      // Preview updates immediately; it is persisted when Save is pressed.
      setSlotImage(key, dataUrl);
      setUrlDrafts((d) => ({ ...d, [key]: '' }));
    } catch (e: any) {
      setError(e.message || 'Image upload failed.');
    } finally {
      setUploadingKey(null);
    }
  };

  // ---- Save ----

  const buildSaveSelections = (): Array<Selection & { image_url: string | null; display_order: number }> => {
    const desired = buildSelectionsFromSets();
    const desiredByKey = new Map(desired.map((s) => [slotKeyOf(s), s]));
    const stateByKey = new Map(slotsState.map((s) => [slotKeyOf(s), s]));
    const ordered: Selection[] = [
      ...slotsState.filter((s) => desiredByKey.has(slotKeyOf(s))),
      ...desired.filter((s) => !stateByKey.has(slotKeyOf(s))),
    ];
    return ordered.map((s, index) => ({
      category_id: s.category_id,
      subcategory_id: s.subcategory_id,
      image_url: stateByKey.get(slotKeyOf(s))?.image_url ?? null,
      display_order: index,
    }));
  };

  const slotCount = desiredSelections.length;

  const save = async () => {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const selections = buildSaveSelections();
      const res = await fetch('/api/admin/pc-builder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ selections }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Unable to save PC Builder configuration.');
      setSlotsState(
        selections.map((s) => ({ category_id: s.category_id, subcategory_id: s.subcategory_id, image_url: s.image_url }))
      );
      setMessage('');
      adminAlert({
        type: 'success',
        title: 'PC Builder saved',
        message: selections.length
          ? `Now showing ${selections.length} ${selections.length === 1 ? 'category' : 'categories'} in your order.`
          : 'No categories selected — default slots are used.',
      });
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

  const slotDisplay = (slot: SlotState) => {
    const rootId = slot.subcategory_id ?? slot.category_id;
    const root = categoryById.get(rootId);
    const parent = slot.subcategory_id ? categoryById.get(slot.category_id) : null;
    return {
      name: root?.name || `Category #${rootId}`,
      parentName: parent?.name || null,
      categoryImage: root?.image || null,
    };
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/svg+xml"
        className="hidden"
        onChange={handleFileChange}
      />

      <header className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
          <Cpu className="w-4 h-4" />
          PC Builder settings
        </div>
        <h1 className="mt-2 text-3xl font-black text-slate-900 dark:text-white">PC Builder categories</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
          Choose which categories and subcategories appear in the PC Builder, give each one an
          icon/image, and drag them into the exact order customers will see. Products are filled in
          automatically from the main catalogue by category — new products appear on their own, with
          no manual product assignment.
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
                      Icons and ordering for each picked subcategory are set in the preview below.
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

      {/* ---- Live visual preview + arrangement ---- */}
      <section className="space-y-3 border-t border-slate-200 pt-6 dark:border-slate-800">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">Arrange &amp; live preview</h2>
            <p className="mt-1 max-w-2xl text-xs text-slate-500 dark:text-slate-400">
              This is exactly how the slots will appear in the frontend PC Builder, in this order.
              Drag a card by its handle (or use the arrows) to rearrange it, and upload an icon/image
              for any category or subcategory. Everything here is only applied when you save.
            </p>
          </div>
          <button
            type="button"
            onClick={save}
            disabled={saving || loading || slotsState.length === 0}
            className="inline-flex items-center gap-2 bg-sky-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-600 active:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save configuration'}
          </button>
        </div>

        {slotsState.length === 0 ? (
          <p className="border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">
            No categories selected yet. Tick categories above and they will appear here for arranging.
          </p>
        ) : (
          <div className="space-y-2">
            {slotsState.map((slot, index) => {
              const key = slotKeyOf(slot);
              const display = slotDisplay(slot);
              const isUploading = uploadingKey === key;
              return (
                <div
                  key={key}
                  draggable
                  onDragStart={() => setDraggedKey(key)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (draggedKey) reorderSlots(draggedKey, key);
                    setDraggedKey(null);
                  }}
                  onDragEnd={() => setDraggedKey(null)}
                  className={`rounded-xl border bg-white px-3.5 py-2.5 shadow-2xs transition-all dark:bg-navy-900 ${
                    draggedKey === key
                      ? 'border-sky-400 opacity-50 dark:border-sky-500'
                      : 'border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex cursor-grab items-center gap-1.5 text-slate-400 active:cursor-grabbing" title="Drag to reorder">
                      <GripVertical className="h-4 w-4" />
                      <span className="text-xs font-black text-slate-500 dark:text-slate-400">{index + 1}</span>
                    </span>

                    {/* Frontend-style slot icon / uploaded image */}
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-sky-100 bg-sky-50 text-sky-600 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-400">
                      {slot.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={slot.image_url} alt="" width={40} height={40} className="h-full w-full object-contain p-0.5" />
                      ) : (
                        <Cpu className="h-5 w-5" />
                      )}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-slate-900 dark:text-white">{display.name}</span>
                      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                        {display.parentName
                          ? `Subcategory of ${display.parentName}`
                          : 'Category'}
                        {slot.image_url ? ' · custom image set' : ' · default icon'}
                      </span>
                    </span>

                    <span className="hidden rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 sm:inline-block dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300">
                      Choose {display.name}
                    </span>

                    <span className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => moveSlot(key, -1)}
                        disabled={index === 0}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSlot(key, 1)}
                        disabled={index === slotsState.length - 1}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => startUploadFor(key)}
                        disabled={isUploading}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-bold text-sky-700 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300"
                        title={slot.image_url ? 'Replace image' : 'Upload icon/image'}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {isUploading ? 'Uploading…' : slot.image_url ? 'Replace' : 'Upload image'}
                      </button>
                      {display.categoryImage && display.categoryImage !== slot.image_url && (
                        <button
                          type="button"
                          onClick={() => setSlotImage(key, display.categoryImage)}
                          className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-2.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          title="Use the image already set on this category"
                        >
                          Use category image
                        </button>
                      )}
                      {slot.image_url && (
                        <button
                          type="button"
                          onClick={() => { setSlotImage(key, null); setUrlDrafts((d) => ({ ...d, [key]: '' })); }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/60 dark:text-rose-400"
                          title="Remove image (back to default icon)"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  </div>

                  {/* Paste-a-URL alternative to uploading */}
                  <div className="mt-2 flex items-center gap-2 pl-10">
                    <input
                      value={urlDrafts[key] ?? (slot.image_url && !slot.image_url.startsWith('data:') ? slot.image_url : '')}
                      onChange={(event) => setUrlDrafts((d) => ({ ...d, [key]: event.target.value }))}
                      placeholder="…or paste an image URL (https://…)"
                      className="min-w-0 flex-1 border border-slate-200 bg-transparent px-2.5 py-1.5 text-xs outline-none transition-colors focus:border-sky-600 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => setSlotImage(key, (urlDrafts[key] ?? '').trim() || null)}
                      className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Apply URL
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
