import { NextResponse } from 'next/server';
import { getSiteName } from '@/lib/site-settings';

export const dynamic = 'force-dynamic';

// Public: the current company/site name (used by client components such as
// the navbar, footer and POS receipts).
export async function GET() {
  const name = await getSiteName();
  return NextResponse.json(
    { success: true, name },
    { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=30' } }
  );
}
