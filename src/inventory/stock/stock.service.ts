import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { DONOR_CATEGORY, fold, MOVEMENT_TYPES, NORM_SQL, strip, SUBTREE } from '../../database/sql';
import { CategoriesService } from '../categories/categories.service';

export interface MovementFilter {
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD (uključivo)
  type?: string;
  partId?: number;
  categoryId?: number;
  q?: string;
  limit?: number;
  offset?: number;
}

const MOVEMENT_COLS = `s.id, s.part_id, s.type, s.delta, s.qty_after, s.unit_price, s.note, s.username, s.created_at,
  COALESCE(p.article_no, s.article_no) AS article_no, COALESCE(p.name, s.part_name) AS part_name,
  COALESCE(m.name, s.manufacturer_name) AS manufacturer_name, p.category_id, p.quantity AS current_quantity,
  (s.part_id IS NULL) AS deleted`;

// ================= ZALIHA I POVIJEST ZALIHE =================
@Injectable()
export class StockService {
  constructor(private readonly db: DatabaseService, private readonly categories: CategoriesService) {}

  /** Bilježi promjenu; poziva se NAKON što je količina dijela već promijenjena (unutar iste transakcije) */
  async addMovement(partId: number, delta: number, type: string, note: string | null | undefined, username: string | null) {
    const p = await this.db.get(`SELECT p.quantity, p.price, p.article_no, p.name, m.name AS manufacturer_name
      FROM parts p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id WHERE p.id = ?`, partId);
    await this.db.run(`INSERT INTO stock_movements (part_id, type, delta, qty_after, unit_price, note, username, article_no, part_name, manufacturer_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, partId, type, delta, p.quantity, p.price, note?.trim() || null, username,
    p.article_no, p.name, p.manufacturer_name);
  }

  /** Vozilo za dijelove je uvijek jedan komad: količina smije biti samo 1 (na stanju) ili 0 (prodano/rastavljeno) */
  async assertDonorQuantity(categoryId: number, quantity: number) {
    if (quantity <= 1) return;
    const donor = await this.db.get('SELECT 1 AS x FROM categories WHERE id = ? AND parent_id IS NULL AND lower(name) = lower(?)', categoryId, DONOR_CATEGORY);
    if (donor) throw new BadRequestException('Vozilo za dijelove je uvijek jedan komad – količina može biti samo 1 (na stanju) ili 0 (prodano/rastavljeno).');
  }

  /** Ulaz (+) / izlaz (−) */
  adjustStock(partId: number, deltaIn: unknown, note: string | undefined, username: string) {
    const delta = parseInt(String(deltaIn), 10);
    if (!delta) throw new BadRequestException('Unesite količinu različitu od 0.');
    return this.db.tx(async () => {
      const p = await this.db.get('SELECT quantity, category_id FROM parts WHERE id = ? FOR UPDATE', partId);
      if (!p) throw new NotFoundException('Dio nije pronađen.');
      await this.assertDonorQuantity(p.category_id, p.quantity + delta);
      if (p.quantity + delta < 0) throw new BadRequestException(`Nedovoljna zaliha (trenutno ${p.quantity} kom).`);
      await this.db.run('UPDATE parts SET quantity = quantity + ?, updated_at = LOCALTIMESTAMP(0) WHERE id = ?', delta, partId);
      await this.addMovement(partId, delta, delta > 0 ? 'in' : 'out', note, username);
      return { quantity: p.quantity + delta };
    });
  }

  /** Inventura: upisuje se prebrojano stanje; bilježi se i kad nema razlike (potvrda stanja) */
  countStock(partId: number, countedIn: unknown, note: string | undefined, username: string) {
    const counted = parseInt(String(countedIn), 10);
    if (!Number.isInteger(counted) || counted < 0) throw new BadRequestException('Unesite prebrojanu količinu (0 ili više).');
    return this.db.tx(async () => {
      const p = await this.db.get('SELECT quantity, category_id FROM parts WHERE id = ? FOR UPDATE', partId);
      if (!p) throw new NotFoundException('Dio nije pronađen.');
      await this.assertDonorQuantity(p.category_id, counted);
      await this.db.run('UPDATE parts SET quantity = ?, updated_at = LOCALTIMESTAMP(0) WHERE id = ?', counted, partId);
      await this.addMovement(partId, counted - p.quantity, 'count', note, username);
      return { quantity: counted, difference: counted - p.quantity };
    });
  }

  private buildMovementFilter(f: MovementFilter = {}) {
    const where: string[] = [];
    const params: unknown[] = [];
    if (f.from) { where.push('s.created_at >= ?::date'); params.push(f.from); }
    if (f.to) { where.push('s.created_at < ?::date + 1'); params.push(f.to); }
    if (f.type && (MOVEMENT_TYPES as readonly string[]).includes(f.type)) { where.push('s.type = ?'); params.push(f.type); }
    if (f.partId) { where.push('s.part_id = ?'); params.push(Number(f.partId)); }
    if (f.categoryId) { where.push(`p.category_id IN (${SUBTREE})`); params.push(Number(f.categoryId)); }
    if (f.q && String(f.q).trim()) {
      const q = `%${fold(String(f.q).trim())}%`;
      where.push(`(fold(COALESCE(p.name, s.part_name)) LIKE ? OR fold(COALESCE(m.name, s.manufacturer_name)) LIKE ?
        OR fold(s.note) LIKE ? OR fold(s.username) LIKE ? OR ${NORM_SQL('COALESCE(p.article_no, s.article_no)')} LIKE ?)`);
      params.push(q, q, q, q, `%${strip(f.q)}%`);
    }
    return {
      from: 'FROM stock_movements s LEFT JOIN parts p ON p.id = s.part_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id',
      where: where.length ? `WHERE ${where.join(' AND ')}` : '',
      params,
    };
  }

  /** Popis promjena (najnovije prve) + zbrojevi za cijeli filter */
  async listStockMovements(f: MovementFilter = {}) {
    const { from, where, params } = this.buildMovementFilter(f);
    const limit = Math.min(Math.max(parseInt(String(f.limit), 10) || 200, 1), 2000);
    const offset = Math.max(parseInt(String(f.offset), 10) || 0, 0);
    const rows = await this.db.all(`SELECT ${MOVEMENT_COLS} ${from} ${where} ORDER BY s.created_at DESC, s.id DESC LIMIT ? OFFSET ?`, ...params, limit, offset);
    const summary = await this.db.get(`SELECT COUNT(*) AS count, COUNT(DISTINCT COALESCE(s.part_id, -s.id)) AS parts,
        COALESCE(SUM(CASE WHEN s.type = 'in' THEN s.delta END), 0) AS in_qty,
        COALESCE(SUM(CASE WHEN s.type = 'out' THEN -s.delta END), 0) AS out_qty,
        COALESCE(SUM(CASE WHEN s.type IN ('adjust','count') THEN s.delta END), 0) AS adjust_qty,
        COALESCE(SUM(CASE WHEN s.type = 'initial' THEN s.delta END), 0) AS initial_qty,
        COALESCE(SUM(CASE WHEN s.type = 'in' THEN s.delta * COALESCE(s.unit_price, 0) END), 0) AS in_value,
        COALESCE(SUM(CASE WHEN s.type = 'out' THEN -s.delta * COALESCE(s.unit_price, 0) END), 0) AS out_value,
        COALESCE(SUM(CASE WHEN s.type IN ('adjust','count') THEN s.delta * COALESCE(s.unit_price, 0) END), 0) AS adjust_value
      ${from} ${where}`, ...params);
    return { rows, summary, offset, limit };
  }

  /** Sve promjene za izvoz (kronološki), s putanjom kategorije */
  async exportMovementsData(f: MovementFilter = {}) {
    const { from, where, params } = this.buildMovementFilter(f);
    const rows = await this.db.all(`SELECT ${MOVEMENT_COLS} ${from} ${where} ORDER BY s.created_at, s.id`, ...params);
    const catPaths = new Map<number, string>();
    for (const r of rows) {
      if (r.category_id && !catPaths.has(r.category_id)) {
        catPaths.set(r.category_id, (await this.categories.categoryPath(r.category_id)).map((x) => x.name).join(' › '));
      }
    }
    return rows.map((r) => ({ ...r, deleted: r.deleted ? 1 : 0, category_path: r.category_id ? catPaths.get(r.category_id) : '' }));
  }
}
