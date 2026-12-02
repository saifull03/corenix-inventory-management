import { query } from '@/lib/db';

// Image Manager storage. Uploaded images live in the database (media_files)
// organized into folders (media_folders) that mirror the category tree —
// the OpenCart-style folder system. Files are served publicly through
// /api/media/<id>, so the URL works anywhere an image URL is accepted.

export interface MediaFolder {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
  is_system: number;
  file_count?: number;
  child_count?: number;
}

export async function getFolderBySlug(slug: string): Promise<MediaFolder | null> {
  const rows = await query<any[]>(`SELECT * FROM media_folders WHERE slug = ?`, [slug]);
  return rows && rows.length ? rows[0] : null;
}

export async function getFolderById(id: number): Promise<MediaFolder | null> {
  const rows = await query<any[]>(`SELECT * FROM media_folders WHERE id = ?`, [id]);
  return rows && rows.length ? rows[0] : null;
}

export async function storeMediaFile(opts: {
  folderId: number | null;
  filename: string;
  mimeType: string;
  buffer: Buffer;
  width?: number | null;
  height?: number | null;
}): Promise<{ id: number; url: string }> {
  const res: any = await query(
    `INSERT INTO media_files (folder_id, filename, mime_type, size_bytes, width, height, data_base64)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.folderId,
      opts.filename.slice(0, 255),
      opts.mimeType,
      opts.buffer.length,
      opts.width ?? null,
      opts.height ?? null,
      opts.buffer.toString('base64'),
    ]
  );
  const id = (res as any).insertId;
  return { id, url: `/api/media/${id}` };
}

export async function getMediaFile(id: number) {
  const rows = await query<any[]>(
    `SELECT id, filename, mime_type, data_base64 FROM media_files WHERE id = ?`,
    [id]
  );
  return rows && rows.length ? rows[0] : null;
}

export async function listMedia(folderId: number | null, search: string, page: number, perPage = 24) {
  const folders = await query<any[]>(
    `SELECT f.*,
            (SELECT COUNT(*) FROM media_files mf WHERE mf.folder_id = f.id) AS file_count,
            (SELECT COUNT(*) FROM media_folders cf WHERE cf.parent_id = f.id) AS child_count
     FROM media_folders f
     WHERE ${folderId === null ? 'f.parent_id IS NULL' : 'f.parent_id = ?'}
     ORDER BY f.name ASC`,
    folderId === null ? [] : [folderId]
  );

  const where = folderId === null ? 'folder_id IS NULL' : 'folder_id = ?';
  const params: any[] = folderId === null ? [] : [folderId];
  let searchClause = '';
  if (search) {
    searchClause = ' AND filename ILIKE ?';
    params.push(`%${search}%`);
  }
  const countRows = await query<any[]>(`SELECT COUNT(*) AS c FROM media_files WHERE ${where}${searchClause}`, params);
  const total = Number(countRows?.[0]?.c || 0);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(Math.max(1, page), pages);
  const files = await query<any[]>(
    `SELECT id, folder_id, filename, mime_type, size_bytes, width, height, created_at
     FROM media_files
     WHERE ${where}${searchClause}
     ORDER BY id DESC
     LIMIT ${perPage} OFFSET ${(safePage - 1) * perPage}`,
    params
  );
  return {
    folders: (folders || []).map((f) => ({ ...f, file_count: Number(f.file_count), child_count: Number(f.child_count) })),
    files: files || [],
    total,
    page: safePage,
    pages,
  };
}

export async function folderBreadcrumb(folderId: number | null): Promise<MediaFolder[]> {
  const chain: MediaFolder[] = [];
  let current = folderId ? await getFolderById(folderId) : null;
  while (current) {
    chain.unshift(current);
    current = current.parent_id ? await getFolderById(current.parent_id) : null;
  }
  return chain;
}

export async function createMediaFolder(name: string, parentId: number | null) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'folder';
  let slug = base;
  let n = 2;
  while (await getFolderBySlug(slug)) {
    slug = `${base}-${n++}`;
  }
  const res: any = await query(
    `INSERT INTO media_folders (name, slug, parent_id, is_system) VALUES (?, ?, ?, 0)`,
    [name.slice(0, 150), slug, parentId]
  );
  return { id: (res as any).insertId, slug };
}

export async function deleteMediaFile(id: number) {
  await query(`DELETE FROM media_files WHERE id = ?`, [id]);
}

export async function deleteMediaFolder(id: number): Promise<'deleted' | 'not_empty' | 'not_found'> {
  const folder = await getFolderById(id);
  if (!folder) return 'not_found';
  const files = await query<any[]>(`SELECT COUNT(*) AS c FROM media_files WHERE folder_id = ?`, [id]);
  const children = await query<any[]>(`SELECT COUNT(*) AS c FROM media_folders WHERE parent_id = ?`, [id]);
  if (Number(files?.[0]?.c || 0) > 0 || Number(children?.[0]?.c || 0) > 0) return 'not_empty';
  await query(`DELETE FROM media_folders WHERE id = ?`, [id]);
  return 'deleted';
}

// Global jump search across the whole library: matching folders (with
// their full path) and matching files (with their folder path), regardless
// of the folder currently open.
export async function searchMedia(search: string, page: number, perPage = 24) {
  const like = `%${search}%`;
  const folderRows = await query<any[]>(
    `SELECT * FROM media_folders WHERE name ILIKE ? ORDER BY name ASC LIMIT 60`,
    [like]
  );
  const allFolders = await query<any[]>(`SELECT id, name, parent_id FROM media_folders`);
  const byId = new Map<number, any>((allFolders || []).map((f) => [f.id, f]));
  const pathOf = (f: any): string => {
    const parts = [f.name];
    let cur = f;
    while (cur.parent_id && byId.get(cur.parent_id)) {
      cur = byId.get(cur.parent_id);
      parts.unshift(cur.name);
    }
    return parts.join(' / ');
  };
  const folders = (folderRows || []).map((f) => ({ ...f, path: pathOf(f) }));

  const countRows = await query<any[]>(`SELECT COUNT(*) AS c FROM media_files WHERE filename ILIKE ?`, [like]);
  const total = Number(countRows?.[0]?.c || 0);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(Math.max(1, page), pages);
  const fileRows = await query<any[]>(
    `SELECT id, folder_id, filename, mime_type, size_bytes, width, height, created_at
     FROM media_files WHERE filename ILIKE ?
     ORDER BY id DESC LIMIT ${perPage} OFFSET ${(safePage - 1) * perPage}`,
    [like]
  );
  const files = (fileRows || []).map((f) => ({
    ...f,
    folder_name: f.folder_id ? byId.get(f.folder_id)?.name || '' : '',
    folder_path: f.folder_id && byId.get(f.folder_id) ? pathOf(byId.get(f.folder_id)) : 'Image Manager',
  }));
  return { folders, files, total, page: safePage, pages };
}
