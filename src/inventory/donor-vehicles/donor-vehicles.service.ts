import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { DONOR_CATEGORY, fold, NORM_SQL, strip } from '../../database/sql';
import { CategoriesService } from '../categories/categories.service';
import { PartInput, PartsService } from '../parts/parts.service';
import { VehiclePartsService } from '../vehicle-parts/vehicle-parts.service';

// ================= VOZILA ZA DIJELOVE (DONOR VOZILA) =================
// Cijelo vozilo je stavka inventara u kategoriji "Vozila za dijelove" (cijena, lokacija, zaliha, povijest zalihe).
// Karakteristike vozila (VIN, godina, km…) su obične karakteristike kategorije, a vozilo je povezano s tipom/modelom.
// Dijelovi skinuti s vozila vežu se vezom "kit" (vozilo -> sadrži dio), bez novih tablica.

export { DONOR_CATEGORY };
const HARVEST_NOTE = 'Skinuto s vozila za dijelove';

export interface DonorVehicleInput {
  /** vozilo tekstom, npr. "vw golf 7 1.6 tdi" (ili vehicleTypeId / vehicleModelId) */
  vehicle?: string;
  vehicleTypeId?: number;
  vehicleModelId?: number;
  vin?: string;
  year?: number;
  mileage_km?: number;
  color?: string;
  /** Ručni | Automatski | DSG / dvostruko kvačilo | CVT */
  transmission?: string;
  /** Vozno | Nevozno | Havarirano | Djelomično rastavljeno | Rastavljeno */
  condition?: string;
  /** zadano iz tipa vozila */
  fuel?: string;
  engine_code?: string;
  power_kw?: number;
  price?: number;
  location?: string;
  description?: string;
  image?: string | null;
  /** vlastiti naziv; zadano "Auto za dijelove – <marka model tip> (<godina>)" */
  name?: string;
}

/** naziv karakteristike -> polje unosa */
const ATTR_FIELDS: [string, keyof DonorVehicleInput][] = [
  ['VIN', 'vin'], ['Godina proizvodnje', 'year'], ['Kilometraža', 'mileage_km'], ['Boja vozila', 'color'],
  ['Vrsta goriva', 'fuel'], ['Vrsta mjenjača', 'transmission'], ['Oznaka motora', 'engine_code'],
  ['Snaga motora', 'power_kw'], ['Stanje vozila', 'condition'],
];

