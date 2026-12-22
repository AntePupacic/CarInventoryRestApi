import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, id } from '../../database/database.service';
import { fold, NORM_SQL, parseAttr, RELATION_TYPES, strip, SUBTREE, toBool, toInt, toNum } from '../../database/sql';
import { CategoriesService } from '../categories/categories.service';
import { LocationInput, StockService } from '../stock/stock.service';

export interface PartFilter {
  q?: string;
  categoryId?: number;
  manufacturerId?: number;
  vehicleTypeId?: number;
  vehicleModelId?: number;
  vehicleMakeId?: number;
  /** lokacija iz šifrarnika; uz inStock samo dijelovi kojih na njoj ima */
  locationId?: number;
  lowStock?: boolean;
  /** samo dijelovi kojih ima na zalihi (quantity > 0) */
  inStock?: boolean;
  /** raspon cijene (uključivo) */
  priceMin?: number;
  priceMax?: number;
  /** true = samo dijelovi za prikaz na webu, false = samo skriveni, undefined = svi */
  showOnWeb?: boolean;
  excludeId?: number;
  /** { [attributeId]: [vrijednost, …] } */
  attrFilters?: Record<string, (string | number)[]>;
  sort?: string;
  limit?: number;
  offset?: number;
}

export interface PartInput {
  id?: number;
  article_no?: string;
  name?: string;
  category_id?: number;
  manufacturer_id?: number | null;
  description?: string;
  ean?: string;
  price?: number | string;
  quantity?: number | string;
  min_quantity?: number | string;
  location?: string;
  /** količine po lokaciji; ako se pošalju, `quantity` i `location` se zanemaruju */
  locations?: LocationInput[] | null;
  image?: string | null;
  /** prikaz na javnoj web stranici; ako se ne pošalje, kod izmjene ostaje kako je bilo, a novi dio je vidljiv */
  show_on_web?: boolean | string | number | null;
  /** { [attributeId]: vrijednost } */
  attributes?: Record<string, unknown>;
  /** id-jevi tipova vozila */
  vehicles?: number[];
  /** id-jevi cijelih modela (svi motori) */
  models?: number[];
  oe_numbers?: { oe_number: string; brand?: string }[];
}

const ATTR_SUMMARY = `(SELECT string_agg(a.name || ': ' || CASE WHEN a.data_type = 'bool' THEN (CASE v.value WHEN '1' THEN 'Da' ELSE 'Ne' END)
    ELSE v.value || COALESCE(' ' || a.unit, '') END, ' · ')
  FROM part_attribute_values v JOIN attributes a ON a.id = v.attribute_id WHERE v.part_id = p.id)`;

const SORTS: Record<string, string> = {
  name: 'lower(p.name), p.article_no',
  article: 'lower(p.article_no)',
  manufacturer: 'lower(m.name), lower(p.name)',
  price_asc: 'p.price ASC',
  price_desc: 'p.price DESC',
  qty_asc: 'p.quantity ASC',
  newest: 'p.id DESC',
};

