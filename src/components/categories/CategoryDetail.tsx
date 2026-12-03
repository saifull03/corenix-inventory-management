import React from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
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

  // 2. Build Filters
  const brandFilter = forcedBrandSlug ?? (sParams.brand || '');
  const selectedBrands = brandFilter.split(',').map((x: string) => x.trim()).filter(Boolean);
  const sortBy = sParams.sort || 'featured';
  const minParam = Number(sParams.min) > 0 ? Number(sParams.min) : null;
  const maxParam = Number(sParams.max) > 0 ? Number(sParams.max) : null;
  const stockOnly = sParams.stock === '1';
  const PAGE_SIZE = 48;
  const pageParam = Math.max(1, Number(sParams.page) || 1);
  const hasActiveFilters = selectedBrands.length > 0 || minParam !== null || maxParam !== null || stockOnly;

  const buildHref = (overrides: Record<string, string | null>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      brand: forcedBrandSlug ? undefined : (brandFilter || undefined),
      sort: sortBy !== 'featured' ? sortBy : undefined,
      min: minParam !== null ? String(minParam) : undefined,
      max: maxParam !== null ? String(maxParam) : undefined,
      stock: stockOnly ? '1' : undefined,
      ...overrides,
    };
    Object.entries(merged).forEach(([k, v]) => { if (v) params.set(k, v); });
    const qs = params.toString();
    return `/${slug}${qs ? `?${qs}` : ''}`;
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
  if (stockOnly) {
    conditions.push('(SELECT COALESCE(SUM(quantity - reserved_qty), 0) FROM inventory WHERE product_id = p.id) > 0');
  }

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

  // Clean-URL rule: a lone ?brand=<one> (no other filter active) goes to the
  // brand's own clean page (/<brand>-<category>) when one exists.
  if (
    !forcedBrandSlug &&
    selectedBrands.length === 1 &&
    minParam === null && maxParam === null && !stockOnly &&
    sortBy === 'featured' && pageParam === 1
  ) {
    const brandRow = availableBrands.find((b) => b.slug === selectedBrands[0]);
    if (brandRow) {
      const child = await queryOne<any>(
        `SELECT slug FROM categories WHERE parent_id = ? AND LOWER(name) = LOWER(?) AND is_active = 1`,
        [category.id, brandRow.name]
      );
      if (child) {
        permanentRedirect(`/${child.slug}`);
      }
    }
  }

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
                  <Link href={`/${category.slug}`} className="text-[11px] text-rose-500 hover:underline font-semibold">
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
                          href={toggleBrandHref(b.slug)}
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
                  <form method="get" action={`/${category.slug}`} className="space-y-2">
                    {brandFilter && !forcedBrandSlug && <input type="hidden" name="brand" value={brandFilter} />}
                    {sortBy !== 'featured' && <input type="hidden" name="sort" value={sortBy} />}
                    {stockOnly && <input type="hidden" name="stock" value="1" />}
                    <div className="flex items-center gap-2">
                      <input type="number" name="min" min={0} defaultValue={minParam ?? ''} placeholder={String(Math.floor(priceMin))}
                        className="w-full min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500" />
                      <span className="text-slate-400 text-xs">—</span>
                      <input type="number" name="max" min={0} defaultValue={maxParam ?? ''} placeholder={String(Math.ceil(priceMax))}
                        className="w-full min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-500" />
                    </div>
                    <button type="submit" className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-brand-500 dark:hover:bg-brand-400 text-white dark:text-navy-950 text-xs font-bold transition-colors">
                      Apply Price Filter
                    </button>
                    <p className="text-[10px] text-slate-400">Range in this category: ৳{Math.floor(priceMin).toLocaleString()} – ৳{Math.ceil(priceMax).toLocaleString()}</p>
                  </form>
                </div>
              )}

              {/* Availability Filter — real toggle */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                  Stock Status
                </h4>
                <Link
                  href={buildHref({ stock: stockOnly ? null : '1' })}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors ${
                    stockOnly
                      ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${stockOnly ? 'bg-white text-sky-700 border-white dark:text-navy-900 font-black' : 'border-slate-400 dark:border-slate-500'}`}>{stockOnly ? '✓' : ''}</span>
                  <span>In Stock only</span>
                </Link>
              </div>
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
                    href={buildHref({ sort: null })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'featured'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Featured
                  </Link>
                  <Link
                    href={buildHref({ sort: 'price_asc' })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'price_asc'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Price: Low to High
                  </Link>
                  <Link
                    href={buildHref({ sort: 'price_desc' })}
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
                  <Link href={buildHref({ page: currentPage - 1 === 1 ? null : String(currentPage - 1) })} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">← Prev</Link>
                )}
                {Array.from({ length: totalPages }, (_, i) => i + 1).filter((n) => n === 1 || n === totalPages || Math.abs(n - currentPage) <= 2).reduce<Array<number | '…'>>((acc, n, i, arr) => { if (i > 0 && n - (arr[i - 1] as number) > 1) acc.push('…'); acc.push(n); return acc; }, []).map((n, i) => n === '…' ? (
                  <span key={`gap-${i}`} className="px-2 text-slate-400 text-xs">…</span>
                ) : (
                  <Link key={n} href={buildHref({ page: n === 1 ? null : String(n) })} className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${n === currentPage ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950' : 'bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>{n}</Link>
                ))}
                {currentPage < totalPages && (
                  <Link href={buildHref({ page: String(currentPage + 1) })} className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">Next →</Link>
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
