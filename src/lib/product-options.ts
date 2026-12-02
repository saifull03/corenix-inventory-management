import { query, withTransaction } from './db';

export interface ProductOptionValueInput {
  label: string;
  price_adjustment: number;
  quantity?: number | null;
  sku_suffix?: string | null;
  image_url?: string | null;
}

export interface ProductOptionGroupInput {
  name: string;
  is_required: boolean;
  values: ProductOptionValueInput[];
}

export interface ProductOptionValue extends ProductOptionValueInput {
  id: number;
}

export interface ProductOptionGroup extends Omit<ProductOptionGroupInput, 'values'> {
  id: number;
  values: ProductOptionValue[];
}

let ensured = false;

export async function ensureProductOptionsTables(): Promise<void> {
  if (ensured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS product_options (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      is_required SMALLINT NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
  await query(`
    CREATE TABLE IF NOT EXISTS product_option_values (
      id SERIAL PRIMARY KEY,
      option_id INTEGER NOT NULL REFERENCES product_options(id) ON DELETE CASCADE,
      label VARCHAR(100) NOT NULL,
      price_adjustment NUMERIC(12,2) NOT NULL DEFAULT 0,
      sku_suffix VARCHAR(50),
      image_url VARCHAR(500),
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
  await query(`CREATE INDEX IF NOT EXISTS idx_product_options_product ON product_options(product_id)`);
  await query(`CREATE INDEX IF NOT EXISTS idx_product_option_values_option ON product_option_values(option_id)`);
  await query(`ALTER TABLE product_option_values ADD COLUMN IF NOT EXISTS quantity INTEGER`);
  // image_url holds uploaded images as data URLs, which exceed VARCHAR(500)
  await query(`ALTER TABLE product_option_values ALTER COLUMN image_url TYPE TEXT`);
  await query(`
    CREATE TABLE IF NOT EXISTS option_library_groups (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL UNIQUE,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
  await query(`
    CREATE TABLE IF NOT EXISTS option_library_values (
      id SERIAL PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES option_library_groups(id) ON DELETE CASCADE,
      label VARCHAR(100) NOT NULL,
      image_url VARCHAR(500),
      is_visible SMALLINT NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (group_id, label)
    )`);
  await query(`ALTER TABLE option_library_values ALTER COLUMN image_url TYPE TEXT`);
  ensured = true;
}

export async function getProductOptions(productId: number): Promise<ProductOptionGroup[]> {
  await ensureProductOptionsTables();
  const groups = await query<any[]>(
    `SELECT id, name, is_required FROM product_options WHERE product_id = ? ORDER BY display_order ASC, id ASC`,
    [productId]
  );
  if (!groups.length) return [];
  const ids = groups.map((g) => Number(g.id));
  const values = await query<any[]>(
    `SELECT id, option_id, label, price_adjustment, quantity, sku_suffix, image_url
     FROM product_option_values WHERE option_id IN (${ids.map(() => '?').join(',')})
     ORDER BY display_order ASC, id ASC`,
    ids
  );
  const byOption = new Map<number, ProductOptionValue[]>();
  for (const v of values) {
    const key = Number(v.option_id);
    if (!byOption.has(key)) byOption.set(key, []);
    byOption.get(key)!.push({
      id: Number(v.id),
      label: v.label,
      price_adjustment: Number(v.price_adjustment) || 0,
      quantity: v.quantity === null || v.quantity === undefined ? null : Number(v.quantity),
      sku_suffix: v.sku_suffix ?? null,
      image_url: v.image_url ?? null,
    });
  }
  return groups.map((g) => ({
    id: Number(g.id),
    name: g.name,
    is_required: Number(g.is_required) === 1,
    values: byOption.get(Number(g.id)) || [],
  }));
}

function cleanText(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max);
}

function cleanImageUrl(v: unknown): string | null {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  // Uploaded images are stored as compact data URLs (the hosted filesystem
  // is read-only, so files cannot be saved server-side) — allow them larger.
  if (raw.startsWith('data:image/')) {
    return raw.length <= 1000000 ? raw : null;
  }
  const s = raw.slice(0, 500);
  if (s.startsWith('https://') || s.startsWith('http://') || s.startsWith('/')) return s;
  return null;
}

export function validateProductOptions(input: unknown): { ok: true; groups: ProductOptionGroupInput[] } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, groups: [] };
  if (!Array.isArray(input)) return { ok: false, error: 'Options must be a list' };
  if (input.length > 10) return { ok: false, error: 'A product can have at most 10 option groups' };
  const groups: ProductOptionGroupInput[] = [];
  for (const g of input) {
    const name = cleanText(g?.name, 100);
    if (!name) return { ok: false, error: 'Every option group needs a name (e.g. Color)' };
    const rawValues = Array.isArray(g?.values) ? g.values : [];
    if (rawValues.length > 50) return { ok: false, error: `Option "${name}" has too many values (max 50)` };
    const values: ProductOptionValueInput[] = [];
    for (const v of rawValues) {
      const label = cleanText(v?.label, 100);
      if (!label) return { ok: false, error: `Every value in option "${name}" needs a label` };
      const adj = Number(v?.price_adjustment);
      if (!isFinite(adj) || Math.abs(adj) > 10000000) {
        return { ok: false, error: `Invalid price adjustment for "${label}" in option "${name}"` };
      }
      let quantity: number | null = null;
      if (v?.quantity !== null && v?.quantity !== undefined && v?.quantity !== '') {
        const q = Number(v.quantity);
        if (!isFinite(q) || q < 0 || Math.floor(q) !== q || q > 1000000) {
          return { ok: false, error: `Invalid quantity for "${label}" in option "${name}"` };
        }
        quantity = q;
      }
      values.push({
        label,
        price_adjustment: Math.round(adj * 100) / 100,
        quantity,
        sku_suffix: cleanText(v?.sku_suffix, 50) || null,
        image_url: cleanImageUrl(v?.image_url),
      });
    }
    if (values.length === 0) return { ok: false, error: `Option "${name}" needs at least one value` };
    groups.push({ name, is_required: g?.is_required === false ? false : true, values });
  }
  return { ok: true, groups };
}

export async function replaceProductOptions(productId: number, groups: ProductOptionGroupInput[]): Promise<void> {
  await ensureProductOptionsTables();
  await withTransaction(async (conn) => {
    await conn.query(`DELETE FROM product_options WHERE product_id = ?`, [productId]);
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const [inserted]: any = await conn.query(
        `INSERT INTO product_options (product_id, name, is_required, display_order) VALUES (?, ?, ?, ?)`,
        [productId, g.name, g.is_required ? 1 : 0, gi]
      );
      const optionId = inserted.insertId;
      for (let vi = 0; vi < g.values.length; vi++) {
        const v = g.values[vi];
        await conn.query(
          `INSERT INTO product_option_values (option_id, label, price_adjustment, quantity, sku_suffix, image_url, display_order) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [optionId, v.label, v.price_adjustment, v.quantity ?? null, v.sku_suffix, v.image_url, vi]
        );
      }
    }
  });
}

// ─── Global option library (Catalog → Product Options) ──────────────────────
// The master lists (Color, Switch, Type ...) created once in the dashboard.
// On a product, the admin ticks which library values apply; ticked values
// become that product's options / variation rows.

export interface OptionLibraryValue {
  id: number;
  label: string;
  image_url: string | null;
  is_visible: boolean;
}

export interface OptionLibraryGroup {
  id: number;
  name: string;
  values: OptionLibraryValue[];
}

export interface OptionLibraryValueInput {
  label: string;
  image_url?: string | null;
  is_visible: boolean;
}

export interface OptionLibraryGroupInput {
  name: string;
  values: OptionLibraryValueInput[];
}

export async function getOptionLibrary(): Promise<OptionLibraryGroup[]> {
  await ensureProductOptionsTables();
  const groups = await query<any[]>(
    `SELECT id, name FROM option_library_groups ORDER BY display_order ASC, id ASC`
  );
  if (!groups.length) return [];
  const ids = groups.map((g) => Number(g.id));
  const values = await query<any[]>(
    `SELECT id, group_id, label, image_url, is_visible FROM option_library_values
     WHERE group_id IN (${ids.map(() => '?').join(',')}) ORDER BY display_order ASC, id ASC`,
    ids
  );
  const byGroup = new Map<number, OptionLibraryValue[]>();
  for (const v of values) {
    const key = Number(v.group_id);
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key)!.push({
      id: Number(v.id),
      label: v.label,
      image_url: v.image_url ?? null,
      is_visible: Number(v.is_visible) === 1,
    });
  }
  return groups.map((g) => ({
    id: Number(g.id),
    name: g.name,
    values: byGroup.get(Number(g.id)) || [],
  }));
}

export function validateOptionLibrary(input: unknown): { ok: true; groups: OptionLibraryGroupInput[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: 'Library must be a list of option groups' };
  if (input.length > 20) return { ok: false, error: 'Too many option groups (max 20)' };
  const groups: OptionLibraryGroupInput[] = [];
  const seenGroups = new Set<string>();
  for (const g of input) {
    const name = cleanText(g?.name, 100);
    if (!name) return { ok: false, error: 'Every option group needs a name' };
    const gKey = name.toLowerCase();
    if (seenGroups.has(gKey)) return { ok: false, error: `Duplicate option group "${name}"` };
    seenGroups.add(gKey);
    const rawValues = Array.isArray(g?.values) ? g.values : [];
    if (rawValues.length > 200) return { ok: false, error: `Option "${name}" has too many values (max 200)` };
    const values: OptionLibraryValueInput[] = [];
    const seenLabels = new Set<string>();
    for (const v of rawValues) {
      const label = cleanText(v?.label, 100);
      if (!label) return { ok: false, error: `Every value in "${name}" needs a label` };
      const lKey = label.toLowerCase();
      if (seenLabels.has(lKey)) return { ok: false, error: `Duplicate value "${label}" in option "${name}"` };
      seenLabels.add(lKey);
      values.push({
        label,
        image_url: cleanImageUrl(v?.image_url),
        is_visible: v?.is_visible === false ? false : true,
      });
    }
    groups.push({ name, values });
  }
  return { ok: true, groups };
}

export async function replaceOptionLibrary(groups: OptionLibraryGroupInput[]): Promise<void> {
  await ensureProductOptionsTables();
  await withTransaction(async (conn) => {
    await conn.query(`DELETE FROM option_library_groups`, []);
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const [inserted]: any = await conn.query(
        `INSERT INTO option_library_groups (name, display_order) VALUES (?, ?)`,
        [g.name, gi]
      );
      const groupId = inserted.insertId;
      for (let vi = 0; vi < g.values.length; vi++) {
        const v = g.values[vi];
        await conn.query(
          `INSERT INTO option_library_values (group_id, label, image_url, is_visible, display_order) VALUES (?, ?, ?, ?, ?)`,
          [groupId, v.label, v.image_url, v.is_visible ? 1 : 0, vi]
        );
      }
    }
  });
}
