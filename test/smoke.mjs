// Smoke test svih endpointa: node test/smoke.mjs (server mora raditi; kreira i briše testne podatke)
const B = process.env.API_URL || 'http://127.0.0.1:9000/api';
let token = null;
let fails = 0;
const ok = (cond, msg, extra) => { if (!cond) fails++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}${extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 220) : ''}`); };
async function call(method, path, body, opts = {}) {
  const h = { ...(opts.headers || {}) };
  if (token && !opts.noAuth) h.Authorization = `Bearer ${opts.token || token}`;
  let b = body;
  if (body && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
  const r = await fetch(B + path, { method, headers: h, body: b });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { status: r.status, data, headers: r.headers };
}

// --- zaštita ---
let r = await call('GET', '/categories', null, { noAuth: true });
ok(r.status === 401, 'bez tokena -> 401', r.data);
r = await call('GET', '/parts', null, { noAuth: true, headers: { Authorization: 'Bearer abc.def.ghi' } });
ok(r.status === 401, 'krivi token -> 401');
r = await call('POST', '/auth/login', { username: 'bogdan', password: 'krivo' });
ok(r.status === 401, 'kriva lozinka -> 401', r.data);
r = await call('POST', '/auth/login', { username: 'BOGDAN', password: 'bogdan123' });
ok(r.status === 200 && r.data.accessToken, 'login (case-insensitive)', { exp: r.data.expiresIn });
token = r.data.accessToken; let refresh = r.data.refreshToken;
r = await call('GET', '/auth/me'); ok(r.status === 200 && r.data.username === 'bogdan', 'me', r.data);

// --- refresh rotacija ---
r = await call('POST', '/auth/refresh', { refreshToken: refresh });
ok(r.status === 200 && r.data.refreshToken !== refresh, 'refresh rotacija');
const oldRefresh = refresh; refresh = r.data.refreshToken; token = r.data.accessToken;
r = await call('POST', '/auth/refresh', { refreshToken: oldRefresh });
ok(r.status === 401, 'ponovna upotreba starog refresh tokena -> 401', r.data);
r = await call('POST', '/auth/refresh', { refreshToken: refresh });
ok(r.status === 401, '…i opozvane su sve sesije (novi refresh više ne vrijedi)');
r = await call('POST', '/auth/login', { username: 'bogdan', password: 'bogdan123' });
token = r.data.accessToken; refresh = r.data.refreshToken;

// --- kategorije / atributi ---
r = await call('GET', '/categories'); ok(r.status === 200 && r.data.length > 200, 'GET categories', r.data.length);
const pads = r.data.find((c) => c.name === 'Kočione pločice');
r = await call('GET', `/categories/${pads.id}/path`); ok(r.data.length >= 2, 'category path', r.data);
r = await call('GET', `/categories/${pads.id}/effective-attributes`); ok(r.data.length > 0, 'effective attributes', r.data.map((a) => a.name));
r = await call('GET', `/categories/${pads.id}/attributes`); ok(Array.isArray(r.data), 'category attribute ids', r.data);
r = await call('POST', '/categories', { name: 'POC test', parent_id: null }); ok(r.status === 201, 'create category', r.data);
const tcat = r.data.id;
r = await call('POST', '/categories', { name: 'POC sub', parent_id: tcat }); const tsub = r.data.id;
r = await call('PUT', `/categories/${tcat}`, { name: 'POC test', parent_id: tsub }); ok(r.status === 400, 'cikl. kategorija -> 400', r.data.message);
r = await call('GET', '/attributes'); ok(r.data.length > 50 && Array.isArray(r.data[0].options), 'GET attributes', r.data.length);
r = await call('POST', '/attributes', { name: 'POC atribut', data_type: 'select', options: ['A', 'B', ''] }); ok(r.status === 201, 'create attribute', r.data);
const tattr = r.data.id;
r = await call('POST', '/attributes', { name: 'poc ATRIBUT', data_type: 'text' }); ok(r.status === 409, 'dupli atribut -> 409', r.data.message);
r = await call('PUT', `/categories/${tcat}/attributes`, { attributeIds: [tattr] }); ok(r.data?.success === true, 'set category attributes');
r = await call('GET', `/categories/${tsub}/effective-attributes`); ok(r.data.some((a) => a.id === tattr && a.options.length === 2), 'naslijeđeni atribut');

// --- proizvođači / vozila ---
r = await call('GET', '/manufacturers'); ok(r.data.length > 10, 'GET manufacturers', r.data.length);
r = await call('POST', '/manufacturers', { name: 'POC Mfr', country: 'HR' }); const tm = r.data.id; ok(r.status === 201, 'create manufacturer');
r = await call('GET', '/vehicles/makes'); ok(r.data.length >= 50, 'GET makes', r.data.length);
const vw = r.data.find((m) => m.name === 'Volkswagen');
r = await call('GET', `/vehicles/makes/${vw.id}/models`); ok(r.data.length > 10, 'GET models (sortirano)', r.data.slice(0, 4).map((m) => m.name));
const golf = r.data.find((m) => m.name === 'Golf VII (5G1)');
r = await call('GET', `/vehicles/models/${golf.id}/types`); ok(r.data.length >= 3, 'GET types', r.data.map((t) => t.name));
const tdi = r.data.find((t) => t.name === '1.6 TDI');
r = await call('GET', `/vehicles/types/${tdi.id}`); ok(r.data.make_name === 'Volkswagen', 'GET type');
r = await call('POST', '/vehicles/types', { model_id: golf.id, name: 'POC 1.0', power_kw: '81', fuel: 'Benzin' }); const ttype = r.data.id; ok(r.status === 201, 'create type');

// --- dijelovi ---
r = await call('GET', '/parts/stats'); ok(r.data.parts > 200, 'stats', r.data);
r = await call('GET', '/parts?q=plocice%20golf&limit=5'); ok(r.data.total > 0, 'pretraga "plocice golf" (bez kvačica)', { total: r.data.total, first: r.data.rows[0]?.name });
r = await call('GET', '/parts?q=0986494721'); ok(r.data.total >= 1, 'pretraga kat. broja bez razmaka', r.data.rows.map((p) => p.article_no));
r = await call('GET', '/parts?q=5Q0%20698%20151'); ok(r.data.total >= 1, 'pretraga OE broja (cijeli upit)', r.data.total);
r = await call('GET', `/parts?vehicleTypeId=${tdi.id}&sort=price_desc&limit=3`); ok(r.data.total > 0, 'filter vozilo + sort', r.data.rows.map((p) => p.price));
r = await call('GET', `/parts?vehicleMakeId=${vw.id}&lowStock=true`); ok(r.data.total > 0, 'filter marka + niska zaliha', r.data.total);
r = await call('GET', `/parts/facets?categoryId=${pads.id}`); ok(r.data.length > 0, 'facets', r.data.map((f) => `${f.name}(${f.values.length})`));
const facet = r.data[0];
r = await call('POST', '/parts/search', { categoryId: pads.id, attrFilters: { [facet.id]: [facet.values[0].value] } });
ok(r.data.total === facet.values[0].count, 'attrFilters (POST search) = broj iz faceta', { total: r.data.total, exp: facet.values[0].count });
r = await call('GET', `/parts?categoryId=${pads.id}&attrFilters=${encodeURIComponent(JSON.stringify({ [facet.id]: [facet.values[0].value] }))}`);
ok(r.data.total === facet.values[0].count, 'attrFilters (GET JSON)');
r = await call('GET', '/parts?attrFilters=nijeJSON'); ok(r.status === 400, 'loš attrFilters -> 400');
const some = (await call('GET', '/parts?q=GDB1956')).data.rows[0];
r = await call('GET', `/parts/${some.id}`); ok(r.data.relations.length > 0 && r.data.oe_numbers.length > 0 && r.data.category_path.length, 'part detail', { rel: r.data.relations.length, same_oe: r.data.same_oe.length, veh: r.data.vehicles.length, attrs: r.data.attributes.length });
r = await call('GET', '/parts/999999'); ok(r.status === 404, 'nepostojeći dio -> 404');

// slika
const fd = new FormData();
fd.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }), 'test slika.svg');
r = await call('POST', '/images', fd); ok(r.status === 201 && r.data.image, 'upload slike', r.data);
const img = r.data.image;
r = await call('GET', `/images/${img}`); ok(r.status === 200, 'GET slike');
r = await call('GET', `/images/${img}`, null, { noAuth: true }); ok(r.status === 401, 'slika bez tokena -> 401');

r = await call('POST', '/parts', {
  name: 'POC dio', article_no: 'POC-1', category_id: tsub, manufacturer_id: tm, price: '12,50', quantity: 3, min_quantity: 5, image: img,
  attributes: { [tattr]: 'A' }, vehicles: [tdi.id, ttype], models: [golf.id], oe_numbers: [{ oe_number: '5Q0 698 151', brand: 'VW' }, { oe_number: ' ' }],
});
ok(r.status === 201, 'create part', r.data);
const tp = r.data.id;
r = await call('GET', `/parts/${tp}`);
ok(r.data.price === 12.5 && r.data.movements.length === 1 && r.data.movements[0].type === 'initial' && r.data.movements[0].username === 'bogdan', 'novi dio: cijena, početno stanje, korisnik', r.data.movements[0]);
ok(r.data.same_oe.length > 0, 'isti OE broj -> povezani dijelovi', r.data.same_oe.length);
r = await call('PUT', `/parts/${tp}`, { name: 'POC dio 2', category_id: tsub, quantity: 7, image: img, vehicles: [tdi.id] }); ok(r.status === 200, 'update part');
r = await call('POST', `/parts/${tp}/stock/adjust`, { delta: 5, note: 'ulaz test' }); ok(r.data.quantity === 12, 'ulaz', r.data);
r = await call('POST', `/parts/${tp}/stock/adjust`, { delta: -20 }); ok(r.status === 400, 'izlaz veći od zalihe -> 400', r.data.message);
r = await call('POST', `/parts/${tp}/stock/adjust`, { delta: -2 }); ok(r.data.quantity === 10, 'izlaz');
r = await call('POST', `/parts/${tp}/stock/count`, { counted: 8, note: 'inventura' }); ok(r.data.difference === -2, 'inventura', r.data);
r = await call('POST', `/parts/${tp}/relations`, { relatedPartId: some.id, type: 'alternative', note: 'x' }); ok(r.status === 201, 'add relation');
const trel = r.data.id;
r = await call('POST', `/parts/${some.id}/relations`, { relatedPartId: tp, type: 'alternative' }); ok(r.status === 409, 'obrnuta zamjenska veza -> 409');
r = await call('POST', `/parts/${tp}/relations`, { relatedPartId: tp, type: 'kit' }); ok(r.status === 400, 'veza sa sobom -> 400');
r = await call('DELETE', `/relations/${trel}`); ok(r.data?.success === true, 'delete relation');

// povijest zalihe
const today = new Date().toISOString().slice(0, 10);
r = await call('GET', `/stock-movements?partId=${tp}`); ok(r.data.rows.length === 5 && r.data.summary.in_qty === 5 && r.data.summary.out_qty === 2, 'stock movements + zbrojevi', r.data.summary);
r = await call('GET', `/stock-movements?from=${today}&to=${today}&type=in&q=poc`); ok(r.data.rows.length === 1, 'movements filter datum/vrsta/pretraga', r.data.rows.length);
r = await call('GET', `/stock-movements?categoryId=${tcat}`); ok(r.data.rows.length === 5, 'movements filter kategorija (podstablo)');
r = await call('GET', '/stock-movements?from=nije-datum'); ok(r.status === 400, 'loš datum -> 400', r.data.message);

// izvoz
r = await call('POST', '/export/parts', { filter: { vehicleTypeId: tdi.id }, description: 'Golf 1.6 TDI' });
ok(r.status === 200 && r.data.length > 1000 && r.data.slice(0, 2).toString() === 'PK', 'export parts xlsx', { bytes: r.data.length, rows: r.headers.get('x-row-count') });
r = await call('GET', `/export/parts?categoryId=${pads.id}`); ok(r.status === 200 && r.data.slice(0, 2).toString() === 'PK', 'export parts xlsx (GET)', r.headers.get('x-row-count'));
r = await call('POST', '/export/stock-movements', { filter: { partId: tp } }); ok(r.status === 200 && r.data.slice(0, 2).toString() === 'PK', 'export movements xlsx', r.headers.get('x-row-count'));

// količina po lokaciji
r = await call('POST', '/parts', { name: 'POC lokacije', category_id: tsub, price: 2, locations: [{ location: 'POC-A', quantity: 3 }, { location: 'POC-B', quantity: 2 }] });
const lp = r.data.id; ok(r.status === 201, 'dio na dvije lokacije', r.data);
const lget = async () => (await call('GET', `/parts/${lp}`)).data;
const lq = (p, n) => p.locations.find((l) => l.location === n)?.quantity;
let L = await lget(); ok(L.quantity === 5 && L.location === 'POC-A, POC-B' && L.movements.length === 2 && L.movements[0].qty_after === 5, 'zbroj, popis i početno stanje po lokaciji', L.locations);
r = await call('POST', `/parts/${lp}/stock/adjust`, { delta: 1 }); ok(r.status === 400, 'ulaz bez lokacije -> 400', r.data.message);
r = await call('POST', `/parts/${lp}/stock/adjust`, { delta: 4, location: 'poc-a' }); ok(r.data.quantity === 9 && r.data.location_quantity === 7 && r.data.location === 'POC-A', 'ulaz na lokaciju (velika/mala slova)', r.data);
r = await call('POST', `/parts/${lp}/stock/adjust`, { delta: -3, location: 'POC-B' }); ok(r.status === 400, 'izlaz veći od stanja lokacije -> 400', r.data.message);
r = await call('POST', `/parts/${lp}/stock/adjust`, { delta: 1, location: 'POC-C' }); ok(r.data.quantity === 10, 'ulaz na novu lokaciju', r.data);
r = await call('POST', `/parts/${lp}/stock/count`, { counted: 5, location: 'POC-A' }); ok(r.data.difference === -2 && r.data.quantity === 8, 'inventura lokacije', r.data);
r = await call('POST', `/parts/${lp}/stock/transfer`, { from: 'POC-A', to: 'POC-B', quantity: 2, note: 'selidba' }); ok(r.data.quantity === 8, 'premještaj ne mijenja ukupno', r.data);
L = await lget(); ok(lq(L, 'POC-A') === 3 && lq(L, 'POC-B') === 4 && L.movements[0].type === 'transfer' && L.movements[0].moved_qty === 2 && L.movements[0].delta === 0, 'stanje i povijest nakon premještaja', L.movements[0]);
r = await call('POST', `/parts/${lp}/stock/transfer`, { from: 'POC-A', to: 'POC-B', quantity: 9 }); ok(r.status === 400, 'premještaj više nego što ima -> 400', r.data.message);
r = await call('POST', `/parts/${lp}/stock/transfer`, { from: 'POC-A', to: 'poc-a', quantity: 1 }); ok(r.status === 400, 'premještaj na istu lokaciju -> 400');
r = await call('POST', `/parts/${lp}/stock/transfer`, { from: 'POC-C', to: 'POC-A', quantity: 1 }); ok(r.data.locations.length === 2, 'ispražnjena lokacija nestaje', r.data.locations);
r = await call('PUT', `/parts/${lp}`, { name: 'POC lokacije', category_id: tsub, quantity: 8, location: L.location }); ok(r.status === 400 || r.status === 200, 'stari oblik izmjene', r.status);
L = await lget(); ok(L.quantity === 8 && L.locations.length === 2, 'stari oblik ne kvari lokacije', L.locations);
r = await call('PUT', `/parts/${lp}`, { name: 'POC lokacije', category_id: tsub, quantity: 99, location: L.location }); ok(r.status === 400, 'stari oblik: promjena količine na više lokacija -> 400', r.data.message);
const la = L.locations.find((l) => l.location === 'POC-A');
r = await call('PUT', `/parts/${lp}`, { name: 'POC lokacije', category_id: tsub, locations: [{ id: la.id, location: 'POC-X', quantity: la.quantity }, { location: 'POC-B', quantity: 1 }] });
const before = L.movements.length; L = await lget(); ok(L.quantity === 5 && lq(L, 'POC-X') === 4 && L.movements.length === before + 1 && L.movements[0].delta === -3, 'preimenovanje bez zapisa, promjena količine sa zapisom', L.movements[0]);
r = await call('PUT', `/parts/${lp}`, { name: 'POC lokacije', category_id: tsub, locations: [{ location: 'a', quantity: 1 }, { location: 'A ', quantity: 1 }] }); ok(r.status === 400, 'dupla lokacija -> 400', r.data.message);
r = await call('PUT', `/parts/${lp}`, { name: 'POC lokacije', category_id: tsub, locations: [{ location: 'a', quantity: -1 }] }); ok(r.status === 400, 'negativna količina -> 400', r.data.message);
r = await call('PUT', `/parts/${lp}`, { name: 'POC lokacije', category_id: tsub }); L = await lget(); ok(r.status === 200 && L.quantity === 5 && L.locations.length === 2, 'izmjena bez količina ne dira zalihu', L.locations);
r = await call('GET', '/parts?q=poc-x'); ok(r.data.total === 1, 'pretraga po lokaciji');
r = await call('GET', '/locations'); const lx = r.data.find((l) => l.name === 'POC-X'); ok(lx?.quantity === 4 && lx.parts === 1, 'šifrarnik: nova lokacija dodana sama', lx);
r = await call('GET', `/parts?locationId=${lx.id}`); ok(r.data.total === 1 && r.data.rows[0].id === lp, 'filter po lokaciji', r.data.total);
r = await call('POST', '/parts/search', { locationId: lx.id, inStock: true }); ok(r.data.total === 1, 'filter po lokaciji + na zalihi');
await call('POST', `/parts/${lp}/stock/count`, { counted: 0, location: 'POC-X' });
r = await call('POST', '/parts/search', { locationId: lx.id, inStock: true }); ok(r.data.total === 0, 'na zalihi se gleda na odabranoj lokaciji');
r = await call('POST', '/parts/search', { locationId: lx.id }); ok(r.data.total === 1, 'bez "na zalihi" vidi se i prazna');
await call('POST', `/parts/${lp}/stock/count`, { counted: 4, location: 'POC-X' });
r = await call('POST', '/locations', { name: 'poc-x' }); ok(r.status === 409, 'šifrarnik: dupli naziv -> 409', r.data.message);
r = await call('PUT', `/locations/${lx.id}`, { name: 'POC-Y', note: 'hala' }); L = await lget(); ok(r.status === 200 && lq(L, 'POC-Y') === 4 && L.location.includes('POC-Y') && L.quantity === 5, 'šifrarnik: preimenovanje vrijedi za dijelove', L.location);
r = await call('DELETE', `/locations/${lx.id}`); ok(r.status === 409, 'šifrarnik: brisanje lokacije sa zalihom -> 409', r.data.message);
r = await call('POST', '/locations', { name: 'POC-PRAZNA' }); const le = r.data.id; ok(r.status === 201, 'šifrarnik: nova lokacija');
r = await call('DELETE', `/locations/${le}`); ok(r.data?.success === true, 'šifrarnik: brisanje prazne');
r = await call('GET', `/stock-movements?partId=${lp}&type=transfer`); ok(r.data.rows.length === 2, 'povijest: filter premještaj');
r = await call('POST', '/export/parts', { filter: { q: 'poc lokacije' } }); ok(r.status === 200, 'izvoz s lokacijama');
r = await call('POST', '/export/stock-movements', { filter: { partId: lp } }); ok(r.status === 200, 'izvoz povijesti s premještajem');
r = await call('DELETE', `/parts/${lp}`); ok(r.data?.success === true, 'brisanje dijela s lokacijama');
for (const l of (await call('GET', '/locations')).data.filter((x) => /^(POC-|a$)/i.test(x.name))) { r = await call('DELETE', `/locations/${l.id}`); ok(r.data?.success === true, `šifrarnik: brisanje ${l.name}`); }

// brisanje
r = await call('DELETE', `/categories/${tcat}`); ok(r.status === 409, 'brisanje kategorije s dijelovima -> 409', r.data.message);
r = await call('DELETE', `/parts/${tp}`); ok(r.data?.success === true, 'delete part');
r = await call('GET', `/stock-movements?q=POC dio 2`); ok(r.data.rows.length === 5 && r.data.rows[0].deleted === true && r.data.rows[0].part_name === 'POC dio 2', 'povijest ostaje nakon brisanja', { n: r.data.rows.length, d: r.data.rows[0].deleted });
r = await call('GET', `/images/${img}`); ok(r.status === 404, 'slika obrisana s dijelom');
for (const [p, n] of [[`/vehicles/types/${ttype}`, 'type'], [`/categories/${tcat}`, 'category'], [`/attributes/${tattr}`, 'attribute'], [`/manufacturers/${tm}`, 'manufacturer']]) {
  r = await call('DELETE', p); ok(r.data?.success === true, `delete ${n}`);
}

// katalog (idempotentno)
r = await call('POST', '/catalog/categories/import'); ok(r.data.categoriesAdded === 0, 'ponovni uvoz kategorija ništa ne dodaje', r.data);
r = await call('POST', '/catalog/vehicles/import'); ok(r.data.modelsAdded === 0, 'ponovni uvoz vozila', r.data);
r = await call('POST', '/catalog/parts/import'); ok(r.data.partsAdded === 0, 'ponovni uvoz dijelova', r.data);

// dijelovi po vozilu
r = await call('GET', '/vehicle-parts?q=' + encodeURIComponent('vw golf 7 1.6 tdi'));
ok(r.status === 200 && r.data.match === 'type' && r.data.vehicle.label.includes('1.6 TDI') && r.data.summary.parts > 0 && r.data.groups.length > 0, 'vehicle-parts "vw golf 7 1.6 tdi"', { vozilo: r.data.vehicle?.label, ...r.data.summary });
const vpType = r.data.vehicle?.id;
r = await call('GET', '/vehicle-parts?q=golf%207'); ok(r.data.match === 'model' && r.data.alternatives.types.length >= 3, 'vehicle-parts "golf 7" -> cijeli model', { vozilo: r.data.vehicle?.label, dijelova: r.data.summary?.parts });
r = await call('GET', `/vehicle-parts/types/${vpType}?partQ=plocice`); ok(r.data.groups.length >= 1 && r.data.summary.parts > 0 && r.data.groups.some((g) => g.categories.some((c) => c.path.endsWith('Kočione pločice'))), 'vehicle-parts tip + partQ', r.data.summary);
r = await call('GET', '/vehicle-parts/vehicles?q=clha'); ok(r.data.types.length >= 3, 'pretraga vozila po oznaci motora', r.data.types.map((t) => t.label));
r = await call('GET', '/vehicle-parts?q=trabant%20601'); ok(r.status === 404, 'nepostojeće vozilo -> 404');

// app
r = await call('GET', '/app/info'); ok(r.status === 200, 'app info', r.data);
r = await call('GET', '/app/backup'); ok(r.status === 200 && r.data.slice(0, 5).toString() === 'PGDMP', 'backup (pg_dump)', r.data.length);

// korisnici + lozinka
r = await call('POST', '/users', { username: 'poc_user', password: 'tajna123' }); ok(r.status === 201 || r.status === 409, 'create user', r.data);
r = await call('GET', '/users'); ok(r.data.some((u) => u.username === 'poc_user'), 'list users');
const pu = r.data.find((u) => u.username === 'poc_user');

// uloge: admin (sve), worker (novi dijelovi + količine), viewer (samo pregled)
const me = (await call('GET', '/auth/me')).data;
ok(me.role === 'admin', 'bogdan je admin', me.role);
const roleUser = async (username, role) => {
  await call('POST', '/users', { username, password: 'tajna123', role });
  const u = (await call('GET', '/users')).data.find((x) => x.username === username);
  if (u.role !== role) await call('PATCH', `/users/${u.id}/role`, { role });
  if (!u.is_active) await call('PATCH', `/users/${u.id}/active`, { active: true });
  const t = (await call('POST', '/auth/login', { username, password: 'tajna123' })).data.accessToken;
  return { id: u.id, t };
};
const viewer = await roleUser('poc_viewer', 'viewer');
const worker = await roleUser('poc_worker', 'worker');
const somePart = (await call('GET', '/parts?limit=1')).data.rows[0].id;
r = await call('GET', '/parts?limit=1', null, { token: viewer.t }); ok(r.status === 200, 'viewer: GET /parts');
r = await call('POST', '/parts/search', { limit: 1 }, { token: viewer.t }); ok(r.status === 200 || r.status === 201, 'viewer: POST /parts/search', r.status);
r = await call('POST', `/parts/${somePart}/stock/adjust`, { delta: 1 }, { token: viewer.t }); ok(r.status === 403, 'viewer: promjena količine -> 403', r.status);
r = await call('POST', '/parts', { name: 'x', category_id: 1 }, { token: viewer.t }); ok(r.status === 403, 'viewer: novi dio -> 403', r.status);
r = await call('GET', '/users', null, { token: viewer.t }); ok(r.status === 403, 'viewer: popis korisnika -> 403', r.status);
r = await call('POST', `/parts/${somePart}/stock/adjust`, { delta: 1, note: 'smoke' }, { token: worker.t }); ok(r.status === 201 || r.status === 200, 'worker: ulaz +1', r.data);
r = await call('POST', `/parts/${somePart}/stock/adjust`, { delta: -1, note: 'smoke' }, { token: worker.t }); ok(r.status === 201 || r.status === 200, 'worker: izlaz -1', r.data);
r = await call('PUT', `/parts/${somePart}`, { name: 'x' }, { token: worker.t }); ok(r.status === 403, 'worker: uređivanje dijela -> 403', r.status);
r = await call('DELETE', `/parts/${somePart}`, null, { token: worker.t }); ok(r.status === 403, 'worker: brisanje dijela -> 403', r.status);
r = await call('GET', '/locations', null, { token: worker.t }); ok(r.status === 200, 'worker: popis lokacija');
r = await call('POST', '/locations', { name: 'x' }, { token: worker.t }); ok(r.status === 403, 'worker: konfiguracija lokacija -> 403', r.status);
r = await call('POST', '/categories', { name: 'x' }, { token: worker.t }); ok(r.status === 403, 'worker: konfiguracija kategorija -> 403', r.status);
r = await call('PATCH', `/users/${viewer.id}/role`, { role: 'admin' }, { token: worker.t }); ok(r.status === 403, 'worker: promjena uloge -> 403', r.status);
r = await call('PATCH', `/users/${viewer.id}/role`, { role: 'superuser' }); ok(r.status === 400, 'nepoznata uloga -> 400', r.status);
r = await call('PATCH', `/users/${me.id}/role`, { role: 'viewer' }); ok(r.status === 400, 'admin si ne može oduzeti prava -> 400', r.data.message);
r = await call('PATCH', `/users/${viewer.id}/role`, { role: 'worker' }); ok(r.data?.success === true, 'admin mijenja ulogu viewer -> worker');
r = await call('GET', '/auth/me', null, { token: viewer.t }); ok(r.status === 401, 'nakon promjene uloge stari token -> 401', r.status);
await call('PATCH', `/users/${viewer.id}/role`, { role: 'viewer' });
r = await call('POST', '/auth/login', { username: 'poc_user', password: 'tajna123' }); let t2 = r.data.accessToken; ok(!!t2, 'login drugi korisnik');
r = await call('POST', '/auth/change-password', { currentPassword: 'tajna123', newPassword: 'nova1234' }, { token: t2 }); ok(r.status === 200 && r.data.accessToken, 'change password', r.data.message);
await new Promise((s) => setTimeout(s, 1100));
r = await call('GET', '/auth/me', null, { token: t2 }); ok(r.status === 401, 'stari access token nakon promjene lozinke -> 401', r.data.message);
r = await call('PATCH', `/users/${pu.id}/active`, { active: false }); ok(r.data?.success === true, 'deaktivacija korisnika');
r = await call('POST', '/auth/login', { username: 'poc_user', password: 'nova1234' }); ok(r.status === 401, 'deaktivirani ne može login');
// lockout
for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { username: 'poc_user', password: 'x' });
r = await call('POST', '/auth/login', { username: 'poc_user', password: 'nova1234' }); ok(r.status === 429, 'zaključavanje nakon 5 pokušaja -> 429', r.data.message);

r = await call('POST', '/auth/logout', { refreshToken: refresh }); ok(r.data?.success === true, 'logout');
r = await call('POST', '/auth/refresh', { refreshToken: refresh }); ok(r.status === 401, 'refresh nakon logouta -> 401');

console.log(fails ? `\n${fails} FAIL` : '\nSVE OK');
