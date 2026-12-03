import { NextResponse } from 'next/server';
import { getMenuTree } from '@/lib/menu';

export const dynamic = 'force-dynamic';

// Public: the storefront mega-menu tree, built from the categories managed
// in Admin → Categories.
export async function GET() {
  const tree = await getMenuTree();
  return NextResponse.json(
    { success: true, tree },
    { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600' } }
  );
}
