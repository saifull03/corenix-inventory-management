'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Folder, ChevronRight, Home, Upload } from 'lucide-react';

interface FolderItem {
  id: number;
  name: string;
  parent_id: number | null;
}
interface FileItem {
  id: number;
  filename: string;
}

// Compact Image Manager picker used inside the product form: browse the
// category folders, upload a new photo into the current folder, or click an
// existing photo to use it.
export default function MediaPicker({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (url: string) => void;
}) {
  const [folderId, setFolderId] = useState<number | null>(null);
  const [breadcrumb, setBreadcrumb] = useState<FolderItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const uploadRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!open) return;
    const params = new URLSearchParams();
    if (folderId) params.set('folder_id', String(folderId));
    params.set('page', String(page));
    try {
      const res = await fetch(`/api/admin/media?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setFolders(data.folders || []);
        setFiles(data.files || []);
        setBreadcrumb(data.breadcrumb || []);
        setPages(data.pages || 1);
      }
    } catch {
      /* ignore */
    }
  }, [open, folderId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!open) return null;

  const openFolder = (id: number | null) => {
    setFolderId(id);
    setPage(1);
  };

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    for (const file of Array.from(fileList)) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await fetch('/api/admin/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'upload', folder_id: folderId, filename: file.name, dataUrl }),
      });
    }
    if (uploadRef.current) uploadRef.current.value = '';
    void load();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-black text-slate-900 dark:text-white">Image Manager</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Upload here
            </button>
            <input ref={uploadRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleUpload(e.target.files)} />
            <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 flex-wrap mb-3">
          <button type="button" onClick={() => openFolder(null)} className="flex items-center gap-1 font-semibold hover:text-sky-600 cursor-pointer">
            <Home className="w-3 h-3" /> Image Manager
          </button>
          {breadcrumb.map((f) => (
            <span key={f.id} className="flex items-center gap-1">
              <ChevronRight className="w-3 h-3" />
              <button type="button" onClick={() => openFolder(f.id)} className="font-semibold hover:text-sky-600 cursor-pointer">
                {f.name}
              </button>
            </span>
          ))}
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
          {folders.map((f) => (
            <button key={f.id} type="button" onClick={() => openFolder(f.id)} className="text-center cursor-pointer group">
              <Folder className="w-12 h-12 mx-auto text-sky-500 fill-sky-400/70 group-hover:text-sky-600" strokeWidth={1} />
              <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">{f.name}</span>
            </button>
          ))}
          {files.map((file) => (
            <button
              key={file.id}
              type="button"
              onClick={() => {
                onSelect(`/api/media/${file.id}`);
                onClose();
              }}
              className="text-center cursor-pointer group"
              title={`Use ${file.filename}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/media/${file.id}`} alt={file.filename} className="w-full h-16 object-contain rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 group-hover:border-sky-500" loading="lazy" />
              <span className="block text-[10px] text-slate-500 truncate mt-0.5">{file.filename}</span>
            </button>
          ))}
          {folders.length === 0 && files.length === 0 && (
            <p className="col-span-full text-center text-[11px] text-slate-400 py-10">This folder is empty — upload a photo to store it here.</p>
          )}
        </div>

        {pages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-4">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1 text-[11px] font-bold rounded-lg border border-slate-300 dark:border-slate-600 disabled:opacity-40 cursor-pointer">
              PREV
            </button>
            <span className="text-[11px] text-slate-500">
              {page} / {pages}
            </span>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="px-3 py-1 text-[11px] font-bold rounded-lg border border-slate-300 dark:border-slate-600 disabled:opacity-40 cursor-pointer">
              NEXT
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
