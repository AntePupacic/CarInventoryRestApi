// (preneseno iz CarInventoryApp/src/main/excel.js – vraća Buffer umjesto pisanja datoteke)
// Izvoz dijelova u Excel (.xlsx) – više listova: Dijelovi, Vozila, OE brojevi, Veze, Info
const ExcelJS = require('exceljs');

const NAVY = 'FF0F2742';
const LOW_FILL = 'FFFFF3E8';
const OUT_FILL = 'FFFDECEE';
const MONEY = '#,##0.00 "€"';

const REL_LABEL = {
  alternative: 'Zamjenski dio',
  kit: 'Sadrži (dio kompleta)',
  accessory: 'Potreban / dodatni dio',
  replaced_by: 'Zamijenjen novim',
};

function styleSheet(ws) {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (ws.columnCount) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}

function partLabel(p) {
  return [p.manufacturer_name, p.article_no].filter(Boolean).join(' ');
}

async function buildWorkbook(data, description) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Auto dijelovi – Inventar';
  wb.created = new Date();

  const byId = new Map(data.parts.map((p) => [p.id, p]));
  const valueMap = new Map();
  for (const v of data.values) valueMap.set(`${v.part_id}:${v.attribute_id}`, v.value);
  const oeByPart = new Map();
  for (const o of data.oe) {
    if (!oeByPart.has(o.part_id)) oeByPart.set(o.part_id, []);
    oeByPart.get(o.part_id).push(o.oe_number);
  }
  const locByPart = new Map();
  for (const l of data.locations || []) {
    if (!locByPart.has(l.part_id)) locByPart.set(l.part_id, []);
    locByPart.get(l.part_id).push(l);
  }
  // dio na više lokacija: "A-01-03 (3), Dvorište (2)"
  const locationText = (p) => {
    const list = (locByPart.get(p.id) || []).filter((l) => l.quantity > 0);
    return list.length > 1 ? list.map((l) => `${l.location || 'Bez lokacije'} (${l.quantity})`).join(', ') : p.location || '';
  };
  const vehCount = new Map();
  for (const v of data.vehicles) vehCount.set(v.part_id, (vehCount.get(v.part_id) || 0) + 1);

  // ---------- List 1: Dijelovi ----------
  const ws = wb.addWorksheet('Dijelovi');
  const base = [
    { header: 'ID', key: 'id', width: 7 },
    { header: 'Kataloški broj', key: 'article_no', width: 18 },
    { header: 'Proizvođač', key: 'manufacturer', width: 16 },
    { header: 'Naziv', key: 'name', width: 38 },
    { header: 'Kategorija', key: 'category', width: 40 },
    { header: 'EAN', key: 'ean', width: 16 },
    { header: 'Lokacija', key: 'location', width: 18 },
    { header: 'Količina', key: 'quantity', width: 10 },
    { header: 'Min. zaliha', key: 'min_quantity', width: 10 },
    { header: 'Cijena (EUR)', key: 'price', width: 13, style: { numFmt: MONEY } },
    { header: 'Vrijednost (EUR)', key: 'value', width: 15, style: { numFmt: MONEY } },
    { header: 'Status zalihe', key: 'status', width: 13 },
    { header: 'OE brojevi', key: 'oe', width: 30 },
    { header: 'Br. vozila', key: 'vehicles', width: 9 },
    { header: 'Opis', key: 'description', width: 30 },
  ];
  const attrCols = data.attributes.map((a) => ({
    header: a.unit ? `${a.name} (${a.unit})` : a.name,
    key: `a${a.id}`,
    width: Math.max(12, Math.min(28, a.name.length + 6)),
  }));
  ws.columns = [...base, ...attrCols];

  data.parts.forEach((p, i) => {
    const r = i + 2;
    const row = {
      id: p.id,
      article_no: p.article_no || '',
      manufacturer: p.manufacturer_name || '',
      name: p.name,
      category: p.category_path,
      ean: p.ean || '',
      location: locationText(p),
      quantity: p.quantity,
      min_quantity: p.min_quantity,
      price: p.price,
      value: { formula: `H${r}*J${r}`, result: p.quantity * p.price },
      status: p.quantity <= 0 ? 'Nema' : p.quantity <= p.min_quantity ? 'Niska' : 'OK',
      oe: (oeByPart.get(p.id) || []).join(', '),
      vehicles: vehCount.get(p.id) || 0,
      description: p.description || '',
    };
    for (const a of data.attributes) {
      const v = valueMap.get(`${p.id}:${a.id}`);
      if (v === undefined) continue;
      if (a.data_type === 'number' && v !== '' && !Number.isNaN(Number(v))) row[`a${a.id}`] = Number(v);
      else if (a.data_type === 'bool') row[`a${a.id}`] = v === '1' ? 'Da' : 'Ne';
      else row[`a${a.id}`] = v;
    }
    const added = ws.addRow(row);
    if (row.status !== 'OK') {
      const fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: row.status === 'Nema' ? OUT_FILL : LOW_FILL } };
      for (let c = 1; c <= base.length; c++) added.getCell(c).fill = fill;
    }
  });
  styleSheet(ws);

  if (data.parts.length) {
    const last = data.parts.length + 1;
    const total = ws.addRow({
      name: 'UKUPNO',
      quantity: { formula: `SUBTOTAL(9,H2:H${last})` },
      value: { formula: `SUBTOTAL(9,K2:K${last})` },
    });
    total.font = { bold: true };
    total.eachCell((c) => { c.border = { top: { style: 'medium' } }; });
  }

  // ---------- List: Lokacije (jedan redak = jedan dio na jednoj lokaciji) ----------
  const wl = wb.addWorksheet('Lokacije');
  wl.columns = [
    { header: 'Lokacija', key: 'location', width: 18 },
    { header: 'Kataloški broj', key: 'article_no', width: 18 },
    { header: 'Proizvođač', key: 'manufacturer', width: 16 },
    { header: 'Naziv dijela', key: 'name', width: 36 },
    { header: 'Količina', key: 'quantity', width: 10 },
  ];
  [...(data.locations || [])].sort((a, b) => a.location.localeCompare(b.location, 'hr', { numeric: true })).forEach((l) => {
    const p = byId.get(l.part_id);
    wl.addRow({ location: l.location || 'Bez lokacije', article_no: p.article_no || '', manufacturer: p.manufacturer_name || '', name: p.name, quantity: l.quantity });
  });
  styleSheet(wl);

  // ---------- List 2: Vozila ----------
  const wv = wb.addWorksheet('Vozila');
  wv.columns = [
    { header: 'Kataloški broj', key: 'article_no', width: 18 },
    { header: 'Proizvođač', key: 'manufacturer', width: 16 },
    { header: 'Naziv dijela', key: 'name', width: 36 },
    { header: 'Marka', key: 'make', width: 14 },
    { header: 'Model', key: 'model', width: 22 },
    { header: 'Tip / motor', key: 'type', width: 14 },
    { header: 'Oznaka motora', key: 'engine_code', width: 14 },
    { header: 'Gorivo', key: 'fuel', width: 10 },
    { header: 'kW', key: 'power_kw', width: 7 },
    { header: 'KS', key: 'hp', width: 7 },
    { header: 'ccm', key: 'ccm', width: 8 },
    { header: 'Od godine', key: 'year_from', width: 10 },
    { header: 'Do godine', key: 'year_to', width: 10 },
  ];
  for (const v of data.vehicles) {
    const p = byId.get(v.part_id);
    wv.addRow({
      article_no: p.article_no || '', manufacturer: p.manufacturer_name || '', name: p.name,
      make: v.make, model: v.model, type: v.type, engine_code: v.engine_code || '', fuel: v.fuel || '',
      power_kw: v.power_kw, hp: v.power_kw ? Math.round(v.power_kw * 1.36) : null, ccm: v.ccm, year_from: v.year_from, year_to: v.year_to,
    });
  }
  styleSheet(wv);

  // ---------- List 3: OE brojevi ----------
  const wo = wb.addWorksheet('OE brojevi');
  wo.columns = [
    { header: 'Kataloški broj', key: 'article_no', width: 18 },
    { header: 'Proizvođač', key: 'manufacturer', width: 16 },
    { header: 'Naziv dijela', key: 'name', width: 36 },
    { header: 'OE broj', key: 'oe_number', width: 22 },
    { header: 'Marka', key: 'brand', width: 12 },
  ];
  for (const o of data.oe) {
    const p = byId.get(o.part_id);
    wo.addRow({ article_no: p.article_no || '', manufacturer: p.manufacturer_name || '', name: p.name, oe_number: o.oe_number, brand: o.brand || '' });
  }
  styleSheet(wo);

  // ---------- List 4: Veze između dijelova ----------
  const wr = wb.addWorksheet('Veze dijelova');
  wr.columns = [
    { header: 'Dio', key: 'part', width: 26 },
    { header: 'Naziv dijela', key: 'name', width: 34 },
    { header: 'Vrsta veze', key: 'type', width: 24 },
    { header: 'Povezani dio', key: 'related', width: 26 },
    { header: 'Naziv povezanog dijela', key: 'related_name', width: 34 },
    { header: 'Napomena', key: 'note', width: 26 },
  ];
  for (const r of data.relations) {
    wr.addRow({
      part: partLabel({ manufacturer_name: r.manufacturer, article_no: r.article_no }), name: r.name,
      type: REL_LABEL[r.relation_type] || r.relation_type,
      related: partLabel({ manufacturer_name: r.related_manufacturer, article_no: r.related_article_no }), related_name: r.related_name,
      note: r.note || '',
    });
  }
  styleSheet(wr);

  // ---------- List 5: Info ----------
  const wi = wb.addWorksheet('Info');
  wi.columns = [{ width: 24 }, { width: 70 }];
  const totalValue = data.parts.reduce((s, p) => s + p.quantity * p.price, 0);
  const rows = [
    ['Izvoz inventara autodijelova', ''],
    ['Datum izvoza', new Date().toLocaleString('hr-HR')],
    ['Filteri', description || 'Svi dijelovi'],
    ['Broj artikala', data.parts.length],
    ['Ukupno komada', data.parts.reduce((s, p) => s + p.quantity, 0)],
    ['Vrijednost zalihe (EUR)', totalValue],
  ];
  rows.forEach((r) => wi.addRow(r));
  wi.getRow(1).font = { bold: true, size: 14 };
  wi.getCell('B6').numFmt = MONEY;
  for (let i = 2; i <= rows.length; i++) wi.getCell(`A${i}`).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
  return { parts: data.parts.length };
}

