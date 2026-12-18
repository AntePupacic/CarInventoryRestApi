import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, id } from '../../database/database.service';
import { toInt } from '../../database/sql';

// Sortiranje modela: po obitelji modela (bez generacije/oznake), zatim kronološki
const ROMAN = /\s+(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)$/;
const modelFamily = (name: string) => name.replace(/\s*\(.*\)\s*$/, '').replace(ROMAN, '').trim();
const collator = new Intl.Collator('hr', { numeric: true, sensitivity: 'base' });
export function sortModels<T extends { name: string; year_from: number | null }>(rows: T[]) {
  return rows.sort((a, b) => collator.compare(modelFamily(a.name), modelFamily(b.name))
    || (a.year_from || 0) - (b.year_from || 0) || collator.compare(a.name, b.name));
}

// ================= PROIZVOĐAČI I VOZILA =================
@Injectable()
export class VehiclesService {
  constructor(private readonly db: DatabaseService) {}

  // ---------- proizvođači ----------
  listManufacturers() {
    return this.db.all(`SELECT m.*, (SELECT COUNT(*) FROM parts p WHERE p.manufacturer_id = m.id) AS part_count
      FROM manufacturers m ORDER BY lower(m.name)`);
  }

  async saveManufacturer(m: { id?: number; name?: string; country?: string }) {
    if (!m.name || !String(m.name).trim()) throw new BadRequestException('Naziv proizvođača je obavezan.');
    const dup = await this.db.get('SELECT id FROM manufacturers WHERE lower(name) = lower(?) AND id IS DISTINCT FROM ?::int', m.name.trim(), m.id || null);
    if (dup) throw new ConflictException('Proizvođač s tim nazivom već postoji.');
    if (m.id) {
      const r = await this.db.run('UPDATE manufacturers SET name = ?, country = ? WHERE id = ?', m.name.trim(), m.country?.trim(), m.id);
      if (!r.rowCount) throw new NotFoundException('Proizvođač nije pronađen.');
      return m.id;
    }
    return id(await this.db.run('INSERT INTO manufacturers (name, country) VALUES (?, ?)', m.name.trim(), m.country?.trim()));
  }

  async deleteManufacturer(manufacturerId: number) {
    await this.db.run('DELETE FROM manufacturers WHERE id = ?', manufacturerId);
    return true;
  }

  // ---------- marke ----------
  listMakes() {
    return this.db.all(`SELECT mk.*, (SELECT COUNT(*) FROM vehicle_models mo WHERE mo.make_id = mk.id) AS model_count
      FROM vehicle_makes mk ORDER BY lower(mk.name)`);
  }

  async saveMake(m: { id?: number; name?: string }) {
    if (!m.name || !String(m.name).trim()) throw new BadRequestException('Naziv marke je obavezan.');
    if (m.id) {
      const r = await this.db.run('UPDATE vehicle_makes SET name = ? WHERE id = ?', m.name.trim(), m.id);
      if (!r.rowCount) throw new NotFoundException('Marka nije pronađena.');
      return m.id;
    }
    return id(await this.db.run('INSERT INTO vehicle_makes (name) VALUES (?)', m.name.trim()));
  }

  async deleteMake(makeId: number) {
    await this.db.run('DELETE FROM vehicle_makes WHERE id = ?', makeId);
    return true;
  }

  // ---------- modeli ----------
  async listModels(makeId: number) {
    return sortModels(await this.db.all(`SELECT mo.*, (SELECT COUNT(*) FROM vehicle_types t WHERE t.model_id = mo.id) AS type_count
      FROM vehicle_models mo WHERE mo.make_id = ?`, makeId));
  }

  async saveModel(m: { id?: number; make_id?: number; name?: string; year_from?: any; year_to?: any }) {
    if (!m.name || !String(m.name).trim()) throw new BadRequestException('Naziv modela je obavezan.');
    if (m.id) {
      const r = await this.db.run('UPDATE vehicle_models SET name = ?, year_from = ?, year_to = ? WHERE id = ?', m.name.trim(), toInt(m.year_from), toInt(m.year_to), m.id);
      if (!r.rowCount) throw new NotFoundException('Model nije pronađen.');
      return m.id;
    }
    if (!m.make_id) throw new BadRequestException('Marka (make_id) je obavezna.');
    return id(await this.db.run('INSERT INTO vehicle_models (make_id, name, year_from, year_to) VALUES (?, ?, ?, ?)', m.make_id, m.name.trim(), toInt(m.year_from), toInt(m.year_to)));
  }

  async deleteModel(modelId: number) {
    await this.db.run('DELETE FROM vehicle_models WHERE id = ?', modelId);
    return true;
  }

  // ---------- tipovi / motori ----------
  listTypes(modelId: number) {
    return this.db.all(`SELECT t.*, (SELECT COUNT(*) FROM part_vehicles pv WHERE pv.vehicle_type_id = t.id) AS part_count
      FROM vehicle_types t WHERE t.model_id = ? ORDER BY lower(t.name), t.power_kw`, modelId);
  }

  async saveType(t: { id?: number; model_id?: number; name?: string; engine_code?: string; fuel?: string; power_kw?: any; ccm?: any; year_from?: any; year_to?: any }) {
    if (!t.name || !String(t.name).trim()) throw new BadRequestException('Naziv tipa/motora je obavezan.');
    const vals = [t.name.trim(), t.engine_code?.trim(), t.fuel, toInt(t.power_kw), toInt(t.ccm), toInt(t.year_from), toInt(t.year_to)];
    if (t.id) {
      const r = await this.db.run('UPDATE vehicle_types SET name = ?, engine_code = ?, fuel = ?, power_kw = ?, ccm = ?, year_from = ?, year_to = ? WHERE id = ?', ...vals, t.id);
      if (!r.rowCount) throw new NotFoundException('Tip vozila nije pronađen.');
      return t.id;
    }
    if (!t.model_id) throw new BadRequestException('Model (model_id) je obavezan.');
    return id(await this.db.run('INSERT INTO vehicle_types (name, engine_code, fuel, power_kw, ccm, year_from, year_to, model_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...vals, t.model_id));
  }

  async deleteType(typeId: number) {
    await this.db.run('DELETE FROM vehicle_types WHERE id = ?', typeId);
    return true;
  }

  async getVehicleType(typeId: number) {
    const t = await this.db.get(`SELECT t.*, mo.name AS model_name, mo.id AS model_id, mk.name AS make_name, mk.id AS make_id
      FROM vehicle_types t JOIN vehicle_models mo ON mo.id = t.model_id JOIN vehicle_makes mk ON mk.id = mo.make_id WHERE t.id = ?`, typeId);
    if (!t) throw new NotFoundException('Tip vozila nije pronađen.');
    return t;
  }
}
