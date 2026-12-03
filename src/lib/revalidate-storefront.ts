import { revalidatePath, revalidateTag } from 'next/cache';

// After any product change in the admin, purge the affected storefront
// caches so the store reflects the edit immediately instead of waiting
// for a cache TTL: the shared data cache (tags), the edge-cached product
// page at /<slug> (and its static source route /p/<slug>), the catalogue
// page and the homepage, which also features products.
export function revalidateStorefront(slugs: Array<string | null | undefined> = []) {
  try {
    revalidateTag('storefront-products');
    revalidateTag('storefront-categories');
    revalidatePath('/', 'page');
    revalidatePath('/products', 'page');
    for (const slug of slugs) {
      if (!slug) continue;
      revalidatePath('/' + slug, 'page');
      revalidatePath('/p/' + slug, 'page');
    }
  } catch {
    // A failed purge must never fail the save itself.
  }
}
