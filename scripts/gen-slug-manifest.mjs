// Generates src/product-slugs.ts — the published product slugs the
// middleware uses to route /<slug> product URLs to the edge-cached static
// product route (/p/<slug>). Runs automatically before every build via
// the "prebuild" npm script. If the database is unreachable it keeps the
// committed manifest — the build never fails over this, and any product
// missing from the manifest is simply served by the dynamic /[slug]
// route until the next build.
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const out = fileURLToPath(new URL('../src/product-slugs.ts', import.meta.url));
const url = process.env.DATABASE_URL;

if (!url) {
  console.log('[slug-manifest] DATABASE_URL not set — keeping committed manifest');
  process.exit(0);
}

try {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const { rows } = await pool.query(
    `SELECT slug FROM products WHERE status = 'published' ORDER BY slug`
  );
  await pool.end();
  const slugs = [...new Set(rows.map((r) => r.slug))];
  const body =
    '// Generated at build time by scripts/gen-slug-manifest.mjs — do not edit by hand.\n' +
    '// Published product slugs: the middleware rewrites /<slug> for these to\n' +
    '// the edge-cached static product route /p/<slug>.\n' +
    'const productSlugs: string[] = [\n' +
    slugs.map((s) => `  ${JSON.stringify(s)},`).join('\n') +
    '\n];\n\nexport default productSlugs;\n';
  writeFileSync(out, body);
  console.log(`[slug-manifest] wrote ${slugs.length} product slugs`);
} catch (e) {
  console.error('[slug-manifest] generation failed, keeping committed manifest:', e.message);
  if (!existsSync(out)) {
    writeFileSync(out, 'const productSlugs: string[] = [];\n\nexport default productSlugs;\n');
  }
  process.exit(0);
}
