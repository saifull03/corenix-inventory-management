import type { Metadata } from 'next';
import ProductDetailPage, { productMetadata } from '@/components/products/ProductDetail';

// Published product pages are generated once and then served from the
// edge cache. The middleware rewrites /<slug> product URLs to this route
// (the address bar keeps showing /<slug>); products not yet in the
// build's slug manifest are served by the dynamic /[slug] route instead.
// Product data also sits behind the 120s storefront-data cache, and
// every deploy regenerates these pages.
export const dynamic = 'force-static';

// Safety net: regenerate at most once a minute even without an admin
// save (admin saves purge the page instantly via revalidateStorefront).
export const revalidate = 60;

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return productMetadata({ params });
}

export default function ProductStaticPage({ params }: Props) {
  return <ProductDetailPage params={params} />;
}
