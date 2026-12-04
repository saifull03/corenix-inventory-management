import React from 'react';
import Link from 'next/link';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import ProductCard from '@/components/products/ProductCard';
import { query } from '@/lib/db';
import { Product, Category, Brand } from '@/lib/types';
import { Layers, ArrowUpDown, Filter } from 'lucide-react';
import type { Metadata } from 'next';
import { SITE_URL, DEFAULT_OG_IMAGE } from '@/lib/site';
import { getSiteName } from '@/lib/site-settings';

export async function generateMetadata(): Promise<Metadata> {
  const siteName = await getSiteName();
  const title = `All Products Price in Bangladesh | ${siteName}`;
  const description = `Explore the full ${siteName} catalogue: processors, graphics cards, laptops, motherboards, RAM and SSDs at the best price in Bangladesh with official warranty.`;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/products` },
    openGraph: {
      title,
      description: `Full ${siteName} catalogue with live price in Bangladesh, official warranty and multi-branch stock.`,
      url: `${SITE_URL}/products`,
      siteName,
      type: 'website',
      images: [{ url: DEFAULT_OG_IMAGE, alt: `${siteName} Products Price in Bangladesh` }],
    },
    twitter: { card: 'summary_large_image', title, images: [DEFAULT_OG_IMAGE] },
  };
}

interface Props {
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export default async function ProductsCataloguePage({ searchParams }: Props) {
  const sParams = await searchParams;
  const categoryFilter = sParams.category;
  const brandFilter = sParams.brand;
  const sortBy = sParams.sort || 'featured';
  const searchQuery = (sParams.q || '').trim();
  const PAGE_SIZE = 18;
  const pageParam = Math.max(1, Number(sParams.page) || 1);

  const conditions: string[] = ['p.status = \'published\''];
  const params: any[] = [];

  if (searchQuery) {
    const pat = `%${searchQuery}%`;
    conditions.push('(p.name ILIKE ? OR p.sku ILIKE ? OR p.model ILIKE ? OR b.name ILIKE ? OR c.name ILIKE ?)');
    params.push(pat, pat, pat, pat, pat);
  }

  if (categoryFilter) {
    conditions.push(`p.category_id IN (
      WITH RECURSIVE cat_tree AS (
        SELECT id FROM categories WHERE slug = ?
        UNION ALL
        SELECT c.id FROM categories c JOIN cat_tree ct ON c.parent_id = ct.id
      )
      SELECT id FROM cat_tree
    )`);
    params.push(categoryFilter);
  }

  if (brandFilter) {
    conditions.push('b.slug = ?');
    params.push(brandFilter);
  }

  let orderBy = 'p.is_featured DESC, p.created_at DESC';
  if (sortBy === 'price_asc') orderBy = 'p.selling_price ASC';
  if (sortBy === 'price_desc') orderBy = 'p.selling_price DESC';
  if (sortBy === 'newest') orderBy = 'p.created_at DESC';

  const whereClause = conditions.join(' AND ');

  const [countRows, categories, brands] = await Promise.all([
    query<any[]>(
      `SELECT COUNT(*) as total
       FROM products p
       JOIN brands b ON p.brand_id = b.id
       JOIN categories c ON p.category_id = c.id
       WHERE ${whereClause}`,
      params
    ),
    // Sidebar: only categories that actually hold products (plus their parents),
    // not all 1,119 rows — keeps the page light.
    query<Category[]>(
      `SELECT id, name, slug FROM categories
       WHERE is_active = 1 AND (
         id IN (SELECT DISTINCT category_id FROM products WHERE status = 'published')
         OR id IN (SELECT DISTINCT parent_id FROM categories WHERE parent_id IS NOT NULL AND id IN (SELECT DISTINCT category_id FROM products WHERE status = 'published'))
         OR parent_id IS NULL
       )
       ORDER BY order_index ASC`
    ),
    query<Brand[]>(
      `SELECT id, name, slug FROM brands WHERE is_active = 1 AND id IN (SELECT DISTINCT brand_id FROM products WHERE status = 'published') ORDER BY name ASC`
    ),
  ]);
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
     WHERE ${whereClause}
     GROUP BY p.id, b.id, c.id
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (currentPage - 1) * PAGE_SIZE]
  );

  const buildHref = (overrides: Record<string, string | null>) => {
    const merged: Record<string, string | undefined> = {
      category: categoryFilter || undefined,
      brand: brandFilter || undefined,
      sort: sortBy !== 'featured' ? sortBy : undefined,
      q: searchQuery || undefined,
      ...overrides,
    };
    const qs = new URLSearchParams();
    Object.entries(merged).forEach(([k, v]) => { if (v) qs.set(k, v); });
    const str = qs.toString();
    return `/products${str ? `?${str}` : ''}`;
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 dark:bg-navy-950 dark:text-slate-100 font-sans transition-colors duration-200">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto px-4 py-8 w-full">
        {/* Banner */}
        <div className="p-8 sm:p-10 rounded-3xl bg-white dark:bg-gradient-to-r dark:from-navy-900 dark:to-slate-900 border border-slate-200/80 dark:border-slate-800 mb-8 flex items-center justify-between flex-wrap gap-4 shadow-xs">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase font-bold tracking-wider text-sky-600 dark:text-brand-400 mb-1">
              <Layers className="w-4 h-4" />
              <span>Full Technology Catalogue</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white">
              Hardware Components & Systems
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2 max-w-2xl leading-relaxed">
              All authentic products in stock with official brand warranty. Pick up from Shop 1 (Uttara), Shop 2 (Dhanmondi), or order for nationwide express delivery.
            </p>
          </div>
        </div>

        {/* Layout: Sidebar Filter + Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <aside className="lg:col-span-3 space-y-6">
            <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 space-y-5 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Filter className="w-4 h-4 text-sky-600 dark:text-brand-400" /> Filter Catalogue
                </span>
                {(categoryFilter || brandFilter || searchQuery) && (
                  <Link href="/products" className="text-[11px] text-rose-500 hover:underline font-semibold">
                    Reset
                  </Link>
                )}
              </div>

              {/* Category Filter */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                  Categories
                </h4>
                <div className="space-y-1 max-h-56 overflow-y-auto">
                  {categories.map((c) => (
                    <Link
                      key={c.id}
                      href={buildHref({ category: c.slug, page: null })}
                      className={`block px-3 py-1.5 rounded-xl text-xs transition-colors ${
                        categoryFilter === c.slug
                          ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {c.name}
                    </Link>
                  ))}
                </div>
              </div>

              {/* Brand Filter */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                  Brands
                </h4>
                <div className="space-y-1 max-h-56 overflow-y-auto">
                  {brands.map((b) => (
                    <Link
                      key={b.id}
                      href={buildHref({ brand: b.slug, page: null })}
                      className={`block px-3 py-1.5 rounded-xl text-xs transition-colors ${
                        brandFilter === b.slug
                          ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {b.name}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </aside>

          {/* Grid */}
          <div className="lg:col-span-9 space-y-6">
            <div className="p-4 rounded-xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between flex-wrap gap-4 text-xs shadow-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Showing <strong className="text-slate-900 dark:text-white font-bold">{totalProducts === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + products.length}</strong> of <strong className="text-slate-900 dark:text-white font-bold">{totalProducts}</strong> products
                {searchQuery && <> for &ldquo;<span className="text-sky-600 dark:text-brand-400 font-semibold">{searchQuery}</span>&rdquo;</>}
              </span>

              <form method="get" action="/products" className="flex items-center gap-2 flex-1 sm:flex-none">
                {categoryFilter && <input type="hidden" name="category" value={categoryFilter} />}
                {brandFilter && <input type="hidden" name="brand" value={brandFilter} />}
                {sortBy !== 'featured' && <input type="hidden" name="sort" value={sortBy} />}
                <input
                  type="text"
                  name="q"
                  defaultValue={searchQuery}
                  placeholder="Search products, brands, SKUs…"
                  className="w-full sm:w-64 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-brand-500 dark:hover:bg-brand-400 text-white dark:text-navy-950 text-xs font-bold shadow-xs transition-colors">
                  Search
                </button>
              </form>

              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium">
                  <ArrowUpDown className="w-3.5 h-3.5" /> Sort:
                </span>
                <Link
                  href={buildHref({ sort: null, page: null })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    sortBy === 'featured'
                      ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  Featured
                </Link>
                <Link
                  href={buildHref({ sort: 'price_asc', page: null })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    sortBy === 'price_asc'
                      ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  Price: Low to High
                </Link>
                <Link
                  href={buildHref({ sort: 'price_desc', page: null })}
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

            {products.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map((p, idx) => (
                  <ProductCard key={`all-prod-${p.id}-${idx}`} product={p} />
                ))}
              </div>
            ) : (
              <div className="p-12 text-center rounded-2xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 space-y-3 shadow-xs">
                <p className="text-slate-500 dark:text-slate-400 text-sm">No products found{searchQuery ? <> for &ldquo;{searchQuery}&rdquo;</> : ''}. Try a different spelling or clear the filters.</p>
                <Link href="/products" className="inline-block px-4 py-2 bg-sky-600 hover:bg-sky-500 dark:bg-brand-500 dark:hover:bg-brand-400 text-white dark:text-navy-950 font-bold text-xs rounded-xl shadow-xs transition-colors">
                  Show All Products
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
      </main>

      <Footer />
    </div>
  );
}
