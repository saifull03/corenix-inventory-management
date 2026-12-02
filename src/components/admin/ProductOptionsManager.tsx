'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { adminAlert } from '@/lib/admin-events';
import { Plus, Trash2, Save, Loader2, CheckCircle2, AlertCircle, Upload, X } from 'lucide-react';
import { fileToImageDataUrl } from './imageDataUrl';

// Product Options editor (Edit Product page).
// Values come from the global library (Admin → Product Options): tick the
// values this product offers. Ticked values become the product's variation
// rows — each with its own price change (+/−), quantity, SKU suffix and
// image. Unticking a value removes its row. Groups/values that are not in
// the library can still be added as custom entries below.

interface RowState {
  key: string;
  label: string;
  inLibrary: boolean;
  sign: '+' | '-';
  amount: string;
  quantity: string; // '' = not tracked
  sku_suffix: string;
  image_url: string;
}

interface GroupState {
  key: string;
  name: string;
  is_required: boolean;
  isCustomGroup: boolean;
  // every value known for this group (library + previously saved custom ones)
  allValues: { label: string; inLibrary: boolean; libraryImage: string }[];
  checked: Record<string, RowState>; // label -> row fields, only for ticked values
  newCustomValue: string;
}

let keyCounter = 0;
const nextKey = () => `k${++keyCounter}`;

function rowFromSaved(label: string, inLibrary: boolean, saved: any): RowState {
  const adj = Number(saved?.price_adjustment) || 0;
  return {
    key: nextKey(),
    label,
    inLibrary,
    sign: adj < 0 ? '-' : '+',
    amount: String(Math.abs(adj)),
    quantity: saved?.quantity === null || saved?.quantity === undefined ? '' : String(saved.quantity),
    sku_suffix: saved?.sku_suffix || '',
    image_url: saved?.image_url || '',
  };
}

function blankRow(label: string, inLibrary: boolean, libraryImage: string): RowState {
  return {
    key: nextKey(),
    label,
    inLibrary,
    sign: '+',
    amount: '0',
    quantity: '',
    sku_suffix: '',
    image_url: libraryImage || '',
  };
}

export interface ProductOptionsPayloadGroup {
  name: string;
  is_required: boolean;
  values: {
    label: string;
    price_adjustment: number;
    quantity: number | null;
    sku_suffix: string | null;
    image_url: string | null;
  }[];
}

