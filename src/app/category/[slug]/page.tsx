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

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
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
  const pageUrl = `${SITE_URL}/category/${category.slug}`;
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

  // 2. Build Filters
  const brandFilter = sParams.brand;
  const sortBy = sParams.sort || 'featured';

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
  const queryParams: any[] = [category.id];

  if (brandFilter) {
    conditions.push('b.slug = ?');
    queryParams.push(brandFilter);
  }

  let orderBy = 'p.is_featured DESC, p.created_at DESC';
  if (sortBy === 'price_asc') orderBy = 'p.selling_price ASC';
  if (sortBy === 'price_desc') orderBy = 'p.selling_price DESC';
  if (sortBy === 'newest') orderBy = 'p.created_at DESC';

  // 3. Fetch Products (Deduplicated with subquery image)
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
     ORDER BY ${orderBy}`,
    queryParams
  );

  // 4. Fetch available Brands in this category tree
  const availableBrands = await query<Brand[]>(
    `SELECT DISTINCT b.id, b.name, b.slug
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
    [category.id]
  );

  // 5. Fetch Direct Subcategories
  const subcategories = await query<Category[]>(
    `SELECT id, name, slug FROM categories WHERE parent_id = ? AND is_active = 1 ORDER BY order_index ASC, name ASC`,
    [category.id]
  );

  // SEO content data — everything below is computed from this category's
  // real products and stored copy; nothing is invented.
  const pricedProducts = products.filter((p) => Number(p.selling_price) > 0);
  const effectivePrice = (p: any) => Number(p.discount_price) > 0 && Number(p.discount_price) < Number(p.selling_price) ? Number(p.discount_price) : Number(p.selling_price);
  const priceMin = pricedProducts.length ? Math.min(...pricedProducts.map(effectivePrice)) : 0;
  const priceMax = pricedProducts.length ? Math.max(...pricedProducts.map(effectivePrice)) : 0;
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
          { '@type': 'ListItem', position: 3, name: category.name, item: `${SITE_URL}/category/${category.slug}` },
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
                    href={`/category/${sub.slug}`}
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
                {brandFilter && (
                  <Link href={`/category/${category.slug}`} className="text-[11px] text-rose-500 hover:underline font-semibold">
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
                        href={`/category/${sub.slug}`}
                        className="flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300"
                      >
                        <span>{sub.name}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Brands Filter */}
              {availableBrands.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                    Brand
                  </h4>
                  <div className="space-y-1.5">
                    {availableBrands.map((b) => (
                      <Link
                        key={b.id}
                        href={`/category/${category.slug}${brandFilter === b.slug ? '' : `?brand=${b.slug}`}`}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors ${
                          brandFilter === b.slug
                            ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 font-bold shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800/60 dark:hover:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <span>{b.name}</span>
                        {brandFilter === b.slug && <span className="text-[10px]">Active</span>}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {/* Availability Filter Indicator */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-brand-400">
                  Stock Status
                </h4>
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input type="checkbox" defaultChecked className="rounded border-slate-300 dark:border-slate-700 text-sky-600 dark:text-brand-500" readOnly />
                  <span>In Stock (Shop 1, 2 & WH)</span>
                </div>
              </div>
            </div>
          </aside>

          {/* Products Grid & Sorting */}
          <div className="lg:col-span-9 space-y-6">
            {/* Top Toolbar: Result Count & Sort Options */}
            <div className="p-4 rounded-xl bg-white dark:bg-navy-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between flex-wrap gap-4 text-xs shadow-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Showing <strong className="text-slate-900 dark:text-white font-bold">{products.length}</strong> items in <span className="text-sky-600 dark:text-brand-400 font-semibold">{category.name}</span>
              </span>

              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium">
                  <ArrowUpDown className="w-3.5 h-3.5" /> Sort:
                </span>
                <div className="flex items-center gap-1">
                  <Link
                    href={`/category/${category.slug}?sort=featured${brandFilter ? `&brand=${brandFilter}` : ''}`}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'featured'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Featured
                  </Link>
                  <Link
                    href={`/category/${category.slug}?sort=price_asc${brandFilter ? `&brand=${brandFilter}` : ''}`}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      sortBy === 'price_asc'
                        ? 'bg-sky-600 text-white dark:bg-brand-500 dark:text-navy-950 shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Price: Low to High
                  </Link>
                  <Link
                    href={`/category/${category.slug}?sort=price_desc${brandFilter ? `&brand=${brandFilter}` : ''}`}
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
                  href={`/category/${category.slug}`}
                  className="inline-block px-4 py-2 bg-sky-600 hover:bg-sky-500 dark:bg-brand-500 dark:hover:bg-brand-400 text-white dark:text-navy-950 font-bold text-xs rounded-xl shadow-xs transition-colors"
                >
                  Reset Filters
                </Link>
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
                {siteName} currently lists {products.length} {category.name} product{products.length === 1 ? '' : 's'}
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
