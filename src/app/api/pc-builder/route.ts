import { NextResponse } from 'next/server';
import { getPcBuilderSelections, getPcBuilderSlots } from '@/lib/pc-builder-config';

// Public PC Builder configuration for the frontend.
// Returns the slots the admin selected in Admin → PC Builder. When nothing
// has been configured yet, `configured` is false and the frontend falls
// back to its built-in default slots (existing behaviour).
export async function GET() {
  try {
    const [selections, slots] = await Promise.all([
      getPcBuilderSelections(),
      getPcBuilderSlots(),
    ]);
    return NextResponse.json(
      {
        success: true,
        configured: selections.length > 0,
        selections,
        slots,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('Fetch public PC Builder config error:', error);
    return NextResponse.json(
      { success: false, configured: false, selections: [], slots: [] },
      { status: 500 }
    );
  }
}
