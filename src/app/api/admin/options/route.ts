import { NextRequest, NextResponse } from 'next/server';
import { getOptionLibrary, replaceOptionLibrary, validateOptionLibrary } from '@/lib/product-options';
import { logAudit } from '@/lib/audit';

export async function GET() {
  try {
    const library = await getOptionLibrary();
    return NextResponse.json({ success: true, library });
  } catch (error: any) {
    console.error('Get option library error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load option library' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const validated = validateOptionLibrary(body?.library);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }
    await replaceOptionLibrary(validated.groups);
    try {
      await logAudit({
        module: 'Catalogue',
        action: 'Edit Option Library',
        newData: { groups: validated.groups.map((g) => ({ name: g.name, values: g.values.length })) },
      });
    } catch (e) {}
    const library = await getOptionLibrary();
    return NextResponse.json({ success: true, library });
  } catch (error: any) {
    console.error('Save option library error:', error);
    return NextResponse.json({ error: error.message || 'Failed to save option library' }, { status: 500 });
  }
}
