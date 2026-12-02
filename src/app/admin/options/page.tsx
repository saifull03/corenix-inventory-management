'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { adminAlert } from '@/lib/admin-events';
import { Plus, Trash2, Save, Loader2, CheckCircle2, AlertCircle, Eye, EyeOff, Upload, X } from 'lucide-react';
import { fileToImageDataUrl } from '@/components/admin/imageDataUrl';

interface ValueState {
  key: string;
  label: string;
  image_url: string;
  is_visible: boolean;
}

interface GroupState {
  key: string;
  name: string;
  values: ValueState[];
  newValue: string;
}

let keyCounter = 0;
const nextKey = () => `k${++keyCounter}`;

export default function AdminOptionsPage() {
  const [groups, setGroups] = useState<GroupState[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<{ groupKey: string; valueKey: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const startUploadFor = (groupKey: string, valueKey: string) => {
    uploadTargetRef.current = { groupKey, valueKey };
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const target = uploadTargetRef.current;
    if (!file || !target) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'products');
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Image upload failed.');
      updateValue(target.groupKey, target.valueKey, { image_url: data.url });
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
      const res = await fetch('/api/admin/options');
      const data = await res.json();
      if (data.success) {
        setGroups(
          (data.library || []).map((g: any) => ({
            key: nextKey(),
            name: g.name,
            newValue: '',
            values: (g.values || []).map((v: any) => ({
              key: nextKey(),
              label: v.label,
              image_url: v.image_url || '',
              is_visible: !!v.is_visible,
            })),
          }))
        );
      }
    } catch (e) {
      setMessage({ type: 'error', text: 'Could not load the option library.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const updateGroup = (gk: string, patch: Partial<GroupState>) =>
    setGroups((prev) => prev.map((g) => (g.key === gk ? { ...g, ...patch } : g)));

  const updateValue = (gk: string, vk: string, patch: Partial<ValueState>) =>
    setGroups((prev) =>
      prev.map((g) => (g.key === gk ? { ...g, values: g.values.map((v) => (v.key === vk ? { ...v, ...patch } : v)) } : g))
    );

  const addValue = (g: GroupState) => {
    const label = g.newValue.trim();
    if (!label) return;
    if (g.values.some((v) => v.label.toLowerCase() === label.toLowerCase())) {
      setMessage({ type: 'error', text: `"${label}" already exists in ${g.name}.` });
      return;
    }
    updateGroup(g.key, {
      values: [...g.values, { key: nextKey(), label, image_url: '', is_visible: true }],
      newValue: '',
    });
    setMessage(null);
  };

  const addGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      setMessage({ type: 'error', text: `Option group "${name}" already exists.` });
      return;
    }
    setGroups((prev) => [...prev, { key: nextKey(), name, values: [], newValue: '' }]);
    setNewGroupName('');
  };

  const handleSave = async () => {
    setMessage(null);
    for (const g of groups) {
      if (!g.name.trim()) { setMessage({ type: 'error', text: 'Every option group needs a name.' }); return; }
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/options', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          library: groups.map((g) => ({
            name: g.name.trim(),
            values: g.values.map((v) => ({
              label: v.label,
              image_url: v.image_url.trim() || null,
              is_visible: v.is_visible,
            })),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Save failed');
      setMessage(null);
      adminAlert({ type: 'success', title: 'Option library saved' });
      await load();
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'Failed to save.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
      <div>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">Product Options</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-3xl">
          The master option lists (Color, Switch, Type…). Create each option and its values here once —
          then, on any product's edit page, tick the values that product offers. Ticked Color values become
          variation rows with their own price change, quantity, SKU and image. Use the eye icon to hide a
          value without deleting it, and the image field for a color swatch (can stay blank).
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-8"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : (
        <>
          {groups.map((g) => (
            <div key={g.key} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-xs overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/60 px-4 py-3">
                <input
                  value={g.name}
                  onChange={(e) => updateGroup(g.key, { name: e.target.value })}
                  className="h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-2.5 text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0] w-56"
                />
                <span className="text-xs text-slate-500">{g.values.length} values</span>
                <button
                  type="button"
                  onClick={() => setGroups((prev) => prev.filter((x) => x.key !== g.key))}
                  className="ml-auto flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete group
                </button>
              </div>
              <div className="p-4 space-y-2">
                {g.values.map((v) => (
                  <div key={v.key} className="flex flex-wrap items-center gap-2">
                    <span className={`flex-1 min-w-[180px] text-sm font-medium ${v.is_visible ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 line-through'}`}>
                      {v.label}
                    </span>
                    {v.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={v.image_url} alt={v.label} className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 flex-shrink-0" />
                    )}
                    <input
                      value={v.image_url.startsWith('data:') ? '' : v.image_url}
                      onChange={(e) => updateValue(g.key, v.key, { image_url: e.target.value })}
                      placeholder={v.image_url.startsWith('data:') ? 'Uploaded swatch' : 'Swatch / image URL (optional)'}
                      className="h-9 w-56 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0]"
                    />
                    <button
                      type="button"
                      onClick={() => startUploadFor(g.key, v.key)}
                      disabled={uploading}
                      className="flex items-center gap-1 h-9 px-2.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex-shrink-0 hover:bg-slate-700 disabled:opacity-60"
                      title="Upload an image from your device"
                    >
                      {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      Upload
                    </button>
                    {v.image_url && (
                      <button
                        type="button"
                        onClick={() => updateValue(g.key, v.key, { image_url: '' })}
                        className="w-8 h-9 flex items-center justify-center text-slate-400 hover:text-rose-500 flex-shrink-0"
                        title="Remove image"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => updateValue(g.key, v.key, { is_visible: !v.is_visible })}
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${v.is_visible ? 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-[#2340D0]' : 'border-slate-200 dark:border-slate-700 text-slate-400 bg-slate-50 dark:bg-slate-800'}`}
                      title={v.is_visible ? 'Visible — click to hide' : 'Hidden — click to show'}
                    >
                      {v.is_visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateGroup(g.key, { values: g.values.filter((x) => x.key !== v.key) })}
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      title="Delete value"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-2">
                  <input
                    value={g.newValue}
                    onChange={(e) => updateGroup(g.key, { newValue: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addValue(g); } }}
                    placeholder="Add option value — exact spelling, e.g. Strawberry Milk"
                    className="h-9 flex-1 min-w-[220px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0]"
                  />
                  <button
                    type="button"
                    onClick={() => addValue(g)}
                    className="flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-[#2340D0] hover:text-[#2340D0]"
                  >
                    <Plus className="w-4 h-4" /> Add Option Value
                  </button>
                </div>
              </div>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-3">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGroup(); } }}
              placeholder="New option group — e.g. Size"
              className="h-10 w-64 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-900 px-3 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#2340D0]"
            />
            <button
              type="button"
              onClick={addGroup}
              className="flex items-center gap-1.5 h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-[#2340D0] hover:text-[#2340D0]"
            >
              <Plus className="w-4 h-4" /> Add Option Group
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-1.5 h-10 px-5 rounded-lg bg-[#2340D0] hover:bg-[#1B32A8] disabled:opacity-60 text-white text-sm font-bold"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Library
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
