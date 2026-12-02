'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Save, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';

interface ValueState {
  key: string;
  label: string;
  sign: '+' | '-';
  amount: string;
  sku_suffix: string;
  image_url: string;
}

interface GroupState {
  key: string;
  name: string;
  is_required: boolean;
  values: ValueState[];
}

let keyCounter = 0;
const nextKey = () => `k${++keyCounter}`;

function emptyValue(): ValueState {
  return { key: nextKey(), label: '', sign: '+', amount: '0', sku_suffix: '', image_url: '' };
}

function emptyGroup(): GroupState {
  return { key: nextKey(), name: '', is_required: true, values: [emptyValue()] };
}

export default function ProductOptionsManager({ productId }: { productId: number }) {
  const [groups, setGroups] = useState<GroupState[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/products/${productId}/options`);
      const data = await res.json();
      if (data.success) {
        setGroups(
          (data.options || []).map((g: any) => ({
            key: nextKey(),
            name: g.name,
            is_required: !!g.is_required,
            values: (g.values || []).map((v: any) => {
              const adj = Number(v.price_adjustment) || 0;
              return {
                key: nextKey(),
                label: v.label,
                sign: adj < 0 ? '-' : '+',
                amount: String(Math.abs(adj)),
                sku_suffix: v.sku_suffix || '',
                image_url: v.image_url || '',
              };
            }),
          }))
        );
      }
    } catch (e) {
      setMessage({ type: 'error', text: 'Could not load saved options.' });
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => { load(); }, [load]);

  const updateGroup = (gk: string, patch: Partial<GroupState>) =>
    setGroups((prev) => prev.map((g) => (g.key === gk ? { ...g, ...patch } : g)));

  const updateValue = (gk: string, vk: string, patch: Partial<ValueState>) =>
    setGroups((prev) =>
      prev.map((g) =>
        g.key === gk ? { ...g, values: g.values.map((v) => (v.key === vk ? { ...v, ...patch } : v)) } : g
      )
    );

  const handleSave = async () => {
    setMessage(null);
    // Basic client-side checks mirror the server validation
    for (const g of groups) {
      if (!g.name.trim()) { setMessage({ type: 'error', text: 'Every option group needs a name (e.g. Color).' }); return; }
      if (g.values.length === 0) { setMessage({ type: 'error', text: `Option "${g.name}" needs at least one value.` }); return; }
      for (const v of g.values) {
        if (!v.label.trim()) { setMessage({ type: 'error', text: `Every value in "${g.name}" needs a label.` }); return; }
        if (isNaN(Number(v.amount))) { setMessage({ type: 'error', text: `Invalid price amount for "${v.label}".` }); return; }
      }
    }
    setSaving(true);
    try {
      const payload = {
        options: groups.map((g) => ({
          name: g.name.trim(),
          is_required: g.is_required,
          values: g.values.map((v) => ({
            label: v.label.trim(),
            price_adjustment: (v.sign === '-' ? -1 : 1) * Math.abs(Number(v.amount) || 0),
            sku_suffix: v.sku_suffix.trim() || null,
            image_url: v.image_url.trim() || null,
          })),
        })),
      };
      const res = await fetch(`/api/products/${productId}/options`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Save failed');
      setMessage({ type: 'success', text: groups.length ? 'Options saved — they are live on the product page now.' : 'All options removed from this product.' });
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
      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
        Add choices like <strong>Color</strong>, <strong>Switch</strong> or <strong>Type</strong>. They appear on the product page
        directly under the price — picking a value raises or lowers the price by the amount you set here
        (e.g. White <strong>+৳200</strong>). Changes are managed here in the dashboard and go live as soon as you save.
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading options…</div>
      ) : (
        <>
          {groups.length === 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-[11px] text-slate-500 dark:bg-slate-950">
              This product has no options yet. Click “Add Option Group” to create one (for example Color).
            </p>
          )}

          {groups.map((g) => (
            <div key={g.key} className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5">
                <input
                  value={g.name}
                  onChange={(e) => updateGroup(g.key, { name: e.target.value })}
                  placeholder="Option name — e.g. Color"
                  className="h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0] w-52"
                />
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={g.is_required}
                    onChange={(e) => updateGroup(g.key, { is_required: e.target.checked })}
                    className="w-4 h-4 accent-[#2340D0]"
                  />
                  Customer must choose
                </label>
                <button
                  type="button"
                  onClick={() => setGroups((prev) => prev.filter((x) => x.key !== g.key))}
                  className="ml-auto flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove group
                </button>
              </div>

              <div className="p-3 space-y-2">
                <div className="hidden md:grid grid-cols-[1fr_64px_110px_110px_1fr_32px] gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-400 px-0.5">
                  <span>Value (e.g. Black)</span><span>+ / −</span><span>Price change ৳</span><span>SKU suffix</span><span>Image URL (optional)</span><span></span>
                </div>
                {g.values.map((v) => (
                  <div key={v.key} className="grid grid-cols-2 md:grid-cols-[1fr_64px_110px_110px_1fr_32px] gap-2 items-center">
                    <input value={v.label} onChange={(e) => updateValue(g.key, v.key, { label: e.target.value })} placeholder="Black" className={inputCls} />
                    <select value={v.sign} onChange={(e) => updateValue(g.key, v.key, { sign: e.target.value as '+' | '-' })} className={inputCls}>
                      <option value="+">+</option>
                      <option value="-">−</option>
                    </select>
                    <input value={v.amount} onChange={(e) => updateValue(g.key, v.key, { amount: e.target.value })} type="number" min="0" step="any" placeholder="0" className={inputCls} />
                    <input value={v.sku_suffix} onChange={(e) => updateValue(g.key, v.key, { sku_suffix: e.target.value })} placeholder="WHT" className={inputCls} />
                    <input value={v.image_url} onChange={(e) => updateValue(g.key, v.key, { image_url: e.target.value })} placeholder="https://… (shown when picked)" className={inputCls} />
                    <button
                      type="button"
                      onClick={() => updateGroup(g.key, { values: g.values.filter((x) => x.key !== v.key) })}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      title="Remove value"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => updateGroup(g.key, { values: [...g.values, emptyValue()] })}
                  className="flex items-center gap-1.5 text-xs font-bold text-[#2340D0] dark:text-[#4F6BEA] hover:underline pt-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add value
                </button>
              </div>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setGroups((prev) => [...prev, emptyGroup()])}
              className="flex items-center gap-1.5 h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-[#2340D0] hover:text-[#2340D0] transition-colors"
            >
              <Plus className="w-4 h-4" /> Add Option Group
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-1.5 h-10 px-5 rounded-lg bg-[#2340D0] hover:bg-[#1B32A8] disabled:opacity-60 text-white text-sm font-bold transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Options
            </button>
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
