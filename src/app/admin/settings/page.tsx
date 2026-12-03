'use client';

import React, { useEffect, useState } from 'react';
import { Building2, Save } from 'lucide-react';
import { adminAlert } from '@/lib/admin-events';

export default function AdminSettingsPage() {
  const [current, setCurrent] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/site-settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setCurrent(d.name);
          setName(d.name);
        }
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await fetch('/api/admin/site-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save the name.');
      setCurrent(data.name);
      setName(data.name);
      adminAlert({
        type: 'success',
        title: 'Company name updated',
        message: data.renamed
          ? `The whole site now uses “${data.name}”. ${data.rowsTouched} stored SEO/content rows were updated too.`
          : 'That is already the current name.',
        duration: 6000,
      });
    } catch (err: any) {
      setError(err.message || 'Could not save the name.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
        <Building2 className="w-6 h-6" /> Site Settings
      </h1>
      <p className="text-sm text-slate-500 mt-1 mb-6">
        The company name is stored in one central place. Change it here and it updates across the whole
        website — logo, footer, page titles, SEO meta titles and descriptions, Google schema, POS receipts
        and the admin panel. Stored product/categories/brand SEO text that mentions the old name is rewritten
        to the new name automatically.
      </p>

      <form onSubmit={save} className="bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div>
          <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">Company / Website Name</label>
          {loading ? (
            <p className="text-sm text-slate-400">Loading current name…</p>
          ) : (
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. GenTech"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-base font-semibold"
            />
          )}
          {current && (
            <p className="text-xs text-slate-400 mt-2">
              Current name: <strong className="text-slate-600 dark:text-slate-200">{current}</strong>
              {name.trim() && name.trim() !== current && (
                <> → will become <strong className="text-emerald-600">{name.trim()}</strong> everywhere, e.g. page titles will read “… | {name.trim()}”.</>
              )}
            </p>
          )}
        </div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button
          type="submit"
          disabled={saving || loading || !name.trim() || name.trim() === current}
          className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2340D0] text-white text-sm font-semibold disabled:opacity-50"
        >
          <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Company Name'}
        </button>
        <p className="text-xs text-slate-400">
          Only Super Admin and Admin accounts can change the name. Pages may take up to ~30 seconds to show
          the new name everywhere while caches refresh.
        </p>
      </form>
    </div>
  );
}
