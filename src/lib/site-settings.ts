import { query, queryOne } from '@/lib/db';

// Central site settings (site_settings key/value table). The company name
// lives here exactly once — change it in Admin → Site Settings and the whole
// storefront (titles, SEO metadata, schema, navbar, footer, POS receipts)
// follows. Falls back to the built-in default when the table is unreachable.
export const DEFAULT_SITE_NAME = 'CORENIX';

let ensured = false;
export async function ensureSettingsTable(): Promise<void> {
  if (ensured) return;
  await query(
    `CREATE TABLE IF NOT EXISTS site_settings (
       key VARCHAR(80) PRIMARY KEY,
       value TEXT,
       updated_at TIMESTAMP NOT NULL DEFAULT NOW()
     )`
  );
  await query(
    `INSERT INTO site_settings (key, value) VALUES ('site_name', ?) ON CONFLICT (key) DO NOTHING`,
    [DEFAULT_SITE_NAME]
  ).catch(() => undefined);
  ensured = true;
}

// Small per-instance cache so a rename propagates within ~30s everywhere
// without a database hit on every render.
let cache: { name: string; at: number } | null = null;
const TTL_MS = 30_000;

export async function getSiteName(): Promise<string> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.name;
  try {
    await ensureSettingsTable();
    const row = await queryOne<{ value: string }>(
      `SELECT value FROM site_settings WHERE key = 'site_name'`
    );
    const name = (row?.value || '').trim() || DEFAULT_SITE_NAME;
    cache = { name, at: Date.now() };
    return name;
  } catch {
    return cache?.name || DEFAULT_SITE_NAME;
  }
}

export function invalidateSiteNameCache() {
  cache = null;
}

export async function setSiteName(name: string): Promise<void> {
  await ensureSettingsTable();
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ('site_name', ?, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [name]
  );
  invalidateSiteNameCache();
}
