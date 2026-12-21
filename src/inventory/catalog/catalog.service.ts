import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { hashPassword } from '../../auth/password';
import { DatabaseService, id } from '../../database/database.service';
import { NORM_SQL, parseAttr, RELATION_TYPES, strip } from '../../database/sql';
import { CategoriesService } from '../categories/categories.service';

/* eslint-disable @typescript-eslint/no-require-imports */
const seed = require('../../database/catalog/seed.js');
const { parseCatalog } = require('../../database/catalog/vehicle-catalog.js');
const { ATTRIBUTES, parseTree, VERSION: CATEGORY_CATALOG_VERSION } = require('../../database/catalog/category-catalog.js');
const PART_CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'catalog', 'part-catalog.json'), 'utf8'));
const SCHEMA_SQL = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');

// Ključevi vozila/modela iz part-catalog.json -> [marka, model, tip]
const VEHICLE_KEYS: Record<string, string[]> = {
  golf7_16tdi: ['Volkswagen', 'Golf VII (5G1)', '1.6 TDI'],
  golf7_20tdi: ['Volkswagen', 'Golf VII (5G1)', '2.0 TDI'],
  golf7_14tsi: ['Volkswagen', 'Golf VII (5G1)', '1.4 TSI'],
  passat8_20tdi: ['Volkswagen', 'Passat B8 (3G2)', '2.0 TDI'],
  octavia3_16tdi: ['Škoda', 'Octavia III (5E3)', '1.6 TDI'],
  octavia3_20tdi: ['Škoda', 'Octavia III (5E3)', '2.0 TDI'],
  a3_16tdi: ['Audi', 'A3 (8V1)', '1.6 TDI'],
  astraj_17cdti: ['Opel', 'Astra J', '1.7 CDTI'],
  clio4_15dci: ['Renault', 'Clio IV', '1.5 dCi'],
  f30_320d: ['BMW', '3 (F30)', '320 d'],
};
const MODEL_KEYS: Record<string, string[]> = {
  golf7: ['Volkswagen', 'Golf VII (5G1)'], passat8: ['Volkswagen', 'Passat B8 (3G2)'], octavia3: ['Škoda', 'Octavia III (5E3)'],
  a3_8v: ['Audi', 'A3 (8V1)'], astraj: ['Opel', 'Astra J'], clio4: ['Renault', 'Clio IV'], f30: ['BMW', '3 (F30)'],
};

