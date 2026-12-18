import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import { env } from "@/lib/env";
import { isHidden, isPlausibleTableName, parseComment, parseLatency, type LatencyRow, type Tags } from "@/lib/hackathon/catalog";

/**
 * Read-only access to the hackathon database (talentra_hackathon), a separate design from the app's own database.
 * It connects as talentra_explorer, a member of talentra_reader (db/schema/97_reader_role.sql): SELECT only, no
 * credentials or session tokens, read-only transactions, 5-second statement limit. Every query runs inside a
 * READ ONLY transaction with a staff user set as app.user_id, so row-level security shows what an admin would see.
 */

const globalForPool = globalThis as unknown as { hackathonPool?: Pool };

export function isConfigured() {
  return Boolean(env.HACKATHON_DATABASE_URL);
}

function pool(): Pool {
  if (!env.HACKATHON_DATABASE_URL) throw new Error("HACKATHON_DATABASE_URL is not set");
  globalForPool.hackathonPool ??= new Pool({ connectionString: env.HACKATHON_DATABASE_URL, max: 3, idleTimeoutMillis: 30_000 });
  return globalForPool.hackathonPool;
}

async function readOnly<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(
      `SELECT set_config('app.user_id', coalesce((SELECT min(ur.user_account_id)::text FROM user_role ur
         JOIN platform_role pr ON pr.id = ur.platform_role_id
        WHERE ur.revoked_at IS NULL AND pr.code IN ('super_admin', 'admin')), ''), true)`,
    );
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export type TableInfo = {
  name: string;
  module: string;
  description: string;
  tags: Tags;
  rows: number;
  bytes: number;
  partitioned: boolean;
  rls: boolean;
};

export type Overview = {
  databaseBytes: number;
  tables: TableInfo[];
  foreignKeys: number;
  checks: number;
  policies: number;
};

export async function getOverview(): Promise<Overview> {
  return readOnly(async (c) => {
    const { rows } = await c.query<{
      name: string; comment: string | null; partitioned: boolean; rls: boolean; rows: string; bytes: string;
    }>(`
      SELECT t.relname AS name, obj_description(t.oid, 'pg_class') AS comment, t.relkind = 'p' AS partitioned,
             t.relrowsecurity AS rls,
             greatest(sum(greatest(x.reltuples, 0)), 0)::bigint AS rows,
             sum(pg_total_relation_size(x.oid))::bigint AS bytes
        FROM pg_class t
        JOIN LATERAL (SELECT t.oid, t.reltuples
                      UNION ALL
                      SELECT p.oid, p.reltuples FROM pg_partition_tree(t.oid) pt JOIN pg_class p ON p.oid = pt.relid
                       WHERE pt.relid <> t.oid) x ON true
       WHERE t.relnamespace = 'public'::regnamespace AND t.relkind IN ('r', 'p') AND NOT t.relispartition
       GROUP BY t.oid, t.relname, t.relkind, t.relrowsecurity
       ORDER BY t.relname`);
    const counts = await c.query<{ fks: string; checks: string; policies: string; size: string }>(`
      SELECT (SELECT count(*) FROM pg_constraint k JOIN pg_class r ON r.oid = k.conrelid
               WHERE k.contype = 'f' AND r.relnamespace = 'public'::regnamespace AND NOT r.relispartition) AS fks,
             (SELECT count(*) FROM pg_constraint k JOIN pg_class r ON r.oid = k.conrelid
               WHERE k.contype = 'c' AND r.relnamespace = 'public'::regnamespace AND NOT r.relispartition) AS checks,
             (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') AS policies,
             pg_database_size(current_database()) AS size`);
    return {
      databaseBytes: Number(counts.rows[0].size),
      foreignKeys: Number(counts.rows[0].fks),
      checks: Number(counts.rows[0].checks),
      policies: Number(counts.rows[0].policies),
      tables: rows.map((r) => {
        const { text, tags } = parseComment(r.comment);
        return {
          name: r.name,
          module: tags.module ?? "—",
          description: text,
          tags,
          rows: Number(r.rows),
          bytes: Number(r.bytes),
          partitioned: r.partitioned,
          rls: r.rls,
        };
      }),
    };
  });
}

export type ColumnInfo = {
  name: string;
  type: string;
  notNull: boolean;
  description: string;
  tags: Tags;
  hidden: boolean;
  references: string | null;
};

export type TableDetail = {
  table: TableInfo;
  columns: ColumnInfo[];
  sample: Record<string, unknown>[];
  sampleError: string | null;
};

/** Returns null when the name is not a table of the hackathon schema. */
export async function getTable(name: string): Promise<TableDetail | null> {
  if (!isPlausibleTableName(name)) return null;
  const overview = await getOverview();
  const table = overview.tables.find((t) => t.name === name);
  if (!table) return null;
  return readOnly(async (c) => {
    const cols = await c.query<{ name: string; type: string; not_null: boolean; comment: string | null; references: string | null }>(`
      SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
             col_description(a.attrelid, a.attnum) AS comment,
             (SELECT confrelid::regclass::text FROM pg_constraint k
               WHERE k.conrelid = a.attrelid AND k.contype = 'f' AND k.conkey = ARRAY[a.attnum] LIMIT 1) AS references
        FROM pg_attribute a
       WHERE a.attrelid = to_regclass(format('public.%I', $1::text)) AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY a.attnum`, [name]);
    const columns: ColumnInfo[] = cols.rows.map((r) => {
      const { text, tags } = parseComment(r.comment);
      return { name: r.name, type: r.type, notNull: r.not_null, description: text, tags, hidden: isHidden(tags), references: r.references };
    });
    let sample: Record<string, unknown>[] = [];
    let sampleError: string | null = null;
    try {
      // Only the names of visible columns are selected, so hidden values never leave the database.
      const visible = columns.filter((col) => !col.hidden).map((col) => col.name);
      if (visible.length > 0) {
        const { rows: [{ sql }] } = await c.query<{ sql: string }>(
          `SELECT format('SELECT %s FROM %I LIMIT 10', (SELECT string_agg(quote_ident(x), ', ') FROM unnest($2::text[]) x), $1::text) AS sql`,
          [name, visible],
        );
        sample = (await c.query(sql)).rows;
      }
    } catch (e) {
      // Tables the reader may not read (credentials and sessions) land here.
      sampleError = (e as { code?: string }).code === "42501" ? "Rows of this table are not readable from the explorer." : "Sample rows could not be read.";
      await c.query("ROLLBACK").catch(() => {});
      await c.query("BEGIN READ ONLY");
    }
    return { table, columns, sample, sampleError };
  });
}

const EVIDENCE = path.join(process.cwd(), "docs", "ddd", "evidence", "query-latency.md");

/** Benchmark results recorded by db/perf/bench.py, or an empty list if the evidence file is not present. */
export async function getLatency(): Promise<{ rows: LatencyRow[]; measured: string | null }> {
  try {
    const md = await readFile(EVIDENCE, "utf8");
    const measured = /Measured (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(md)?.[1] ?? null;
    return { rows: parseLatency(md), measured };
  } catch {
    return { rows: [], measured: null };
  }
}
