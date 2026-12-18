import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { fold } from '../../database/sql';
import { PartsService } from '../parts/parts.service';

// ================= DIJELOVI PO VOZILU =================
// "Koji dijelovi pašu na VW Golf 7 1.6 TDI?" – pretraga vozila običnim tekstom i popis
// svih dijelova za odabrani tip (motor) ili cijeli model, grupiran po kategorijama.

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const ROMAN_TO_NUM = new Map(ROMAN.map((r, i) => [r, String(i)]));

// česti skraćeni nazivi marki (lijevo: što korisnik upiše, desno: dio službenog naziva)
const MAKE_ALIASES: Record<string, string[]> = {
  vw: ['volkswagen'],
  merc: ['mercedes'],
  mb: ['mercedes'],
  alfa: ['alfa romeo'],
  chevy: ['chevrolet'],
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface VehiclePartsOptions {
  /** dodatna pretraga unutar dijelova vozila (npr. "pločice") */
  q?: string;
  /** samo dijelovi iz te kategorije (i podkategorija) */
  categoryId?: number;
  /** samo dijelovi koji su na zalihi */
  inStock?: boolean;
  /** samo dijelovi s niskom zalihom */
  lowStock?: boolean;
}

@Injectable()
export class VehiclePartsService {
  constructor(private readonly db: DatabaseService, private readonly parts: PartsService) {}

  /**
   * Upit vozila -> SQL uvjeti. Svaka riječ mora se naći u nazivu (marka + model + tip + oznaka motora + gorivo).
   * Brojevi 1–12 odgovaraju i rimskim brojkama (7 = VII), godina (1950–2100) filtrira po godinama proizvodnje.
   */
  private parseVehicleQuery(q: string, textExpr: string, yearFrom: string, yearTo: string) {
    const where: string[] = [];
    const params: unknown[] = [];
    const tokens = String(q || '').trim().split(/\s+/).map((t) => fold(t)!).filter(Boolean).slice(0, 10);
    if (!tokens.length) throw new BadRequestException('Upišite vozilo, npr. "vw golf 7 1.6 tdi".');
    for (const t of tokens) {
      const year = /^\d{4}$/.test(t) ? Number(t) : null;
      if (year && year >= 1950 && year <= 2100) {
        where.push(`(COALESCE(${yearFrom}, 0) <= ? AND COALESCE(${yearTo}, 9999) >= ?)`);
        params.push(year, year);
        continue;
      }
      const alts = new Set<string>([t, ...(MAKE_ALIASES[t] || [])]);
      if (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 12) alts.add(ROMAN[Number(t)]);
      if (ROMAN_TO_NUM.has(t) && t) alts.add(ROMAN_TO_NUM.get(t)!);
      // brojevi i rimske brojke kao cijela riječ (da "7" ne pogodi "5G1" i "vii" ne pogodi "viii"), ostalo kao dio teksta
      const isWord = (a: string) => /^\d+$/.test(a) || ROMAN_TO_NUM.has(a);
      const clauses = [...alts].map((a) => {
        if (isWord(a)) {
          params.push(`(^|[^a-z0-9])${escapeRe(a)}($|[^a-z0-9])`);
          return `${textExpr} ~ ?`;
        }
        // i bez razmaka, da "1.6tdi" pronađe "1.6 TDI"
        params.push(`%${a}%`, `%${a.replace(/\s+/g, '')}%`);
        return `(${textExpr} LIKE ? OR replace(${textExpr}, ' ', '') LIKE ?)`;
      });
      where.push(`(${clauses.join(' OR ')})`);
    }
    return { where: where.join(' AND '), params };
  }

  /** Pretraga vozila: tipovi (motori) i cijeli modeli koji odgovaraju upitu, s brojem dijelova */
  async searchVehicles(q: string, limit = 30) {
    const lim = Math.min(Math.max(Number(limit) || 30, 1), 200);
    const typeText = `fold(mk.name || ' ' || mo.name || ' ' || t.name || ' ' || COALESCE(t.engine_code, '') || ' ' || COALESCE(t.fuel, ''))`;
    const tq = this.parseVehicleQuery(q, typeText, 'COALESCE(t.year_from, mo.year_from)', 'COALESCE(t.year_to, mo.year_to)');
    const types = await this.db.all(`SELECT t.id, t.name, t.engine_code, t.fuel, t.power_kw, t.ccm,
        COALESCE(t.year_from, mo.year_from) AS year_from, COALESCE(t.year_to, mo.year_to) AS year_to,
        mo.id AS model_id, mo.name AS model_name, mk.id AS make_id, mk.name AS make_name,
        mk.name || ' ' || mo.name || ' ' || t.name AS label,
        (SELECT COUNT(DISTINCT x.part_id) FROM (
           SELECT pv.part_id FROM part_vehicles pv WHERE pv.vehicle_type_id = t.id
           UNION ALL SELECT pm.part_id FROM part_models pm WHERE pm.model_id = mo.id) x) AS part_count
      FROM vehicle_types t JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
      WHERE ${tq.where}
      ORDER BY part_count DESC, lower(mk.name), lower(mo.name), lower(t.name), t.power_kw
      LIMIT ?`, ...tq.params, lim);

    const modelText = `fold(mk.name || ' ' || mo.name)`;
    let models: any[] = [];
    try {
      const mq = this.parseVehicleQuery(q, modelText, 'mo.year_from', 'mo.year_to');
      models = await this.db.all(`SELECT mo.id, mo.name, mo.year_from, mo.year_to, mk.id AS make_id, mk.name AS make_name,
          mk.name || ' ' || mo.name AS label,
          (SELECT COUNT(*) FROM vehicle_types t WHERE t.model_id = mo.id) AS type_count,
          (SELECT COUNT(DISTINCT x.part_id) FROM (
             SELECT pm.part_id FROM part_models pm WHERE pm.model_id = mo.id
             UNION ALL SELECT pv.part_id FROM part_vehicles pv JOIN vehicle_types t ON t.id = pv.vehicle_type_id WHERE t.model_id = mo.id) x) AS part_count
        FROM vehicle_models mo JOIN vehicle_makes mk ON mk.id = mo.make_id
        WHERE ${mq.where}
        ORDER BY part_count DESC, lower(mk.name), mo.year_from, lower(mo.name)
        LIMIT ?`, ...mq.params, lim);
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
    }
    return { types, models };
  }

  /**
   * Upit "vw golf 7 1.6 tdi" -> najbolje pogođeno vozilo + svi njegovi dijelovi po kategorijama.
   * Ako cijeli upit pogađa već sam naziv modela ("vw golf 7"), vraća se cijeli model (svi motori);
   * ako sadrži i motor ("1.6 tdi", oznaka motora…), vraća se taj tip. Ostala pogođena vozila su u "alternatives".
   */
  async partsByQuery(q: string, opts: VehiclePartsOptions = {}) {
    const { types, models } = await this.searchVehicles(q, 20);
    if (models.length) {
      const result = await this.partsForModel(models[0].id, opts);
      return { ...result, match: 'model', alternatives: { types, models: models.slice(1) } };
    }
    if (types.length) {
      const result = await this.partsForType(types[0].id, opts);
      return { ...result, match: 'type', alternatives: { types: types.slice(1), models: [] } };
    }
    throw new NotFoundException(`Nije pronađeno vozilo za "${q}". Provjerite marku/model ili dodajte tip motora u Vozila.`);
  }

  /** Svi dijelovi za tip vozila (motor) – uključujući dijelove koji pašu na cijeli model */
  async partsForType(typeId: number, opts: VehiclePartsOptions = {}) {
    const vehicle = await this.db.get(`SELECT t.*, mo.id AS model_id, mo.name AS model_name, mk.id AS make_id, mk.name AS make_name,
        mk.name || ' ' || mo.name || ' ' || t.name AS label
      FROM vehicle_types t JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE t.id = ?`, typeId);
    if (!vehicle) throw new NotFoundException('Tip vozila nije pronađen.');
    // fit: 'type' = dio je vezan točno uz ovaj motor, 'model' = vrijedi za sve motore modela
    const fit = `CASE WHEN EXISTS (SELECT 1 FROM part_vehicles pv WHERE pv.part_id = p.id AND pv.vehicle_type_id = ${Number(typeId)}) THEN 'type' ELSE 'model' END`;
    return { vehicle: { kind: 'type', ...vehicle }, ...(await this.groupedParts({ vehicleTypeId: typeId }, fit, opts)) };
  }

  /** Svi dijelovi za model – dijelovi za cijeli model + dijelovi vezani uz bilo koji njegov tip */
  async partsForModel(modelId: number, opts: VehiclePartsOptions = {}) {
    const vehicle = await this.db.get(`SELECT mo.*, mk.name AS make_name, mk.name || ' ' || mo.name AS label,
        (SELECT COUNT(*) FROM vehicle_types t WHERE t.model_id = mo.id) AS type_count
      FROM vehicle_models mo JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE mo.id = ?`, modelId);
    if (!vehicle) throw new NotFoundException('Model vozila nije pronađen.');
    const fit = `CASE WHEN EXISTS (SELECT 1 FROM part_models pm WHERE pm.part_id = p.id AND pm.model_id = ${Number(modelId)}) THEN 'model' ELSE 'type' END`;
    const types = await this.db.all(`SELECT t.id, t.name, t.engine_code, t.power_kw FROM vehicle_types t WHERE t.model_id = ? ORDER BY lower(t.name), t.power_kw`, modelId);
    const result = await this.groupedParts({ vehicleModelId: modelId }, fit, opts, true);
    return { vehicle: { kind: 'model', ...vehicle, types }, ...result };
  }

  private async groupedParts(vehicleFilter: { vehicleTypeId?: number; vehicleModelId?: number }, fitSql: string, opts: VehiclePartsOptions, withTypes = false) {
    const { sql, params } = this.parts.buildPartFilter({
      ...vehicleFilter,
      q: opts.q,
      categoryId: opts.categoryId,
      lowStock: opts.lowStock,
    });
    const where = [sql || 'WHERE TRUE', opts.inStock ? 'AND p.quantity > 0' : ''].join(' ');
    // tipovi (motori) uz koje je dio vezan – korisno kad se gleda cijeli model
    const typesCol = withTypes && vehicleFilter.vehicleModelId
      ? `, (SELECT string_agg(t.name, ', ' ORDER BY t.name) FROM part_vehicles pv JOIN vehicle_types t ON t.id = pv.vehicle_type_id
           WHERE pv.part_id = p.id AND t.model_id = ${Number(vehicleFilter.vehicleModelId)}) AS fits_types`
      : '';
    const rows = await this.db.all(`
      WITH RECURSIVE tree(id, path, top_id, top_name, top_order) AS (
        SELECT id, name::text, id, name, sort_order FROM categories WHERE parent_id IS NULL
        UNION ALL
        SELECT c.id, tree.path || ' › ' || c.name, tree.top_id, tree.top_name, tree.top_order FROM categories c JOIN tree ON c.parent_id = tree.id)
      SELECT p.id, p.article_no, p.name, p.category_id, p.manufacturer_id, m.name AS manufacturer_name, p.price, p.quantity, p.min_quantity,
        p.location, p.image, (p.quantity <= p.min_quantity) AS low_stock, ${fitSql} AS fit,
        (SELECT string_agg(a.name || ': ' || CASE WHEN a.data_type = 'bool' THEN (CASE v.value WHEN '1' THEN 'Da' ELSE 'Ne' END)
            ELSE v.value || COALESCE(' ' || a.unit, '') END, ' · ')
          FROM part_attribute_values v JOIN attributes a ON a.id = v.attribute_id WHERE v.part_id = p.id) AS attr_summary,
        (SELECT string_agg(o.oe_number, ', ' ORDER BY o.oe_number) FROM part_oe_numbers o WHERE o.part_id = p.id) AS oe_numbers,
        tree.path AS category_path, tree.top_id, tree.top_name, tree.top_order
        ${typesCol}
      FROM parts p
      LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
      LEFT JOIN tree ON tree.id = p.category_id
      ${where}
      ORDER BY tree.top_order, lower(tree.path), lower(p.name), lower(m.name)
      LIMIT 5000`, ...params);

    // grupiranje: glavna grupa (npr. "Kočioni sustav") -> kategorija (npr. "Kočioni sustav › Kočione pločice") -> dijelovi
    const groups: any[] = [];
    const byTop = new Map<number, any>();
    for (const r of rows) {
      const { top_id, top_name, top_order, category_path, ...part } = r;
      let g = byTop.get(top_id);
      if (!g) {
        g = { id: top_id, name: top_name, part_count: 0, quantity: 0, categories: [] as any[] };
        byTop.set(top_id, g);
        groups.push(g);
      }
      let c = g.categories.find((x: any) => x.id === r.category_id);
      if (!c) {
        c = { id: r.category_id, path: category_path, part_count: 0, quantity: 0, parts: [] as any[] };
        g.categories.push(c);
      }
      c.parts.push(part);
      c.part_count++;
      c.quantity += part.quantity;
      g.part_count++;
      g.quantity += part.quantity;
    }
    const summary = {
      parts: rows.length,
      in_stock: rows.filter((r) => r.quantity > 0).length,
      low_stock: rows.filter((r) => r.low_stock).length,
      quantity: rows.reduce((s, r) => s + r.quantity, 0),
      value: Math.round(rows.reduce((s, r) => s + r.quantity * r.price, 0) * 100) / 100,
      categories: groups.reduce((s, g) => s + g.categories.length, 0),
    };
    return { summary, groups };
  }
}
