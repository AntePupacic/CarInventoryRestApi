// Zajednički SQL fragmenti i pomoćne funkcije (preneseno iz db.js)

/** Sve podkategorije zadane kategorije (uključujući nju) – 1 parametar */
export const SUBTREE = `WITH RECURSIVE sub(id) AS (SELECT ?::int UNION ALL SELECT c.id FROM categories c JOIN sub ON c.parent_id = sub.id) SELECT id FROM sub`;

/** Svi preci kategorije (depth 0 = sama kategorija) – 1 parametar */
export const ANCESTORS = `WITH RECURSIVE anc(id, parent_id, name, depth) AS (
  SELECT id, parent_id, name, 0 FROM categories WHERE id = ?::int
  UNION ALL SELECT c.id, c.parent_id, c.name, anc.depth + 1 FROM categories c JOIN anc ON c.id = anc.parent_id)`;

/** Kataloški/OE broj bez razmaka, crtica, točaka i kosih crta, velikim slovima */
export const strip = (s: unknown) => String(s || '').replace(/[\s\-./]/g, '').toUpperCase();
export const NORM_SQL = (col: string) => `UPPER(REPLACE(REPLACE(REPLACE(REPLACE(${col},' ',''),'-',''),'.',''),'/',''))`;

/** Normalizacija za pretragu: mala slova, bez dijakritika (č→c, š→s, ž→z, đ→d…) – ista logika kao SQL fold() */
export const fold = (s: unknown) =>
  s === null || s === undefined
    ? null
    : String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

export const toInt = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : parseInt(String(v), 10) || null;
/** Glavna kategorija za cijela vozila za dijelove (donor vozila) – takva stavka je uvijek jedan komad */
export const DONOR_CATEGORY = 'Vozila za dijelove';

/** true/false/1/0/'da'/'ne'… → boolean; prazno ili nepoznato → undefined */
export const toBool = (v: unknown): boolean | undefined => {
  if (v === true || v === false) return v;
  const s = v === null || v === undefined ? '' : String(v).trim().toLowerCase();
  if (['true', '1', 'da', 'yes'].includes(s)) return true;
  if (['false', '0', 'ne', 'no'].includes(s)) return false;
  return undefined;
};
export const toNum = (v: unknown): number =>
  v === null || v === undefined || v === '' ? 0 : Number(String(v).replace(',', '.')) || 0;

export interface Attribute {
  id: number;
  name: string;
  unit: string | null;
  data_type: 'text' | 'number' | 'select' | 'bool';
  options: any;
  [k: string]: any;
}

export function parseAttr<T extends { options?: any }>(a: T): T & { options: string[] } {
  let options: string[] = [];
  try {
    options = a.options ? (Array.isArray(a.options) ? a.options : JSON.parse(a.options)) : [];
  } catch {
    options = [];
  }
  return { ...a, options };
}

export const RELATION_TYPES = ['alternative', 'kit', 'accessory', 'replaced_by'] as const;
export const MOVEMENT_TYPES = ['initial', 'in', 'out', 'adjust', 'count', 'transfer'] as const;
