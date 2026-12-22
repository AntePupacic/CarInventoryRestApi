import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, id } from '../../database/database.service';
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

export interface PartLocation { id: number; location: string; quantity: number }
export interface LocationInput { id?: number; location?: string | null; quantity?: number | string }
interface StockInput { quantity?: number | string; location?: string | null; locations?: LocationInput[] | null }
interface MovementLocation { location?: string; location_to?: string; moved_qty?: number }

/** '' = bez lokacije */
const normLocation = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ');
const sameLocation = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const locationLabel = (l: string) => l || 'Bez lokacije';
const parseQuantity = (v: unknown) => {
  const n = v === undefined || v === null || v === '' ? 0 : Number(v);
  if (!Number.isInteger(n) || n < 0) throw new BadRequestException('Količina mora biti cijeli broj, 0 ili više.');
  return n;
};

const MOVEMENT_COLS = `s.id, s.part_id, s.type, s.delta, s.qty_after, s.unit_price, s.note, s.username, s.created_at, s.location, s.location_to, s.moved_qty,
  COALESCE(p.article_no, s.article_no) AS article_no, COALESCE(p.name, s.part_name) AS part_name,
  COALESCE(m.name, s.manufacturer_name) AS manufacturer_name, p.category_id, p.quantity AS current_quantity,
  (s.part_id IS NULL) AS deleted`;

// ================= ZALIHA I POVIJEST ZALIHE =================
@Injectable()
export class StockService {
  constructor(private readonly db: DatabaseService, private readonly categories: CategoriesService) {}

