'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, RefreshCw, Upload, FolderPlus, Trash2, Search, X, Folder, ChevronRight, Home } from 'lucide-react';
import { adminAlert } from '@/lib/admin-events';

interface MediaFolderItem {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
  file_count: number;
  child_count: number;
  path?: string;
}
interface MediaFileItem {
  id: number;
  filename: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  folder_id?: number | null;
  folder_path?: string;
}

function formatSize(bytes: number) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MediaManager() {
  const [folderId, setFolderId] = useState<number | null>(null);
  const [breadcrumb, setBreadcrumb] = useState<MediaFolderItem[]>([]);
  const [folders, setFolders] = useState<MediaFolderItem[]>([]);
  const [files, setFiles] = useState<MediaFileItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [searchMode, setSearchMode] = useState(false);
  const [searchFolders, setSearchFolders] = useState<MediaFolderItem[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (folderId) params.set('folder_id', String(folderId));
      if (search) params.set('search', search);
      params.set('page', String(page));
      const res = await fetch(`/api/admin/media?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setSearchMode(Boolean(data.search_mode));
        setSearchFolders(data.search_mode ? data.folders || [] : []);
        setFolders(data.search_mode ? [] : data.folders || []);
        setFiles(data.files || []);
        setBreadcrumb(data.breadcrumb || []);
        setPages(data.pages || 1);
        setTotal(data.total || 0);
        setSelected(new Set());
      }
    } catch {
      /* keep previous state */
    }
    setLoading(false);
  }, [folderId, search, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const openFolder = (id: number | null) => {
    setFolderId(id);
    setPage(1);
    setSearch('');
    setSearchInput('');
    setSearchMode(false);
  };

  const goUp = () => {
    if (breadcrumb.length === 0) return;
    const parent = breadcrumb.length >= 2 ? breadcrumb[breadcrumb.length - 2] : null;
    openFolder(parent ? parent.id : null);
  };

  const toggleSelect = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    let done = 0;
    for (const file of Array.from(fileList)) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'upload', folder_id: folderId, filename: file.name, dataUrl }),
      });
      const data = await res.json();
      if (data.success) done++;
      else adminAlert({ type: 'error', title: 'Upload failed', message: data.error || file.name });
    }
    if (done > 0) {
      adminAlert({ type: 'success', title: 'Image uploaded', message: `${done} image(s) stored in this folder.` });
      void load();
    }
    if (uploadRef.current) uploadRef.current.value = '';
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    const res = await fetch('/api/admin/media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create_folder', name, parent_id: folderId }),
    });
    const data = await res.json();
    if (data.success) {
      adminAlert({ type: 'success', title: 'Folder created', message: name });
      setShowNewFolder(false);
      setNewFolderName('');
      void load();
    } else {
      adminAlert({ type: 'error', title: 'Could not create folder', message: data.error });
    }
  };

  const handleDeleteSelected = async () => {
    if (selected.size === 0) return;
    let deleted = 0;
    const errors: string[] = [];
    for (const key of Array.from(selected)) {
      const [kind, id] = key.split(':');
      const res = await fetch(`/api/admin/media?${kind === 'file' ? 'file_id' : 'folder_id'}=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) deleted++;
      else errors.push(data.error || 'Delete failed');
    }
    if (deleted) adminAlert({ type: 'success', title: 'Deleted', message: `${deleted} item(s) removed.` });
    if (errors.length) adminAlert({ type: 'error', title: 'Some items were not deleted', message: errors[0] });
    void load();
  };

  const pageNumbers = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (n) => n === 1 || n === pages || Math.abs(n - page) <= 3
  );

  return (
    <div className="p-6 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
      {/* Toolbar — OpenCart Image Manager style */}
      <div className="flex items-center flex-wrap gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <button onClick={goUp} disabled={breadcrumb.length === 0} className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer" title="Up one level">
          <ArrowUp className="w-4 h-4" />
        </button>
        <button onClick={() => void load()} className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer" title="Refresh">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button onClick={() => uploadRef.current?.click()} className="p-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer" title="Upload image to this folder">
          <Upload className="w-4 h-4" />
        </button>
        <input ref={uploadRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleUpload(e.target.files)} />
        <button onClick={() => setShowNewFolder(true)} className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer" title="New folder">
          <FolderPlus className="w-4 h-4" />
        </button>
        <button onClick={() => void handleDeleteSelected()} disabled={selected.size === 0} className="p-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 cursor-pointer" title="Delete selected">
          <Trash2 className="w-4 h-4" />
        </button>

        <div className="flex items-center ml-auto w-full sm:w-72">
          <input
            value={searchInput}
            onChange={(e) => {
              const v = e.target.value;
              setSearchInput(v);
              window.clearTimeout((window as any).__mediaSearchTimer);
              (window as any).__mediaSearchTimer = window.setTimeout(() => {
                setSearch(v.trim());
                setPage(1);
              }, 400);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setSearch(searchInput.trim());
                setPage(1);
              }
            }}
            placeholder="Search.."
            className="flex-1 border border-slate-300 dark:border-slate-700 rounded-l-lg px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none"
          />
          <button
            onClick={() => {
              setSearch(searchInput.trim());
              setPage(1);
            }}
            className="px-3 py-2 rounded-r-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
            title="Search in this folder"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Breadcrumb */}
      <div className="flex items-center gap-1 text-xs py-3 text-slate-500 dark:text-slate-400 flex-wrap">
        <button onClick={() => openFolder(null)} className="flex items-center gap-1 font-semibold hover:text-sky-600 cursor-pointer">
          <Home className="w-3.5 h-3.5" /> Image Manager
        </button>
        {breadcrumb.map((f) => (
          <span key={f.id} className="flex items-center gap-1">
            <ChevronRight className="w-3 h-3" />
            <button onClick={() => openFolder(f.id)} className="font-semibold hover:text-sky-600 cursor-pointer">
              {f.name}
            </button>
          </span>
        ))}
        <span className="ml-auto text-[11px]">
          {searchMode ? `${searchFolders.length} folders · ${total} images found` : `${folders.length} folders · ${total} images`}
        </span>
      </div>

      {/* New folder inline form */}
      {showNewFolder && (
        <div className="flex items-center gap-2 mb-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
          <input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleCreateFolder()}
            placeholder="New folder name"
            className="flex-1 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none"
          />
          <button onClick={() => void handleCreateFolder()} className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer">
            Create
          </button>
          <button onClick={() => setShowNewFolder(false)} className="p-2 text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 min-h-[240px]">
        {searchMode && (
          <p className="col-span-full text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Search results for “{search}” — click a folder to jump to it
          </p>
        )}
        {(searchMode ? searchFolders : folders).map((f) => (
          <div key={f.id} className="relative text-center group">
            <button onClick={() => openFolder(f.id)} className="w-full cursor-pointer" title={`Open ${f.name}`}>
              <Folder className="w-16 h-16 mx-auto text-sky-500 fill-sky-400/70 group-hover:text-sky-600 transition-colors" strokeWidth={1} />
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-200 truncate px-1">{f.name}</span>
              <span className="block text-[10px] text-slate-400">
                {searchMode && f.path
                  ? f.path
                  : `${f.child_count > 0 ? `${f.child_count} folders` : ''} ${f.file_count > 0 ? `${f.file_count} images` : ''} ${f.child_count === 0 && f.file_count === 0 ? 'empty' : ''}`}
              </span>
            </button>
            <input
              type="checkbox"
              checked={selected.has(`folder:${f.id}`)}
              onChange={() => toggleSelect(`folder:${f.id}`)}
              className="absolute bottom-8 left-2 w-3.5 h-3.5 accent-sky-600 cursor-pointer"
              title="Select folder"
            />
          </div>
        ))}
        {files.map((file) => (
          <div key={file.id} className="relative text-center group">
            <a href={`/api/media/${file.id}`} target="_blank" rel="noreferrer" title={file.filename}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/media/${file.id}`} alt={file.filename} className="w-full h-20 object-contain rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" loading="lazy" />
              <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate px-1 mt-1">{file.filename}</span>
              <span className="block text-[10px] text-slate-400">
                {searchMode && file.folder_path ? `${file.folder_path} · ` : ''}{file.width && file.height ? `${file.width}×${file.height} · ` : ''}{formatSize(file.size_bytes)}
              </span>
            </a>
            <input
              type="checkbox"
              checked={selected.has(`file:${file.id}`)}
              onChange={() => toggleSelect(`file:${file.id}`)}
              className="absolute bottom-8 left-2 w-3.5 h-3.5 accent-sky-600 cursor-pointer"
              title="Select image"
            />
          </div>
        ))}
        {!loading && folders.length === 0 && searchFolders.length === 0 && files.length === 0 && (
          <p className="col-span-full text-center text-xs text-slate-400 py-16">
            {searchMode ? 'No folders or images match your search.' : 'This folder is empty. Upload an image or create a subfolder.'}
          </p>
        )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-1 pt-5">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
            PREV
          </button>
          {pageNumbers.map((n) => (
            <button
              key={n}
              onClick={() => setPage(n)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${n === page ? 'bg-sky-600 text-white' : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
            >
              {n}
            </button>
          ))}
          <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
            NEXT
          </button>
        </div>
      )}
    </div>
  );
}
