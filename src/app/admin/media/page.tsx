import React from 'react';
import MediaManager from '@/components/admin/MediaManager';

export const dynamic = 'force-dynamic';

export default function AdminMediaPage() {
  return (
    <div className="space-y-6">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
          Media Library
        </span>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">Image Manager</h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
          Every photo you upload — from here or while adding a product — is stored in these folders,
          organized by category. Product photos added for a category are filed into that category's folder automatically.
        </p>
      </div>
      <MediaManager />
    </div>
  );
}