// ================= POVIJEST ZALIHA =================
const MOVEMENT_LABEL = { initial: 'Početno stanje', in: 'Ulaz', out: 'Izlaz', adjust: 'Korekcija', count: 'Inventura', transfer: 'Premještaj' };

// rows: promjene kronološkim redom (db.exportMovementsData)
async function buildMovementsWorkbook(rows, description) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Auto dijelovi – Inventar';
  wb.created = new Date();

  // ---------- List 1: Promjene (jedan redak = jedna promjena; pogodno za pivot tablice) ----------
  const ws = wb.addWorksheet('Promjene');
  ws.columns = [
    { header: 'Datum i vrijeme', key: 'date', width: 19, style: { numFmt: 'dd.mm.yyyy hh:mm' } },
    { header: 'Datum', key: 'day', width: 11, style: { numFmt: 'dd.mm.yyyy' } },
    { header: 'Mjesec', key: 'month', width: 9 },
    { header: 'Vrsta', key: 'type', width: 14 },
    { header: 'Kataloški broj', key: 'article_no', width: 18 },
    { header: 'Proizvođač', key: 'manufacturer', width: 16 },
    { header: 'Naziv dijela', key: 'name', width: 36 },
    { header: 'Kategorija', key: 'category', width: 36 },
    { header: 'Promjena (kom)', key: 'delta', width: 10 },
    { header: 'Ulaz (kom)', key: 'in', width: 9 },
    { header: 'Izlaz (kom)', key: 'out', width: 9 },
    { header: 'Stanje nakon', key: 'qty_after', width: 10 },
    { header: 'Cijena (EUR)', key: 'price', width: 12, style: { numFmt: MONEY } },
    { header: 'Vrijednost promjene (EUR)', key: 'value', width: 14, style: { numFmt: MONEY } },
    { header: 'Napomena', key: 'note', width: 30 },
    { header: 'Korisnik', key: 'user', width: 12 },
    { header: 'Dio obrisan', key: 'deleted', width: 9 },
    { header: 'Lokacija', key: 'location', width: 18 },
    { header: 'Na lokaciju', key: 'location_to', width: 18 },
    { header: 'Premješteno (kom)', key: 'moved', width: 12 },
  ];
  const toDate = (s) => { const [d, t = '00:00:00'] = s.split(' '); const [y, mo, da] = d.split('-').map(Number); const [h, mi, se] = t.split(':').map(Number); return new Date(Date.UTC(y, mo - 1, da, h, mi, se)); };
  rows.forEach((m, i) => {
    const r = i + 2;
    const dt = toDate(m.created_at);
    ws.addRow({
      date: dt,
      day: new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())),
      month: m.created_at.slice(0, 7),
      type: MOVEMENT_LABEL[m.type] || m.type,
      article_no: m.article_no || '',
      manufacturer: m.manufacturer_name || '',
      name: m.part_name || '',
      category: m.category_path || '',
      delta: m.delta,
      in: m.type === 'in' ? m.delta : null,
      out: m.type === 'out' ? -m.delta : null,
      qty_after: m.qty_after,
      price: m.unit_price,
      value: m.unit_price === null ? null : { formula: `I${r}*M${r}`, result: m.delta * m.unit_price },
      note: m.note || '',
      user: m.username || '',
      deleted: m.deleted ? 'Da' : '',
      location: m.location || (m.type === 'transfer' ? 'Bez lokacije' : ''),
      location_to: m.location_to || '',
      moved: m.moved_qty,
    });
  });
  styleSheet(ws);

  // ---------- List 2: Po dijelu ----------
  const byPart = new Map();
  for (const m of rows) {
    const key = m.part_id ? `p${m.part_id}` : `d:${m.article_no}|${m.part_name}`;
    if (!byPart.has(key)) byPart.set(key, { m, initial: 0, in: 0, out: 0, adjust: 0, in_value: 0, out_value: 0, count: 0, first: m.created_at, last: m.created_at });
    const a = byPart.get(key);
    a.m = m; a.count++; a.last = m.created_at;
    const price = m.unit_price || 0;
    if (m.type === 'initial') a.initial += m.delta;
    else if (m.type === 'in') { a.in += m.delta; a.in_value += m.delta * price; }
    else if (m.type === 'out') { a.out -= m.delta; a.out_value -= m.delta * price; }
    else a.adjust += m.delta;
  }
  const wp = wb.addWorksheet('Po dijelu');
  wp.columns = [
    { header: 'Kataloški broj', key: 'article_no', width: 18 },
    { header: 'Proizvođač', key: 'manufacturer', width: 16 },
    { header: 'Naziv dijela', key: 'name', width: 36 },
    { header: 'Kategorija', key: 'category', width: 36 },
    { header: 'Početno stanje', key: 'initial', width: 10 },
    { header: 'Ulaz (kom)', key: 'in', width: 10 },
    { header: 'Izlaz (kom)', key: 'out', width: 10 },
    { header: 'Korekcije / inventura', key: 'adjust', width: 12 },
    { header: 'Neto promjena', key: 'net', width: 10 },
    { header: 'Vrijednost ulaza (EUR)', key: 'in_value', width: 14, style: { numFmt: MONEY } },
    { header: 'Vrijednost izlaza (EUR)', key: 'out_value', width: 14, style: { numFmt: MONEY } },
    { header: 'Trenutna zaliha', key: 'current', width: 10 },
    { header: 'Broj promjena', key: 'count', width: 9 },
    { header: 'Prva promjena', key: 'first', width: 17 },
    { header: 'Zadnja promjena', key: 'last', width: 17 },
  ];
  [...byPart.values()].sort((x, y) => y.out - x.out || String(x.m.part_name).localeCompare(String(y.m.part_name), 'hr')).forEach((a) => {
    wp.addRow({
      article_no: a.m.article_no || '', manufacturer: a.m.manufacturer_name || '', name: a.m.part_name || '',
      category: a.m.category_path || (a.m.deleted ? '(dio obrisan)' : ''),
      initial: a.initial, in: a.in, out: a.out, adjust: a.adjust, net: a.initial + a.in - a.out + a.adjust,
      in_value: a.in_value, out_value: a.out_value, current: a.m.deleted ? null : a.m.current_quantity,
      count: a.count, first: a.first.slice(0, 16), last: a.last.slice(0, 16),
    });
  });
  styleSheet(wp);

  // ---------- List 3: Po mjesecu ----------
  const byMonth = new Map();
  for (const m of rows) {
    const k = m.created_at.slice(0, 7);
    if (!byMonth.has(k)) byMonth.set(k, { in: 0, out: 0, adjust: 0, initial: 0, in_value: 0, out_value: 0, count: 0 });
    const a = byMonth.get(k);
    const price = m.unit_price || 0;
    a.count++;
    if (m.type === 'initial') a.initial += m.delta;
    else if (m.type === 'in') { a.in += m.delta; a.in_value += m.delta * price; }
    else if (m.type === 'out') { a.out -= m.delta; a.out_value -= m.delta * price; }
    else a.adjust += m.delta;
  }
  const wm = wb.addWorksheet('Po mjesecu');
  wm.columns = [
    { header: 'Mjesec', key: 'month', width: 10 },
    { header: 'Početno stanje', key: 'initial', width: 10 },
    { header: 'Ulaz (kom)', key: 'in', width: 10 },
    { header: 'Izlaz (kom)', key: 'out', width: 10 },
    { header: 'Korekcije / inventura', key: 'adjust', width: 12 },
    { header: 'Vrijednost ulaza (EUR)', key: 'in_value', width: 14, style: { numFmt: MONEY } },
    { header: 'Vrijednost izlaza (EUR)', key: 'out_value', width: 14, style: { numFmt: MONEY } },
    { header: 'Broj promjena', key: 'count', width: 9 },
  ];
  for (const [month, a] of [...byMonth.entries()].sort()) wm.addRow({ month, ...a });
  styleSheet(wm);

  // ---------- List 4: Info ----------
  const wi = wb.addWorksheet('Info');
  wi.columns = [{ width: 24 }, { width: 70 }];
  const info = [
    ['Povijest zaliha', ''],
    ['Datum izvoza', new Date().toLocaleString('hr-HR')],
    ['Filteri', description || 'Sve promjene'],
    ['Broj promjena', rows.length],
    ['Razdoblje', rows.length ? `${rows[0].created_at.slice(0, 10)} – ${rows[rows.length - 1].created_at.slice(0, 10)}` : '—'],
    ['Napomena', 'Vrijednost = količina × cijena dijela u trenutku promjene. Izlaz je negativna promjena.'],
  ];
  info.forEach((r) => wi.addRow(r));
  wi.getRow(1).font = { bold: true, size: 14 };
  for (let i = 2; i <= info.length; i++) wi.getCell(`A${i}`).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
  return { rows: rows.length };
}

module.exports = { buildWorkbook, buildMovementsWorkbook };
