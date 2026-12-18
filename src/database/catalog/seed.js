// Početni (demo) podaci – pokreće se samo kad je baza prazna.
// Brojevi artikala i OE brojevi su ilustrativni primjeri.
module.exports = async function seed({ run, id }) {
  // ---------- atributi ----------
  const A = {};
  const attr = async (name, unit, type = 'number', options = null) => {
    A[name] = id(await run('INSERT INTO attributes (name, unit, data_type, options) VALUES (?, ?, ?, ?)', name, unit, type, options ? JSON.stringify(options) : null));
  };
  await attr('Strana ugradnje', null, 'select', ['Prednja osovina', 'Stražnja osovina', 'Lijevo', 'Desno']);
  await attr('Širina', 'mm');
  await attr('Visina', 'mm');
  await attr('Duljina', 'mm');
  await attr('Debljina', 'mm');
  await attr('Promjer', 'mm');
  await attr('Minimalna debljina', 'mm');
  await attr('Broj rupa');
  await attr('Vrsta diska', null, 'select', ['Pun', 'Ventiliran', 'Ventiliran, perforiran']);
  await attr('Senzor trošenja', null, 'bool');
  await attr('Navoj', null, 'text');
  await attr('Izvedba filtera', null, 'select', ['Navojni filter', 'Filter uložak']);
  await attr('Vrsta filtera kabine', null, 'select', ['Standardni', 'S aktivnim ugljenom', 'Antibakterijski']);
  await attr('Kapacitet', 'Ah');
  await attr('Napon', 'V');
  await attr('Struja hladnog starta', 'A');
  await attr('Polaritet', null, 'select', ['0 (+ desno)', '1 (+ lijevo)']);
  await attr('Tehnologija akumulatora', null, 'select', ['Standardni', 'EFB', 'AGM']);
  await attr('Viskoznost', null, 'select', ['0W-20', '0W-30', '5W-30', '5W-40', '10W-40']);
  await attr('Volumen', 'l');
  await attr('Specifikacija', null, 'text');
  await attr('Vrsta amortizera', null, 'select', ['Plinski', 'Uljni']);
  await attr('Broj zubaca');
  await attr('Razmak elektroda', 'mm');
  await attr('Snaga', 'W');
  await attr('Vrsta žarulje', null, 'select', ['H1', 'H4', 'H7', 'W5W', 'P21W']);

  // ---------- kategorije (hijerarhija) ----------
  const C = {};
  let order = 0;
  const cat = async (name, parent = null, attrs = []) => {
    const cid = id(await run('INSERT INTO categories (name, parent_id, sort_order) VALUES (?, ?, ?)', name, parent, order++));
    for (const a of attrs) await run('INSERT INTO category_attributes (category_id, attribute_id) VALUES (?, ?)', cid, A[a]);
    C[name] = cid;
    return cid;
  };

  const brakes = await cat('Kočioni sustav', null, ['Strana ugradnje']);
  await cat('Kočione pločice', brakes, ['Širina', 'Visina', 'Debljina', 'Senzor trošenja']);
  await cat('Kočioni diskovi', brakes, ['Promjer', 'Debljina', 'Minimalna debljina', 'Broj rupa', 'Vrsta diska']);
  await cat('Kočione čeljusti', brakes);
  await cat('Kočiona tekućina', brakes, ['Volumen', 'Specifikacija']);
  await cat('Senzori trošenja pločica', brakes, ['Duljina']);

  const filters = await cat('Filteri');
  await cat('Filter ulja', filters, ['Visina', 'Promjer', 'Navoj', 'Izvedba filtera']);
  await cat('Filter zraka', filters, ['Duljina', 'Širina', 'Visina']);
  await cat('Filter goriva', filters, ['Visina', 'Promjer']);
  await cat('Filter kabine', filters, ['Duljina', 'Širina', 'Visina', 'Vrsta filtera kabine']);

  const engine = await cat('Motor');
  const timing = await cat('Remenski pogon', engine);
  await cat('Set zupčastog remena', timing, ['Broj zubaca', 'Širina']);
  await cat('Pumpa vode', timing);
  await cat('Klinasti rebrasti remen', timing, ['Duljina']);
  const ignition = await cat('Paljenje i žarenje', engine);
  await cat('Svjećice', ignition, ['Navoj', 'Razmak elektroda']);
  await cat('Žarnice', ignition, ['Napon']);

  const susp = await cat('Ovjes i upravljanje', null, ['Strana ugradnje']);
  await cat('Amortizeri', susp, ['Vrsta amortizera']);
  await cat('Opruge', susp, ['Duljina']);
  await cat('Ramena', susp);
  await cat('Krajnice spone', susp);
  await cat('Ležajevi kotača', susp, ['Promjer']);

  const elec = await cat('Električni sustav');
  await cat('Akumulatori', elec, ['Kapacitet', 'Napon', 'Struja hladnog starta', 'Polaritet', 'Tehnologija akumulatora', 'Duljina', 'Širina', 'Visina']);
  await cat('Alternatori', elec, ['Napon']);
  await cat('Elektropokretači', elec, ['Napon', 'Snaga']);
  await cat('Žarulje', elec, ['Vrsta žarulje', 'Napon', 'Snaga']);

  const cooling = await cat('Hlađenje motora');
  await cat('Hladnjak motora', cooling);
  await cat('Termostat', cooling);

  const oils = await cat('Ulja i tekućine');
  await cat('Motorno ulje', oils, ['Viskoznost', 'Volumen', 'Specifikacija']);
  await cat('Antifriz', oils, ['Volumen', 'Specifikacija']);

  const wipers = await cat('Brisači');
  await cat('Metlice brisača', wipers, ['Duljina']);

  const clutch = await cat('Kvačilo');
  await cat('Set kvačila', clutch, ['Promjer']);
  await cat('Zamašnjak', clutch);

  // ---------- proizvođači ----------
  const M = {};
  for (const [name, country] of [['Bosch', 'Njemačka'], ['ATE', 'Njemačka'], ['Brembo', 'Italija'], ['TRW', 'Njemačka'], ['MANN-FILTER', 'Njemačka'],
    ['MAHLE', 'Njemačka'], ['Sachs', 'Njemačka'], ['Monroe', 'SAD'], ['Varta', 'Njemačka'], ['Castrol', 'UK'], ['Mobil', 'SAD'],
    ['Contitech', 'Njemačka'], ['INA', 'Njemačka'], ['NGK', 'Japan'], ['Valeo', 'Francuska'], ['LuK', 'Njemačka'], ['Febi Bilstein', 'Njemačka']]) {
    M[name] = id(await run('INSERT INTO manufacturers (name, country) VALUES (?, ?)', name, country));
  }

  // ---------- vozila: marka > model > tip ----------
  const V = {};
  const make = async (name, models) => {
    const mk = id(await run('INSERT INTO vehicle_makes (name) VALUES (?)', name));
    for (const [mName, yf, yt, types] of models) {
      const mo = id(await run('INSERT INTO vehicle_models (make_id, name, year_from, year_to) VALUES (?, ?, ?, ?)', mk, mName, yf, yt));
      for (const [key, tName, code, fuel, kw, ccm, tyf, tyt] of types) {
        V[key] = id(await run('INSERT INTO vehicle_types (model_id, name, engine_code, fuel, power_kw, ccm, year_from, year_to) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          mo, tName, code, fuel, kw, ccm, tyf, tyt));
      }
    }
  };
  await make('Volkswagen', [
    ['Golf VII (5G1)', 2012, 2020, [
      ['golf7_16tdi', '1.6 TDI', 'CLHA', 'Dizel', 77, 1598, 2012, 2020],
      ['golf7_20tdi', '2.0 TDI', 'CRBC', 'Dizel', 110, 1968, 2012, 2020],
      ['golf7_14tsi', '1.4 TSI', 'CMBA', 'Benzin', 90, 1395, 2012, 2018],
    ]],
    ['Passat B8 (3G2)', 2014, 2023, [
      ['passat8_20tdi', '2.0 TDI', 'DFCA', 'Dizel', 110, 1968, 2014, 2023],
    ]],
  ]);
  await make('Škoda', [
    ['Octavia III (5E3)', 2012, 2020, [
      ['octavia3_16tdi', '1.6 TDI', 'CLHA', 'Dizel', 77, 1598, 2012, 2020],
      ['octavia3_20tdi', '2.0 TDI', 'CRMB', 'Dizel', 110, 1968, 2013, 2020],
    ]],
  ]);
  await make('Audi', [
    ['A3 (8V1)', 2012, 2020, [
      ['a3_16tdi', '1.6 TDI', 'CLHA', 'Dizel', 77, 1598, 2012, 2020],
    ]],
  ]);
  await make('Opel', [
    ['Astra J', 2009, 2015, [
      ['astraj_17cdti', '1.7 CDTI', 'A17DTS', 'Dizel', 96, 1686, 2009, 2015],
    ]],
  ]);
  await make('Renault', [
    ['Clio IV', 2012, 2019, [
      ['clio4_15dci', '1.5 dCi', 'K9K 608', 'Dizel', 66, 1461, 2012, 2019],
    ]],
  ]);
  await make('BMW', [
    ['3 (F30)', 2011, 2018, [
      ['f30_320d', '320 d', 'N47 D20 C', 'Dizel', 135, 1995, 2011, 2015],
    ]],
  ]);

  const VAG = ['golf7_16tdi', 'golf7_20tdi', 'golf7_14tsi', 'octavia3_16tdi', 'octavia3_20tdi', 'a3_16tdi'];
  const VAG_TDI = ['golf7_16tdi', 'golf7_20tdi', 'octavia3_16tdi', 'octavia3_20tdi', 'a3_16tdi', 'passat8_20tdi'];

  // ---------- dijelovi ----------
  // Svi dijelovi kreću s količinom 0 – stvarna zaliha upisuje se ulazom ili inventurom (bilježi se u povijesti zaliha)
  const P = {};
  const part = async (key, o) => {
    const pid = id(await run(`INSERT INTO parts (article_no, name, category_id, manufacturer_id, description, ean, price, quantity, min_quantity, location)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, o.no, o.name, C[o.cat], M[o.mfr], o.desc || null, o.ean || null, o.price, 0, o.min ?? 2, o.loc || null));
    for (const [a, v] of Object.entries(o.attrs || {})) await run('INSERT INTO part_attribute_values (part_id, attribute_id, value) VALUES (?, ?, ?)', pid, A[a], String(v));
    for (const v of o.vehicles || []) await run('INSERT INTO part_vehicles (part_id, vehicle_type_id) VALUES (?, ?)', pid, V[v]);
    for (const oe of o.oe || []) await run('INSERT INTO part_oe_numbers (part_id, oe_number, brand) VALUES (?, ?, ?)', pid, oe, o.oeBrand || 'VAG');
    P[key] = pid;
  };
  const rel = async (a, b, type) => run('INSERT INTO part_relations (part_id, related_part_id, relation_type) VALUES (?, ?, ?)', P[a], P[b], type);

  await part('pads_bosch', { no: '0 986 494 721', name: 'Kočione pločice, prednje', cat: 'Kočione pločice', mfr: 'Bosch', price: 42.9, loc: 'A-01-03',
    attrs: { 'Strana ugradnje': 'Prednja osovina', 'Širina': 151.4, 'Visina': 62, 'Debljina': 20.3, 'Senzor trošenja': 0 }, vehicles: VAG, oe: ['5Q0 698 151', '3Q0 698 151'] });
  await part('pads_ate', { no: '13.0460-2784.2', name: 'Kočione pločice, prednje', cat: 'Kočione pločice', mfr: 'ATE', price: 46.5, loc: 'A-01-04',
    attrs: { 'Strana ugradnje': 'Prednja osovina', 'Širina': 151.4, 'Visina': 62, 'Debljina': 20.3, 'Senzor trošenja': 0 }, vehicles: VAG, oe: ['5Q0 698 151'] });
  await part('pads_trw_rear', { no: 'GDB1841', name: 'Kočione pločice, stražnje', cat: 'Kočione pločice', mfr: 'TRW', price: 31.2, min: 2, loc: 'A-01-05',
    attrs: { 'Strana ugradnje': 'Stražnja osovina', 'Širina': 105.5, 'Visina': 49.5, 'Debljina': 17, 'Senzor trošenja': 0 }, vehicles: VAG, oe: ['5Q0 698 451'] });
  await part('disc_brembo', { no: '09.C422.11', name: 'Kočioni disk, prednji (ventiliran)', cat: 'Kočioni diskovi', mfr: 'Brembo', price: 54.0, loc: 'A-02-01',
    attrs: { 'Strana ugradnje': 'Prednja osovina', 'Promjer': 288, 'Debljina': 25, 'Minimalna debljina': 22, 'Broj rupa': 5, 'Vrsta diska': 'Ventiliran' }, vehicles: VAG, oe: ['5Q0 615 301 F'] });
  await part('disc_ate', { no: '24.0125-0184.1', name: 'Kočioni disk, prednji (ventiliran)', cat: 'Kočioni diskovi', mfr: 'ATE', price: 49.9, loc: 'A-02-02',
    attrs: { 'Strana ugradnje': 'Prednja osovina', 'Promjer': 288, 'Debljina': 25, 'Minimalna debljina': 22, 'Broj rupa': 5, 'Vrsta diska': 'Ventiliran' }, vehicles: VAG, oe: ['5Q0 615 301 F'] });
  await part('disc_rear', { no: '0 986 479 B12', name: 'Kočioni disk, stražnji (pun)', cat: 'Kočioni diskovi', mfr: 'Bosch', price: 28.4, loc: 'A-02-03',
    attrs: { 'Strana ugradnje': 'Stražnja osovina', 'Promjer': 272, 'Debljina': 10, 'Minimalna debljina': 8, 'Broj rupa': 5, 'Vrsta diska': 'Pun' }, vehicles: VAG, oe: ['5Q0 615 601 A'] });
  await part('brake_fluid', { no: '03.9901-5802.2', name: 'Kočiona tekućina SL.6 DOT 4', cat: 'Kočiona tekućina', mfr: 'ATE', price: 12.9, min: 5, loc: 'C-01-01',
    attrs: { 'Volumen': 1, 'Specifikacija': 'DOT 4 Class 6' } });

  await part('oil_filter_mann', { no: 'HU 6013 z', name: 'Filter ulja (uložak)', cat: 'Filter ulja', mfr: 'MANN-FILTER', price: 11.5, min: 4, loc: 'B-01-01',
    attrs: { 'Visina': 125, 'Promjer': 65, 'Izvedba filtera': 'Filter uložak' }, vehicles: VAG_TDI, oe: ['03N 115 562', '03N 115 466'] });
  await part('oil_filter_mahle', { no: 'OX 388D', name: 'Filter ulja (uložak)', cat: 'Filter ulja', mfr: 'MAHLE', price: 10.9, min: 4, loc: 'B-01-02',
    attrs: { 'Visina': 125, 'Promjer': 65, 'Izvedba filtera': 'Filter uložak' }, vehicles: VAG_TDI, oe: ['03N 115 562'] });
  await part('air_filter', { no: 'C 30 005', name: 'Filter zraka', cat: 'Filter zraka', mfr: 'MANN-FILTER', price: 18.7, loc: 'B-02-01',
    attrs: { 'Duljina': 289, 'Širina': 199, 'Visina': 70 }, vehicles: VAG, oe: ['5Q0 129 620 B'] });
  await part('cabin_filter', { no: 'CUK 26 010', name: 'Filter kabine s aktivnim ugljenom', cat: 'Filter kabine', mfr: 'MANN-FILTER', price: 22.3, loc: 'B-03-01',
    attrs: { 'Duljina': 255, 'Širina': 235, 'Visina': 30, 'Vrsta filtera kabine': 'S aktivnim ugljenom' }, vehicles: [...VAG, 'passat8_20tdi'], oe: ['5Q0 819 653'] });
  await part('fuel_filter', { no: 'WK 820/17', name: 'Filter goriva', cat: 'Filter goriva', mfr: 'MANN-FILTER', price: 29.9, min: 2, loc: 'B-04-01',
    attrs: { 'Visina': 160, 'Promjer': 85 }, vehicles: VAG_TDI, oe: ['5Q0 127 177'] });

  await part('timing_kit', { no: 'CT1168WP1', name: 'Set zupčastog remena s pumpom vode', cat: 'Set zupčastog remena', mfr: 'Contitech', price: 189.0, min: 1, loc: 'D-01-01',
    attrs: { 'Broj zubaca': 163, 'Širina': 25 }, vehicles: VAG_TDI, oe: ['04L 198 119 A'] });
  await part('timing_ina', { no: '530 0550 10', name: 'Set zupčastog remena', cat: 'Set zupčastog remena', mfr: 'INA', price: 129.0, min: 1, loc: 'D-01-02',
    attrs: { 'Broj zubaca': 163, 'Širina': 25 }, vehicles: VAG_TDI, oe: ['04L 198 119'] });
  await part('water_pump', { no: 'P 1023', name: 'Pumpa vode', cat: 'Pumpa vode', mfr: 'Febi Bilstein', price: 64.0, min: 1, loc: 'D-02-01',
    vehicles: VAG_TDI, oe: ['04L 121 011 L'] });
  await part('glow_plug', { no: '0 250 403 009', name: 'Žarnica Duraterm', cat: 'Žarnice', mfr: 'Bosch', price: 17.8, min: 4, loc: 'D-03-01',
    attrs: { 'Napon': 4.4 }, vehicles: VAG_TDI, oe: ['N 105 063 01'] });
  await part('spark_plug', { no: 'PFR6Q', name: 'Svjećica Laser Platinum', cat: 'Svjećice', mfr: 'NGK', price: 11.2, min: 4, loc: 'D-03-02',
    attrs: { 'Navoj': 'M14x1.25', 'Razmak elektroda': 0.8 }, vehicles: ['golf7_14tsi'], oe: ['04E 905 612'] });

  await part('shock_front', { no: '315 625', name: 'Amortizer, prednji', cat: 'Amortizeri', mfr: 'Sachs', price: 78.0, loc: 'E-01-01',
    attrs: { 'Strana ugradnje': 'Prednja osovina', 'Vrsta amortizera': 'Plinski' }, vehicles: VAG, oe: ['5Q0 413 031 FF'] });
  await part('shock_rear', { no: 'G1258', name: 'Amortizer, stražnji', cat: 'Amortizeri', mfr: 'Monroe', price: 49.0, loc: 'E-01-02',
    attrs: { 'Strana ugradnje': 'Stražnja osovina', 'Vrsta amortizera': 'Plinski' }, vehicles: VAG, oe: ['5Q0 513 049 FC'] });

  await part('battery_70', { no: '5704090763162', name: 'Akumulator Blue Dynamic E43 72Ah', cat: 'Akumulatori', mfr: 'Varta', price: 119.0, min: 1, loc: 'F-01-01', ean: '4016987144496',
    attrs: { 'Kapacitet': 72, 'Napon': 12, 'Struja hladnog starta': 680, 'Polaritet': '0 (+ desno)', 'Tehnologija akumulatora': 'Standardni', 'Duljina': 278, 'Širina': 175, 'Visina': 175 },
    vehicles: [...VAG, 'astraj_17cdti', 'clio4_15dci'] });
  await part('battery_agm', { no: '570901076', name: 'Akumulator Silver Dynamic AGM E39 70Ah', cat: 'Akumulatori', mfr: 'Varta', price: 219.0, min: 1, loc: 'F-01-02',
    attrs: { 'Kapacitet': 70, 'Napon': 12, 'Struja hladnog starta': 760, 'Polaritet': '0 (+ desno)', 'Tehnologija akumulatora': 'AGM', 'Duljina': 278, 'Širina': 175, 'Visina': 190 },
    vehicles: ['passat8_20tdi', 'f30_320d'] });
  await part('bulb_h7', { no: '1 987 302 777', name: 'Žarulja H7 Plus 90', cat: 'Žarulje', mfr: 'Bosch', price: 9.5, min: 6, loc: 'F-02-01',
    attrs: { 'Vrsta žarulje': 'H7', 'Napon': 12, 'Snaga': 55 } });

  await part('oil_castrol', { no: '15665F', name: 'Castrol EDGE 5W-30 LL', cat: 'Motorno ulje', mfr: 'Castrol', price: 54.9, min: 3, loc: 'C-02-01',
    attrs: { 'Viskoznost': '5W-30', 'Volumen': 5, 'Specifikacija': 'VW 504 00 / 507 00' } });
  await part('oil_mobil', { no: '153684', name: 'Mobil 1 ESP 5W-30', cat: 'Motorno ulje', mfr: 'Mobil', price: 59.9, min: 3, loc: 'C-02-02',
    attrs: { 'Viskoznost': '5W-30', 'Volumen': 4, 'Specifikacija': 'VW 504 00 / 507 00, MB 229.51' } });

  await part('wiper_set', { no: '3 397 007 297', name: 'Metlice brisača Aerotwin A297S (set)', cat: 'Metlice brisača', mfr: 'Bosch', price: 32.0, loc: 'G-01-01',
    attrs: { 'Duljina': 650 }, vehicles: VAG, oe: ['5G1 998 002'] });
  await part('clutch_kit', { no: '623 3541 33', name: 'Set kvačila', cat: 'Set kvačila', mfr: 'LuK', price: 265.0, min: 1, loc: 'H-01-01',
    attrs: { 'Promjer': 228 }, vehicles: ['golf7_16tdi', 'octavia3_16tdi', 'a3_16tdi'], oe: ['0A5 141 015'] });

  // ---------- veze između dijelova ----------
  await rel('pads_bosch', 'pads_ate', 'alternative');
  await rel('disc_brembo', 'disc_ate', 'alternative');
  await rel('oil_filter_mann', 'oil_filter_mahle', 'alternative');
  await rel('timing_kit', 'timing_ina', 'alternative');
  await rel('timing_kit', 'water_pump', 'kit');
  await rel('pads_bosch', 'disc_brembo', 'accessory');
  await rel('pads_ate', 'disc_ate', 'accessory');
  await rel('pads_trw_rear', 'disc_rear', 'accessory');
  await rel('oil_filter_mann', 'oil_castrol', 'accessory');
  await rel('battery_70', 'battery_agm', 'replaced_by');
};
