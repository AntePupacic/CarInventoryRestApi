import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, PoolClient, QueryResult, types } from 'pg';

// bigint (COUNT/SUM) i numeric vraćaju se kao broj, timestamp kao tekst 'YYYY-MM-DD HH:MM:SS' (kao u SQLite verziji)
types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
types.setTypeParser(1114, (v) => v);

export interface RunResult {
  rowCount: number;
  rows: any[];
  /** id umetnutog retka (INSERT ... RETURNING *), kao lastInsertRowid u SQLite */
  lastInsertRowid: number | null;
}

/**
 * Pretvara SQLite stil parametara (?) u PostgreSQL ($1, $2…), preskačući '?' unutar
 * navodnika i komentara. Tako upiti ostaju gotovo isti kao u izvornom db.js.
 */
export function toPg(sql: string): string {
  let out = '';
  let n = 0;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const end = sql.indexOf(ch, i + 1);
      const stop = end === -1 ? sql.length : end + 1;
      out += sql.slice(i, stop);
      i = stop - 1;
    } else if (ch === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? sql.length : end;
      out += sql.slice(i, stop);
      i = stop - 1;
    } else if (ch === '?') {
      out += `$${++n}`;
    } else {
      out += ch;
    }
  }
  return out;
}

// isto kao norm() u db.js: undefined/'' -> NULL, boolean -> 1/0
const norm = (args: unknown[]) =>
  args.map((v) => (v === undefined || v === '' ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool: Pool;
  private readonly als = new AsyncLocalStorage<PoolClient>();

  constructor(config: ConfigService) {
    this.pool = new Pool({
      host: config.get('PGHOST', 'localhost'),
      port: Number(config.get('PGPORT', 5432)),
      database: config.get('PGDATABASE', 'car_inventory'),
      user: config.get('PGUSER', 'postgres'),
      password: config.get('PGPASSWORD'),
      max: 10,
    });
    this.pool.on('error', (e) => this.logger.error(e.message));
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  private client() {
    return this.als.getStore() ?? this.pool;
  }

  async query(sql: string, ...params: unknown[]): Promise<QueryResult> {
    return this.client().query(toPg(sql), norm(params));
  }

  async all<T = any>(sql: string, ...params: unknown[]): Promise<T[]> {
    return (await this.query(sql, ...params)).rows as T[];
  }

  async get<T = any>(sql: string, ...params: unknown[]): Promise<T | undefined> {
    return (await this.query(sql, ...params)).rows[0] as T | undefined;
  }

  /** INSERT/UPDATE/DELETE. INSERT bez RETURNING automatski dobiva RETURNING * radi lastInsertRowid. */
  async run(sql: string, ...params: unknown[]): Promise<RunResult> {
    let q = sql;
    if (/^\s*INSERT\b/i.test(q) && !/\bRETURNING\b/i.test(q)) q = `${q.trimEnd().replace(/;$/, '')} RETURNING *`;
    const r = await this.query(q, ...params);
    const first = r.rows?.[0];
    return { rowCount: r.rowCount ?? 0, rows: r.rows, lastInsertRowid: first && first.id !== undefined ? Number(first.id) : null };
  }

  /** Izvodi više naredbi odjednom (bez parametara) – npr. shema. */
  async exec(sql: string) {
    await this.client().query(sql);
  }

  /** Transakcija; ugniježđeni pozivi koriste istu transakciju. */
  async tx<T>(fn: () => Promise<T>): Promise<T> {
    if (this.als.getStore()) return fn();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await this.als.run(client, fn);
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }
}

export const id = (r: RunResult) => Number(r.lastInsertRowid);
