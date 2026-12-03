import { Pool, PoolClient, types } from 'pg';

// PostgreSQL returns int8 (COUNT(*), bigint) as string; mysql2 returned numbers.
types.setTypeParser(20, (v: string) => parseInt(v, 10));
// numeric/decimal: keep as string — mysql2 also returned DECIMAL as string.

declare global {
  // eslint-disable-next-line no-var
  var _pgPool: Pool | undefined;
}

function createPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (url) {
    return new Pool({ connectionString: url, max: 10, keepAlive: true });
  }
  return new Pool({
    host: process.env.PGHOST || '127.0.0.1',
    port: parseInt(process.env.PGPORT || '5432'),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE || 'corenix_db',
    max: 10,
    keepAlive: true,
    ...(process.env.PGSSL === 'true'
      ? { ssl: { rejectUnauthorized: false } }
      : {}),
  });
}

const pool: Pool = global._pgPool || createPool();

// Always memoize the pool on the global so warm serverless instances and
// module reloads share one pool instead of leaking new pools per load.
global._pgPool = pool;

export default pool;

// ---------------------------------------------------------------------------
// MySQL compatibility layer
// The app was written for mysql2: `?` placeholders, backtick identifiers,
// and OkPacket results ({ insertId, affectedRows }). The helpers below keep
// that contract on top of node-postgres so call sites did not have to change.
// ---------------------------------------------------------------------------

/** Translate MySQL-flavoured SQL to PostgreSQL: ? -> $n, `ident` -> "ident". */
function translateSql(sql: string): string {
  let out = '';
  let n = 0;
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inStr) {
      out += ch;
      if (ch === "'") {
        if (sql[i + 1] === "'") {
          out += "'";
          i++;
        } else {
          inStr = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inStr = true;
      out += ch;
    } else if (ch === '`') {
      out += '"';
    } else if (ch === '?') {
      n += 1;
      out += '$' + n;
    } else {
      out += ch;
    }
  }
  return out;
}

/** mysql2 accepted undefined/boolean params; node-postgres does not. */
function sanitizeParams(params: any[]): any[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (
      p !== null &&
      typeof p === 'object' &&
      !(p instanceof Date) &&
      !Buffer.isBuffer(p) &&
      !Array.isArray(p)
    ) {
      return JSON.stringify(p);
    }
    return p;
  });
}

// Cache of tables that have an `id` column, for INSERT ... RETURNING id.
let idTablesCache: Set<string> | null = null;
async function tableHasId(table: string): Promise<boolean> {
  if (!idTablesCache) {
    const res = await pool.query(
      `SELECT table_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'id'`
    );
    idTablesCache = new Set(res.rows.map((r: any) => r.table_name));
  }
  return idTablesCache.has(table);
}

type Runner = Pick<Pool, 'query'> | PoolClient;

async function runTranslated(runner: Runner, sql: string, params: any[] = []) {
  const verb = sql.trim().split(/\s+/)[0]?.toUpperCase() || '';
  let text = translateSql(sql);
  const values = sanitizeParams(params);

  if (verb === 'INSERT') {
    const m = text.match(/INSERT\s+INTO\s+"?([A-Za-z0-9_]+)"?/i);
    const table = m?.[1]?.toLowerCase();
    if (table && !/RETURNING/i.test(text) && (await tableHasId(table))) {
      text += ' RETURNING "id"';
    }
    const res: any = await runner.query(text, values);
    return {
      insertId: res.rows?.[0]?.id ?? 0,
      affectedRows: res.rowCount ?? 0,
    };
  }
  if (verb === 'UPDATE' || verb === 'DELETE') {
    const res: any = await runner.query(text, values);
    return { insertId: 0, affectedRows: res.rowCount ?? 0 };
  }
  const res: any = await runner.query(text, values);
  return res.rows;
}

export async function query<T = any>(sql: string, params: any[] = []): Promise<T> {
  try {
    const result = await runTranslated(pool, sql, params);
    return result as T;
  } catch (error: any) {
    console.error('Database query error:', error?.message || error);
    // If database connection is down, return empty array for SELECT queries to avoid SSR 500 crash
    if (sql.trim().toUpperCase().startsWith('SELECT')) {
      return [] as unknown as T;
    }
    throw error;
  }
}

export async function queryOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
  try {
    const rows = await query<any[]>(sql, params);
    if (rows && rows.length > 0) {
      return rows[0] as T;
    }
    return null;
  } catch (error: any) {
    console.error('Database queryOne error:', error?.message || error);
    return null;
  }
}

/** A mysql2-shaped connection wrapper around a pg client (for transactions). */
function wrapClient(client: PoolClient) {
  return {
    query: async <T = any>(sql: string, params: any[] = []): Promise<[T, any]> => {
      const result = await runTranslated(client, sql, params);
      // mysql2 resolves [result, fields]; callers destructure the first item.
      return [result as T, undefined];
    },
    execute: async <T = any>(sql: string, params: any[] = []): Promise<[T, any]> => {
      const result = await runTranslated(client, sql, params);
      return [result as T, undefined];
    },
    beginTransaction: async () => {
      await client.query('BEGIN');
    },
    commit: async () => {
      await client.query('COMMIT');
    },
    rollback: async () => {
      await client.query('ROLLBACK');
    },
    release: () => client.release(),
  };
}

export type DbConnection = ReturnType<typeof wrapClient>;

export async function getConnection(): Promise<DbConnection> {
  const client = await pool.connect();
  return wrapClient(client);
}

export async function withTransaction<T>(
  callback: (connection: DbConnection) => Promise<T>
): Promise<T> {
  const connection = await getConnection();
  await connection.beginTransaction();
  try {
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