// Two modes:
// - product mode (Edit Product page): pass productId — loads the product's
//   saved options and has its own Save button.
// - draft mode (Add Product page): no productId — starts empty and reports
//   the built payload through onPayloadChange so the parent can save the
//   options right after the product itself is created. The interface is
//   identical in both modes.
export default function ProductOptionsManager({
  folderSlug,
  productId,
  onPayloadChange,
}: {
  productId?: number;
  folderSlug?: string;
  onPayloadChange?: (payload: ProductOptionsPayloadGroup[]) => void;
}) {
  const draftMode = productId === undefined;
  const [groups, setGroups] = useState<GroupState[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<{ groupKey: string; label: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const startUploadFor = (groupKey: string, label: string) => {
    uploadTargetRef.current = { groupKey, label };
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const target = uploadTargetRef.current;
    if (!file || !target) return;
    setUploading(true);
    try {
      // Store the image in the Image Manager (product's category folder)
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', folderSlug || 'products');
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Image upload failed.');
      updateRow(target.groupKey, target.label, { image_url: data.url });
      setMessage(null);
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'Image upload failed.' });
    } finally {
      setUploading(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [libRes, prodRes] = await Promise.all([
        fetch('/api/admin/options').then((r) => r.json()).catch(() => ({ library: [] })),
        draftMode
          ? Promise.resolve({ options: [] })
          : fetch(`/api/products/${productId}/options`).then((r) => r.json()).catch(() => ({ options: [] })),
      ]);
      const library: any[] = libRes.library || [];
      const saved: any[] = prodRes.options || [];
      const savedByName = new Map<string, any>(saved.map((g: any) => [String(g.name).toLowerCase(), g]));

      const merged: GroupState[] = [];
      const usedSaved = new Set<string>();

      for (const lg of library) {
        const sg = savedByName.get(String(lg.name).toLowerCase());
        if (sg) usedSaved.add(String(lg.name).toLowerCase());
        const savedValues = new Map<string, any>((sg?.values || []).map((v: any) => [String(v.label).toLowerCase(), v]));
        const allValues: GroupState['allValues'] = (lg.values || []).map((v: any) => ({
          label: v.label,
          inLibrary: true,
          libraryImage: v.image_url || '',
        }));
        // keep previously saved values that are no longer in the library
        for (const v of sg?.values || []) {
          if (!allValues.some((x) => x.label.toLowerCase() === String(v.label).toLowerCase())) {
            allValues.push({ label: v.label, inLibrary: false, libraryImage: '' });
          }
        }
        const checked: Record<string, RowState> = {};
        for (const av of allValues) {
          const sv = savedValues.get(av.label.toLowerCase());
          if (sv) checked[av.label] = rowFromSaved(av.label, av.inLibrary, sv);
        }
        merged.push({
          key: nextKey(),
          name: lg.name,
          is_required: sg ? !!sg.is_required : true,
          isCustomGroup: false,
          allValues,
          checked,
          newCustomValue: '',
        });
      }

      // saved groups that are not in the library → custom groups
      for (const sg of saved) {
        if (usedSaved.has(String(sg.name).toLowerCase())) continue;
        const allValues: GroupState['allValues'] = (sg.values || []).map((v: any) => ({
          label: v.label, inLibrary: false, libraryImage: '',
        }));
        const checked: Record<string, RowState> = {};
        for (const v of sg.values || []) checked[v.label] = rowFromSaved(v.label, false, v);
        merged.push({
          key: nextKey(),
          name: sg.name,
          is_required: !!sg.is_required,
          isCustomGroup: true,
          allValues,
          checked,
          newCustomValue: '',
        });
      }

      setGroups(merged);
    } catch (e) {
      setMessage({ type: 'error', text: 'Could not load options for this product.' });
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => { load(); }, [load]);

  const updateGroup = (gk: string, patch: Partial<GroupState>) =>
    setGroups((prev) => prev.map((g) => (g.key === gk ? { ...g, ...patch } : g)));

  const toggleValue = (g: GroupState, av: GroupState['allValues'][number]) => {
    const checked = { ...g.checked };
    if (checked[av.label]) delete checked[av.label];
    else checked[av.label] = blankRow(av.label, av.inLibrary, av.libraryImage);
    updateGroup(g.key, { checked });
  };

  const updateRow = (gk: string, label: string, patch: Partial<RowState>) =>
    setGroups((prev) =>
      prev.map((g) =>
        g.key === gk && g.checked[label] ? { ...g, checked: { ...g.checked, [label]: { ...g.checked[label], ...patch } } } : g
      )
    );

  const addCustomValue = (g: GroupState) => {
    const label = g.newCustomValue.trim();
    if (!label) return;
    if (g.allValues.some((x) => x.label.toLowerCase() === label.toLowerCase())) {
      setMessage({ type: 'error', text: `"${label}" already exists in ${g.name}.` });
      return;
    }
    const av = { label, inLibrary: false, libraryImage: '' };
    updateGroup(g.key, {
      allValues: [...g.allValues, av],
      checked: { ...g.checked, [label]: blankRow(label, false, '') },
      newCustomValue: '',
    });
    setMessage(null);
  };

  const addCustomGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      setMessage({ type: 'error', text: `Option group "${name}" already exists.` });
      return;
    }
    setGroups((prev) => [
      ...prev,
      { key: nextKey(), name, is_required: true, isCustomGroup: true, allValues: [], checked: {}, newCustomValue: '' },
    ]);
    setNewGroupName('');
  };

  const buildPayload = useCallback((): { payload: ProductOptionsPayloadGroup[] } | { error: string } => {
    const payloadGroups: ProductOptionsPayloadGroup[] = [];
    for (const g of groups) {
      const rows = g.allValues.filter((av) => g.checked[av.label]).map((av) => g.checked[av.label]);
      if (rows.length === 0) continue;
      const values: ProductOptionsPayloadGroup['values'] = [];
      for (const r of rows) {
        const amount = Number(r.amount);
        if (isNaN(amount)) return { error: `Invalid price for "${r.label}" in ${g.name}.` };
        let quantity: number | null = null;
        if (r.quantity.trim() !== '') {
          const q = Number(r.quantity);
          if (isNaN(q) || q < 0 || Math.floor(q) !== q) return { error: `Invalid quantity for "${r.label}" in ${g.name}.` };
          quantity = q;
        }
        values.push({
          label: r.label,
          price_adjustment: (r.sign === '-' ? -1 : 1) * Math.abs(amount),
          quantity,
          sku_suffix: r.sku_suffix.trim() || null,
          image_url: r.image_url.trim() || null,
        });
      }
      payloadGroups.push({ name: g.name, is_required: g.is_required, values });
    }
    return { payload: payloadGroups };
  }, [groups]);

  // Draft mode (Add Product): keep the parent in sync with the ticked options
  useEffect(() => {
    if (!draftMode || loading || !onPayloadChange) return;
    const built = buildPayload();
    onPayloadChange('payload' in built ? built.payload : []);
  }, [draftMode, loading, groups, buildPayload, onPayloadChange]);

  const handleSave = async () => {
    if (draftMode) return;
    setMessage(null);
    const built = buildPayload();
    if ('error' in built) { setMessage({ type: 'error', text: built.error }); return; }
    const payloadGroups = built.payload;
    setSaving(true);
    try {
      const res = await fetch(`/api/products/${productId}/options`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ options: payloadGroups }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Save failed');
      setMessage(null);
      adminAlert({
        type: 'success',
        title: payloadGroups.length ? 'Options saved' : 'Options removed',
        message: payloadGroups.length ? 'Shown under the product price.' : undefined,
      });
      await load();
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'Failed to save options.' });
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0] dark:focus:border-[#4F6BEA] w-full';

  return (
    <div className="space-y-4">
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
        Tick the values this product offers — the value lists come from <strong>Admin → Product Options</strong> (Color, Switch, Type…).
        Ticked values become <strong>variation rows</strong>: each one can change the price (<strong>+ / −</strong>), has its own
        quantity (0 = out of stock), SKU suffix and image. On the product page the options appear under the price;
        choosing a Color swaps the main image to that row's image and updates the price instantly. Switch and Type
        choices are simply saved with the cart and the order.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading options…</div>
      ) : (
        <>
          {groups.length === 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-[11px] text-slate-500 dark:bg-slate-950">
              No option groups exist yet. Create them first under Admin → Product Options, or add a custom group below.
            </p>
          )}

          {groups.map((g) => {
            const checkedRows = g.allValues.filter((av) => g.checked[av.label]);
            return (
              <div key={g.key} className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5">
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{g.name}</span>
                  {g.isCustomGroup && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300">CUSTOM</span>}
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer ml-2">
                    <input
                      type="checkbox"
                      checked={g.is_required}
                      onChange={(e) => updateGroup(g.key, { is_required: e.target.checked })}
                      className="w-4 h-4 accent-[#2340D0]"
                    />
                    Customer must choose
                  </label>
                  <span className="ml-auto text-xs text-slate-500">{checkedRows.length} selected</span>
                  {g.isCustomGroup && (
                    <button
                      type="button"
                      onClick={() => setGroups((prev) => prev.filter((x) => x.key !== g.key))}
                      className="flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove group
                    </button>
                  )}
                </div>

                <div className="p-3 space-y-3">
                  {/* Value checklist */}
                  <div className="flex flex-wrap gap-1.5">
                    {g.allValues.map((av) => {
                      const on = !!g.checked[av.label];
                      return (
                        <button
                          key={av.label}
                          type="button"
                          onClick={() => toggleValue(g, av)}
                          className={`flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-all ${
                            on
                              ? 'border-[#2340D0] bg-[#2340D0]/5 text-[#2340D0] dark:border-[#4F6BEA] dark:text-[#4F6BEA]'
                              : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                          }`}
                        >
                          <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] ${on ? 'bg-[#2340D0] border-[#2340D0] text-white dark:bg-[#4F6BEA] dark:border-[#4F6BEA]' : 'border-slate-400'}`}>
                            {on ? '✓' : ''}
                          </span>
                          {av.label}
                          {!av.inLibrary && <span className="text-[9px] text-slate-400">(custom)</span>}
                        </button>
                      );
                    })}
                    {g.allValues.length === 0 && <span className="text-xs text-slate-400">No values yet — add one below.</span>}
                  </div>

                  {/* Variation rows for ticked values */}
                  {checkedRows.length > 0 && (
                    <div className="space-y-2">
                      <div className="hidden md:grid grid-cols-[1fr_64px_110px_90px_110px_1fr] gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 px-0.5">
                        <span>Variation</span><span>+ / −</span><span>Price ৳</span><span>Quantity</span><span>SKU</span><span>Image (URL or upload)</span>
                      </div>
                      {checkedRows.map((av) => {
                        const r = g.checked[av.label];
                        return (
                          <div key={av.label} className="grid grid-cols-2 md:grid-cols-[1fr_64px_110px_90px_110px_1fr] gap-2 items-center">
                            <span className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{av.label}</span>
                            <select value={r.sign} onChange={(e) => updateRow(g.key, av.label, { sign: e.target.value as '+' | '-' })} className={inputCls}>
                              <option value="+">+</option>
                              <option value="-">−</option>
                            </select>
                            <input value={r.amount} onChange={(e) => updateRow(g.key, av.label, { amount: e.target.value })} type="number" min="0" step="any" placeholder="0" className={inputCls} />
                            <input value={r.quantity} onChange={(e) => updateRow(g.key, av.label, { quantity: e.target.value })} type="number" min="0" step="1" placeholder="—" className={inputCls} />
                            <input value={r.sku_suffix} onChange={(e) => updateRow(g.key, av.label, { sku_suffix: e.target.value })} placeholder="SKU" className={inputCls} />
                            <div className="flex items-center gap-1.5 col-span-2 md:col-span-1">
                              {r.image_url && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={r.image_url} alt={av.label} className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 flex-shrink-0" />
                              )}
                              <input
                                value={r.image_url.startsWith('data:') ? '' : r.image_url}
                                onChange={(e) => updateRow(g.key, av.label, { image_url: e.target.value })}
                                placeholder={r.image_url.startsWith('data:') ? 'Uploaded image' : 'Image URL or upload →'}
                                className={inputCls}
                              />
                              <button
                                type="button"
                                onClick={() => startUploadFor(g.key, av.label)}
                                disabled={uploading}
                                className="flex items-center gap-1 h-9 px-2.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex-shrink-0 hover:bg-slate-700 disabled:opacity-60"
                                title="Upload an image from your device"
                              >
                                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                Upload
                              </button>
                              {r.image_url && (
                                <button
                                  type="button"
                                  onClick={() => updateRow(g.key, av.label, { image_url: '' })}
                                  className="w-8 h-9 flex items-center justify-center text-slate-400 hover:text-rose-500 flex-shrink-0"
                                  title="Remove image"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add a custom value to this group */}
                  <div className="flex items-center gap-2">
                    <input
                      value={g.newCustomValue}
                      onChange={(e) => updateGroup(g.key, { newCustomValue: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomValue(g); } }}
                      placeholder="Add a custom value not in the library…"
                      className="h-8 flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-2.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0]"
                    />
                    <button
                      type="button"
                      onClick={() => addCustomValue(g)}
                      className="flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-[#2340D0] hover:text-[#2340D0]"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomGroup(); } }}
              placeholder="Custom group name — e.g. Size"
              className="h-10 w-60 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-3 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0]"
            />
            <button
              type="button"
              onClick={addCustomGroup}
              className="flex items-center gap-1.5 h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-[#2340D0] hover:text-[#2340D0] transition-colors"
            >
              <Plus className="w-4 h-4" /> Add Custom Group
            </button>
            {!draftMode && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex items-center gap-1.5 h-10 px-5 rounded-lg bg-[#2340D0] hover:bg-[#1B32A8] disabled:opacity-60 text-white text-sm font-bold transition-colors"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Options
              </button>
            )}
            {draftMode && (
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                These options will be saved automatically when you publish the product.
              </span>
            )}
            {message && (
              <span className={`flex items-center gap-1.5 text-sm font-medium ${message.type === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {message.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                {message.text}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
