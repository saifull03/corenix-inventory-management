import { NextRequest, NextResponse } from 'next/server';
import { listRedirects, deleteRedirectById } from '@/lib/redirects';

// GET /api/products/redirects — list all product URL redirects
// DELETE /api/products/redirects?id=<id> — remove one redirect
export async function GET() {
  try {
    const redirects = await listRedirects();
    return NextResponse.json({ redirects });
  } catch (error: any) {
    console.error('List redirects error:', error);
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = parseInt(req.nextUrl.searchParams.get('id') || '', 10);
    if (isNaN(id)) {
      return NextResponse.json({ error: 'Invalid redirect ID' }, { status: 400 });
    }
    await deleteRedirectById(id);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete redirect error:', error);
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}
