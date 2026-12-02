// Single source of truth for the public site URL and brand strings used by
// metadata, canonicals, sitemap, robots and JSON-LD. Set NEXT_PUBLIC_APP_URL
// in the host environment when a custom domain (e.g. corenix.com.bd) is
// connected — every SEO URL follows automatically.
export const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://corenix-inventory-management.vercel.app';

export const SITE_NAME = 'CORENIX';
export const SITE_TAGLINE = 'Largest Computer, Laptop & Gadget Shop in Bangladesh';

export function absoluteUrl(path: string): string {
  if (!path) return SITE_URL;
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

// Default social image: a real banner already shipped with the site.
export const DEFAULT_OG_IMAGE = absoluteUrl('/uploads/banners/banner_1790763674021_576.png');