// ================= DIJELOVI =================
@Injectable()
export class PartsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly categories: CategoriesService,
    private readonly stock: StockService,
  ) {}

  buildPartFilter(f: PartFilter) {
    const where: string[] = [];
    const p: unknown[] = [];
    if (f.categoryId) { where.push(`p.category_id IN (${SUBTREE})`); p.push(f.categoryId); }
    if (f.manufacturerId) { where.push('p.manufacturer_id = ?'); p.push(f.manufacturerId); }
    if (f.vehicleTypeId) {
      // odgovara točno tom tipu ILI cijelom modelu kojem tip pripada
      where.push(`(EXISTS (SELECT 1 FROM part_vehicles pv WHERE pv.part_id = p.id AND pv.vehicle_type_id = ?)
        OR EXISTS (SELECT 1 FROM part_models pm JOIN vehicle_types vt ON vt.model_id = pm.model_id WHERE pm.part_id = p.id AND vt.id = ?))`);
      p.push(f.vehicleTypeId, f.vehicleTypeId);
    } else if (f.vehicleModelId) {
      // odgovara cijelom modelu ILI barem jednom tipu tog modela
      where.push(`(EXISTS (SELECT 1 FROM part_models pm WHERE pm.part_id = p.id AND pm.model_id = ?)
        OR EXISTS (SELECT 1 FROM part_vehicles pv JOIN vehicle_types vt ON vt.id = pv.vehicle_type_id WHERE pv.part_id = p.id AND vt.model_id = ?))`);
      p.push(f.vehicleModelId, f.vehicleModelId);
    } else if (f.vehicleMakeId) {
      // odgovara barem jednom modelu ILI tipu te marke
      where.push(`(EXISTS (SELECT 1 FROM part_models pm JOIN vehicle_models vm ON vm.id = pm.model_id WHERE pm.part_id = p.id AND vm.make_id = ?)
        OR EXISTS (SELECT 1 FROM part_vehicles pv JOIN vehicle_types vt ON vt.id = pv.vehicle_type_id JOIN vehicle_models vm ON vm.id = vt.model_id
          WHERE pv.part_id = p.id AND vm.make_id = ?))`);
      p.push(f.vehicleMakeId, f.vehicleMakeId);
    }
    if (f.locationId) {
      where.push(`EXISTS (SELECT 1 FROM part_locations pl JOIN locations lo ON lower(lo.name) = lower(pl.location)
        WHERE pl.part_id = p.id AND lo.id = ?${f.inStock ? ' AND pl.quantity > 0' : ''})`);
      p.push(f.locationId);
    }
    if (f.lowStock) where.push('p.quantity <= p.min_quantity');
    if (f.inStock) where.push('p.quantity > 0');
    if (f.priceMin !== undefined && Number.isFinite(f.priceMin)) { where.push('p.price >= ?'); p.push(f.priceMin); }
    if (f.priceMax !== undefined && Number.isFinite(f.priceMax)) { where.push('p.price <= ?'); p.push(f.priceMax); }
    if (f.showOnWeb !== undefined) { where.push('p.show_on_web = ?'); p.push(f.showOnWeb); }
    if (f.excludeId) { where.push('p.id <> ?'); p.push(f.excludeId); }
    if (f.q && String(f.q).trim()) {
      // Svaka riječ upita mora se pronaći u barem jednom polju (naziv, broj, OE, EAN, proizvođač,
      // kategorija, lokacija, vrijednosti atributa, vozila). Dijakritici i velika/mala slova se ignoriraju,
      // a kod kataloških/OE brojeva i razmaci/crtice/točke.
      const tokens = String(f.q).trim().split(/\s+/).filter(Boolean).slice(0, 10);
      const tokenClauses: string[] = [];
      for (const t of tokens) {
        const like = `%${fold(t)}%`;
        const n = strip(t);
        const likeN = n ? `%${n}%` : like;
        tokenClauses.push(`(fold(p.name) LIKE ? OR fold(p.description) LIKE ? OR fold(p.location) LIKE ? OR p.ean LIKE ?
          OR ${NORM_SQL('p.article_no')} LIKE ?
          OR EXISTS (SELECT 1 FROM part_oe_numbers o WHERE o.part_id = p.id AND ${NORM_SQL('o.oe_number')} LIKE ?)
          OR EXISTS (SELECT 1 FROM manufacturers mm WHERE mm.id = p.manufacturer_id AND fold(mm.name) LIKE ?)
          OR EXISTS (SELECT 1 FROM categories cc WHERE cc.id = p.category_id AND fold(cc.name) LIKE ?)
          OR EXISTS (SELECT 1 FROM part_attribute_values av WHERE av.part_id = p.id AND fold(av.value) LIKE ?)
          OR EXISTS (SELECT 1 FROM part_vehicles pv2 JOIN vehicle_types t ON t.id = pv2.vehicle_type_id
            JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
            WHERE pv2.part_id = p.id AND fold(mk.name || ' ' || mo.name || ' ' || t.name || ' ' || COALESCE(t.engine_code, '')) LIKE ?)
          OR EXISTS (SELECT 1 FROM part_models pm2 JOIN vehicle_models mo ON mo.id = pm2.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
            WHERE pm2.part_id = p.id AND fold(mk.name || ' ' || mo.name) LIKE ?))`);
        p.push(like, like, like, `%${t}%`, likeN, likeN, like, like, like, like, like);
      }
      // Cijeli upit kao kataloški/OE broj (npr. "0 986 494 721")
      const whole = strip(f.q);
      if (tokens.length > 1 && whole) {
        where.push(`((${tokenClauses.join(' AND ')}) OR ${NORM_SQL('p.article_no')} LIKE ?
          OR EXISTS (SELECT 1 FROM part_oe_numbers o WHERE o.part_id = p.id AND ${NORM_SQL('o.oe_number')} LIKE ?))`);
        p.push(`%${whole}%`, `%${whole}%`);
      } else {
        where.push(tokenClauses.join(' AND '));
      }
    }
    for (const [attrId, values] of Object.entries(f.attrFilters || {})) {
      if (!Array.isArray(values) || !values.length) continue;
      where.push(`EXISTS (SELECT 1 FROM part_attribute_values v WHERE v.part_id = p.id AND v.attribute_id = ? AND v.value IN (${values.map(() => '?').join(',')}))`);
      p.push(Number(attrId), ...values.map(String));
    }
    return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params: p };
  }

  async searchParts(f: PartFilter = {}) {
    const { sql, params } = this.buildPartFilter(f);
    const order = SORTS[f.sort as string] || SORTS.name;
    const limit = Math.min(Number(f.limit) || 50, 500);
    const offset = Number(f.offset) || 0;
    const total = (await this.db.get(`SELECT COUNT(*) AS n FROM parts p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id ${sql}`, ...params)).n;
    const rows = await this.db.all(`SELECT p.*, c.name AS category_name, m.name AS manufacturer_name, ${ATTR_SUMMARY} AS attr_summary,
        (SELECT COUNT(*) FROM part_vehicles pv WHERE pv.part_id = p.id) + (SELECT COUNT(*) FROM part_models pm WHERE pm.part_id = p.id) AS vehicle_count
      FROM parts p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
      ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, offset);
    return { rows, total };
  }

  /** Fasetni filteri (kao na webshopu) – vrijednosti atributa unutar odabrane kategorije */
  async getFacets(f: PartFilter = {}) {
    if (!f.categoryId) return [];
    const { sql, params } = this.buildPartFilter({ ...f, attrFilters: {} });
    const rows = await this.db.all(`SELECT a.id, a.name, a.unit, a.data_type, v.value, COUNT(*) AS cnt
      FROM part_attribute_values v JOIN attributes a ON a.id = v.attribute_id
      WHERE v.part_id IN (SELECT p.id FROM parts p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id ${sql})
      GROUP BY a.id, v.value
      ORDER BY lower(a.name), CASE WHEN a.data_type = 'number' AND v.value ~ '^-{0,1}[0-9]+([.][0-9]+){0,1}$' THEN v.value::double precision END, v.value`, ...params);
    const map = new Map<number, any>();
    for (const r of rows) {
      if (!map.has(r.id)) map.set(r.id, { id: r.id, name: r.name, unit: r.unit, data_type: r.data_type, values: [] });
      map.get(r.id).values.push({ value: r.value, count: r.cnt });
    }
    return [...map.values()];
  }

  getStats() {
    return this.db.get(`SELECT COUNT(*) AS parts, COALESCE(SUM(quantity), 0) AS quantity, COALESCE(SUM(quantity * price), 0) AS value,
      COALESCE(SUM(CASE WHEN quantity <= min_quantity THEN 1 ELSE 0 END), 0) AS low_stock FROM parts`);
  }

  async getPart(partId: number) {
    const part = await this.db.get(`SELECT p.*, c.name AS category_name, m.name AS manufacturer_name
      FROM parts p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id WHERE p.id = ?`, partId);
    if (!part) throw new NotFoundException('Dio nije pronađen.');

    const values = (await this.db.all(`SELECT a.id, a.name, a.unit, a.data_type, a.options, v.value FROM part_attribute_values v
      JOIN attributes a ON a.id = v.attribute_id WHERE v.part_id = ?`, partId)).map(parseAttr);
    const eff = await this.categories.effectiveAttributes(part.category_id);
    const attributes: any[] = eff.map((a) => ({ ...a, value: values.find((v) => v.id === a.id)?.value ?? null }));
    for (const v of values) if (!attributes.find((a) => a.id === v.id)) attributes.push({ ...v, orphan: true });

    const vehicles = await this.db.all(`SELECT t.*, mo.id AS model_id, mo.name AS model_name, mk.id AS make_id, mk.name AS make_name
      FROM part_vehicles pv JOIN vehicle_types t ON t.id = pv.vehicle_type_id
      JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
      WHERE pv.part_id = ? ORDER BY mk.name, mo.name, t.name, t.power_kw`, partId);

    // cijeli modeli (svi motori)
    const models = await this.db.all(`SELECT mo.id, mo.name, mo.year_from, mo.year_to, mk.id AS make_id, mk.name AS make_name
      FROM part_models pm JOIN vehicle_models mo ON mo.id = pm.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
      WHERE pm.part_id = ? ORDER BY mk.name, mo.name`, partId);

    const oe_numbers = await this.db.all('SELECT id, oe_number, brand FROM part_oe_numbers WHERE part_id = ? ORDER BY brand, oe_number', partId);

    const relCols = 'p.id AS part_id, p.article_no AS article_no, p.name AS name, p.quantity AS quantity, p.price AS price, p.image AS image, m.name AS manufacturer_name';
    const relations = await this.db.all(`
      SELECT r.id, r.relation_type, r.note, 'out' AS dir, ${relCols} FROM part_relations r
        JOIN parts p ON p.id = r.related_part_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id WHERE r.part_id = ?
      UNION ALL
      SELECT r.id, r.relation_type, r.note, 'in' AS dir, ${relCols} FROM part_relations r
        JOIN parts p ON p.id = r.part_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id WHERE r.related_part_id = ?
      ORDER BY relation_type, name`, partId, partId);

    // Automatske veze – drugi dijelovi s istim OE (originalnim) brojem
    const same_oe = await this.db.all(`SELECT DISTINCT ${relCols}, o2.oe_number FROM part_oe_numbers o1
      JOIN part_oe_numbers o2 ON ${NORM_SQL('o1.oe_number')} = ${NORM_SQL('o2.oe_number')} AND o2.part_id <> o1.part_id
      JOIN parts p ON p.id = o2.part_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
      WHERE o1.part_id = ? ORDER BY name`, partId);

    const movements = await this.db.all('SELECT * FROM stock_movements WHERE part_id = ? ORDER BY id DESC LIMIT 200', partId);

    return { ...part, category_path: await this.categories.categoryPath(part.category_id), attributes, vehicles, models, oe_numbers, relations, same_oe, movements, locations: await this.stock.getLocations(partId) };
  }

  async savePart(d: PartInput, username: string) {
    if (!d.name || !String(d.name).trim()) throw new BadRequestException('Naziv dijela je obavezan.');
    if (!d.category_id) throw new BadRequestException('Kategorija je obavezna.');
    return this.db.tx(async () => {
      const showOnWeb = toBool(d.show_on_web);
      const fields = [d.article_no?.trim(), d.name!.trim(), Number(d.category_id), d.manufacturer_id ? Number(d.manufacturer_id) : null,
        d.description?.trim(), d.ean?.trim(), toNum(d.price), toInt(d.min_quantity) || 0, d.image];
      let partId = d.id;
      const isNew = !partId;
      if (partId) {
        if (!(await this.db.get('SELECT 1 AS x FROM parts WHERE id = ? FOR UPDATE', partId))) throw new NotFoundException('Dio nije pronađen.');
        await this.db.run(`UPDATE parts SET article_no = ?, name = ?, category_id = ?, manufacturer_id = ?, description = ?, ean = ?, price = ?,
          min_quantity = ?, image = ?, show_on_web = COALESCE(?::boolean, show_on_web), updated_at = LOCALTIMESTAMP(0)
          WHERE id = ?`, ...fields, showOnWeb ?? null, partId);
      } else {
        partId = id(await this.db.run(`INSERT INTO parts (article_no, name, category_id, manufacturer_id, description, ean, price, min_quantity, image, show_on_web)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...fields, showOnWeb ?? true));
      }
      await this.stock.savePartStock(partId!, Number(d.category_id), d, isNew, username);

      await this.db.run('DELETE FROM part_attribute_values WHERE part_id = ?', partId);
      for (const [attrId, value] of Object.entries(d.attributes || {})) {
        if (value === null || value === undefined || String(value).trim() === '') continue;
        await this.db.run('INSERT INTO part_attribute_values (part_id, attribute_id, value) VALUES (?, ?, ?)', partId, Number(attrId), String(value).trim());
      }

      await this.db.run('DELETE FROM part_vehicles WHERE part_id = ?', partId);
      for (const t of new Set((d.vehicles || []).map(Number))) await this.db.run('INSERT INTO part_vehicles (part_id, vehicle_type_id) VALUES (?, ?)', partId, t);

      await this.db.run('DELETE FROM part_models WHERE part_id = ?', partId);
      for (const mo of new Set((d.models || []).map(Number))) await this.db.run('INSERT INTO part_models (part_id, model_id) VALUES (?, ?)', partId, mo);

      await this.db.run('DELETE FROM part_oe_numbers WHERE part_id = ?', partId);
      for (const o of d.oe_numbers || []) {
        if (!o?.oe_number || !String(o.oe_number).trim()) continue;
        await this.db.run('INSERT INTO part_oe_numbers (part_id, oe_number, brand) VALUES (?, ?, ?)', partId, o.oe_number.trim(), o.brand?.trim());
      }
      return partId;
    });
  }

  /** Briše dio; vraća naziv datoteke slike koju treba obrisati (ako je više ne koristi nijedan drugi dio) */
  async deletePart(partId: number, username: string) {
    const p = await this.db.get('SELECT image, quantity FROM parts WHERE id = ?', partId);
    if (!p) throw new NotFoundException('Dio nije pronađen.');
    await this.db.tx(async () => {
      // povijest zalihe ostaje; preostala količina se bilježi kao otpis da se zbrojevi slažu
      if (p.quantity) {
        await this.db.run('UPDATE parts SET quantity = 0 WHERE id = ?', partId);
        await this.stock.addMovement(partId, -p.quantity, 'adjust', 'Dio obrisan', username);
      }
      await this.db.run('DELETE FROM parts WHERE id = ?', partId);
    });
    const stillUsed = p.image && (await this.db.get('SELECT 1 AS x FROM parts WHERE image = ? LIMIT 1', p.image));
    return { image: p.image && !stillUsed ? (p.image as string) : null };
  }

  /** Što bi se obrisalo s kategorijom (za upozorenje prije brisanja). */
  async categoryDeletePreview(categoryId: number) {
    const cat = await this.db.get('SELECT name FROM categories WHERE id = ?', categoryId);
    if (!cat) throw new NotFoundException('Kategorija nije pronađena.');
    const subs = (await this.db.get(`SELECT COUNT(*)::int - 1 AS n FROM (${SUBTREE}) s`, categoryId)).n;
    const r = await this.db.get(`SELECT COUNT(*)::int AS parts, COALESCE(SUM(quantity), 0)::float AS quantity,
      COALESCE(SUM(quantity * price), 0)::float AS value,
      COUNT(*) FILTER (WHERE quantity > 0)::int AS in_stock, COUNT(*) FILTER (WHERE show_on_web)::int AS on_web
      FROM parts WHERE category_id IN (${SUBTREE})`, categoryId);
    return { name: cat.name as string, subcategories: Number(subs), parts: r.parts, quantity: r.quantity, value: r.value, in_stock: r.in_stock, on_web: r.on_web };
  }

  /**
   * Briše kategoriju, sve njene podkategorije i sve dijelove u njima (jedna transakcija).
   * Povijest zalihe ostaje: preostala količina svakog dijela bilježi se kao otpis.
   * Vraća broj obrisanih dijelova i nazive slika koje više ne koristi nijedan dio.
   */
  async deleteCategoryTree(categoryId: number, username: string) {
    const cat = await this.db.get('SELECT name FROM categories WHERE id = ?', categoryId);
    if (!cat) throw new NotFoundException('Kategorija nije pronađena.');
    const parts: { id: number; image: string | null; quantity: number }[] = await this.db.all(
      `SELECT id, image, quantity FROM parts WHERE category_id IN (${SUBTREE})`, categoryId);
    await this.db.tx(async () => {
      for (const p of parts) {
        if (p.quantity) {
          await this.db.run('UPDATE parts SET quantity = 0 WHERE id = ?', p.id);
          await this.stock.addMovement(p.id, -p.quantity, 'adjust', `Dio obrisan (obrisana kategorija „${cat.name}”)`, username);
        }
      }
      await this.db.run(`DELETE FROM parts WHERE category_id IN (${SUBTREE})`, categoryId);
      // podkategorije i veze s karakteristikama brišu se kaskadno
      await this.db.run('DELETE FROM categories WHERE id = ?', categoryId);
    });
    const images: string[] = [];
    for (const img of new Set(parts.map((p) => p.image).filter((x): x is string => !!x))) {
      if (!(await this.db.get('SELECT 1 AS x FROM parts WHERE image = ? LIMIT 1', img))) images.push(img);
    }
    return { deletedParts: parts.length, images };
  }

  /** Brza promjena prikaza na webu (bez slanja cijelog dijela) */
  async setShowOnWeb(partId: number, value: unknown) {
    const v = toBool(value);
    if (v === undefined) throw new BadRequestException('show_on_web mora biti true ili false.');
    const row = await this.db.get('UPDATE parts SET show_on_web = ?, updated_at = LOCALTIMESTAMP(0) WHERE id = ? RETURNING id, show_on_web', v, partId);
    if (!row) throw new NotFoundException('Dio nije pronađen.');
    return row;
  }

  // ================= VEZE IZMEĐU DIJELOVA =================
  async addRelation(partId: number, relatedPartId: number, type: string, note?: string) {
    if (Number(partId) === Number(relatedPartId)) throw new BadRequestException('Dio ne može biti povezan sam sa sobom.');
    if (!(RELATION_TYPES as readonly string[]).includes(type)) throw new BadRequestException(`Vrsta veze mora biti jedna od: ${RELATION_TYPES.join(', ')}.`);
    const exists = await this.db.get(`SELECT id FROM part_relations WHERE relation_type = ? AND
      ((part_id = ? AND related_part_id = ?) OR (?::text = 'alternative' AND part_id = ? AND related_part_id = ?))`,
    type, partId, relatedPartId, type, relatedPartId, partId);
    if (exists) throw new ConflictException('Ta veza već postoji.');
    return id(await this.db.run('INSERT INTO part_relations (part_id, related_part_id, relation_type, note) VALUES (?, ?, ?, ?)', partId, relatedPartId, type, note?.trim()));
  }

  async deleteRelation(relationId: number) {
    await this.db.run('DELETE FROM part_relations WHERE id = ?', relationId);
    return true;
  }

  // ================= IZVOZ =================
  /** Svi podaci za dijelove koji odgovaraju filteru (bez ograničenja broja redaka) */
  async exportData(f: PartFilter = {}) {
    const { sql, params } = this.buildPartFilter(f);
    // isti filter se ponavlja u više podupita – parametri se dupliciraju
    const ids = `SELECT p.id FROM parts p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id ${sql}`;
    const parts = await this.db.all(`SELECT p.*, m.name AS manufacturer_name FROM parts p LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
      ${sql} ORDER BY lower(p.name), p.article_no`, ...params);

    const catPaths = new Map<number, string>();
    for (const c of await this.db.all('SELECT id FROM categories')) {
      catPaths.set(c.id, (await this.categories.categoryPath(c.id)).map((x) => x.name).join(' › '));
    }

    const attributes = await this.db.all(`SELECT DISTINCT a.id, a.name, a.unit, a.data_type, lower(a.name) AS sort_name
      FROM part_attribute_values v JOIN attributes a ON a.id = v.attribute_id
      WHERE v.part_id IN (${ids}) ORDER BY sort_name`, ...params);
    const values = await this.db.all(`SELECT part_id, attribute_id, value FROM part_attribute_values WHERE part_id IN (${ids})`, ...params);
    const vehicles = await this.db.all(`SELECT pv.part_id, mk.name AS make, mo.name AS model, t.name AS type, t.engine_code, t.fuel, t.power_kw, t.ccm, t.year_from, t.year_to
      FROM part_vehicles pv JOIN vehicle_types t ON t.id = pv.vehicle_type_id JOIN vehicle_models mo ON mo.id = t.model_id
      JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE pv.part_id IN (${ids})
      UNION ALL
      SELECT pm.part_id, mk.name, mo.name, 'Svi motori', NULL, NULL, NULL, NULL, mo.year_from, mo.year_to
      FROM part_models pm JOIN vehicle_models mo ON mo.id = pm.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
      WHERE pm.part_id IN (${ids})
      ORDER BY 2, 3, 4`, ...params, ...params);
    const oe = await this.db.all(`SELECT part_id, oe_number, brand FROM part_oe_numbers WHERE part_id IN (${ids}) ORDER BY oe_number`, ...params);
    const relations = await this.db.all(`SELECT r.part_id, r.related_part_id, r.relation_type, r.note,
        p1.article_no AS article_no, p1.name AS name, m1.name AS manufacturer,
        p2.article_no AS related_article_no, p2.name AS related_name, m2.name AS related_manufacturer
      FROM part_relations r
      JOIN parts p1 ON p1.id = r.part_id LEFT JOIN manufacturers m1 ON m1.id = p1.manufacturer_id
      JOIN parts p2 ON p2.id = r.related_part_id LEFT JOIN manufacturers m2 ON m2.id = p2.manufacturer_id
      WHERE r.part_id IN (${ids}) OR r.related_part_id IN (${ids})`, ...params, ...params);

    const locations = await this.db.all(`SELECT part_id, location, quantity FROM part_locations WHERE part_id IN (${ids}) ORDER BY part_id, id`, ...params);

    return {
      parts: parts.map((x) => ({ ...x, category_path: catPaths.get(x.category_id) || '' })),
      attributes, values, vehicles, oe, relations, locations,
    };
  }
}
