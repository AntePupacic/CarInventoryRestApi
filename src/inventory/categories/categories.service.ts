import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, id } from '../../database/database.service';
import { ANCESTORS, parseAttr, SUBTREE } from '../../database/sql';

// ================= KATEGORIJE I KARAKTERISTIKE (ATRIBUTI) =================
@Injectable()
export class CategoriesService {
  constructor(private readonly db: DatabaseService) {}

  listCategories() {
    return this.db.all(`SELECT c.id, c.parent_id, c.name, c.sort_order,
      (SELECT COUNT(*) FROM parts p WHERE p.category_id = c.id) AS part_count,
      (SELECT COUNT(*) FROM category_attributes ca WHERE ca.category_id = c.id) AS attr_count
      FROM categories c ORDER BY c.sort_order, lower(c.name)`);
  }

  categoryPath(categoryId: number): Promise<{ id: number; name: string }[]> {
    return this.db.all(`${ANCESTORS} SELECT id, name FROM anc ORDER BY depth DESC`, categoryId);
  }

  async saveCategory(c: { id?: number; name?: string; parent_id?: number | null; sort_order?: number | string | null }) {
    if (!c.name || !String(c.name).trim()) throw new BadRequestException('Naziv kategorije je obavezan.');
    const name = String(c.name).trim();
    const parent = c.parent_id ? Number(c.parent_id) : null;
    if (c.id) {
      if (parent) {
        const sub = (await this.db.all(SUBTREE, c.id)).map((r) => r.id);
        if (sub.includes(parent)) throw new BadRequestException('Kategorija ne može biti podkategorija same sebe ili svoje podkategorije.');
      }
      const r = await this.db.run('UPDATE categories SET name = ?, parent_id = ?, sort_order = ? WHERE id = ?', name, parent, Number(c.sort_order) || 0, c.id);
      if (!r.rowCount) throw new NotFoundException('Kategorija nije pronađena.');
      return c.id;
    }
    const order = c.sort_order !== undefined && c.sort_order !== null && c.sort_order !== ''
      ? Number(c.sort_order)
      : (await this.db.get('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM categories WHERE parent_id IS NOT DISTINCT FROM ?::int', parent)).n;
    return id(await this.db.run('INSERT INTO categories (name, parent_id, sort_order) VALUES (?, ?, ?)', name, parent, order));
  }

  async deleteCategory(categoryId: number) {
    const n = (await this.db.get(`SELECT COUNT(*) AS n FROM parts WHERE category_id IN (${SUBTREE})`, categoryId)).n;
    if (n > 0) throw new ConflictException(`Kategorija (ili njene podkategorije) sadrži ${n} dijelova. Premjestite ili obrišite dijelove prije brisanja.`);
    await this.db.run('DELETE FROM categories WHERE id = ?', categoryId);
    return true;
  }

  /** Atributi koji vrijede za kategoriju – vlastiti + naslijeđeni od nadređenih kategorija */
  async effectiveAttributes(categoryId: number) {
    if (!categoryId) return [];
    const rows = await this.db.all(`${ANCESTORS}
      SELECT a.id, a.name, a.unit, a.data_type, a.options, anc.id AS source_category_id, anc.name AS source_category, anc.depth
      FROM anc JOIN category_attributes ca ON ca.category_id = anc.id JOIN attributes a ON a.id = ca.attribute_id
      ORDER BY anc.depth DESC, lower(a.name)`, categoryId);
    return rows.filter((a, i, arr) => arr.findIndex((b) => b.id === a.id) === i).map(parseAttr);
  }

  async categoryAttributeIds(categoryId: number): Promise<number[]> {
    return (await this.db.all('SELECT attribute_id FROM category_attributes WHERE category_id = ?', categoryId)).map((r) => r.attribute_id);
  }

  setCategoryAttributes(categoryId: number, attributeIds: number[]) {
    return this.db.tx(async () => {
      await this.db.run('DELETE FROM category_attributes WHERE category_id = ?', categoryId);
      for (const a of new Set((attributeIds || []).map(Number))) {
        await this.db.run('INSERT INTO category_attributes (category_id, attribute_id) VALUES (?, ?)', categoryId, a);
      }
      return true;
    });
  }

  // ---------- atributi ----------
  async listAttributes() {
    return (await this.db.all(`SELECT a.*,
      (SELECT COUNT(*) FROM category_attributes ca WHERE ca.attribute_id = a.id) AS category_count,
      (SELECT COUNT(*) FROM part_attribute_values v WHERE v.attribute_id = a.id) AS value_count,
      (SELECT string_agg(c.name, ', ') FROM category_attributes ca JOIN categories c ON c.id = ca.category_id WHERE ca.attribute_id = a.id) AS categories
      FROM attributes a ORDER BY lower(a.name)`)).map(parseAttr);
  }

  async saveAttribute(a: { id?: number; name?: string; unit?: string; data_type?: string; options?: string[] }) {
    if (!a.name || !String(a.name).trim()) throw new BadRequestException('Naziv karakteristike je obavezan.');
    const type = ['text', 'number', 'select', 'bool'].includes(a.data_type as string) ? a.data_type : 'text';
    const options = type === 'select' ? JSON.stringify((a.options || []).map((o) => String(o).trim()).filter(Boolean)) : null;
    const dup = await this.db.get('SELECT id FROM attributes WHERE lower(name) = lower(?) AND id IS DISTINCT FROM ?::int', a.name.trim(), a.id || null);
    if (dup) throw new ConflictException('Karakteristika s tim nazivom već postoji.');
    if (a.id) {
      const r = await this.db.run('UPDATE attributes SET name = ?, unit = ?, data_type = ?, options = ? WHERE id = ?', a.name.trim(), a.unit?.trim(), type, options, a.id);
      if (!r.rowCount) throw new NotFoundException('Karakteristika nije pronađena.');
      return a.id;
    }
    return id(await this.db.run('INSERT INTO attributes (name, unit, data_type, options) VALUES (?, ?, ?, ?)', a.name.trim(), a.unit?.trim(), type, options));
  }

  async deleteAttribute(attributeId: number) {
    await this.db.run('DELETE FROM attributes WHERE id = ?', attributeId);
    return true;
  }
}
