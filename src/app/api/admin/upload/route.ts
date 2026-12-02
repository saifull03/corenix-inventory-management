import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { getFolderBySlug, storeMediaFile } from '@/lib/media';
import { query } from '@/lib/db';

// If the requested folder is a category slug without its own media folder
// (e.g. a level-3 brand category), walk up the category tree until a
// folder exists, so the photo still lands in the right department folder.
async function resolveFolder(slug: string) {
  const direct = await getFolderBySlug(slug);
  if (direct) return direct;
  try {
    const rows = await query<any[]>(
      `WITH RECURSIVE chain AS (
         SELECT id, slug, parent_id FROM categories WHERE slug = ?
         UNION ALL
         SELECT c.id, c.slug, c.parent_id FROM categories c JOIN chain ON c.id = chain.parent_id
       ) SELECT slug FROM chain`,
      [slug]
    );
    for (const r of rows || []) {
      const f = await getFolderBySlug(r.slug);
      if (f) return f;
    }
  } catch {
    /* fall through */
  }
  return null;
}

// Uploads are stored in the Image Manager (database-backed media library),
// organized into folders. The form field "folder" may be:
//  - a media folder slug (e.g. the product's category slug like "ram"),
//  - or a legacy bucket: brands | products | banners | categories | general.
const LEGACY_FOLDERS: Record<string, string> = {
  brands: 'brands',
  products: 'products',
  banners: 'banners',
  categories: 'categories',
  general: 'uncategorized',
};

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ success: false, error: 'No file uploaded.' }, { status: 400 });
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml'];
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        { success: false, error: 'Only JPEG, PNG, WebP, SVG, AVIF, and GIF images are accepted.' },
        { status: 400 }
      );
    }
    const maxSize = 8 * 1024 * 1024;
    if (file.size > maxSize) {
      return NextResponse.json({ success: false, error: 'File too large. Maximum allowed size is 8 MB.' }, { status: 400 });
    }

    // Resolve the target folder in the Image Manager
    const folderRaw = ((formData.get('folder') as string) || 'products').trim();
    const mapped = LEGACY_FOLDERS[folderRaw] || folderRaw;
    const folder = (await resolveFolder(mapped)) || (await getFolderBySlug('products'));
    const width = mapped === 'banners' ? 1600 : mapped === 'brands' ? 400 : 1000;

    const bytes = Buffer.from(await file.arrayBuffer());
    const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    let output = bytes;
    let outWidth: number | null = null;
    let outHeight: number | null = null;
    if (!isSvg) {
      output = await sharp(bytes, { animated: false })
        .resize({ width, withoutEnlargement: true, fit: 'inside' })
        .webp({ quality: 82 })
        .toBuffer();
      const meta = await sharp(output).metadata();
      outWidth = meta.width ?? null;
      outHeight = meta.height ?? null;
    }
    const outputType = isSvg ? 'image/svg+xml' : 'image/webp';

    const stored = await storeMediaFile({
      folderId: folder ? folder.id : null,
      filename: file.name || `upload-${Date.now()}`,
      mimeType: outputType,
      buffer: output,
      width: outWidth,
      height: outHeight,
    });

    return NextResponse.json({
      success: true,
      url: stored.url,
      id: stored.id,
      folder: folder?.slug,
      filename: file.name,
      size: output.length,
      type: outputType,
    });
  } catch (error: any) {
    console.error('Upload error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Upload failed' }, { status: 500 });
  }
}