  /** Bilježi promjenu; poziva se NAKON što je količina dijela već promijenjena (unutar iste transakcije) */
  async addMovement(partId: number, delta: number, type: string, note: string | null | undefined, username: string | null, loc: MovementLocation = {}) {
    const p = await this.db.get(`SELECT p.quantity, p.price, p.article_no, p.name, m.name AS manufacturer_name
      FROM parts p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id WHERE p.id = ?`, partId);
    await this.db.run(`INSERT INTO stock_movements (part_id, type, delta, qty_after, unit_price, note, username, article_no, part_name, manufacturer_name,
        location, location_to, moved_qty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, partId, type, delta, p.quantity, p.price, note?.trim() || null, username,
    p.article_no, p.name, p.manufacturer_name, loc.location || null, loc.location_to || null, loc.moved_qty ?? null);
  }

  private async isDonorCategory(categoryId: number) {
    return !!(await this.db.get('SELECT 1 AS x FROM categories WHERE id = ? AND parent_id IS NULL AND lower(name) = lower(?)', categoryId, DONOR_CATEGORY));
  }

  /** Vozilo za dijelove je uvijek jedan komad: količina smije biti samo 1 (na stanju) ili 0 (prodano/rastavljeno) */
  async assertDonorQuantity(categoryId: number, quantity: number) {
    if (quantity <= 1) return;
    if (await this.isDonorCategory(categoryId)) throw new BadRequestException('Vozilo za dijelove je uvijek jedan komad – količina može biti samo 1 (na stanju) ili 0 (prodano/rastavljeno).');
  }

  // ---------- lokacije ----------
  /** Lokacije dijela s količinama (prvo one na kojima ga ima) */
  getLocations(partId: number): Promise<PartLocation[]> {
    return this.db.all('SELECT id, location, quantity FROM part_locations WHERE part_id = ? ORDER BY (quantity > 0) DESC, id', partId);
  }

  // ---------- šifrarnik lokacija ----------
  /** Sve lokacije s brojem dijelova i komada koji su na njima */
  listLocations() {
    return this.db.all(`SELECT lo.id, lo.name, lo.note, COUNT(l.id) FILTER (WHERE l.quantity > 0) AS parts, COALESCE(SUM(l.quantity), 0) AS quantity
      FROM locations lo LEFT JOIN part_locations l ON lower(l.location) = lower(lo.name)
      GROUP BY lo.id ORDER BY lower(lo.name)`);
  }

  /** Nova lokacija ili izmjena; novi naziv vrijedi odmah za sve dijelove, a povijest zadržava stari */
  async saveLocation(d: { id?: number; name?: string; note?: string }) {
    const name = normLocation(d.name);
    if (!name) throw new BadRequestException('Naziv lokacije je obavezan.');
    if (await this.db.get('SELECT 1 AS x FROM locations WHERE lower(name) = lower(?) AND id IS DISTINCT FROM ?::int', name, d.id || null)) {
      throw new ConflictException('Lokacija s tim nazivom već postoji.');
    }
    if (!d.id) return id(await this.db.run('INSERT INTO locations (name, note) VALUES (?, ?)', name, d.note?.trim()));
    return this.db.tx(async () => {
      const old = await this.db.get('SELECT name FROM locations WHERE id = ? FOR UPDATE', d.id);
      if (!old) throw new NotFoundException('Lokacija nije pronađena.');
      await this.db.run('UPDATE locations SET name = ?, note = ? WHERE id = ?', name, d.note?.trim(), d.id);
      if (old.name !== name) {
        const partIds = await this.lockPartsAt(old.name);
        await this.db.run('UPDATE part_locations SET location = ? WHERE lower(location) = lower(?)', name, old.name);
        for (const partId of partIds) await this.syncPart(partId);
      }
      return d.id!;
    });
  }

  /** Briše se samo prazna lokacija – dijelove treba najprije premjestiti */
  deleteLocation(locationId: number) {
    return this.db.tx(async () => {
      const loc = await this.db.get('SELECT name FROM locations WHERE id = ? FOR UPDATE', locationId);
      if (!loc) throw new NotFoundException('Lokacija nije pronađena.');
      const partIds = await this.lockPartsAt(loc.name);
      const used = await this.db.get('SELECT COUNT(*) AS parts, COALESCE(SUM(quantity), 0) AS quantity FROM part_locations WHERE lower(location) = lower(?) AND quantity <> 0', loc.name);
      if (used.parts) throw new ConflictException(`Na lokaciji „${loc.name}” još ima zalihe (dijelova: ${used.parts}, komada: ${used.quantity}). Najprije ih premjestite.`);
      await this.db.run('DELETE FROM part_locations WHERE lower(location) = lower(?)', loc.name);
      for (const partId of partIds) await this.syncPart(partId);
      await this.db.run('DELETE FROM locations WHERE id = ?', locationId);
      return true;
    });
  }

  private async lockPartsAt(location: string): Promise<number[]> {
    return (await this.db.all(`SELECT p.id FROM parts p WHERE EXISTS (SELECT 1 FROM part_locations l WHERE l.part_id = p.id AND lower(l.location) = lower(?))
      ORDER BY p.id FOR UPDATE`, location)).map((r) => r.id);
  }

  /** Naziv iz šifrarnika (bez obzira na velika/mala slova); lokacija koje nema dodaje se u šifrarnik */
  private async catalogName(name: string): Promise<string> {
    if (!name) return '';
    await this.db.run('INSERT INTO locations (name) VALUES (?) ON CONFLICT DO NOTHING', name);
    return (await this.db.get('SELECT name FROM locations WHERE lower(name) = lower(?)', name)).name;
  }

  /** Dijelovi upisani prije uvođenja lokacija: cijela količina ide na njihovu dosadašnju lokaciju. Sigurno za ponovno pokretanje. */
  async backfillLocations() {
    const r = await this.db.run(`INSERT INTO part_locations (part_id, location, quantity)
      SELECT p.id, COALESCE(btrim(p.location), ''), p.quantity FROM parts p
      WHERE (p.quantity <> 0 OR COALESCE(btrim(p.location), '') <> '')
        AND NOT EXISTS (SELECT 1 FROM part_locations l WHERE l.part_id = p.id)`);
    // sve korištene lokacije moraju biti u šifrarniku
    await this.db.run(`INSERT INTO locations (name) SELECT MIN(location) FROM part_locations WHERE location <> '' GROUP BY lower(location) ON CONFLICT DO NOTHING`);
    return r.rowCount;
  }

  /** Zaključava dio do kraja transakcije, pa se istovremene promjene zalihe izvode jedna za drugom */
  private async lockPart(partId: number) {
    const part = await this.db.get('SELECT id, quantity, location, category_id FROM parts WHERE id = ? FOR UPDATE', partId);
    if (!part) throw new NotFoundException('Dio nije pronađen.');
    return { part, rows: await this.getLocations(partId) };
  }

  /** parts.quantity = zbroj po lokacijama; parts.location = popis lokacija na kojima dijela ima (ako ga nema, sve upisane) */
  private async syncPart(partId: number): Promise<number> {
    const r = await this.db.get(`UPDATE parts SET
        quantity = COALESCE((SELECT SUM(l.quantity) FROM part_locations l WHERE l.part_id = parts.id), 0),
        location = COALESCE(
          (SELECT string_agg(l.location, ', ' ORDER BY l.id) FROM part_locations l WHERE l.part_id = parts.id AND l.location <> '' AND l.quantity > 0),
          (SELECT string_agg(l.location, ', ' ORDER BY l.id) FROM part_locations l WHERE l.part_id = parts.id AND l.location <> '')),
        updated_at = LOCALTIMESTAMP(0)
      WHERE id = ? RETURNING quantity`, partId);
    return r.quantity;
  }

  /** Lokacija iz zahtjeva; bez nje se uzima jedina moguća, a ako ih je više, korisnik je mora odabrati */
  private pickLocation(rows: PartLocation[], location: unknown): { row?: PartLocation; name: string } {
    if (location !== undefined && location !== null) {
      const name = normLocation(location);
      const row = rows.find((r) => sameLocation(r.location, name));
      return { row, name: row?.location ?? name };
    }
    const stocked = rows.filter((r) => r.quantity > 0);
    const only = rows.length === 1 ? rows[0] : stocked.length === 1 ? stocked[0] : undefined;
    if (!only && rows.length) {
      throw new BadRequestException(`Dio je na više lokacija – odaberite lokaciju: ${rows.map((r) => `${locationLabel(r.location)} (${r.quantity} kom)`).join(', ')}.`);
    }
    return { row: only, name: only?.location ?? '' };
  }

  private async setLocationQuantity(partId: number, row: PartLocation | undefined, name: string, quantity: number) {
    if (row) await this.db.run('UPDATE part_locations SET quantity = ? WHERE id = ?', quantity, row.id);
    else await this.db.run(`INSERT INTO part_locations (part_id, location, quantity) VALUES (?, COALESCE(?::text, ''), ?)`, partId, await this.catalogName(name), quantity);
  }

  /** Miče prazan zapis "bez lokacije" kad dio ima pravu lokaciju; vozilo za dijelove ima samo jednu lokaciju */
  private async tidyLocations(partId: number, categoryId: number) {
    const donor = await this.isDonorCategory(categoryId);
    await this.db.run(`DELETE FROM part_locations l WHERE l.part_id = ? AND l.quantity = 0 AND (l.location = '' OR ?::int = 1)
      AND EXISTS (SELECT 1 FROM part_locations o WHERE o.part_id = l.part_id AND o.id <> l.id AND (o.quantity > 0 OR (l.location = '' AND o.location <> '')))`, partId, donor ? 1 : 0);
  }

  /**
   * Zaliha iz obrasca dijela. S `locations` se zamjenjuje cijeli popis; bez njega vrijede `quantity` i `location`
   * (starija verzija aplikacije), što je moguće samo dok je dio na jednoj lokaciji.
   * Redak s poznatim `id` može promijeniti naziv lokacije; svaka promjena količine bilježi se u povijest.
   */
  async savePartStock(partId: number, categoryId: number, d: StockInput, isNew: boolean, username: string) {
    const { part, rows } = await this.lockPart(partId);
    let targets: { id?: number; location: string; quantity: number }[];
    if (d.locations !== undefined && d.locations !== null) {
      if (!Array.isArray(d.locations)) throw new BadRequestException('locations mora biti popis { location, quantity }.');
      targets = d.locations.map((l) => ({ id: l?.id ? Number(l.id) : undefined, location: normLocation(l?.location), quantity: parseQuantity(l?.quantity) }));
    } else if (!isNew && d.quantity === undefined && d.location === undefined) {
      return; // izmjena bez podataka o zalihi: količine ostaju kakve jesu
    } else {
      const location = normLocation(d.location);
      const quantity = parseQuantity(d.quantity);
      const quantitySent = d.quantity !== undefined && d.quantity !== null && d.quantity !== '';
      if (rows.length > 1) {
        if ((quantitySent && quantity !== part.quantity) || (location && location !== normLocation(part.location))) {
          throw new BadRequestException('Dio je na više lokacija – količinu i lokaciju promijenite po lokaciji (ulaz, izlaz, inventura ili premještaj).');
        }
        targets = rows;
      } else {
        targets = [{ id: rows[0]?.id, location, quantity }];
      }
    }
    targets = targets.filter((t) => t.location !== '' || t.quantity !== 0);
    targets.forEach((t, i) => {
      if (targets.findIndex((x) => sameLocation(x.location, t.location)) !== i) throw new BadRequestException(`Lokacija „${locationLabel(t.location)}” upisana je više puta.`);
    });
    await this.assertDonorQuantity(categoryId, targets.reduce((s, t) => s + t.quantity, 0));
    if (targets.length > 1 && (await this.isDonorCategory(categoryId))) throw new BadRequestException('Vozilo za dijelove može biti samo na jednoj lokaciji.');

    const left = new Map(rows.map((r) => [r.id, r]));
    const changes: { location: string; delta: number }[] = [];
    const pending: typeof targets = [];
    // prvo redci s poznatim id-om, zatim po nazivu
    for (const t of targets) {
      const old = t.id ? left.get(t.id) : undefined;
      if (!old) { pending.push(t); continue; }
      left.delete(old.id);
      changes.push({ location: t.location, delta: t.quantity - old.quantity });
    }
    for (const t of pending) {
      const old = [...left.values()].find((r) => sameLocation(r.location, t.location));
      if (old) left.delete(old.id);
      changes.push({ location: t.location, delta: t.quantity - (old?.quantity ?? 0) });
    }
    for (const old of left.values()) changes.push({ location: old.location, delta: -old.quantity });

    await this.db.run('DELETE FROM part_locations WHERE part_id = ?', partId);
    for (const t of targets) await this.setLocationQuantity(partId, undefined, t.location, t.quantity);

    let running = part.quantity;
    for (const c of changes) {
      if (!c.delta) continue;
      running += c.delta;
      await this.db.run('UPDATE parts SET quantity = ? WHERE id = ?', running, partId); // stanje nakon ove promjene (qty_after)
      await this.addMovement(partId, c.delta, isNew ? 'initial' : 'adjust', isNew ? null : 'Korekcija pri uređivanju', username, { location: c.location });
    }
    await this.syncPart(partId);
  }

  /** Ulaz (+) / izlaz (−) na lokaciji */
  adjustStock(partId: number, deltaIn: unknown, note: string | undefined, username: string, location?: string | null) {
    const delta = parseInt(String(deltaIn), 10);
    if (!delta) throw new BadRequestException('Unesite količinu različitu od 0.');
    return this.db.tx(async () => {
      const { part, rows } = await this.lockPart(partId);
      const { row, name } = this.pickLocation(rows, location);
      const have = row?.quantity ?? 0;
      await this.assertDonorQuantity(part.category_id, part.quantity + delta);
      if (have + delta < 0) {
        const where = rows.length > 1 || (!row && rows.length) ? ` na lokaciji „${locationLabel(name)}”` : '';
        throw new BadRequestException(`Nedovoljna zaliha${where} (trenutno ${have} kom).`);
      }
      await this.setLocationQuantity(partId, row, name, have + delta);
      await this.tidyLocations(partId, part.category_id);
      const quantity = await this.syncPart(partId);
      await this.addMovement(partId, delta, delta > 0 ? 'in' : 'out', note, username, { location: name });
      return { quantity, location: name, location_quantity: have + delta };
    });
  }

  /** Inventura jedne lokacije: upisuje se prebrojano stanje; bilježi se i kad nema razlike (potvrda stanja) */
  countStock(partId: number, countedIn: unknown, note: string | undefined, username: string, location?: string | null) {
    const counted = parseInt(String(countedIn), 10);
    if (!Number.isInteger(counted) || counted < 0) throw new BadRequestException('Unesite prebrojanu količinu (0 ili više).');
    return this.db.tx(async () => {
      const { part, rows } = await this.lockPart(partId);
      const { row, name } = this.pickLocation(rows, location);
      const difference = counted - (row?.quantity ?? 0);
      await this.assertDonorQuantity(part.category_id, part.quantity + difference);
      await this.setLocationQuantity(partId, row, name, counted);
      await this.tidyLocations(partId, part.category_id);
      const quantity = await this.syncPart(partId);
      await this.addMovement(partId, difference, 'count', note, username, { location: name });
      return { quantity, difference, location: name, location_quantity: counted };
    });
  }

  /** Premještaj s jedne lokacije na drugu: ukupna količina se ne mijenja. Ispražnjena lokacija se miče s popisa. */
  transferStock(partId: number, d: { from?: string | null; to?: string; quantity?: unknown; note?: string }, username: string) {
    const quantity = Number(d?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new BadRequestException('Unesite količinu veću od 0.');
    const to = normLocation(d?.to);
    if (!to) throw new BadRequestException('Upišite lokaciju na koju premještate.');
    return this.db.tx(async () => {
      const { rows } = await this.lockPart(partId);
      const { row: source, name: from } = this.pickLocation(rows, d.from);
      if (sameLocation(from, to)) throw new BadRequestException('Odaberite dvije različite lokacije.');
      const have = source?.quantity ?? 0;
      if (!source || have < quantity) throw new BadRequestException(`Nedovoljna zaliha na lokaciji „${locationLabel(from)}” (trenutno ${have} kom).`);
      const target = rows.find((r) => sameLocation(r.location, to));
      if (have === quantity) await this.db.run('DELETE FROM part_locations WHERE id = ?', source.id);
      else await this.setLocationQuantity(partId, source, from, have - quantity);
      await this.setLocationQuantity(partId, target, to, (target?.quantity ?? 0) + quantity);
      const total = await this.syncPart(partId);
      await this.addMovement(partId, 0, 'transfer', d.note, username, { location: from, location_to: target?.location ?? to, moved_qty: quantity });
      return { quantity: total, locations: await this.getLocations(partId) };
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
        OR fold(s.note) LIKE ? OR fold(s.username) LIKE ? OR fold(s.location) LIKE ? OR fold(s.location_to) LIKE ? OR ${NORM_SQL('COALESCE(p.article_no, s.article_no)')} LIKE ?)`);
      params.push(q, q, q, q, q, q, `%${strip(f.q)}%`);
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