@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);

  constructor(private readonly db: DatabaseService, private readonly categories: CategoriesService) {}

  private async meta(key: string): Promise<string | null> {
    return (await this.db.get('SELECT value FROM app_meta WHERE key = ?', key))?.value ?? null;
  }
  private async setMeta(key: string, value: string) {
    await this.db.run('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  /** Kreira tablice i puni bazu (ekvivalent init() iz db.js). Sigurno za višestruko pokretanje. */
  async initDatabase() {
    // advisory lock – ako se pokrene više instanci istovremeno, inicijalizaciju radi samo jedna
    await this.db.tx(async () => {
      await this.db.exec('SELECT pg_advisory_xact_lock(424242)');
      await this.db.exec(SCHEMA_SQL);
      if ((await this.db.get('SELECT COUNT(*) AS n FROM categories')).n === 0) {
        this.logger.log('Prazna baza – punim demo podacima (seed)…');
        await seed({ run: (sql: string, ...p: unknown[]) => this.db.run(sql, ...p), id });
      }
      // Prvi korisnik (administrator)
      if ((await this.db.get('SELECT COUNT(*) AS n FROM users')).n === 0) {
        await this.db.run(`INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')`, 'bogdan', hashPassword('bogdan123'));
        this.logger.warn('Kreiran prvi korisnik bogdan / bogdan123 – promijenite lozinku!');
      }
      // Uloge mijenja administrator u aplikaciji; ako aktivnog administratora nema, to postaje bogdan (da se ne izgubi pristup)
      if (!(await this.db.get(`SELECT 1 AS x FROM users WHERE role = 'admin' AND is_active`))) {
        const r = await this.db.run(`UPDATE users SET role = 'admin', is_active = true WHERE lower(username) = 'bogdan'`);
        if (r.rowCount) this.logger.warn('Nije bilo aktivnog administratora – korisnik bogdan je postavljen za administratora.');
      }
      if (!(await this.meta('vehicle_catalog_imported'))) {
        this.logger.log(`Katalog vozila: ${JSON.stringify(await this.importVehicleCatalog())}`);
        await this.setMeta('vehicle_catalog_imported', '1');
      }
      // katalog kategorija: verzija 2 dodaje "Vozila za dijelove" (uvoz samo dodaje ono što nedostaje)
      const catVer = Number((await this.meta('category_catalog_version')) || ((await this.meta('category_catalog_imported')) ? 1 : 0));
      if (catVer < CATEGORY_CATALOG_VERSION) {
        this.logger.log(`Katalog kategorija: ${JSON.stringify(await this.importCategoryCatalog())}`);
        await this.setMeta('category_catalog_version', String(CATEGORY_CATALOG_VERSION));
      }
      // Crtane demo ilustracije (demo-*.svg) se više ne koriste – ostaju samo prave fotografije
      const cleared = (await this.db.run(`UPDATE parts SET image = NULL WHERE image LIKE 'demo-%'`)).rowCount;
      if (cleared) this.logger.log(`Uklonjene demo slike s ${cleared} dijelova`);
      const partsVer = Number((await this.meta('parts_catalog_version')) || 0);
      if (partsVer < PART_CATALOG.version) {
        this.logger.log(`Katalog dijelova: ${JSON.stringify(await this.importPartCatalog())}`);
        await this.setMeta('parts_catalog_version', String(PART_CATALOG.version));
      }
    });
  }

  /** Briše stare demo ilustracije (demo-*.svg) iz mape slika */
  removeDemoImages(imagesDir: string) {
    if (!fs.existsSync(imagesDir)) return;
    for (const f of fs.readdirSync(imagesDir)) {
      if (f.startsWith('demo-') && f.endsWith('.svg')) fs.rmSync(path.join(imagesDir, f), { force: true });
    }
  }


  private async findPartId(mfrName: string, articleNo: string): Promise<number | null> {
    return (await this.db.get(`SELECT p.id FROM parts p JOIN manufacturers m ON m.id = p.manufacturer_id
      WHERE lower(m.name) = lower(?) AND ${NORM_SQL('p.article_no')} = ?`, mfrName, strip(articleNo)))?.id || null;
  }

  // ================= KATALOG VOZILA =================
  /** Dodaje marke i modele iz ugrađenog kataloga koji još ne postoje (ne briše i ne mijenja postojeće). */
  importVehicleCatalog() {
    const catalog = parseCatalog();
    const res = { makesAdded: 0, modelsAdded: 0 };
    return this.db.tx(async () => {
      for (const mk of catalog) {
        let makeId = (await this.db.get('SELECT id FROM vehicle_makes WHERE lower(name) = lower(?)', mk.name))?.id;
        if (!makeId) { makeId = id(await this.db.run('INSERT INTO vehicle_makes (name) VALUES (?)', mk.name)); res.makesAdded++; }
        // postojeći modeli: točan naziv ili naziv bez oznake u zagradi (npr. "Astra J" = "Astra J (P10)")
        const before = new Set((await this.db.all('SELECT name FROM vehicle_models WHERE make_id = ?', makeId)).map((r) => r.name.toLowerCase()));
        const added = new Set<string>();
        for (const m of mk.models) {
          const full = m.name.toLowerCase();
          const base = full.replace(/\s*\(.*\)\s*$/, '');
          if (before.has(full) || before.has(base) || added.has(full)) continue;
          await this.db.run('INSERT INTO vehicle_models (make_id, name, year_from, year_to) VALUES (?, ?, ?, ?)', makeId, m.name, m.year_from, m.year_to);
          added.add(full);
          res.modelsAdded++;
        }
      }
      return res;
    });
  }

  // ================= KATALOG KATEGORIJA =================
  /** Dodaje kategorije, atribute i dodjele atributa kategorijama koje nedostaju. Ništa ne briše niti preimenuje. */
  importCategoryCatalog() {
    const res = { categoriesAdded: 0, attributesAdded: 0, assignmentsAdded: 0 };
    return this.db.tx(async () => {
      for (const a of ATTRIBUTES) {
        const ex = await this.db.get('SELECT id, data_type, options FROM attributes WHERE lower(name) = lower(?)', a.name);
        if (!ex) {
          await this.db.run('INSERT INTO attributes (name, unit, data_type, options) VALUES (?, ?, ?, ?)', a.name, a.unit, a.type,
            a.options ? JSON.stringify(a.options) : null);
          res.attributesAdded++;
        } else if (ex.data_type === 'select' && a.options) {
          // dopuni moguće vrijednosti postojećeg atributa
          const cur = parseAttr(ex).options;
          const merged = [...cur, ...a.options.filter((o: string) => !cur.includes(o))];
          if (merged.length !== cur.length) await this.db.run('UPDATE attributes SET options = ? WHERE id = ?', JSON.stringify(merged), ex.id);
        }
      }
      const attrId = async (name: string) => (await this.db.get('SELECT id FROM attributes WHERE lower(name) = lower(?)', name))?.id;
      const stack: number[] = []; // stack[depth] = id kategorije
      for (const node of parseTree()) {
        const parent = node.depth > 0 ? stack[node.depth - 1] : null;
        let catId = (await this.db.get('SELECT id FROM categories WHERE parent_id IS NOT DISTINCT FROM ?::int AND lower(name) = lower(?)', parent, node.name))?.id;
        if (!catId) {
          const order = (await this.db.get('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM categories WHERE parent_id IS NOT DISTINCT FROM ?::int', parent)).n;
          catId = id(await this.db.run('INSERT INTO categories (name, parent_id, sort_order) VALUES (?, ?, ?)', node.name, parent, order));
          res.categoriesAdded++;
        }
        if (node.attrs.length) {
          const have = new Set((await this.categories.effectiveAttributes(catId)).map((a) => a.id)); // vlastiti + naslijeđeni
          for (const an of node.attrs) {
            const aid = await attrId(an);
            if (!aid) throw new Error(`Katalog kategorija: nepoznata karakteristika "${an}" (${node.name})`);
            if (have.has(aid)) continue;
            await this.db.run('INSERT INTO category_attributes (category_id, attribute_id) VALUES (?, ?)', catId, aid);
            have.add(aid);
            res.assignmentsAdded++;
          }
        }
        stack[node.depth] = catId;
        stack.length = node.depth + 1;
      }
      return res;
    });
  }

  // ================= KATALOG DIJELOVA =================
  /** Dodaje samo dijelove koji ne postoje (isti proizvođač + kataloški broj), uvijek s količinom 0. Ništa ne briše niti mijenja. */
  importPartCatalog() {
    const res = { partsAdded: 0, relationsAdded: 0, skipped: [] as string[] };
    return this.db.tx(async () => {
      const typeId = async (k: string) => {
        const v = VEHICLE_KEYS[k];
        return v && (await this.db.get(`SELECT t.id FROM vehicle_types t JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id
          WHERE mk.name = ? AND mo.name = ? AND t.name = ? ORDER BY t.id LIMIT 1`, ...v))?.id;
      };
      const modelId = async (k: string) => {
        const v = MODEL_KEYS[k];
        return v && (await this.db.get(`SELECT mo.id FROM vehicle_models mo JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE mk.name = ? AND mo.name = ?
          ORDER BY (SELECT COUNT(*) FROM vehicle_types t WHERE t.model_id = mo.id) DESC, mo.id LIMIT 1`, ...v))?.id;
      };
      const attrs = new Map((await this.db.all('SELECT * FROM attributes')).map((a) => [a.name.toLowerCase(), a]));

      for (const d of PART_CATALOG.parts) {
        if (await this.findPartId(d.manufacturer, d.article_no)) continue;
        const cat = await this.db.get(`SELECT c.id, c.name FROM categories c WHERE lower(c.name) = lower(?)
          ORDER BY NOT EXISTS (SELECT 1 FROM categories x WHERE x.parent_id = c.id) DESC, c.id LIMIT 1`, d.category);
        if (!cat) { res.skipped.push(`${d.manufacturer} ${d.article_no}: nepoznata kategorija "${d.category}"`); continue; }
        let mfr = (await this.db.get('SELECT id FROM manufacturers WHERE lower(name) = lower(?)', d.manufacturer))?.id;
        if (!mfr) mfr = id(await this.db.run('INSERT INTO manufacturers (name, country) VALUES (?, ?)', d.manufacturer, d.manufacturer_country || null));

        const pid = id(await this.db.run(`INSERT INTO parts (article_no, name, category_id, manufacturer_id, description, ean, price, quantity, min_quantity)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`, d.article_no, d.name, cat.id, mfr, d.description || null, d.ean || null, Number(d.price) || 0, d.min_quantity ?? 1));

        for (const [name, raw] of Object.entries<any>(d.attrs || {})) {
          const a = attrs.get(name.toLowerCase());
          if (!a || raw === null || raw === undefined || raw === '') continue;
          let v: any = raw;
          if (a.data_type === 'bool') v = raw === true || raw === 1 || raw === '1' || String(raw).toLowerCase() === 'da' ? '1' : '0';
          else if (a.data_type === 'number') { v = Number(String(raw).replace(',', '.')); if (Number.isNaN(v)) continue; }
          else if (a.data_type === 'select' && !JSON.parse(a.options || '[]').includes(String(raw))) continue;
          await this.db.run('INSERT INTO part_attribute_values (part_id, attribute_id, value) VALUES (?, ?, ?)', pid, a.id, String(v));
        }
        for (const k of new Set<string>(d.vehicles || [])) {
          const t = await typeId(k);
          if (t) await this.db.run('INSERT INTO part_vehicles (part_id, vehicle_type_id) VALUES (?, ?) ON CONFLICT DO NOTHING', pid, t);
        }
        for (const k of new Set<string>(d.models || [])) {
          const mo = await modelId(k);
          if (mo) await this.db.run('INSERT INTO part_models (part_id, model_id) VALUES (?, ?) ON CONFLICT DO NOTHING', pid, mo);
        }
        for (const o of d.oe || []) if (o.number) await this.db.run('INSERT INTO part_oe_numbers (part_id, oe_number, brand) VALUES (?, ?, ?)', pid, o.number, o.brand || null);
        res.partsAdded++;
      }

      // veze (nakon što su svi dijelovi dodani)
      for (const d of PART_CATALOG.parts) {
        const from = await this.findPartId(d.manufacturer, d.article_no);
        if (!from) continue;
        for (const r of d.relations || []) {
          const [m, no] = String(r.to).split('|');
          const to = await this.findPartId(m, no);
          if (!to || to === from || !(RELATION_TYPES as readonly string[]).includes(r.type)) continue;
          const exists = await this.db.get(`SELECT 1 AS x FROM part_relations WHERE relation_type = ? AND
            ((part_id = ? AND related_part_id = ?) OR (?::text IN ('alternative', 'accessory') AND part_id = ? AND related_part_id = ?))`,
          r.type, from, to, r.type, to, from);
          if (exists) continue;
          await this.db.run('INSERT INTO part_relations (part_id, related_part_id, relation_type) VALUES (?, ?, ?)', from, to, r.type);
          res.relationsAdded++;
        }
      }
      return res;
    });
  }
}
