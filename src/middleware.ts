import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import productSlugs from './product-slugs';

interface JwtPayload {
  userId: number;
  email: string;
  roleId: number;
  roleSlug: string;
  type: 'staff' | 'customer';
  exp?: number;
}

function decodeJwtPayload(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    // Base64URL to Base64
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );

    const payload = JSON.parse(jsonPayload) as JwtPayload;

    // Check expiration if present
    if (payload.exp && Date.now() >= payload.exp * 1000) {
      return null;
    }

    return payload;
  } catch (err) {
    return null;
  }
}


const productSlugSet = new Set(productSlugs);

// Single-segment app routes that must never be treated as product slugs.
const RESERVED_SLUGS = new Set([
  'products', 'cart', 'checkout', 'search', 'login', 'register', 'account',
  'pc-builder', 'ups-calculator', 'emi-calculator', 'rma', 'stores',
  'complaint', 'categories', 'category', 'product', 'brand', 'admin',
  'api', 'uploads', 'p',
]);

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Only protect /admin and /api/admin routes
  const isAdminPage = pathname.startsWith('/admin');
  const isAdminApi = pathname.startsWith('/api/admin');

  // Storefront: published product pages live at /<slug> but are served by
  // the edge-cached static route /p/<slug> through a transparent rewrite
  // (the address bar keeps /<slug>). Anything not in the build's slug
  // manifest — categories, CMS pages, brand-new products — falls through
  // to the dynamic /[slug] route unchanged.
  if (request.method === 'GET' && !isAdminPage && !isAdminApi) {
    try {
      const seg = pathname.slice(1);
      if (
        seg &&
        !seg.includes('/') &&
        !seg.includes('.') &&
        !RESERVED_SLUGS.has(seg) &&
        productSlugSet.has(seg)
      ) {
        const url = request.nextUrl.clone();
        url.pathname = `/p/${seg}`;
        return NextResponse.rewrite(url);
      }
    } catch {
      // Never let the rewrite break the storefront.
    }
  }

  if (!isAdminPage && !isAdminApi) {
    return NextResponse.next();
  }

  // Check staff token
  const token = request.cookies.get('corenix_token')?.value;

  if (!token) {
    if (isAdminApi) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Staff authentication required.' },
        { status: 401 }
      );
    }
    const loginUrl = new URL('/account', request.url);
    loginUrl.searchParams.set('mode', 'login');
    loginUrl.searchParams.set('redirect', pathname);
    loginUrl.searchParams.set('error', 'admin_access_required');
    return NextResponse.redirect(loginUrl);
  }

  const payload = decodeJwtPayload(token);

  // Validate payload: must be staff and not customer
  if (!payload || payload.type !== 'staff' || payload.roleSlug === 'customer' || !payload.userId) {
    if (isAdminApi) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Admin / Staff role privileges required.' },
        { status: 403 }
      );
    }
    const loginUrl = new URL('/account', request.url);
    loginUrl.searchParams.set('mode', 'login');
    loginUrl.searchParams.set('error', 'unauthorized_staff_only');
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/admin/:path*',
    '/api/admin/:path*',
    // Storefront pages (for the product rewrite above); skips API routes,
    // Next internals and any path containing a dot (files, sitemap, robots).
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)',
  ],
};
