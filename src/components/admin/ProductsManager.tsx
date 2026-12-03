'use client';


import React, { useState, useMemo, useEffect } from 'react';
import { adminAlert } from '@/lib/admin-events';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Package,
  Plus,
  Search,
  ExternalLink,
  Copy,
  Edit3,
  Trash2,
  X,
  SlidersHorizontal,
  CheckCircle2,
  Barcode,
  Hash,
  Tag,
  Layers,
  ChevronDown,
  Check,
  Flame,
  Star,
  Loader2,
  TrendingUp,
  AlertCircle,
  Archive,
} from 'lucide-react';

export interface ProductItem {
  id: number;
  name: string;
  slug: string;
  sku: string;
  barcode?: string | null;
  model?: string | null;
  mpn?: string | null;
  brand_id: number;
  category_id: number;
  brand_name: string;
  category_name: string;
  primary_image?: string | null;
  overview?: string | null;
  key_features_json?: unknown;
  specification_count?: number | string | null;
  meta_title?: string | null;
  meta_desc?: string | null;
  focus_keyword?: string | null;
  purchase_cost: number;
  selling_price: number;
  discount_price?: number | null;
  total_stock?: number | null;
  stock_status?: string | null;
  status?: string | null;
  seo_score?: number | null;
  is_featured?: number | boolean;
  is_hot?: number | boolean;
  is_new?: number | boolean;
  is_sale?: number | boolean;
  is_pc_builder?: number | boolean;
  created_at?: string;
}

interface Props {
  initialProducts: ProductItem[];
}

type SearchFieldFilter = 'all' | 'name' | 'model' | 'sku' | 'barcode';
type HighlightFilter = 'all' | 'trending' | 'hot_deals' | 'pc_builder' | 'missing_details';

function getMissingDetails(product: ProductItem): string[] {
  const missing: string[] = [];
  if (!product.primary_image?.trim()) missing.push('Product image');
  if (!product.overview?.trim()) missing.push('Overview');

  let hasKeyFeature = false;
  try {
    const rawFeatures = product.key_features_json;
    const features = typeof rawFeatures === 'string'
      ? JSON.parse(rawFeatures || '[]')
      : rawFeatures;

    const hasContent = (value: unknown): boolean => {
      if (typeof value === 'string') return value.trim().length > 0;
      if (Array.isArray(value)) return value.some(hasContent);
      if (value && typeof value === 'object') {
        return Object.values(value).some(hasContent);
      }
      return false;
    };

    hasKeyFeature = hasContent(features);
  } catch {
    hasKeyFeature = typeof product.key_features_json === 'string'
      && product.key_features_json.trim().length > 0;
  }
  if (!hasKeyFeature) missing.push('Key features');
  if (Number(product.specification_count || 0) < 1) missing.push('Specifications');
  if (!product.meta_title?.trim()) missing.push('SEO title');
  if (!product.meta_desc?.trim()) missing.push('SEO description');
  if (!product.focus_keyword?.trim()) missing.push('SEO focus keyword');
  return missing;
}

