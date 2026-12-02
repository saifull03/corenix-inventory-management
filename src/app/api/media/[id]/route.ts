import { NextRequest, NextResponse } from 'next/server';
import { getMediaFile } from '@/lib/media';

// Public image serving for the Image Manager library.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isFinite(numericId) || numericId <= 0) {
    return NextResponse.json({ success: false, error: 'Invalid image id' }, { status: 400 });
  }
  const file = await getMediaFile(numericId);
  if (!file) {
    return NextResponse.json({ success: false, error: 'Image not found' }, { status: 404 });
  }
  const buffer = Buffer.from(file.data_base64, 'base64');
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': file.mime_type || 'image/webp',
      'Content-Length': String(buffer.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: `"media-${file.id}"`,
    },
  });
}
