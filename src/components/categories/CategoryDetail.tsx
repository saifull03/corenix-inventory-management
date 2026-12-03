import React from 'react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import ProductCard from '@/components/products/ProductCard';
import { query, queryOne } from '@/lib/db';
import { Category, Product, Brand } from '@/lib/types';
import { Filter, SlidersHorizontal, ArrowUpDown, ChevronRight, HelpCircle } from 'lucide-react';
import type { Metadata } from 'next';
import { SITE_URL, absoluteUrl, DEFAULT_OG_IMAGE } from '@/lib/site';
import { getSiteName } from '@/lib/site-settings';
import PriceFilterForm from '@/components/categories/PriceFilterForm';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export async function categoryMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const siteName = await getSiteName();
  const category = await queryOne<Category>(
    `SELECT name, slug, h1, meta_title, meta_desc, focus_keyword, canonical_url, og_title, og_desc, og_image, banner, image
     FROM categories WHERE slug = ?`,
    [slug]
  );

  if (!category) {
    return { title: `Category Not Found | ${siteName}` };
  }

  const title = category.meta_title || `${category.name} Price in Bangladesh 2026 | ${siteName}`;
  const description = category.meta_desc || `Buy ${category.name} in Bangladesh with official manufacturer warranty at ${siteName}. Check price, specs & availability.`;
  const pageUrl = `${SITE_URL}/${category.slug}`;
  const ogImage = (category as any).og_image || (category as any).banner || (category as any).image || DEFAULT_OG_IMAGE;

  return {
    title,
    description,
    alternates: { canonical: pageUrl },
    openGraph: {
      title: category.og_title || title,
      description: category.og_desc || description,
      url: pageUrl,
      siteName,
      type: 'website',
      images: [{ url: absoluteUrl(ogImage), alt: `${category.name} Price in Bangladesh` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: category.og_title || title,
      description: category.og_desc || description,
      images: [absoluteUrl(ogImage)],
    },
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const siteName = await getSiteName();
  const sParams = await searchParams;

  // 1. Fetch Category
  const category = await queryOne<Category>(
    `SELECT * FROM categories WHERE slug = ? AND is_active = 1`,
    [slug]
  );

  if (!category) {
    notFound();
  }

  // Brand pages: a level-3 category named after a brand (e.g. "ASUS" under
  // Workstation Motherboard -> /asus-workstation-motherboard) is that brand's
  // clean page inside the parent category. Products come from the parent's
  // tree, forced to the brand — no ?brand= in the address.
  let treeRootId = category.id;
  let forcedBrandSlug: string | null = null;
  let parentCategory: Category | null = null;
  if (category.parent_id) {
    const parent = await queryOne<Category>(
      `SELECT * FROM categories WHERE id = ?`,
      [category.parent_id]
    );
    if (parent && parent.parent_id) {
      const brandRow = await queryOne<any>(
        `SELECT id, name, slug FROM brands WHERE LOWER(name) = LOWER(?)`,
        [category.name]
      );
      if (brandRow) {
        parentCategory = parent;
        treeRootId = parent.id;
        forcedBrandSlug = brandRow.slug;
      }
    }
  }


  // ---- Specification facets + availability counts (real data, this tree) ----
  const facetRows = await query<any[]>(
    `SELECT a.code as code, a.name as name, ps.attribute_value as value, COUNT(DISTINCT ps.product_id) as n
     FROM product_specifications ps
     JOIN attributes a ON a.id = ps.attribute_id
     JOIN products p ON p.id = ps.product_id
     WHERE p.status = 'published' AND p.category_id IN (
       WITH RECURSIVE cat_tree AS (
         SELECT id FROM categories WHERE id = ?
         UNION ALL
         SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
       )
       SELECT id FROM cat_tree
     )
     GROUP BY a.code, a.name, ps.attribute_value`,
    [treeRootId]
  );
  const availabilityRows = await query<any[]>(
    `SELECT p.stock_status as stock_status,
            (SELECT COALESCE(SUM(quantity - reserved_qty), 0) FROM inventory WHERE product_id = p.id) as stock,
            COUNT(*) as n
     FROM products p
     WHERE p.status = 'published' AND p.category_id IN (
       WITH RECURSIVE cat_tree AS (
         SELECT id FROM categories WHERE id = ?
         UNION ALL
         SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
       )
       SELECT id FROM cat_tree
     )
     GROUP BY p.stock_status, stock`,
    [treeRootId]
  );
  const availabilityCounts = { inStock: 0, preOrder: 0, upcoming: 0 };
  availabilityRows.forEach((r) => {
    const st = String(r.stock_status || '').toLowerCase();
    if (Number(r.stock) > 0) availabilityCounts.inStock += Number(r.n);
    if (st.includes('pre') || st.includes('book')) availabilityCounts.preOrder += Number(r.n);
    if (st.includes('upcoming') || st.includes('coming')) availabilityCounts.upcoming += Number(r.n);
  });

  type FacetOption = { key: string; label: string; count: number; patterns?: string[]; notPatterns?: string[] };
  type FacetGroup = { key: string; label: string; codes: string[]; kind: 'exact' | 'numexact' | 'bucket' | 'contains'; options: FacetOption[] };
  type FacetDef = {
    key: string; label: string; codes: string[]; kind: FacetGroup['kind'];
    scopes?: string[]; maxOptions?: number;
    buckets?: Array<{ key: string; label: string; lo: number; hi: number }>;
    containsOptions?: Array<{ key: string; label: string; patterns: string[]; notPatterns?: string[] }>;
  };
  const firstNum = (v: string): number | null => {
    const m = String(v).match(/([0-9]+(?:\.[0-9]+)?)/);
    return m ? parseFloat(m[1]) : null;
  };
  // Curated filter definitions per category family (Star Tech style), bound to
  // the attribute codes that actually exist in the catalogue data.
  const FACET_DEFS: FacetDef[] = [
    // Processor + Motherboard
    { key: 'socket', label: 'Socket', codes: ['cpu_socket', 'socket', 'sockets', 'supported-socket'], kind: 'exact', scopes: ['processor', 'motherboard'] },
    { key: 'cores', label: 'Number Of Core', codes: ['cores', 'cpu_cores'], kind: 'numexact', scopes: ['processor'] },
    { key: 'threads', label: 'Number Of Thread', codes: ['threads', 'cpu_threads'], kind: 'numexact', scopes: ['processor'] },
    { key: 'clock', label: 'Clock Speed', codes: ['maximum-turbo-frequency', 'boost_clock', 'cpu_boost_clock'], kind: 'bucket', scopes: ['processor'],
      buckets: [
        { key: '0-3.45', label: 'Up to 3.4GHz', lo: 0, hi: 3.45 },
        { key: '3.45-4.45', label: '3.5GHz to 4.4GHz', lo: 3.45, hi: 4.45 },
        { key: '4.45-5.45', label: '4.5GHz to 5.4GHz', lo: 4.45, hi: 5.45 },
        { key: '5.45-999', label: 'Above 5.4GHz', lo: 5.45, hi: 999 },
      ] },
    { key: 'cache', label: 'Cache', codes: ['cache', 'l3_cache', 'cpu_cache'], kind: 'bucket', scopes: ['processor'],
      buckets: [
        { key: '0-8.5', label: 'Up to 8MB', lo: 0, hi: 8.5 },
        { key: '8.5-16.5', label: '8MB to 16MB', lo: 8.5, hi: 16.5 },
        { key: '16.5-32.5', label: '16MB to 32MB', lo: 16.5, hi: 32.5 },
        { key: '32.5-99999', label: 'Above 32MB', lo: 32.5, hi: 99999 },
      ] },
    { key: 'chipset', label: 'Chipset', codes: ['chipset'], kind: 'exact', scopes: ['motherboard'], maxOptions: 12 },
    { key: 'form_factor', label: 'Form Factor', codes: ['form-factor'], kind: 'contains', scopes: ['motherboard'],
      containsOptions: [
        { key: 'micro-atx', label: 'Micro ATX', patterns: ['Micro', 'mATX', 'MATX'] },
        { key: 'mini-itx', label: 'Mini ITX', patterns: ['ITX'] },
        { key: 'e-atx', label: 'E-ATX', patterns: ['E-ATX', 'EATX'] },
      ] },
    { key: 'mem_slots', label: 'Memory Slots', codes: ['memory_slots'], kind: 'numexact', scopes: ['motherboard'] },
    // RAM (desktop, laptop, server/ECC)
    { key: 'capacity', label: 'Capacity', codes: ['capacity'], kind: 'numexact', scopes: ['ram', 'ecc-memory'] },
    { key: 'ram_type', label: 'Memory Type', codes: ['memory_type', 'type'], kind: 'contains', scopes: ['ram', 'ecc-memory', 'motherboard'],
      containsOptions: [
        { key: 'DDR5', label: 'DDR5', patterns: ['DDR5'] },
        { key: 'DDR4', label: 'DDR4', patterns: ['DDR4'] },
        { key: 'DDR3', label: 'DDR3', patterns: ['DDR3'] },
      ] },
    { key: 'speed', label: 'Bus Speed', codes: ['tested_speed', 'frequency'], kind: 'numexact', scopes: ['ram', 'ecc-memory'] },
    // SSD
    { key: 'capacity', label: 'Capacity', codes: ['capacity', 'capacity-gb'], kind: 'numexact', scopes: ['ssd', 'hard-disk'] },
    { key: 'interface', label: 'Interface', codes: ['interface', 'interface-type'], kind: 'contains', scopes: ['ssd', 'hard-disk'],
      containsOptions: [
        { key: 'nvme', label: 'NVMe', patterns: ['NVMe'] },
        { key: 'sata', label: 'SATA', patterns: ['SATA'] },
        { key: 'sas', label: 'SAS', patterns: ['SAS'] },
      ] },
    { key: 'form_factor', label: 'Form Factor', codes: ['form-factor'], kind: 'contains', scopes: ['ssd'],
      containsOptions: [
        { key: 'm2-2280', label: 'M.2 2280', patterns: ['2280'] },
        { key: 'm2-2242', label: 'M.2 2242', patterns: ['2242'] },
        { key: '2.5-inch', label: '2.5 Inch', patterns: ['2.5'] },
      ] },
    { key: 'rpm', label: 'RPM', codes: ['rpm-class', 'rpm'], kind: 'numexact', scopes: ['hard-disk'] },
    // Graphics Card
    { key: 'memory_size', label: 'Memory Size', codes: ['size'], kind: 'numexact', scopes: ['graphics-card'] },
    { key: 'gpu_mem_type', label: 'Memory Type', codes: ['type'], kind: 'exact', scopes: ['graphics-card'] },
    // Monitor
    { key: 'display_size', label: 'Display Size', codes: ['display-size'], kind: 'bucket', scopes: ['monitor'],
      buckets: [
        { key: '0-20', label: 'Under 20"', lo: 0, hi: 20 },
        { key: '20-23.5', label: '20" to 23"', lo: 20, hi: 23.5 },
        { key: '23.5-25.5', label: '24" to 25"', lo: 23.5, hi: 25.5 },
        { key: '25.5-29', label: '26" to 28"', lo: 25.5, hi: 29 },
        { key: '29-33', label: '29" to 32"', lo: 29, hi: 33 },
        { key: '33-999', label: 'Above 32"', lo: 33, hi: 999 },
      ] },
    { key: 'resolution', label: 'Resolution', codes: ['resolution'], kind: 'contains', scopes: ['monitor'],
      containsOptions: [
        { key: 'uhd', label: '4K UHD (3840 x 2160)', patterns: ['3840'] },
        { key: 'qhd', label: 'QHD (2560 x 1440)', patterns: ['2560'] },
        { key: 'fhd', label: 'FHD (1920 x 1080)', patterns: ['1920'] },
        { key: 'hd', label: 'HD (1366 x 768)', patterns: ['1366'] },
      ] },
    { key: 'panel', label: 'Panel Type', codes: ['panel-type'], kind: 'exact', scopes: ['monitor'], maxOptions: 10 },
    { key: 'refresh', label: 'Refresh Rate', codes: ['refresh-rate'], kind: 'numexact', scopes: ['monitor'], maxOptions: 10 },
    // Casing
    { key: 'case_type', label: 'Type', codes: ['type'], kind: 'exact', scopes: ['casing'] },
    { key: 'mobo_support', label: 'Motherboard Support', codes: ['motherboard-support'], kind: 'contains', scopes: ['casing'],
      containsOptions: [
        { key: 'atx', label: 'ATX', patterns: ['ATX,'] },
        { key: 'micro-atx', label: 'Micro ATX', patterns: ['Micro', 'M-ATX'] },
        { key: 'mini-itx', label: 'Mini ITX', patterns: ['ITX'] },
      ] },
    // Power Supply
    { key: 'wattage', label: 'Wattage', codes: ['total-power', 'continuous-power'], kind: 'numexact', scopes: ['power-supply'] },
    { key: 'modular', label: 'Modular Type', codes: ['modular-type'], kind: 'contains', scopes: ['power-supply'],
      containsOptions: [
        { key: 'non-modular', label: 'Non Modular', patterns: ['Non'] },
        { key: 'modular', label: 'Modular', patterns: ['Modular'], notPatterns: ['Non'] },
      ] },
    // Laptop
    { key: 'cpu_brand', label: 'Processor', codes: ['processor-brand'], kind: 'exact', scopes: ['laptop'] },
    { key: 'display_size', label: 'Display Size', codes: ['display-size'], kind: 'numexact', scopes: ['laptop'] },
    { key: 'laptop_ram', label: 'RAM', codes: ['ram'], kind: 'numexact', scopes: ['laptop'] },
    { key: 'laptop_ram_type', label: 'RAM Type', codes: ['ram-type'], kind: 'exact', scopes: ['laptop'] },
    // Keyboard
    { key: 'keys', label: 'Number Of Keys', codes: ['keys'], kind: 'numexact', scopes: ['keyboard'] },
    { key: 'kb_type', label: 'Type', codes: ['type'], kind: 'exact', scopes: ['keyboard'] },
  ];
  const FACET_DENY = new Set(['default-tdp', 'tdp', 'type', 'processor-graphics', 'igpu', 'architecture', 'launch_date',
    'memory_types', 'memory_channels', 'memory_type', 'max-number-of-channels', 'maximum-speed',
    'base-frequency', 'base_clock', 'cpu_base_clock', 'warranty', 'brand', 'model', 'l2_cache', 'l2-cache',
    'pcie_revision', 'pci_express_revision', 'hdmi', 'audio', 'others', 'color', 'color-s', 'dimension',
    'dimensions', 'weight', 'bluetooth', 'dimension-mm', 'size']);
  const byCode = new Map<string, Array<{ value: string; n: number }>>();
  const nameByCode = new Map<string, string>();
  facetRows.forEach((r) => {
    const arr = byCode.get(r.code) || [];
    arr.push({ value: String(r.value), n: Number(r.n) });
    byCode.set(r.code, arr);
    nameByCode.set(r.code, String(r.name));
  });
  const slugLc = String(category.slug || '').toLowerCase();
  const usedCodes = new Set<string>();
  const facetGroups: FacetGroup[] = [];
  for (const def of FACET_DEFS) {
    if (def.scopes && !def.scopes.some((p) => slugLc.includes(p))) continue;
    if (facetGroups.some((g) => g.key === def.key)) continue;
    const rows = def.codes.flatMap((code) => { usedCodes.add(code); return byCode.get(code) || []; });
    if (!rows.length) continue;
    let options: FacetOption[] = [];
    if (def.kind === 'exact') {
      const agg = new Map<string, number>();
      rows.forEach((r) => agg.set(r.value, (agg.get(r.value) || 0) + r.n));
      options = [...agg.entries()].map(([value, count]) => ({ key: value, label: value, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, undefined, { numeric: true }));
    } else if (def.kind === 'numexact') {
      const agg = new Map<number, number>();
      rows.forEach((r) => { const n = firstNum(r.value); if (n !== null) agg.set(n, (agg.get(n) || 0) + r.n); });
      options = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, def.maxOptions || 14)
        .sort((a, b) => a[0] - b[0]).map(([n, count]) => ({ key: String(n), label: String(n), count }));
    } else if (def.kind === 'bucket') {
      options = (def.buckets || []).map((b) => ({
        key: b.key, label: b.label,
        count: rows.reduce((sum, r) => { const n = firstNum(r.value); return sum + (n !== null && n >= b.lo && n < b.hi ? r.n : 0); }, 0),
      })).filter((o) => o.count > 0);
    } else {
      // contains — a value counts toward the FIRST option it matches (exclusive)
      options = (def.containsOptions || []).map((o) => ({
        key: o.key, label: o.label, patterns: o.patterns, notPatterns: o.notPatterns,
        count: 0,
      }));
      rows.forEach((r) => {
        const v = r.value.toLowerCase();
        for (const o of options) {
          const hit = (o.patterns || []).some((pat) => v.includes(pat.toLowerCase()))
            && !(o.notPatterns || []).some((pat) => v.includes(pat.toLowerCase()));
          if (hit) { o.count += r.n; break; }
        }
      });
      options = options.filter((o) => o.count > 0);
    }
    if (def.kind === 'exact' && def.maxOptions) options = options.slice(0, def.maxOptions);
    if (options.length >= 2 || (options.length >= 1 && def.kind === 'contains')) {
      if (options.length >= 1) facetGroups.push({ key: def.key, label: def.label, codes: def.codes, kind: def.kind, options });
    }
  }
  // Generic fallback — only when no curated group matched this page
  if (facetGroups.length === 0) {
    const genericCandidates = [...byCode.entries()]
      .filter(([code]) => !usedCodes.has(code) && !FACET_DENY.has(code))
      .map(([code, rows]) => ({ code, rows, distinct: new Set(rows.map((r) => r.value)).size, products: rows.reduce((sum, r) => sum + r.n, 0) }))
      .filter((g) => g.distinct >= 2 && g.distinct <= 12 && g.products >= 8)
      .sort((a, b) => b.products - a.products)
      .slice(0, 3);
    for (const g of genericCandidates) {
      const agg = new Map<string, number>();
      g.rows.forEach((r) => agg.set(r.value, (agg.get(r.value) || 0) + r.n));
      const options = [...agg.entries()].map(([value, count]) => ({ key: value, label: value, count }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      if (options.length >= 2) {
        facetGroups.push({ key: g.code, label: nameByCode.get(g.code) || g.code, codes: [g.code], kind: 'exact', options });
      }
    }
  }

  // 2. Build Filters
  const brandFilter = forcedBrandSlug ?? (sParams.brand || '');
  const selectedBrands = brandFilter.split(',').map((x: string) => x.trim()).filter(Boolean);
  const sortBy = sParams.sort || 'featured';
  const minParam = Number(sParams.min) > 0 ? Number(sParams.min) : null;
  const maxParam = Number(sParams.max) > 0 ? Number(sParams.max) : null;
  const stockOnly = sParams.stock === '1';
  const availabilitySel = (sParams.availability || (stockOnly ? 'in-stock' : ''))
    .split(',').map((x: string) => x.trim())
    .filter((x: string) => ['in-stock', 'pre-order', 'upcoming'].includes(x));
  const facetSelections = new Map<string, string[]>();
  facetGroups.forEach((g) => {
    const raw = sParams[g.key];
    if (raw) {
      const valid = new Set(g.options.map((o) => o.key));
      const sel = raw.split(',').map((x: string) => x.trim()).filter((x: string) => valid.has(x));
      if (sel.length) facetSelections.set(g.key, sel);
    }
  });
  const PAGE_SIZE = 48;
  const pageParam = Math.max(1, Number(sParams.page) || 1);
  const hasActiveFilters = selectedBrands.length > 0 || minParam !== null || maxParam !== null || stockOnly || availabilitySel.length > 0 || facetSelections.size > 0;

  const buildHref = (overrides: Record<string, string | null>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      brand: forcedBrandSlug ? undefined : (brandFilter || undefined),
      sort: sortBy !== 'featured' ? sortBy : undefined,
      min: minParam !== null ? String(minParam) : undefined,
      max: maxParam !== null ? String(maxParam) : undefined,
      availability: availabilitySel.length ? availabilitySel.join(',') : undefined,
      ...Object.fromEntries(facetGroups.map((g) => [g.key, facetSelections.get(g.key)?.join(',')])),
      ...overrides,
    };
    Object.entries(merged).forEach(([k, v]) => { if (v) params.set(k, v); });
    const qs = params.toString();
    return `/${slug}${qs ? `?${qs}` : ''}`;
  };
  const toggleAvailabilityHref = (key: string) => {
    const next = availabilitySel.includes(key)
      ? availabilitySel.filter((x) => x !== key)
      : [...availabilitySel, key];
    return buildHref({ availability: next.length ? next.join(',') : null });
  };
  const toggleFacetHref = (groupKey: string, optionKey: string) => {
    const cur = facetSelections.get(groupKey) || [];
    const next = cur.includes(optionKey) ? cur.filter((x) => x !== optionKey) : [...cur, optionKey];
    return buildHref({ [groupKey]: next.length ? next.join(',') : null });
  };
  const toggleBrandHref = (bSlug: string) => {
    const next = selectedBrands.includes(bSlug)
      ? selectedBrands.filter((x) => x !== bSlug)
      : [...selectedBrands, bSlug];
    return buildHref({ brand: next.length ? next.join(',') : null });
  };

  const conditions: string[] = [
    'p.status = \'published\'',
    `p.category_id IN (
      WITH RECURSIVE cat_tree AS (
        SELECT id FROM categories WHERE id = ?
        UNION ALL
        SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
      )
      SELECT id FROM cat_tree
    )`
  ];
  const queryParams: any[] = [treeRootId];

  if (selectedBrands.length > 0) {
    conditions.push(`b.slug IN (${selectedBrands.map(() => '?').join(',')})`);
    queryParams.push(...selectedBrands);
  }
  const effectivePriceSql = '(CASE WHEN p.discount_price > 0 AND p.discount_price < p.selling_price THEN p.discount_price ELSE p.selling_price END)';
  if (minParam !== null) {
    conditions.push(`${effectivePriceSql} >= ?`);
    queryParams.push(minParam);
  }
  if (maxParam !== null) {
    conditions.push(`${effectivePriceSql} <= ?`);
    queryParams.push(maxParam);
  }
  if (availabilitySel.length > 0) {
    const parts: string[] = [];
    if (availabilitySel.includes('in-stock')) parts.push('(SELECT COALESCE(SUM(quantity - reserved_qty), 0) FROM inventory WHERE product_id = p.id) > 0');
    if (availabilitySel.includes('pre-order')) parts.push("(p.stock_status ILIKE '%pre%' OR p.stock_status ILIKE '%book%')");
    if (availabilitySel.includes('upcoming')) parts.push("(p.stock_status ILIKE '%upcoming%' OR p.stock_status ILIKE '%coming%')");
    if (parts.length) conditions.push(`(${parts.join(' OR ')})`);
  }
  facetSelections.forEach((selected, key) => {
    const g = facetGroups.find((x) => x.key === key);
    if (!g) return;
    const codeList = g.codes.map(() => '?').join(',');
    if (g.kind === 'exact') {
      conditions.push(`EXISTS (SELECT 1 FROM product_specifications ps JOIN attributes a ON a.id = ps.attribute_id WHERE ps.product_id = p.id AND a.code IN (${codeList}) AND ps.attribute_value IN (${selected.map(() => '?').join(',')}))`);
      queryParams.push(...g.codes, ...selected);
    } else if (g.kind === 'contains') {
      const ors: string[] = [];
      const valParams: any[] = [];
      selected.forEach((key) => {
        const opt = g.options.find((o) => o.key === key);
        if (!opt) return;
        const pats = opt.patterns || [opt.key];
        const pos = pats.map(() => 'ps.attribute_value ILIKE ?').join(' OR ');
        let clause = `(${pos})`;
        valParams.push(...pats.map((pat) => `%${pat}%`));
        const nots = opt.notPatterns || [];
        if (nots.length) {
          clause += ` AND NOT (${nots.map(() => 'ps.attribute_value ILIKE ?').join(' OR ')})`;
          valParams.push(...nots.map((pat) => `%${pat}%`));
        }
        ors.push(`(${clause})`);
      });
      if (ors.length) {
        conditions.push(`EXISTS (SELECT 1 FROM product_specifications ps JOIN attributes a ON a.id = ps.attribute_id WHERE ps.product_id = p.id AND a.code IN (${codeList}) AND (${ors.join(' OR ')}))`);
        queryParams.push(...g.codes, ...valParams);
      }
    } else if (g.kind === 'numexact') {
      conditions.push(`EXISTS (SELECT 1 FROM product_specifications ps JOIN attributes a ON a.id = ps.attribute_id WHERE ps.product_id = p.id AND a.code IN (${codeList}) AND CAST(substring(ps.attribute_value from '([0-9]+)') AS INTEGER) IN (${selected.map(() => '?').join(',')}))`);
      queryParams.push(...g.codes, ...selected.map((x) => Number(x)));
    } else {
      const ranges = selected.map((k) => { const [lo, hi] = k.split('-').map(Number); return { lo, hi }; });
      const ors = ranges.map(() => `(CAST(substring(ps.attribute_value from '([0-9]+(\\.[0-9]+)?)') AS FLOAT) >= ? AND CAST(substring(ps.attribute_value from '([0-9]+(\\.[0-9]+)?)') AS FLOAT) < ?)`).join(' OR ');
      conditions.push(`EXISTS (SELECT 1 FROM product_specifications ps JOIN attributes a ON a.id = ps.attribute_id WHERE ps.product_id = p.id AND a.code IN (${codeList}) AND (${ors}))`);
      queryParams.push(...g.codes, ...ranges.flatMap((r) => [r.lo, r.hi]));
    }
  });

  let orderBy = 'p.is_featured DESC, p.created_at DESC';
  if (sortBy === 'price_asc') orderBy = 'p.selling_price ASC';
  if (sortBy === 'price_desc') orderBy = 'p.selling_price DESC';
  if (sortBy === 'newest') orderBy = 'p.created_at DESC';

  // 3. Fetch Products — one page at a time (48) so big categories open fast
  const countRows = await query<any[]>(
    `SELECT COUNT(*) as total
     FROM products p
     JOIN brands b ON p.brand_id = b.id
     JOIN categories c ON p.category_id = c.id
     WHERE ${conditions.join(' AND ')}`,
    queryParams
  );
  const totalProducts = Number(countRows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(totalProducts / PAGE_SIZE));
  const currentPage = Math.min(pageParam, totalPages);
  const products = await query<Product[]>(
    `SELECT p.*,
            b.name as brand_name, b.slug as brand_slug,
            c.name as category_name, c.slug as category_slug,
            (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.id ASC LIMIT 1) as primary_image,
            (SELECT SUM(quantity - reserved_qty) FROM inventory WHERE product_id = p.id) as total_stock
     FROM products p
     JOIN brands b ON p.brand_id = b.id
     JOIN categories c ON p.category_id = c.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY p.id, b.id, c.id
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...queryParams, PAGE_SIZE, (currentPage - 1) * PAGE_SIZE]
  );

  // 4. Fetch available Brands in this category tree
  const availableBrands = await query<any[]>(
    `SELECT b.id, b.name, b.slug, COUNT(DISTINCT p.id) as product_count
     FROM products p
     JOIN brands b ON p.brand_id = b.id
     WHERE p.category_id IN (
       WITH RECURSIVE cat_tree AS (
         SELECT id FROM categories WHERE id = ?
         UNION ALL
         SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
       )
       SELECT id FROM cat_tree
     ) AND p.status = \'published\'
     GROUP BY b.id, b.name, b.slug
     ORDER BY b.name ASC`,
    [treeRootId]
  );

  // 4b. Unfiltered price bounds for this category tree (for the price filter)
  const priceBounds = await queryOne<any>(
    `SELECT COUNT(*) as n, MIN(CASE WHEN p.discount_price > 0 AND p.discount_price < p.selling_price THEN p.discount_price ELSE p.selling_price END) as lo,
            MAX(CASE WHEN p.discount_price > 0 AND p.discount_price < p.selling_price THEN p.discount_price ELSE p.selling_price END) as hi
     FROM products p
     WHERE p.status = 'published' AND p.selling_price > 0 AND p.category_id IN (
       WITH RECURSIVE cat_tree AS (
         SELECT id FROM categories WHERE id = ?
         UNION ALL
         SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
       )
       SELECT id FROM cat_tree
     )`,
    [treeRootId]
  );

  // 5. Fetch Direct Subcategories
  const subcategories = await query<Category[]>(
    `SELECT id, name, slug FROM categories WHERE parent_id = ? AND is_active = 1 ORDER BY order_index ASC, name ASC`,
    [category.id]
  );

  // SEO content data — everything below is computed from this category's
  // real products and stored copy; nothing is invented.
  const pricedProducts = products.filter((p) => Number(p.selling_price) > 0);
  const priceMin = priceBounds?.lo ? Number(priceBounds.lo) : 0;
  const priceMax = priceBounds?.hi ? Number(priceBounds.hi) : 0;
  const categoryFaqs: Array<{ question: string; answer: string }> = (() => {
    try {
      const raw = (category as any).faq_json;
      const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw || [];
      return Array.isArray(parsed) ? parsed.map((f: any) => ({ question: String(f?.question || f?.q || ''), answer: String(f?.answer || f?.a || '') })).filter((f: any) => f.question && f.answer) : [];
    } catch { return []; }
  })();
  const categoryJsonLd: any = {
    '@context': 'https://schema.org/',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: 'Products', item: `${SITE_URL}/products` },
          { '@type': 'ListItem', position: 3, name: category.name, item: `${SITE_URL}/${category.slug}` },
        ],
      },
      ...(categoryFaqs.length > 0 ? [{
        '@type': 'FAQPage',
        mainEntity: categoryFaqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
      }] : []),
    ],
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 dark:bg-navy-950 dark:text-slate-100 font-sans transition-colors duration-200">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(categoryJsonLd) }} />
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto px-4 py-8 w-full">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-4 flex-wrap">
          <Link href="/" className="hover:text-sky-600 dark:hover:text-brand-400 transition-colors">Home</Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-600" />
          <Link href="/products" className="hover:text-sky-600 dark:hover:text-brand-400 transition-colors">Catalogue</Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-600" />
          <span className="text-slate-900 dark:text-slate-200 font-semibold">{category.name}</span>
        </nav>

        {/* Category Header with SEO H1, Intro and Subcategory Quick Pills */}
        <div className="mb-8 p-6 sm:p-8 rounded-3xl bg-white dark:bg-gradient-to-r dark:from-navy-900 dark:to-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              {category.h1 || `${category.name} Price in Bangladesh`}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2 max-w-3xl leading-relaxed">
              {category.short_desc || `Browse all authentic ${category.name} products with official manufacturer warranties, verified stock, and branch pickup availability.`}
            </p>
          </div>

          {/* Subcategories Quick Pills */}
          {subcategories.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2 block">
                Explore {category.name} Categories:
              </span>
              <div className="flex flex-wrap gap-2">
                {subcategories.map((sub) => (
                  <Link
                    key={sub.id}
                    href={`/${sub.slug}`}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 dark:text-slate-200 dark:hover:text-red-400 border border-slate-200/80 dark:border-slate-700 transition-all flex items-center gap-1.5 shadow-xs"
                  >
                    <span>{sub.name}</span>
                    <ChevronRight className="w-3 h-3 text-slate-400 group-hover:text-red-600" />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Main Content Layout: Filters Sidebar + Products Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Filters Sidebar */}
          <aside className="lg:col-span-3 space-y-6">
            <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 space-y-5 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-200 flex items-center gap-2">
                  <Filter className="w-4 h-4 text-sky-600 dark:text-brand-400" /> Filter Hardware
                </span>
                {hasActiveFilters && (
                  <Link href={`/${category.slug}`} scroll={false} className="text-[11px] text-rose-500 hover:underline font-semibold">
                    Clear Filters
                  </Link>
                )}
              </div>

              {/* Subcategories Filter in Sidebar */}
              {subcategories.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                    Subcategory
                  </h4>
                  <div className="space-y-1.5">
                    {subcategories.map((sub) => (
                      <Link
                        key={sub.id}
                        href={`/${sub.slug}`}
                        className="flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300"
                      >
                        <span>{sub.name}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Brand page notice — this page IS one brand inside the parent category */}
              {forcedBrandSlug && parentCategory && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">Brand</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Showing <strong className="text-slate-700 dark:text-slate-200">{category.name}</strong> only.
                  </p>
                  <Link
                    href={`/${parentCategory.slug}`}
                    className="inline-flex px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300 text-xs font-semibold transition-colors"
                  >
                    View all brands in {parentCategory.name}
                  </Link>
                </div>
              )}

              {/* Brands Filter — multi-select */}
              {availableBrands.length > 0 && !forcedBrandSlug && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                    Brand {selectedBrands.length > 0 && <span className="text-slate-400 normal-case font-semibold">({selectedBrands.length} selected)</span>}
                  </h4>
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {availableBrands.map((b) => {
                      const active = selectedBrands.includes(b.slug);
                      return (
                        <Link
                          key={b.id}
                          href={toggleBrandHref(b.slug)} scroll={false}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors ${
                            active
                              ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${active ? 'bg-white text-sky-700 border-white dark:text-navy-900 font-black' : 'border-slate-400 dark:border-slate-500'}`}>{active ? '✓' : ''}</span>
                          <span className="flex-1">{b.name}</span>
                          <span className={`text-[10px] ${active ? 'opacity-80' : 'text-slate-400'}`}>{b.product_count}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Price Range Filter */}
              {priceMax > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                    Price Range
                  </h4>
                  <PriceFilterForm
                    slug={category.slug}
                    hiddenFields={[
                      ...(brandFilter && !forcedBrandSlug ? [{ name: 'brand', value: brandFilter }] : []),
                      ...(sortBy !== 'featured' ? [{ name: 'sort', value: sortBy }] : []),
                      ...(availabilitySel.length ? [{ name: 'availability', value: availabilitySel.join(',') }] : []),
                      ...facetGroups.flatMap((g) => {
                        const sel = facetSelections.get(g.key);
                        return sel ? [{ name: g.key, value: sel.join(',') }] : [];
                      }),
                    ]}
                    minPlaceholder={String(Math.floor(priceMin))}
                    maxPlaceholder={String(Math.ceil(priceMax))}
                    minValue={minParam !== null ? String(minParam) : ''}
                    maxValue={maxParam !== null ? String(maxParam) : ''}
                    rangeLabel={`Range in this category: ৳${Math.floor(priceMin).toLocaleString()} – ৳${Math.ceil(priceMax).toLocaleString()}`}
                  />
                </div>
              )}

              {/* Availability Filter */}
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                  Availability
                </h4>
                <div className="space-y-1.5">
                  {[
                    { key: 'in-stock', label: 'In Stock', count: availabilityCounts.inStock },
                    { key: 'pre-order', label: 'Pre Order', count: availabilityCounts.preOrder },
                    { key: 'upcoming', label: 'Up Coming', count: availabilityCounts.upcoming },
                  ].filter((o) => o.count > 0 || availabilitySel.includes(o.key)).map((o) => {
                    const active = availabilitySel.includes(o.key);
                    return (
                      <Link
                        key={o.key}
                        href={toggleAvailabilityHref(o.key)} scroll={false}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors ${
                          active
                            ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${active ? 'bg-white text-sky-700 border-white dark:text-navy-900 font-black' : 'border-slate-400 dark:border-slate-500'}`}>{active ? '✓' : ''}</span>
                        <span className="flex-1">{o.label}</span>
                        <span className={`text-[10px] ${active ? 'opacity-80' : 'text-slate-400'}`}>{o.count}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* Specification Filters — built from this category's real product specs */}
              {facetGroups.map((g) => (
                <div key={g.key} className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                    {g.label}
                  </h4>
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {g.options.map((o) => {
                      const active = (facetSelections.get(g.key) || []).includes(o.key);
                      return (
                        <Link
                          key={o.key}
                          href={toggleFacetHref(g.key, o.key)} scroll={false}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors ${
                            active
                              ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${active ? 'bg-white text-sky-700 border-white dark:text-navy-900 font-black' : 'border-slate-400 dark:border-slate-500'}`}>{active ? '✓' : ''}</span>
                          <span className="flex-1">{o.label}</span>
                          <span className={`text-[10px] ${active ? 'opacity-80' : 'text-slate-400'}`}>{o.count}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>

          {/* Products Grid & Sorting */}
          <div className="lg:col-span-9 space-y-6">
            {/* Top Toolbar: Result Count & Sort Options */}
            <div className="p-4 rounded-xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between flex-wrap gap-4 text-xs shadow-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Showing <strong className="text-slate-900 dark:text-white font-bold">{totalProducts === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + products.length}</strong> of <strong className="text-slate-900 dark:text-white font-bold">{totalProducts}</strong> items in <span className="text-sky-600 dark:text-brand-400 font-semibold">{category.name}</span>
              </span>

              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium">
                  <ArrowUpDown className="w-3.5 h-3.5" /> Sort:
                </span>
                <div className="flex items-center gap-1">
                  <Link
                    href={buildHref({ sort: null })} scroll={false}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'featured'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Featured
                  </Link>
                  <Link
                    href={buildHref({ sort: 'price_asc' })} scroll={false}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'price_asc'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Price: Low to High
                  </Link>
                  <Link
                    href={buildHref({ sort: 'price_desc' })} scroll={false}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'price_desc'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Price: High to Low
                  </Link>
                </div>
              </div>
            </div>

            {/* Products Grid */}
            {products.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map((p, idx) => (
                  <ProductCard key={`cat-prod-${p.id}-${idx}`} product={p} />
                ))}
              </div>
            ) : (
              <div className="p-12 text-center rounded-2xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 space-y-3 shadow-xs">
                <p className="text-slate-500 dark:text-slate-400 text-sm">No products found matching your current filter criteria.</p>
                <Link
                  href={`/${category.slug}`}
                  className="inline-block px-4 py-2 bg-sky-600 hover:bg-sky-500 dark:bg-brand-500 dark:hover:bg-brand-400 text-white dark:text-navy-950 font-bold text-xs rounded-xl shadow-xs transition-colors"
                >
                  Reset Filters
                </Link>
              </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-1.5 flex-wrap pt-2">
                {currentPage > 1 && (
                  <Link href={buildHref({ page: currentPage - 1 === 1 ? null : String(currentPage - 1) })} scroll={false} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">← Prev</Link>
                )}
                {Array.from({ length: totalPages }, (_, i) => i + 1).filter((n) => n === 1 || n === totalPages || Math.abs(n - currentPage) <= 2).reduce<Array<number | '…'>>((acc, n, i, arr) => { if (i > 0 && n - (arr[i - 1] as number) > 1) acc.push('…'); acc.push(n); return acc; }, []).map((n, i) => n === '…' ? (
                  <span key={`gap-${i}`} className="px-2 text-slate-400 text-xs">…</span>
                ) : (
                  <Link key={n} href={buildHref({ page: n === 1 ? null : String(n) })} scroll={false} className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${n === currentPage ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950' : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>{n}</Link>
                ))}
                {currentPage < totalPages && (
                  <Link href={buildHref({ page: String(currentPage + 1) })} scroll={false} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">Next →</Link>
                )}
              </div>
            )}

          </div>
        </div>
        {/* ─── Category SEO content: real price range, stored guide copy, FAQs ─── */}
        {(pricedProducts.length > 0 || (category as any).long_desc || categoryFaqs.length > 0) && (
          <section className="mt-10 bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{category.name} Price in Bangladesh</h2>
            {pricedProducts.length > 0 && (
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {siteName} currently lists {Number((priceBounds as any)?.n || totalProducts)} {category.name} product{Number((priceBounds as any)?.n || totalProducts) === 1 ? '' : 's'}
                {availableBrands.length > 0 && <> from {availableBrands.map((b) => b.name).join(', ')}</>},
                with prices from ৳{priceMin.toLocaleString()} to ৳{priceMax.toLocaleString()}. Every product carries its
                official warranty as listed on the product page, and live stock is shown per branch before you order.
              </p>
            )}
            {(category as any).long_desc && (
              <div
                className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed [&_p]:mb-3 [&_p:last-child]:mb-0 [&_strong]:font-bold [&_strong]:text-slate-800 dark:[&_strong]:text-slate-100"
                dangerouslySetInnerHTML={{ __html: (category as any).long_desc }}
              />
            )}
            {categoryFaqs.length > 0 && (
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-3">{category.name} — Frequently Asked Questions</h2>
                <div className="space-y-4">
                  {categoryFaqs.map((f, i) => (
                    <div key={i}>
                      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{f.question}</h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-line">{f.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