export default function ProductsManager({ initialProducts }: Props) {
  const [products, setProducts] = useState<ProductItem[]>(initialProducts);
  const router = useRouter();
  // Keep the list in sync when the server data is refreshed (e.g. after a
  // product is restored from the archive box it belongs here again, and
  // archived products never appear here).
  useEffect(() => {
    setProducts(initialProducts);
  }, [initialProducts]);
  // The server renders only the first page so this screen opens instantly;
  // the full catalogue (slim list) loads in the background and swaps in,
  // keeping search, filters and bulk select-all working over everything.
  const [catalogueLoading, setCatalogueLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setCatalogueLoading(true);
    fetch('/api/products?fields=list&limit=5000')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (live && d && Array.isArray(d.products)) setProducts(d.products);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setCatalogueLoading(false);
      });
    return () => {
      live = false;
    };
  }, [initialProducts]);
  const [searchQuery, setSearchQuery] = useState('');
  const [listPage, setListPage] = useState(1);
  const LIST_PAGE_SIZE = 48;
  const [searchField, setSearchField] = useState<SearchFieldFilter>('all');
  const [highlightFilter, setHighlightFilter] = useState<HighlightFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<string>('all');
  const [copiedSku, setCopiedSku] = useState<string | null>(null);
  const [updatingFlag, setUpdatingFlag] = useState<{ id: number; field: 'is_featured' | 'is_hot' } | null>(null);
  const [updatingStockStatusId, setUpdatingStockStatusId] = useState<number | null>(null);
  const showToast = (text: string, type: 'success' | 'error' | 'warning' | 'info' = 'success') =>
    adminAlert({ type, title: text.replace(/ ?[✅⭐]/g, '') });
  // Bulk multi-select state
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkWorking, setBulkWorking] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showBulkArchiveModal, setShowBulkArchiveModal] = useState(false);
  const [blockedAfterDelete, setBlockedAfterDelete] = useState<{ id: number; name: string }[]>([]);
  // Redirect option shared by the bulk delete/archive modals
  const [redirectChoice, setRedirectChoice] = useState<'none' | 'home' | 'product'>('none');
  const [redirectProductSlug, setRedirectProductSlug] = useState('');
  const [redirectSearch, setRedirectSearch] = useState('');
  // URL Redirects manager
  const [showRedirectsModal, setShowRedirectsModal] = useState(false);
  const [redirectsList, setRedirectsList] = useState<{ id: number; source_slug: string; target_url: string }[]>([]);
  const [redirectsLoading, setRedirectsLoading] = useState(false);
  // Archived & Deleted viewer
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [archiveTab, setArchiveTab] = useState<'archived' | 'deleted'>('archived');
  const [archiveData, setArchiveData] = useState<{
    archived: { id: number; name: string; sku: string; slug: string; updated_at: string; redirect_target: string | null }[];
    deleted: { product_id: number | null; name: string | null; sku: string | null; slug: string; deleted_at: string; redirect_target: string | null; source: string }[];
  }>({ archived: [], deleted: [] });
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [confirmDeleteArchivedId, setConfirmDeleteArchivedId] = useState<number | null>(null);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveSelectedIds, setArchiveSelectedIds] = useState<number[]>([]);
  const [archiveBulkWorking, setArchiveBulkWorking] = useState(false);
  const [confirmBulkDeleteArchived, setConfirmBulkDeleteArchived] = useState(false);

  // Extract unique categories & brands for dropdown filters
  const categoriesList = useMemo(() => {
    const set = new Set<string>();
    initialProducts.forEach(p => {
      if (p.category_name) set.add(p.category_name);
    });
    return Array.from(set).sort();
  }, [initialProducts]);

  const brandsList = useMemo(() => {
    const set = new Set<string>();
    initialProducts.forEach(p => {
      if (p.brand_name) set.add(p.brand_name);
    });
    return Array.from(set).sort();
  }, [initialProducts]);

  // Counts for highlights
  const trendingCount = useMemo(() => products.filter(p => Boolean(p.is_featured)).length, [products]);
  const hotDealsCount = useMemo(() => products.filter(p => Boolean(p.is_hot)).length, [products]);
  const pcBuilderCount = useMemo(() => products.filter(p => Boolean(p.is_pc_builder)).length, [products]);
  const missingDetailsCount = useMemo(() => products.filter(p => getMissingDetails(p).length > 0).length, [products]);

  // Copy SKU helper
  const handleCopySku = (sku: string) => {
    navigator.clipboard.writeText(sku);
    setCopiedSku(sku);
    setTimeout(() => setCopiedSku(null), 2000);
  };

  // Toggle Featured/Trending or Hot Deal directly
  const handleToggleFlag = async (productId: number, field: 'is_featured' | 'is_hot', currentValue: boolean | number | undefined) => {
    const targetProduct = products.find(p => p.id === productId);
    if (!targetProduct) return;

    const newValue = !Boolean(currentValue);
    setUpdatingFlag({ id: productId, field });

    // Optimistic UI update
    setProducts(prev =>
      prev.map(p => {
        if (p.id === productId) {
          return { ...p, [field]: newValue };
        }
        return p;
      })
    );

    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: newValue }),
      });

      if (!res.ok) {
        throw new Error('Failed to update promotion status');
      }

      const label = field === 'is_featured' ? 'Trending Status' : 'Hot Deal Status';
      showToast(`"${targetProduct.name.slice(0, 24)}..." ${label} is now ${newValue ? 'ACTIVE ⭐' : 'OFF'}`);
    } catch (err: any) {
      // Rollback
      setProducts(prev =>
        prev.map(p => {
          if (p.id === productId) {
            return { ...p, [field]: currentValue };
          }
          return p;
        })
      );
      showToast('Error updating status: ' + err.message, 'error');
    } finally {
      setUpdatingFlag(null);
    }
  };

  // Change product stock status directly
  const handleUpdateStockStatus = async (productId: number, newStockStatus: string) => {
    const targetProduct = products.find(p => p.id === productId);
    if (!targetProduct) return;
    const oldStatus = targetProduct.stock_status || 'In Stock';

    setUpdatingStockStatusId(productId);
    // Optimistic UI update
    setProducts(prev =>
      prev.map(p => {
        if (p.id === productId) {
          return { ...p, stock_status: newStockStatus };
        }
        return p;
      })
    );

    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stock_status: newStockStatus }),
      });

      if (!res.ok) {
        throw new Error('Failed to update product stock status');
      }

      showToast(`"${targetProduct.name.slice(0, 22)}..." status changed to "${newStockStatus}" ✅`);
    } catch (err: any) {
      // Rollback
      setProducts(prev =>
        prev.map(p => {
          if (p.id === productId) {
            return { ...p, stock_status: oldStatus };
          }
          return p;
        })
      );
      showToast('Error updating stock status: ' + err.message, 'error');
    } finally {
      setUpdatingStockStatusId(null);
    }
  };

  // Filter products by search query across Name, Model, SKU, Barcode, & Highlights
  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return products.filter(p => {
      // Highlight filter
      if (highlightFilter === 'trending' && !p.is_featured) return false;
      if (highlightFilter === 'hot_deals' && !p.is_hot) return false;
      if (highlightFilter === 'pc_builder' && !p.is_pc_builder) return false;
      if (highlightFilter === 'missing_details' && getMissingDetails(p).length === 0) return false;

      // Category filter
      if (categoryFilter !== 'all' && p.category_name !== categoryFilter) {
        return false;
      }

      // Brand filter
      if (brandFilter !== 'all' && p.brand_name !== brandFilter) {
        return false;
      }

      // Stock status filter
      if (stockFilter !== 'all') {
        const currentStockStatus = p.stock_status || ((p.total_stock || 0) > 0 ? 'In Stock' : 'Out Of Stock');
        if (stockFilter === 'in_stock' && currentStockStatus !== 'In Stock') return false;
        if (stockFilter === 'out_of_stock' && currentStockStatus !== 'Out Of Stock') return false;
        if (stockFilter !== 'in_stock' && stockFilter !== 'out_of_stock' && currentStockStatus !== stockFilter) return false;
      }

      // Search matching
      if (!q) return true;

      const name = (p.name || '').toLowerCase();
      const model = (p.model || '').toLowerCase();
      const sku = (p.sku || '').toLowerCase();
      const barcode = (p.barcode || '').toLowerCase();
      const brand = (p.brand_name || '').toLowerCase();
      const category = (p.category_name || '').toLowerCase();

      switch (searchField) {
        case 'name':
          return name.includes(q);
        case 'model':
          return model.includes(q);
        case 'sku':
          return sku.includes(q);
        case 'barcode':
          return barcode.includes(q);
        case 'all':
        default:
          return (
            name.includes(q) ||
            model.includes(q) ||
            sku.includes(q) ||
            barcode.includes(q) ||
            brand.includes(q) ||
            category.includes(q)
          );
      }
    });
  }, [products, searchQuery, searchField, highlightFilter, categoryFilter, brandFilter, stockFilter]);

  useEffect(() => { setListPage(1); }, [searchQuery, searchField, highlightFilter, categoryFilter, brandFilter, stockFilter]);

  const totalListPages = Math.max(1, Math.ceil(filteredProducts.length / LIST_PAGE_SIZE));
  const safeListPage = Math.min(listPage, totalListPages);
  const pagedProducts = filteredProducts.slice((safeListPage - 1) * LIST_PAGE_SIZE, safeListPage * LIST_PAGE_SIZE);

  // ── Bulk multi-select helpers ──
  const allFilteredSelected =
    filteredProducts.length > 0 && filteredProducts.every(p => selectedIds.includes(p.id));
  const someFilteredSelected = filteredProducts.some(p => selectedIds.includes(p.id));

  const toggleSelectProduct = (id: number) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredIdSet = new Set(filteredProducts.map(p => p.id));
      setSelectedIds(prev => prev.filter(id => !filteredIdSet.has(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...filteredProducts.map(p => p.id)])));
    }
  };

  const runBulkAction = async (action: 'archive' | 'delete' | 'restore', ids: number[], redirectTo?: string) => {
    const res = await fetch('/api/products/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ids, ...(redirectTo ? { redirectTo } : {}) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Bulk action failed');
    return data as { processedIds: number[]; blocked: { id: number; name: string }[]; approvalRequired?: boolean; requestedIds?: number[] };
  };

  const bulkRedirectTarget = (): string => {
    if (redirectChoice === 'home') return '/';
    if (redirectChoice === 'product' && redirectProductSlug) return `/${redirectProductSlug}`;
    return '';
  };

  const resetRedirectPicker = () => {
    setRedirectChoice('none');
    setRedirectProductSlug('');
    setRedirectSearch('');
  };

  const handleBulkArchive = async (ids: number[], redirectTo?: string) => {
    if (ids.length === 0) return;
    setBulkWorking(true);
    try {
      const data = await runBulkAction('archive', ids, redirectTo);
      setProducts(prev => prev.filter(p => !data.processedIds.includes(p.id)));
      setSelectedIds(prev => prev.filter(id => !data.processedIds.includes(id)));
      setBlockedAfterDelete(prev => prev.filter(b => !data.processedIds.includes(b.id)));
      setShowBulkArchiveModal(false);
      resetRedirectPicker();
      showToast(`${data.processedIds.length} product(s) archived ✅`);
    } catch (err: any) {
      showToast('Error archiving products: ' + err.message, 'error');
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setBulkWorking(true);
    try {
      const data = await runBulkAction('delete', selectedIds, bulkRedirectTarget() || undefined);
      if (data.approvalRequired) {
        setSelectedIds([]);
        setShowBulkDeleteModal(false);
        resetRedirectPicker();
        adminAlert({
          type: 'warning',
          title: 'Delete requests sent',
          message: 'Only the Super Admin can delete permanently — the requests are waiting under Approvals.',
        });
        return;
      }
      setProducts(prev => prev.filter(p => !data.processedIds.includes(p.id)));
      setSelectedIds([]);
      setShowBulkDeleteModal(false);
      resetRedirectPicker();
      if (data.blocked.length > 0) {
        setBlockedAfterDelete(data.blocked);
      } else {
        showToast(`${data.processedIds.length} product(s) deleted permanently ✅`);
      }
    } catch (err: any) {
      showToast('Error deleting products: ' + err.message, 'error');
    } finally {
      setBulkWorking(false);
    }
  };

  // ── URL Redirects manager ──
  const loadRedirects = async () => {
    setRedirectsLoading(true);
    try {
      const res = await fetch('/api/products/redirects');
      const data = await res.json();
      setRedirectsList(data.redirects || []);
    } catch {
      setRedirectsList([]);
    } finally {
      setRedirectsLoading(false);
    }
  };

  const openRedirectsManager = () => {
    setShowRedirectsModal(true);
    loadRedirects();
  };

  const handleRemoveRedirect = async (id: number) => {
    try {
      const res = await fetch(`/api/products/redirects?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to remove redirect');
      setRedirectsList(prev => prev.filter(r => r.id !== id));
      showToast('Redirect removed ✅');
    } catch (err: any) {
      showToast('Error removing redirect: ' + err.message, 'error');
    }
  };

  // ── Archived & Deleted viewer ──
  const loadArchiveData = async () => {
    setArchiveLoading(true);
    try {
      const res = await fetch('/api/products/archive-list');
      const data = await res.json();
      setArchiveData({ archived: data.archived || [], deleted: data.deleted || [] });
    } catch {
      setArchiveData({ archived: [], deleted: [] });
    } finally {
      setArchiveLoading(false);
    }
  };

  const openArchiveViewer = () => {
    setShowArchiveModal(true);
    setConfirmDeleteArchivedId(null);
    setArchiveSearch('');
    setArchiveSelectedIds([]);
    setConfirmBulkDeleteArchived(false);
    loadArchiveData();
  };

  const handleRestoreArchived = async (id: number) => {
    try {
      const res = await fetch(`/api/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'published' }),
      });
      if (!res.ok) throw new Error('Failed to restore product');
      setArchiveData(prev => ({ ...prev, archived: prev.archived.filter(p => p.id !== id) }));
      router.refresh();
      showToast('Product restored and published again ✅');
    } catch (err: any) {
      showToast('Error restoring product: ' + err.message, 'error');
    }
  };

  const handleDeleteArchived = async (id: number) => {
    try {
      const res = await fetch(`/api/products/${id}?permanent=1`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete product');
      setConfirmDeleteArchivedId(null);
      if (data.approvalRequired) {
        adminAlert({
          type: 'warning',
          title: 'Delete request sent',
          message: 'Only the Super Admin can delete permanently — the request is waiting under Approvals.',
        });
        return;
      }
      showToast('Product deleted permanently ✅');
      loadArchiveData();
      setProducts(prev => prev.filter(p => p.id !== id));
    } catch (err: any) {
      showToast(err.message, 'info');
    }
  };

  const toggleArchiveSelected = (id: number) =>
    setArchiveSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const chunkIds = (arr: number[], size: number) => {
    const out: number[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  };

  const handleBulkRestoreArchived = async () => {
    if (archiveSelectedIds.length === 0) return;
    setArchiveBulkWorking(true);
    try {
      const processed: number[] = [];
      for (const chunk of chunkIds(archiveSelectedIds, 500)) {
        const data = await runBulkAction('restore', chunk);
        processed.push(...data.processedIds);
      }
      setArchiveSelectedIds([]);
      router.refresh();
      showToast(`${processed.length} product(s) restored and published ✅`);
      loadArchiveData();
    } catch (err: any) {
      showToast('Error restoring products: ' + err.message, 'error');
    } finally {
      setArchiveBulkWorking(false);
    }
  };

  const handleBulkDeleteArchived = async () => {
    if (archiveSelectedIds.length === 0) return;
    setArchiveBulkWorking(true);
    try {
      const processed: number[] = [];
      const blocked: { id: number; name: string }[] = [];
      for (const chunk of chunkIds(archiveSelectedIds, 500)) {
        const data = await runBulkAction('delete', chunk);
        if (data.approvalRequired) {
          setArchiveSelectedIds([]);
          setConfirmBulkDeleteArchived(false);
          adminAlert({
            type: 'warning',
            title: 'Delete requests sent',
            message: 'Only the Super Admin can delete permanently — the requests are waiting under Approvals.',
          });
          return;
        }
        processed.push(...data.processedIds);
        blocked.push(...(data.blocked || []));
      }
      setProducts(prev => prev.filter(p => !processed.includes(p.id)));
      setArchiveSelectedIds([]);
      setConfirmBulkDeleteArchived(false);
      if (blocked.length > 0) {
        adminAlert({
          type: 'warning',
          title: `${processed.length} deleted, ${blocked.length} blocked`,
          message: 'Products with order history cannot be deleted permanently — they stay archived.',
        });
      } else {
        showToast(`${processed.length} product(s) deleted permanently ✅`);
      }
      loadArchiveData();
    } catch (err: any) {
      showToast('Error deleting products: ' + err.message, 'error');
    } finally {
      setArchiveBulkWorking(false);
    }
  };

  const fmtDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? '—'
      : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const archiveQuery = archiveSearch.trim().toLowerCase();
  const archiveMatches = (p: any) =>
    !archiveQuery ||
    (p.name || '').toLowerCase().includes(archiveQuery) ||
    (p.sku || '').toLowerCase().includes(archiveQuery) ||
    (p.slug || '').toLowerCase().includes(archiveQuery);
  const filteredArchived = archiveData.archived.filter(archiveMatches);
  const filteredDeleted = archiveData.deleted.filter(archiveMatches);

  // Shared redirect-target picker used by the bulk delete & archive modals
  const renderRedirectPicker = () => (
    <div className="rounded-xl bg-slate-50 dark:bg-navy-950/60 border border-slate-200 dark:border-slate-800 px-4 py-3 space-y-2.5">
      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
        Redirect the old product URLs (optional)
      </label>
      <select
        value={redirectChoice}
        onChange={(e) => setRedirectChoice(e.target.value as 'none' | 'home' | 'product')}
        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
      >
        <option value="none">No redirect — show 404 page</option>
        <option value="home">Redirect to Homepage</option>
        <option value="product">Redirect to another product…</option>
      </select>
      {redirectChoice === 'product' && (
        <div className="space-y-2">
          {redirectProductSlug ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="flex-1 min-w-0 truncate text-xs font-bold text-emerald-800 dark:text-emerald-200">
                {products.find(p => p.slug === redirectProductSlug)?.name || redirectProductSlug}
              </span>
              <button
                type="button"
                onClick={() => {
                  setRedirectProductSlug('');
                  setRedirectSearch('');
                }}
                className="shrink-0 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 underline cursor-pointer"
              >
                Change
              </button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={redirectSearch}
                  onChange={(e) => setRedirectSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const q = redirectSearch.trim().toLowerCase();
                      const first = products.find(
                        p =>
                          !selectedIds.includes(p.id) &&
                          p.status !== 'archived' &&
                          (!q ||
                            p.name.toLowerCase().includes(q) ||
                            (p.sku || '').toLowerCase().includes(q) ||
                            (p.brand_name || '').toLowerCase().includes(q) ||
                            p.slug.toLowerCase().includes(q))
                      );
                      if (first) setRedirectProductSlug(first.slug);
                    }
                  }}
                  placeholder="Search product by name, SKU or brand — type & press Enter to jump"
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                />
              </div>
              {redirectSearch.trim() && (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                  {products
                    .filter(p => {
                      const q = redirectSearch.trim().toLowerCase();
                      return (
                        !selectedIds.includes(p.id) &&
                        p.status !== 'archived' &&
                        (p.name.toLowerCase().includes(q) ||
                          (p.sku || '').toLowerCase().includes(q) ||
                          (p.brand_name || '').toLowerCase().includes(q) ||
                          p.slug.toLowerCase().includes(q))
                      );
                    })
                    .slice(0, 30)
                    .map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setRedirectProductSlug(p.slug)}
                        className="w-full text-left px-3 py-2 hover:bg-brand-50 dark:hover:bg-brand-950/40 transition-colors cursor-pointer"
                      >
                        <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {p.name}
                        </span>
                        <span className="block truncate text-[10px] font-mono text-slate-400">
                          {p.sku} · /{p.slug}
                        </span>
                      </button>
                    ))}
                  {products.filter(p => {
                    const q = redirectSearch.trim().toLowerCase();
                    return (
                      !selectedIds.includes(p.id) &&
                      p.status !== 'archived' &&
                      (p.name.toLowerCase().includes(q) ||
                        (p.sku || '').toLowerCase().includes(q) ||
                        (p.brand_name || '').toLowerCase().includes(q) ||
                        p.slug.toLowerCase().includes(q))
                    );
                  }).length === 0 && (
                    <p className="px-3 py-2.5 text-xs text-slate-500">No product matches “{redirectSearch}”.</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
        Visitors and search engines opening an old product URL will be sent to the chosen page instead of a 404.
      </p>
    </div>
  );

  // Helper to highlight matching text
  const highlightMatch = (text: string | null | undefined, query: string) => {
    if (!text) return text || '';
    if (!query.trim()) return text;

    const q = query.toLowerCase().trim();
    const idx = text.toLowerCase().indexOf(q);
    if (idx === -1) return text;

    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-amber-400/40 text-amber-950 dark:text-amber-200 px-0.5 rounded font-bold">
          {text.slice(idx, idx + q.length)}
        </mark>
        {text.slice(idx + q.length)}
      </>
    );
  };

  const isFiltered = Boolean(
    searchQuery ||
    searchField !== 'all' ||
    highlightFilter !== 'all' ||
    categoryFilter !== 'all' ||
    brandFilter !== 'all' ||
    stockFilter !== 'all'
  );

  const resetFilters = () => {
    setSearchQuery('');
    setSearchField('all');
    setHighlightFilter('all');
    setCategoryFilter('all');
    setBrandFilter('all');
    setStockFilter('all');
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400 flex items-center gap-1.5">
            Hardware &amp; Homepage Promotion Management
          </span>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">
            Products Catalogue ({products.length})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage pricing, inventory, specifications, and 1-click homepage <strong>Trending Hardware</strong> and <strong>Hot Deals</strong>.
          </p>
        </div>

        <Link
          href="/admin/products/create"
          className="px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-400 text-navy-950 font-bold text-xs flex items-center gap-2 shadow transition-all hover:shadow-lg hover:shadow-brand-500/20"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Product (18-Step)</span>
        </Link>
        <button
          type="button"
          onClick={openRedirectsManager}
          className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
        >
          <ExternalLink className="w-4 h-4" />
          <span>URL Redirects</span>
        </button>
        <button
          type="button"
          onClick={openArchiveViewer}
          className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Archive className="w-4 h-4" />
          <span>Archived &amp; Deleted</span>
        </button>
      </div>

      {/* Quick Showcase Promotion Pills (Trending & Hot Deals Highlights) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setHighlightFilter('all')}
          className={`p-3.5 rounded-2xl border text-left transition-all ${
            highlightFilter === 'all'
              ? 'bg-slate-900 text-white dark:bg-slate-800 dark:text-white border-slate-700 shadow-md ring-2 ring-brand-500/50'
              : 'bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider opacity-75">All Hardware</span>
            <Package className="w-4 h-4 opacity-75" />
          </div>
          <div className="text-xl font-black mt-1">{products.length} Products</div>
          <div className="text-[10px] opacity-70 mt-0.5">Complete inventory catalogue</div>
        </button>

        <button
          type="button"
          onClick={() => setHighlightFilter(highlightFilter === 'trending' ? 'all' : 'trending')}
          className={`p-3.5 rounded-2xl border text-left transition-all ${
            highlightFilter === 'trending'
              ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-md ring-2 ring-amber-400'
              : 'bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-400/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              Trending Hardware
            </span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
              Homepage
            </span>
          </div>
          <div className="text-xl font-black mt-1 text-slate-900 dark:text-white">
            {trendingCount} <span className="text-xs font-medium opacity-80">Featured</span>
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
            Ranked at top of homepage trending grid
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHighlightFilter(highlightFilter === 'hot_deals' ? 'all' : 'hot_deals')}
          className={`p-3.5 rounded-2xl border text-left transition-all ${
            highlightFilter === 'hot_deals'
              ? 'bg-rose-500 text-white border-rose-600 shadow-md ring-2 ring-rose-400'
              : 'bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-rose-400/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
              Hot Deals
            </span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300">
              Badge &amp; Discounts
            </span>
          </div>
          <div className="text-xl font-black mt-1 text-slate-900 dark:text-white">
            {hotDealsCount} <span className="text-xs font-medium opacity-80">Promoted</span>
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
            Hot deal badge &amp; special pricing priority
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHighlightFilter(highlightFilter === 'pc_builder' ? 'all' : 'pc_builder')}
          className={`p-3.5 rounded-2xl border text-left transition-all ${
            highlightFilter === 'pc_builder'
              ? 'bg-cyan-600 text-white border-cyan-700 shadow-md ring-2 ring-cyan-400'
              : 'bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-cyan-400/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 flex items-center gap-1">
              PC Builder Pool
            </span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-300">
              Compatibility
            </span>
          </div>
          <div className="text-xl font-black mt-1 text-slate-900 dark:text-white">
            {pcBuilderCount} <span className="text-xs font-medium opacity-80">Components</span>
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
            Interactive PC configurator selection pool
          </div>
        </button>

        <button
          type="button"
          onClick={() => setHighlightFilter(highlightFilter === 'missing_details' ? 'all' : 'missing_details')}
          className={`p-3.5 rounded-2xl border text-left transition-all ${
            highlightFilter === 'missing_details'
              ? 'bg-orange-500 text-white border-orange-600 shadow-md ring-2 ring-orange-400'
              : 'bg-white dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-orange-400/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-orange-700 dark:text-orange-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              Missing Details
            </span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-orange-100 dark:bg-orange-950 text-orange-800 dark:text-orange-300">
              Needs review
            </span>
          </div>
          <div className={`text-xl font-black mt-1 ${highlightFilter === 'missing_details' ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
            {missingDetailsCount} <span className="text-xs font-medium opacity-80">Products</span>
          </div>
          <div className={`text-[10px] mt-0.5 ${highlightFilter === 'missing_details' ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}`}>
            Images, descriptions, specs, and SEO
          </div>
        </button>
      </div>

      {/* ── SEARCH & FILTER CONTROLS ── */}
      <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
          {/* Main Search Input */}
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={
                searchField === 'name'
                  ? 'Search by product name...'
                  : searchField === 'model'
                  ? 'Search by model number (e.g. RTX 5070, B650)...'
                  : searchField === 'sku'
                  ? 'Search by SKU code (e.g. GPU-MSI-5070)...'
                  : searchField === 'barcode'
                  ? 'Scan or enter Barcode / EAN number...'
                  : 'Search by Product Name, Model, SKU, or Barcode / EAN...'
              }
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-9 py-2.5 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-brand-500 transition-colors text-xs font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                title="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Search Target Mode Pills */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 self-start lg:self-auto overflow-x-auto shadow-2xs">
            <button
              type="button"
              onClick={() => setSearchField('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                searchField === 'all'
                  ? 'bg-brand-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              All Fields
            </button>
            <button
              type="button"
              onClick={() => setSearchField('name')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                searchField === 'name'
                  ? 'bg-brand-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              Name
            </button>
            <button
              type="button"
              onClick={() => setSearchField('model')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                searchField === 'model'
                  ? 'bg-brand-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              Model
            </button>
            <button
              type="button"
              onClick={() => setSearchField('sku')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                searchField === 'sku'
                  ? 'bg-brand-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              SKU
            </button>
            <button
              type="button"
              onClick={() => setSearchField('barcode')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
                searchField === 'barcode'
                  ? 'bg-brand-500 text-slate-950 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>Barcode</span>
            </button>
          </div>
        </div>

        {/* Secondary Filter Dropdowns */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Category Filter */}
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-slate-700 dark:text-slate-300 text-xs font-medium focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              <option value="all">All Categories ({categoriesList.length})</option>
              {categoriesList.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            {/* Brand Filter */}
            <select
              value={brandFilter}
              onChange={e => setBrandFilter(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-slate-700 dark:text-slate-300 text-xs font-medium focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              <option value="all">All Brands ({brandsList.length})</option>
              {brandsList.map(b => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            {/* Stock Status Filter */}
            <select
              value={stockFilter}
              onChange={e => setStockFilter(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-slate-700 dark:text-slate-300 text-xs font-medium focus:outline-none focus:border-brand-500 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="In Stock">In Stock</option>
              <option value="Out Of Stock">Out Of Stock</option>
              <option value="Pre-Order">Pre-Order</option>
              <option value="Up Coming">Up Coming</option>
              <option value="2-3 Days">2-3 Days</option>
              <option value="Call for Price">Call for Price</option>
            </select>

            {isFiltered && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-brand-300 text-xs font-semibold flex items-center gap-1 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>

          {/* Results Counter */}
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Showing <strong className="text-slate-900 dark:text-white">{filteredProducts.length === 0 ? 0 : (safeListPage - 1) * LIST_PAGE_SIZE + 1}–{(safeListPage - 1) * LIST_PAGE_SIZE + pagedProducts.length}</strong> of{' '}
            <strong className="text-slate-700 dark:text-slate-200">{filteredProducts.length}</strong> products
            {catalogueLoading && <span className="text-slate-400"> · loading the full catalogue…</span>}
          </div>
        </div>
      </div>

      {/* ── PRODUCTS TABLE ── */}
      <div className="p-6 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
        {/* Bulk selection toolbar */}
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 dark:border-brand-900 dark:bg-brand-950/40 px-4 py-3">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              {selectedIds.length} product{selectedIds.length === 1 ? '' : 's'} selected
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setShowBulkArchiveModal(true)}
                disabled={bulkWorking}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archive Selected</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBulkDeleteModal(true)}
                disabled={bulkWorking}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Selected</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                disabled={bulkWorking}
                className="px-3.5 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Products that could not be permanently deleted (order history) */}
        {blockedAfterDelete.length > 0 && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30 px-4 py-3 space-y-2">
            <p className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" />
              {blockedAfterDelete.length} product(s) could not be deleted permanently because they have order,
              purchase, RMA or transfer history:
            </p>
            <ul className="text-xs text-rose-600 dark:text-rose-300 list-disc pl-5 space-y-0.5 max-h-32 overflow-y-auto">
              {blockedAfterDelete.map(b => (
                <li key={b.id}>
                  {b.name} <span className="font-mono">(#{b.id})</span>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleBulkArchive(blockedAfterDelete.map(b => b.id))}
                disabled={bulkWorking}
                className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Archive these instead</span>
              </button>
              <button
                type="button"
                onClick={() => setBlockedAfterDelete([])}
                className="px-3.5 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <Package className="w-12 h-12 mx-auto text-slate-400 dark:text-slate-600" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white">No products match your search or filter</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              No results found for &ldquo;{searchQuery || highlightFilter}&rdquo;. Try adjusting search filters or category.
            </p>
            {isFiltered && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-xl bg-brand-500 text-navy-950 font-bold text-xs hover:bg-brand-400 transition-colors"
              >
                Clear Search &amp; Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider bg-slate-50/50 dark:bg-navy-950/40">
                  <th className="py-3 px-3 w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = !allFilteredSelected && someFilteredSelected;
                      }}
                      onChange={toggleSelectAllFiltered}
                      className="w-4 h-4 rounded accent-brand-500 cursor-pointer align-middle"
                      title="Select all products in the current list"
                    />
                  </th>
                  <th className="py-3 px-3">Product Name &amp; SKU</th>
                  {highlightFilter === 'missing_details' && <th className="py-3 px-3">Missing Details</th>}
                  <th className="py-3 px-3 text-center">Status / Availability</th>
                  <th className="py-3 px-3">Homepage Showcase &amp; Promos</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Brand</th>
                  <th className="py-3 px-3 text-right">Cost Price</th>
                  <th className="py-3 px-3 text-right">Selling Price</th>
                  <th className="py-3 px-3 text-center">Total Stock</th>
                  <th className="py-3 px-3 text-center">SEO Score</th>
                  <th className="py-3 px-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {pagedProducts.map((p, idx) => {
                  const margin =
                    p.selling_price > 0
                      ? (((p.selling_price - p.purchase_cost) / p.selling_price) * 100).toFixed(1)
                      : 0;

                  const isTrending = Boolean(p.is_featured);
                  const isHot = Boolean(p.is_hot);
                  const isTrendingUpdating = updatingFlag?.id === p.id && updatingFlag.field === 'is_featured';
                  const isHotUpdating = updatingFlag?.id === p.id && updatingFlag.field === 'is_hot';
                  const missingDetails = getMissingDetails(p);

                  return (
                    <tr key={`admin-prod-${p.id}-${idx}`} className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${selectedIds.includes(p.id) ? 'bg-brand-50/60 dark:bg-brand-950/30' : ''}`}>
                      {/* Bulk select */}
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(p.id)}
                          onChange={() => toggleSelectProduct(p.id)}
                          className="w-4 h-4 rounded accent-brand-500 cursor-pointer align-middle"
                          title={`Select ${p.name}`}
                        />
                      </td>

                      {/* Name, Image & SKU */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={
                              p.primary_image ||
                              'https://images.unsplash.com/photo-158720237277-e229f172b9d7?auto=format&fit=crop&w=100&q=80'
                            }
                            alt={p.name}
                            width={40}
                            height={40}
                            className="w-10 h-10 object-contain bg-slate-50 dark:bg-navy-950 rounded-lg p-1 border border-slate-200 dark:border-slate-800 flex-shrink-0"
                            loading="lazy"
                            decoding="async"
                          />
                          <div className="min-w-0 max-w-xs">
                            <Link
                              href={`/admin/products/${p.id}/edit`}
                              className="font-bold text-slate-900 dark:text-white block truncate hover:text-brand-600 dark:hover:text-brand-400 transition-colors"
                              title={`Edit ${p.name}`}
                            >
                              {highlightMatch(p.name, searchQuery)}
                            </Link>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1">
                                <span className="text-slate-400 dark:text-slate-500">SKU:</span>
                                <strong>{highlightMatch(p.sku, searchQuery)}</strong>
                              </span>
                              {p.is_pc_builder ? (
                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-cyan-100 text-cyan-800 border border-cyan-200 dark:bg-cyan-950 dark:text-cyan-300 dark:border-cyan-800">
                                  PC Builder
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </td>

                      {highlightFilter === 'missing_details' && (
                        <td className="py-3 px-3 min-w-56">
                          <div className="flex flex-wrap gap-1">
                            {missingDetails.map(detail => (
                              <span key={detail} className="px-2 py-1 rounded-md bg-orange-50 text-orange-800 border border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-900 text-[10px] font-semibold">
                                {detail}
                              </span>
                            ))}
                          </div>
                          <Link
                            href={`/admin/products/${p.id}/edit`}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-brand-700 dark:bg-brand-500 dark:text-navy-950 dark:hover:bg-brand-400"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Complete details
                          </Link>
                        </td>
                      )}

                      {/* Stock Status / Product Availability (Interactive Real-Time Quick Selector) */}
                      <td className="py-3 px-3 text-center">
                        <div className="relative inline-block">
                          <select
                            value={p.stock_status || 'In Stock'}
                            onChange={e => handleUpdateStockStatus(p.id, e.target.value)}
                            disabled={updatingStockStatusId === p.id}
                            title="Change stock status live"
                            className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border appearance-none pr-7 cursor-pointer focus:outline-none transition-all shadow-2xs ${
                              p.stock_status === 'Out Of Stock'
                                ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800'
                                : p.stock_status === 'Pre-Order'
                                ? 'bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/70 dark:text-purple-300 dark:border-purple-800'
                                : p.stock_status === 'Up Coming'
                                ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800'
                                : p.stock_status === '2-3 Days'
                                ? 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800'
                                : p.stock_status === 'Call for Price'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800'
                            }`}
                          >
                            <option value="In Stock" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">In Stock</option>
                            <option value="Out Of Stock" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">Out Of Stock</option>
                            <option value="Pre-Order" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">Pre-Order</option>
                            <option value="Up Coming" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">Up Coming</option>
                            <option value="2-3 Days" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">2-3 Days</option>
                            <option value="Call for Price" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">Call for Price</option>
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2">
                            {updatingStockStatusId === p.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-slate-500" />
                            ) : (
                              <ChevronDown className="w-3 h-3 text-slate-500" />
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Homepage Showcase & Promo Toggles */}
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Trending Toggle Button */}
                          <button
                            type="button"
                            onClick={() => handleToggleFlag(p.id, 'is_featured', p.is_featured)}
                            disabled={isTrendingUpdating}
                            title={isTrending ? 'Click to remove from Homepage Trending section' : 'Click to feature in Homepage Trending section'}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1.5 ${
                              isTrending
                                ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-700/80 shadow-2xs'
                                : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700 dark:hover:bg-amber-950/40 dark:hover:text-amber-300'
                            }`}
                          >
                            {isTrendingUpdating ? (
                              <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                            ) : (
                              <Star className={`w-3 h-3 ${isTrending ? 'fill-amber-500 text-amber-500' : 'text-slate-400 dark:text-slate-500'}`} />
                            )}
                            <span>{isTrending ? 'Trending' : 'Add Trending'}</span>
                          </button>

                          {/* Hot Deal Toggle Button */}
                          <button
                            type="button"
                            onClick={() => handleToggleFlag(p.id, 'is_hot', p.is_hot)}
                            disabled={isHotUpdating}
                            title={isHot ? 'Click to remove Hot Deal badge' : 'Click to add Hot Deal badge & promotion'}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1.5 ${
                              isHot
                                ? 'bg-rose-100 text-rose-900 border-rose-300 hover:bg-rose-200 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/80 shadow-2xs'
                                : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300'
                            }`}
                          >
                            {isHotUpdating ? (
                              <Loader2 className="w-3 h-3 animate-spin text-rose-500" />
                            ) : (
                              <Flame className={`w-3 h-3 ${isHot ? 'fill-rose-500 text-rose-500' : 'text-slate-400 dark:text-slate-500'}`} />
                            )}
                            <span>{isHot ? 'Hot Deal' : 'Add Hot Deal'}</span>
                          </button>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300 font-medium">
                        {highlightMatch(p.category_name, searchQuery)}
                      </td>

                      {/* Brand */}
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-brand-300 dark:border-transparent font-semibold text-[11px]">
                          {highlightMatch(p.brand_name, searchQuery)}
                        </span>
                      </td>

                      {/* Cost */}
                      <td className="py-3 px-3 text-right font-mono text-slate-500 dark:text-slate-400">
                        ৳{Number(p.purchase_cost).toLocaleString()}
                      </td>

                      {/* Selling Price & Margin */}
                      <td className="py-3 px-3 text-right">
                        <span className="font-black text-slate-900 dark:text-white block">
                          ৳{Number(p.discount_price || p.selling_price).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold block">
                          Margin: +{margin}%
                        </span>
                      </td>

                      {/* Total Stock */}
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            (p.total_stock || 0) > 0
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          {p.total_stock || 0} Units
                        </span>
                      </td>

                      {/* SEO Score */}
                      <td className="py-3 px-3 text-center">
                        <span className="px-2 py-0.5 rounded bg-cyan-50 text-cyan-700 border border-cyan-200 dark:bg-cyan-950 dark:text-brand-300 dark:border-brand-800 text-[10px] font-black">
                          {p.seo_score || 90}/100
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {/* Edit Product */}
                          <Link
                            href={`/admin/products/${p.id}/edit`}
                            className="p-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:hover:bg-brand-900/60 dark:text-brand-300 transition-colors border border-brand-200/80 dark:border-brand-800/80"
                            title="Edit Product (Pricing, Stock, Specs & SEO)"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Link>

                          {/* View Storefront */}
                          <Link
                            href={`/${p.slug}`}
                            target="_blank"
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:hover:text-white transition-colors"
                            title="View public storefront page"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>

                          {/* Copy SKU */}
                          <button
                            type="button"
                            onClick={() => handleCopySku(p.sku)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:hover:text-white transition-colors"
                            title={copiedSku === p.sku ? 'SKU Copied!' : 'Copy SKU code'}
                          >
                            {copiedSku === p.sku ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination — 48 products per page */}
        {totalListPages > 1 && (
          <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
            {safeListPage > 1 && (
              <button type="button" onClick={() => setListPage(safeListPage - 1)} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300">← Prev</button>
            )}
            {Array.from({ length: totalListPages }, (_, i) => i + 1).filter((n) => n === 1 || n === totalListPages || Math.abs(n - safeListPage) <= 2).reduce<Array<number | '…'>>((acc, n, i, arr) => { if (i > 0 && n - (arr[i - 1] as number) > 1) acc.push('…'); acc.push(n); return acc; }, []).map((n, i) => n === '…' ? (
              <span key={`agap-${i}`} className="px-2 text-slate-400 text-xs">…</span>
            ) : (
              <button key={n} type="button" onClick={() => setListPage(n as number)} className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${n === safeListPage ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'}`}>{n}</button>
            ))}
            {safeListPage < totalListPages && (
              <button type="button" onClick={() => setListPage(safeListPage + 1)} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300">Next →</button>
            )}
          </div>
        )}
      </div>

      {/* Archived & Deleted Viewer Modal */}
      {showArchiveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm px-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900 dark:text-white">Archived &amp; Deleted Products</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Products that are archived or permanently deleted, and where each product&apos;s old URL redirects to.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowArchiveModal(false)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setArchiveTab('archived'); setArchiveSelectedIds([]); setConfirmBulkDeleteArchived(false); }}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  archiveTab === 'archived'
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                }`}
              >
                Archived ({archiveData.archived.length})
              </button>
              <button
                type="button"
                onClick={() => { setArchiveTab('deleted'); setArchiveSelectedIds([]); setConfirmBulkDeleteArchived(false); }}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  archiveTab === 'deleted'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                }`}
              >
                Deleted ({archiveData.deleted.length})
              </button>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={archiveSearch}
                onChange={e => setArchiveSearch(e.target.value)}
                placeholder="Search by product name, SKU or URL slug..."
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-navy-950/60 pl-9 pr-9 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-brand-500"
              />
              {archiveSearch && (
                <button
                  type="button"
                  onClick={() => setArchiveSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Selection bar (archived tab) */}
            {archiveTab === 'archived' && filteredArchived.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950/60 px-3 py-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={filteredArchived.every(p => archiveSelectedIds.includes(p.id))}
                    onChange={() => {
                      const ids = filteredArchived.map(p => p.id);
                      const allSelected = ids.every(id => archiveSelectedIds.includes(id));
                      setArchiveSelectedIds(prev =>
                        allSelected ? prev.filter(id => !ids.includes(id)) : Array.from(new Set([...prev, ...ids]))
                      );
                      setConfirmBulkDeleteArchived(false);
                    }}
                    className="w-4 h-4 rounded accent-brand-600 cursor-pointer"
                  />
                  Select all {archiveQuery ? `matching (${filteredArchived.length})` : `(${filteredArchived.length})`}
                </label>
                {archiveSelectedIds.length > 0 && (
                  <>
                    <span className="text-[11px] font-bold text-brand-600 dark:text-brand-400">
                      {archiveSelectedIds.length} selected
                    </span>
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={handleBulkRestoreArchived}
                      disabled={archiveBulkWorking}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {archiveBulkWorking ? 'Working...' : `Restore Selected (${archiveSelectedIds.length})`}
                    </button>
                    {confirmBulkDeleteArchived ? (
                      <button
                        type="button"
                        onClick={handleBulkDeleteArchived}
                        disabled={archiveBulkWorking}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {archiveBulkWorking ? 'Deleting...' : `Confirm Delete ${archiveSelectedIds.length}?`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmBulkDeleteArchived(true)}
                        disabled={archiveBulkWorking}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        Delete Selected ({archiveSelectedIds.length})
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="overflow-y-auto space-y-2 pr-1">
              {archiveLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="w-6 h-6 animate-spin text-brand-500" />
                </div>
              ) : archiveTab === 'archived' ? (
                filteredArchived.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-10">
                    {archiveQuery ? 'No archived products match your search.' : 'No archived products right now.'}
                  </p>
                ) : (
                  filteredArchived.map(p => (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950/50 px-3.5 py-2.5"
                    >
                      <input
                        type="checkbox"
                        checked={archiveSelectedIds.includes(p.id)}
                        onChange={() => toggleArchiveSelected(p.id)}
                        className="w-4 h-4 rounded accent-brand-600 shrink-0 cursor-pointer"
                        aria-label={`Select ${p.name}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">{p.name}</p>
                        <p className="truncate text-[11px] font-mono text-slate-400">
                          {p.sku} · /{p.slug}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Archived: {fmtDate(p.updated_at)} ·{' '}
                          {p.redirect_target ? (
                            <span className="font-mono text-emerald-600 dark:text-emerald-400">
                              Redirects → {p.redirect_target}
                            </span>
                          ) : (
                            <span className="text-slate-400">No redirect</span>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => router.push(`/admin/products/${p.id}/edit`)}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRestoreArchived(p.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Restore
                        </button>
                        {confirmDeleteArchivedId === p.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteArchived(p.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            Confirm Delete?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteArchivedId(p.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )
              ) : filteredDeleted.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-10">
                  {archiveQuery
                    ? 'No deleted products match your search.'
                    : 'No permanently deleted products recorded yet. Deletions from now on will appear here.'}
                </p>
              ) : (
                filteredDeleted.map((p, i) => (
                  <div
                    key={`${p.slug}-${i}`}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950/50 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                        {p.name || p.slug}
                        {p.source === 'redirect' && (
                          <span className="ml-2 rounded bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 text-[9px] font-bold text-slate-500 dark:text-slate-300">
                            KNOWN FROM ITS REDIRECT
                          </span>
                        )}
                      </p>
                      <p className="truncate text-[11px] font-mono text-slate-400">
                        {p.sku ? `${p.sku} · ` : ''}/{p.slug}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Deleted: {fmtDate(p.deleted_at)} ·{' '}
                        {p.redirect_target ? (
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            Redirects → {p.redirect_target}
                          </span>
                        ) : (
                          <span className="text-slate-400">No redirect</span>
                        )}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bulk Archive Confirmation Modal */}
      {showBulkArchiveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm px-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="shrink-0 w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center">
                <Archive className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Archive {selectedIds.length} product{selectedIds.length === 1 ? '' : 's'}?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  The selected products will be hidden from the store. Their data and history stay saved, and they can
                  be published again later.
                </p>
              </div>
            </div>
            {renderRedirectPicker()}
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowBulkArchiveModal(false);
                  resetRedirectPicker();
                }}
                disabled={bulkWorking}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleBulkArchive(selectedIds, bulkRedirectTarget() || undefined)}
                disabled={bulkWorking}
                className="flex-1 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {bulkWorking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Archiving...</span>
                  </>
                ) : (
                  <>
                    <Archive className="w-4 h-4" />
                    <span>Archive {selectedIds.length} Product{selectedIds.length === 1 ? '' : 's'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* URL Redirects Manager Modal */}
      {showRedirectsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm px-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900 dark:text-white">URL Redirects</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Old product URLs that send visitors to another page instead of a 404. Created when you delete or
                  archive a product with a redirect target.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRedirectsModal(false)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-2 pr-1">
              {redirectsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-brand-500" />
                </div>
              ) : redirectsList.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                  No redirects yet. Delete or archive a product and choose a redirect target to create one.
                </p>
              ) : (
                redirectsList.map(r => (
                  <div
                    key={r.id}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950/50 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-mono text-rose-500 truncate">/{r.source_slug}</p>
                      <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400 truncate">
                        → {r.target_url}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRedirect(r.id)}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm px-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="shrink-0 w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center">
                <Trash2 className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Delete {selectedIds.length} product{selectedIds.length === 1 ? '' : 's'} permanently?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  The selected products will be removed with all their images, specifications, SEO data, stock and
                  serial records. This cannot be undone.
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Products with order, purchase, RMA or transfer history cannot be permanently deleted — those will be
              listed afterwards so you can archive them instead.
            </p>
            {renderRedirectPicker()}
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowBulkDeleteModal(false);
                  resetRedirectPicker();
                }}
                disabled={bulkWorking}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBulkDelete}
                disabled={bulkWorking}
                className="flex-1 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {bulkWorking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Delete {selectedIds.length} Permanently</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