@Injectable()
export class DonorVehiclesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly parts: PartsService,
    private readonly categories: CategoriesService,
    private readonly vehicleParts: VehiclePartsService,
  ) {}

  async categoryId(): Promise<number> {
    const c = await this.db.get('SELECT id FROM categories WHERE parent_id IS NULL AND lower(name) = lower(?)', DONOR_CATEGORY);
    if (!c) throw new NotFoundException(`Kategorija "${DONOR_CATEGORY}" ne postoji – pokrenite uvoz kataloga kategorija.`);
    return c.id;
  }

  /** Vozilo iz teksta/id-a -> tip (motor) ili model */
  private async resolveVehicle(d: DonorVehicleInput) {
    if (d.vehicleTypeId) {
      const t = await this.db.get(`SELECT t.*, mo.name AS model_name, mk.name AS make_name, mk.name || ' ' || mo.name || ' ' || t.name AS label
        FROM vehicle_types t JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE t.id = ?`, d.vehicleTypeId);
      if (!t) throw new NotFoundException('Tip vozila nije pronađen.');
      return { kind: 'type' as const, type: t, label: t.label as string };
    }
    if (d.vehicleModelId) {
      const m = await this.db.get(`SELECT mo.*, mk.name AS make_name, mk.name || ' ' || mo.name AS label
        FROM vehicle_models mo JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE mo.id = ?`, d.vehicleModelId);
      if (!m) throw new NotFoundException('Model vozila nije pronađen.');
      return { kind: 'model' as const, model: m, label: m.label as string };
    }
    if (!d.vehicle || !String(d.vehicle).trim()) throw new BadRequestException('Navedite vozilo (npr. "vw golf 7 1.6 tdi") ili vehicleTypeId / vehicleModelId.');
    const { types, models } = await this.vehicleParts.searchVehicles(d.vehicle, 20);
    // upit pogađa samo model (bez motora) -> vozilo se veže uz model; inače uz točno jedan tip
    if (models.length === 1 && !types.some((t) => t.model_id !== models[0].id)) {
      return { kind: 'model' as const, model: models[0], label: models[0].label as string };
    }
    if (types.length === 1) return { kind: 'type' as const, type: types[0], label: types[0].label as string };
    if (!types.length && !models.length) {
      throw new NotFoundException(`Vozilo "${d.vehicle}" nije pronađeno. Dodajte marku/model/tip u Vozila ili navedite vehicleTypeId.`);
    }
    const options = [...types.map((t) => `${t.label} (vehicleTypeId ${t.id})`), ...models.map((m) => `${m.label} (vehicleModelId ${m.id})`)];
    throw new ConflictException(`"${d.vehicle}" odgovara više vozila – preciznije upišite ili navedite id: ${options.slice(0, 10).join('; ')}`);
  }

  private async attributeIds(): Promise<Map<string, any>> {
    return new Map((await this.db.all('SELECT * FROM attributes')).map((a) => [a.name.toLowerCase(), a]));
  }

  private validate(d: DonorVehicleInput) {
    if (d.vin !== undefined && d.vin !== null && String(d.vin).trim()) {
      const vin = String(d.vin).trim().toUpperCase();
      if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) throw new BadRequestException('VIN mora imati 17 znakova (slova bez I, O, Q i brojke).');
      d.vin = vin;
    }
    const now = new Date().getFullYear() + 1;
    if (d.year !== undefined && d.year !== null && (Number(d.year) < 1900 || Number(d.year) > now)) throw new BadRequestException('Neispravna godina proizvodnje.');
    if (d.mileage_km !== undefined && d.mileage_km !== null && Number(d.mileage_km) < 0) throw new BadRequestException('Kilometraža ne može biti negativna.');
  }

  /** Unos vozila za dijelove, npr. { vehicle: "vw 7 1.6tdi", vin, year, mileage_km, price } */
  async create(d: DonorVehicleInput, username: string) {
    this.validate(d);
    const v = await this.resolveVehicle(d);
    if (d.vin) {
      const dup = await this.db.get(`SELECT p.id, p.name FROM parts p JOIN part_attribute_values v ON v.part_id = p.id
        JOIN attributes a ON a.id = v.attribute_id WHERE a.name = 'VIN' AND upper(v.value) = ?`, d.vin);
      if (dup) throw new ConflictException(`Vozilo s VIN-om ${d.vin} već postoji (id ${dup.id}: ${dup.name}).`);
    }
    // podaci iz tipa vozila, ako nisu upisani
    if (v.kind === 'type') {
      d.fuel ??= v.type.fuel || undefined;
      d.engine_code ??= v.type.engine_code || undefined;
      d.power_kw ??= v.type.power_kw || undefined;
    }
    const attrs = await this.attributeIds();
    const attributes: Record<string, unknown> = {};
    for (const [name, field] of ATTR_FIELDS) {
      const val = d[field];
      const a = attrs.get(name.toLowerCase());
      if (!a || val === undefined || val === null || String(val).trim() === '') continue;
      if (a.data_type === 'select' && !JSON.parse(a.options || '[]').includes(String(val))) {
        throw new BadRequestException(`"${val}" nije dopuštena vrijednost za ${name}: ${JSON.parse(a.options || '[]').join(', ')}.`);
      }
      attributes[a.id] = val;
    }
    const year = d.year ? ` (${d.year})` : '';
    const input: PartInput = {
      name: d.name?.trim() || `Auto za dijelove – ${v.label}${year}`,
      article_no: d.vin || undefined,
      category_id: await this.categoryId(),
      description: d.description,
      price: d.price,
      quantity: 1, // vozilo je uvijek jedan komad
      min_quantity: 0,
      location: d.location,
      image: d.image,
      attributes,
      vehicles: v.kind === 'type' ? [v.type.id] : [],
      models: v.kind === 'model' ? [v.model.id] : [],
    };
    const id = await this.parts.savePart(input, username);
    return { id, name: input.name, vehicle: { kind: v.kind, id: v.kind === 'type' ? v.type.id : v.model.id, label: v.label } };
  }

  /** Popis vozila za dijelove s osnovnim podacima i brojem skinutih dijelova */
  async list(f: { q?: string; inStock?: boolean } = {}) {
    const cat = await this.categoryId();
    const where: string[] = ['p.category_id = ?'];
    const params: unknown[] = [cat];
    if (f.inStock) where.push('p.quantity > 0');
    if (f.q && String(f.q).trim()) {
      for (const t of String(f.q).trim().split(/\s+/).slice(0, 10)) {
        where.push(`(fold(p.name) LIKE ? OR ${NORM_SQL('p.article_no')} LIKE ? OR fold(p.location) LIKE ?
          OR EXISTS (SELECT 1 FROM part_attribute_values av WHERE av.part_id = p.id AND fold(av.value) LIKE ?))`);
        const like = `%${fold(t)}%`;
        params.push(like, `%${strip(t)}%`, like, like);
      }
    }
    const attr = (name: string, alias: string) =>
      `(SELECT v.value FROM part_attribute_values v JOIN attributes a ON a.id = v.attribute_id WHERE v.part_id = p.id AND a.name = '${name}') AS ${alias}`;
    return this.db.all(`SELECT p.id, p.name, p.price, p.quantity, p.location, p.image, p.created_at,
        ${attr('VIN', 'vin')}, ${attr('Godina proizvodnje', 'year')}, ${attr('Kilometraža', 'mileage_km')}, ${attr('Boja vozila', 'color')},
        ${attr('Vrsta goriva', 'fuel')}, ${attr('Vrsta mjenjača', 'transmission')}, ${attr('Oznaka motora', 'engine_code')},
        ${attr('Snaga motora', 'power_kw')}, ${attr('Stanje vozila', 'condition')},
        COALESCE(
          (SELECT mk.name || ' ' || mo.name || ' ' || t.name FROM part_vehicles pv JOIN vehicle_types t ON t.id = pv.vehicle_type_id
             JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE pv.part_id = p.id LIMIT 1),
          (SELECT mk.name || ' ' || mo.name FROM part_models pm JOIN vehicle_models mo ON mo.id = pm.model_id
             JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE pm.part_id = p.id LIMIT 1)) AS vehicle,
        (SELECT COUNT(*) FROM part_relations r WHERE r.part_id = p.id AND r.relation_type = 'kit') AS harvested_parts,
        (SELECT COALESCE(SUM(hp.quantity), 0) FROM part_relations r JOIN parts hp ON hp.id = r.related_part_id
           WHERE r.part_id = p.id AND r.relation_type = 'kit') AS harvested_in_stock,
        (SELECT COALESCE(SUM(hp.quantity * hp.price), 0) FROM part_relations r JOIN parts hp ON hp.id = r.related_part_id
           WHERE r.part_id = p.id AND r.relation_type = 'kit') AS harvested_value
      FROM parts p WHERE ${where.join(' AND ')}
      ORDER BY p.id DESC`, ...params);
  }

  private async ensureDonor(id: number) {
    const p = await this.db.get('SELECT p.id, p.name, p.category_id FROM parts p WHERE p.id = ?', id);
    if (!p || p.category_id !== (await this.categoryId())) throw new NotFoundException('Vozilo za dijelove nije pronađeno.');
    return p;
  }

  /** Detalji vozila (kao GET /parts/:id) + popis dijelova skinutih s njega */
  async get(id: number) {
    await this.ensureDonor(id);
    const part = await this.parts.getPart(id);
    const harvested = await this.db.all(`SELECT r.id AS relation_id, r.note, p.id, p.article_no, p.name, p.quantity, p.price, p.location, p.image,
        c.name AS category_name, m.name AS manufacturer_name
      FROM part_relations r JOIN parts p ON p.id = r.related_part_id
      LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
      WHERE r.part_id = ? AND r.relation_type = 'kit' ORDER BY lower(c.name), lower(p.name)`, id);
    const summary = {
      parts: harvested.length,
      in_stock: harvested.reduce((s, p) => s + p.quantity, 0),
      value: Math.round(harvested.reduce((s, p) => s + p.quantity * p.price, 0) * 100) / 100,
    };
    return { ...part, harvested, harvested_summary: summary };
  }

  /**
   * Dio skinut s vozila: novi dio (PartInput) ili postojeći ({ partId }).
   * Novi dio automatski dobiva vozila donora, "Stanje dijela = Rabljeno" (ako kategorija ima tu karakteristiku) i vezu na donor.
   */
  async addPart(donorId: number, d: PartInput & { partId?: number; note?: string }, username: string) {
    const donor = await this.ensureDonor(donorId);
    return this.db.tx(async () => {
      let partId = d.partId ? Number(d.partId) : null;
      if (partId) {
        if (!(await this.db.get('SELECT 1 AS x FROM parts WHERE id = ?', partId))) throw new NotFoundException('Dio nije pronađen.');
      } else {
        if (!d.category_id) throw new BadRequestException('Kategorija je obavezna.');
        if (Number(d.category_id) === donor.category_id) throw new BadRequestException('Dio ne može biti u kategoriji "Vozila za dijelove".');
        const vehicles = d.vehicles ?? (await this.db.all('SELECT vehicle_type_id FROM part_vehicles WHERE part_id = ?', donorId)).map((r) => r.vehicle_type_id);
        const models = d.models ?? (await this.db.all('SELECT model_id FROM part_models WHERE part_id = ?', donorId)).map((r) => r.model_id);
        const attributes = { ...(d.attributes || {}) };
        const used = (await this.categories.effectiveAttributes(Number(d.category_id))).find((a) => a.name === 'Stanje dijela');
        if (used && attributes[used.id] === undefined) attributes[used.id] = 'Rabljeno';
        partId = await this.parts.savePart({
          ...d, id: undefined, vehicles, models, attributes,
          quantity: d.quantity ?? 1,
          description: d.description ?? `${HARVEST_NOTE}: ${donor.name}`,
        }, username);
      }
      const relationId = await this.parts.addRelation(donorId, partId!, 'kit', d.note || HARVEST_NOTE);
      return { id: partId, relationId };
    });
  }

  /** Uklanja vezu dio ↔ vozilo (sam dio ostaje u inventaru) */
  async removePart(donorId: number, partId: number) {
    await this.ensureDonor(donorId);
    const r = await this.db.run("DELETE FROM part_relations WHERE part_id = ? AND related_part_id = ? AND relation_type = 'kit'", donorId, partId);
    if (!r.rowCount) throw new NotFoundException('Taj dio nije vezan uz ovo vozilo.');
    return true;
  }
}
