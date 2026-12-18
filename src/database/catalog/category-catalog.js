// Katalog kategorija dijelova (stablo) i atributa.
// Stablo: uvlaka od 2 razmaka = jedna razina; iza " | " slijede atributi (odvojeni zarezom).
// Uvoz samo DODAJE: kategorije koje nedostaju i dodjele atributa koje nedostaju (ništa ne briše).
// Atribut dodijeljen kategoriji vrijedi i za sve njene podkategorije.

const YES_NO = 'bool';

const ATTRIBUTES = [
  // opći
  { name: 'Stanje dijela', type: 'select', options: ['Novo', 'Rabljeno', 'Regenerirano'] },
  // vozila za dijelove (donor vozila)
  { name: 'VIN', type: 'text' },
  { name: 'Godina proizvodnje', type: 'number' },
  { name: 'Kilometraža', unit: 'km', type: 'number' },
  { name: 'Boja vozila', type: 'text' },
  { name: 'Oznaka motora', type: 'text' },
  { name: 'Snaga motora', unit: 'kW', type: 'number' },
  { name: 'Stanje vozila', type: 'select', options: ['Vozno', 'Nevozno', 'Havarirano', 'Djelomično rastavljeno', 'Rastavljeno'] },
  { name: 'Materijal', type: 'text' },
  { name: 'Broj pinova', type: 'number' },
  { name: 'Broj žica', type: 'number' },
  { name: 'Smjer vrtnje', type: 'select', options: ['Lijevo', 'Desno'] },
  { name: 'Vrsta mjenjača', type: 'select', options: ['Ručni', 'Automatski', 'DSG / dvostruko kvačilo', 'CVT'] },
  { name: 'Vrsta goriva', type: 'select', options: ['Dizel', 'Benzin', 'Benzin / LPG', 'Hibrid'] },
  { name: 'Tlak', unit: 'bar', type: 'number' },
  { name: 'Jakost struje', unit: 'A', type: 'number' },
  { name: 'Temperatura otvaranja', unit: '°C', type: 'number' },
  { name: 'Unutarnji promjer', unit: 'mm', type: 'number' },
  { name: 'Vanjski promjer', unit: 'mm', type: 'number' },
  { name: 'Hod', unit: 'mm', type: 'number' },
  { name: 'Sila', unit: 'N', type: 'number' },
  { name: 'Broj lopatica', type: 'number' },
  { name: 'Broj utora remenice', type: 'number' },
  { name: 'Broj rebara', type: 'number' },
  { name: 'Broj komada', type: 'number' },
  { name: 'S brtvom', type: YES_NO },
  { name: 'S kućištem', type: YES_NO },
  // kočnice
  { name: 'Sustav kočnica', type: 'select', options: ['ATE', 'Bosch', 'Lucas / TRW', 'Continental', 'Brembo', 'Akebono', 'Mando'] },
  { name: 'Promjer klipa', unit: 'mm', type: 'number' },
  { name: 'Broj klipova', type: 'number' },
  { name: 'Promjer centriranja', unit: 'mm', type: 'number' },
  { name: 'DOT klasa', type: 'select', options: ['DOT 3', 'DOT 4', 'DOT 4 LV', 'DOT 5.1'] },
  // ovjes
  { name: 'Izvedba amortizera', type: 'select', options: ['Dvocijevni', 'Jednocijevni'] },
  { name: 'Vrsta opruge', type: 'select', options: ['Standardna', 'Ojačana', 'Snižena', 'Progresivna'] },
  { name: 'Promjer žice', unit: 'mm', type: 'number' },
  { name: 'S kugličnim zglobom', type: YES_NO },
  { name: 'S ABS prstenom', type: YES_NO },
  { name: 'S ležajem', type: YES_NO },
  // motor
  { name: 'S pumpom vode', type: YES_NO },
  { name: 'Vrsta elektrode', type: 'select', options: ['Nikal', 'Platina', 'Iridij'] },
  { name: 'Broj elektroda mase', type: 'number' },
  { name: 'Ključ (SW)', unit: 'mm', type: 'number' },
  { name: 'Vrsta žarnice', type: 'select', options: ['Metalna', 'Keramička'] },
  { name: 'Vrsta turbopunjača', type: 'select', options: ['Fiksna geometrija', 'Promjenjiva geometrija (VNT)', 'Wastegate'] },
  { name: 'Vrsta brizgaljke', type: 'select', options: ['Common rail (piezo)', 'Common rail (magnetna)', 'Pumpa-brizgaljka', 'Benzinska (MPI)', 'Benzinska (direktno)'] },
  { name: 'Sa senzorom vode', type: YES_NO },
  { name: 'Oblik filtera', type: 'select', options: ['Pravokutni', 'Okrugli', 'Ovalni', 'Panel'] },
  { name: 'Vrsta lambda sonde', type: 'select', options: ['Regulacijska (prije katalizatora)', 'Dijagnostička (iza katalizatora)', 'Širokopojasna'] },
  // hlađenje / klima
  { name: 'Za vozila s klimom', type: YES_NO },
  { name: 'Vrsta rashladnog sredstva', type: 'select', options: ['R134a', 'R1234yf'] },
  { name: 'Vrsta ulja klime', type: 'select', options: ['PAG 46', 'PAG 100', 'PAG 150', 'POE'] },
  { name: 'S isušivačem', type: YES_NO },
  { name: 'Boja', type: 'select', options: ['Plava', 'Zelena', 'Crvena', 'Ružičasta', 'Ljubičasta', 'Žuta', 'Narančasta'] },
  { name: 'Koncentrat', type: YES_NO },
  // ulja
  { name: 'ACEA klasifikacija', type: 'text' },
  { name: 'API klasifikacija', type: 'text' },
  // kvačilo / prijenos
  { name: 'S potisnim ležajem', type: YES_NO },
  { name: 'Za dvomaseni zamašnjak', type: YES_NO },
  { name: 'Vrsta zamašnjaka', type: 'select', options: ['Dvomaseni', 'Jednomaseni'] },
  { name: 'Broj zubaca (strana kotača)', type: 'number' },
  { name: 'Broj zubaca (strana mjenjača)', type: 'number' },
  // električni
  { name: 'Vrsta osigurača', type: 'select', options: ['Mini', 'Standardni', 'Maxi', 'Kvadratni (JCASE)', 'Trakasti'] },
  // gume i naplatci
  { name: 'Dimenzija gume', type: 'text' },
  { name: 'Sezona', type: 'select', options: ['Ljetna', 'Zimska', 'Cjelogodišnja'] },
  { name: 'Indeks nosivosti', type: 'number' },
  { name: 'Indeks brzine', type: 'select', options: ['Q', 'R', 'S', 'T', 'H', 'V', 'W', 'Y'] },
  { name: 'Run Flat', type: YES_NO },
  { name: 'Klasa potrošnje goriva', type: 'select', options: ['A', 'B', 'C', 'D', 'E'] },
  { name: 'Klasa prianjanja na mokrom', type: 'select', options: ['A', 'B', 'C', 'D', 'E'] },
  { name: 'Buka kotrljanja', unit: 'dB', type: 'number' },
  { name: 'DOT (godina proizvodnje)', type: 'text' },
  { name: 'Promjer naplatka', unit: '"', type: 'number' },
  { name: 'Širina naplatka', unit: '"', type: 'number' },
  { name: 'Raspon vijaka', type: 'text' },
  { name: 'ET (dubina naplatka)', unit: 'mm', type: 'number' },
  { name: 'Promjer središnje rupe', unit: 'mm', type: 'number' },
  // brisači
  { name: 'Vrsta metlice', type: 'select', options: ['Klasična', 'Flat (bez okvira)', 'Hibridna', 'Stražnja'] },
  { name: 'Priključak metlice', type: 'text' },
  // dopune mogućih vrijednosti postojećih atributa
  { name: 'Vrsta žarulje', type: 'select', options: ['H1', 'H3', 'H4', 'H7', 'H8', 'H11', 'HB3', 'HB4', 'D1S', 'D2S', 'D3S', 'W5W', 'W21W', 'P21W', 'P21/5W', 'R5W', 'C5W', 'LED'] },
  { name: 'Viskoznost', type: 'select', options: ['0W-16', '0W-20', '0W-30', '0W-40', '5W-20', '5W-30', '5W-40', '10W-40', '15W-40', '75W', '75W-80', '75W-90', '80W-90', 'ATF'] },
  { name: 'Tehnologija akumulatora', type: 'select', options: ['Standardni', 'EFB', 'AGM', 'Gel', 'Litij (LiFePO4)'] },
];

const TREE = `
Vozila za dijelove | VIN, Godina proizvodnje, Kilometraža, Boja vozila, Vrsta goriva, Vrsta mjenjača, Oznaka motora, Snaga motora, Stanje vozila
Kočioni sustav | Stanje dijela, Sustav kočnica
  Kočione pločice | Broj komada
  Kočioni diskovi | Promjer centriranja, Visina, Broj komada
  Kočione čeljusti | Promjer klipa, Broj klipova, Materijal
  Kočiona tekućina | DOT klasa
  Senzori trošenja pločica
  Kočione obloge (papučice) | Promjer, Širina
  Kočioni bubnjevi | Promjer, Širina, Broj rupa
  Kočioni cilindar kotača | Promjer klipa
  Glavni kočioni cilindar | Promjer klipa
  Servo pojačivač kočnica
  Kočiona crijeva | Duljina, Navoj
  Kočione cijevi | Duljina, Navoj
  Sajla ručne kočnice | Duljina
  Senzor ABS-a | Duljina, Broj pinova
  Prsten ABS-a | Broj zubaca, Unutarnji promjer
  Popravni set kočione čeljusti | Promjer klipa
  Nosač kočione čeljusti
  Motor elektroničke parkirne kočnice | Broj pinova
  Pribor za kočione pločice
Filteri | Stanje dijela
  Filter ulja | S brtvom
  Filter zraka | Oblik filtera
  Filter goriva | Vrsta goriva, Sa senzorom vode, Tlak
  Filter kabine
  Filter ulja mjenjača | Vrsta mjenjača, S brtvom
  Set filtera (servisni komplet)
  Filter AdBlue
  Filter odzračivanja kućišta motora
Motor | Stanje dijela
  Remenski pogon
    Set zupčastog remena | S pumpom vode
    Pumpa vode | Broj lopatica, Materijal, S brtvom, S kućištem
    Klinasti rebrasti remen | Broj rebara
    Zupčasti remen | Broj zubaca, Širina
    Zatezač zupčastog remena | Promjer, Širina
    Vodilica / skretni valjak | Promjer, Širina
    Set klinastog rebrastog remena | Duljina, Broj rebara
    Zatezač klinastog remena | Promjer, Širina
    Remenica radilice | Promjer, Broj rebara
    Remenica alternatora (slobodnohodna) | Promjer, Broj rebara
  Lančani pogon
    Set razvodnog lanca
    Lanac razvoda
    Zatezač lanca
    Vodilica lanca
  Paljenje i žarenje
    Svjećice | Ključ (SW), Vrsta elektrode, Broj elektroda mase
    Žarnice | Navoj, Duljina, Vrsta žarnice
    Bobina (indukcijski svitak) | Napon, Broj pinova
    Kablovi za paljenje | Broj komada
    Relej žarnica | Napon, Broj pinova
  Brtve motora
    Brtva glave motora | Debljina, Promjer, Materijal
    Brtva poklopca ventila | Materijal
    Brtva ispušne grane
    Brtva usisne grane
    Brtva kartera
    Semering radilice | Unutarnji promjer, Vanjski promjer, Širina
    Semering bregaste osovine | Unutarnji promjer, Vanjski promjer, Širina
    Set brtvi motora
  Klipni mehanizam
    Klipovi | Promjer
    Klipni prstenovi | Promjer
    Ležajevi radilice
    Ležajevi klipnjače
  Glava motora i razvod
    Bregasta osovina
    Ventili | Duljina, Promjer
    Hidropodizači
    Klackalice ventila
    Semerinzi ventila | Broj komada
  Nosači motora
    Nosač motora | Strana ugradnje, Materijal
    Nosač mjenjača | Strana ugradnje
  Podmazivanje
    Pumpa ulja
    Karter | Materijal
    Čep kartera | Navoj, S brtvom
    Hladnjak ulja | S brtvom
    Senzor tlaka ulja | Navoj, Broj pinova
    Senzor razine ulja | Broj pinova
  Usis zraka
    Protokomjer zraka (MAF) | Broj pinova, S kućištem
    Kućište leptira gasa | Promjer, Broj pinova
    Usisna grana
    Crijevo interkulera / usisa | Unutarnji promjer
    Interkuler | Duljina, Širina, Debljina
  Turbopunjač
    Turbopunjač | Vrsta turbopunjača, S brtvom
    Set za montažu turbopunjača
    Ventil regulacije tlaka prednabijanja | Broj pinova
  EGR sustav
    EGR ventil | Broj pinova, S brtvom
    Hladnjak EGR-a
  Senzori motora
    Senzor položaja radilice | Broj žica, Broj pinova
    Senzor bregaste osovine | Broj žica, Broj pinova
    Senzor temperature rashladne tekućine | Broj žica, Navoj
    Senzor tlaka usisne grane (MAP) | Broj žica
    Senzor detonacije | Broj pinova
Sustav goriva | Stanje dijela, Vrsta goriva
  Pumpa goriva (električna) | Tlak, Napon
  Visokotlačna pumpa goriva
  Brizgaljke | Tlak, Vrsta brizgaljke
  Brtve brizgaljki | Broj komada
  Regulator tlaka goriva | Tlak
  Senzor tlaka goriva | Broj pinova
  Davač razine goriva
  Čep spremnika goriva
  Crijeva goriva | Duljina, Unutarnji promjer
Ispušni sustav | Stanje dijela
  Lambda sonda | Vrsta lambda sonde, Broj žica, Duljina
  Katalizator
  Filter čestica (DPF)
  Prednji lonac
  Srednji lonac
  Zadnji lonac
  Fleksibilna cijev ispuha | Promjer, Duljina
  Ispušna grana
  Gumice i nosači ispuha
  Obujmice i spojnice ispuha | Promjer
  Senzor temperature ispušnih plinova | Duljina, Broj pinova
  Senzor diferencijalnog tlaka (DPF) | Broj pinova
  AdBlue / SCR sustav
Hlađenje motora | Stanje dijela
  Hladnjak motora | Duljina, Širina, Debljina, Materijal, Vrsta mjenjača, Za vozila s klimom
  Termostat | Temperatura otvaranja, S brtvom, S kućištem
  Kućište termostata | S brtvom
  Ventilator hladnjaka | Napon, Snaga, Promjer, Broj lopatica, Za vozila s klimom
  Visko spojka ventilatora
  Posuda rashladne tekućine | S brtvom
  Čep posude rashladne tekućine | Tlak
  Crijeva rashladne tekućine | Unutarnji promjer
  Pomoćna pumpa vode (električna) | Napon
  Termo prekidač ventilatora | Temperatura otvaranja, Navoj
Grijanje i klima | Stanje dijela
  Kompresor klime | Napon, Vrsta rashladnog sredstva, Vrsta ulja klime, Broj utora remenice
  Kondenzator klime | Duljina, Širina, Debljina, S isušivačem
  Isušivač klime
  Ekspanzijski ventil klime
  Isparivač klime
  Hladnjak grijanja | Duljina, Širina, Debljina
  Ventilator kabine (puhalo) | Napon, Za vozila s klimom
  Otpornik ventilatora kabine | Broj pinova
  Senzor tlaka klime | Broj pinova
  Cijevi klime
  Rashladno sredstvo i ulje klime | Vrsta rashladnog sredstva, Vrsta ulja klime, Volumen
Ovjes i upravljanje | Stanje dijela
  Amortizeri | Izvedba amortizera, Hod, Duljina
  Opruge | Vrsta opruge, Promjer žice, Promjer
  Ramena | Materijal, S kugličnim zglobom
  Krajnice spone | Duljina, Navoj
  Ležajevi kotača | S ABS prstenom, Unutarnji promjer, Vanjski promjer, Širina
  Ležaj (uležištenje) amortizera | S ležajem
  Zaštitni set amortizera (manšeta i odbojnik)
  Stabilizator
  Spona stabilizatora | Duljina, Navoj
  Gumice stabilizatora | Promjer
  Silent blok ramena | Unutarnji promjer, Vanjski promjer
  Kuglični zglob (donji zglob) | Navoj
  Aksijalni zglob (unutarnja spona) | Duljina, Navoj
  Manšeta letve volana
  Letva volana
  Servo pumpa | Tlak
  Glavčina kotača | Broj rupa, S ABS prstenom
  Rukavac kotača
  Zračni ovjes
  Vijci i matice kotača | Navoj, Duljina, Broj komada
Prijenos snage | Stanje dijela, Vrsta mjenjača
  Poluosovine | Duljina, Broj zubaca (strana kotača), Broj zubaca (strana mjenjača), S ABS prstenom
  Homokinetički zglob | Broj zubaca, Promjer, S ABS prstenom
  Manžeta homokinetičkog zgloba | Unutarnji promjer, Vanjski promjer
  Kardansko vratilo | Duljina
  Nosač kardanskog vratila
  Semering poluosovine / mjenjača | Unutarnji promjer, Vanjski promjer
  Sajla mjenjača | Duljina
  Ležaj diferencijala
Kvačilo | Stanje dijela, Vrsta mjenjača
  Set kvačila | Broj zubaca, S potisnim ležajem, Za dvomaseni zamašnjak
  Zamašnjak | Vrsta zamašnjaka, Broj zubaca
  Lamela kvačila | Promjer, Broj zubaca
  Potisna ploča kvačila | Promjer
  Potisni ležaj
  Hidraulični potisni ležaj
  Glavni cilindar kvačila | Promjer klipa
  Radni cilindar kvačila | Promjer klipa
  Sajla kvačila | Duljina
Električni sustav | Stanje dijela
  Akumulatori
  Alternatori | Jakost struje, Broj utora remenice, Smjer vrtnje, Broj pinova
  Elektropokretači | Broj zubaca, Smjer vrtnje
  Žarulje
  Regulator napona alternatora | Napon
  Bendiks elektropokretača | Broj zubaca
  Releji | Napon, Broj pinova
  Osigurači | Jakost struje, Vrsta osigurača
  Prekidači i sklopke | Broj pinova
  Kontakt brava
  Sirena | Napon
  Kablovi i konektori | Broj pinova
  Kablovi za pomoć pri pokretanju | Duljina, Jakost struje
  Upravljačke jedinice | Broj pinova
Rasvjeta | Stanje dijela, Strana ugradnje
  Prednja svjetla | Vrsta žarulje
  Stražnja svjetla
  Svjetla za maglu | Vrsta žarulje
  Žmigavci | Vrsta žarulje
  Svjetlo registarske pločice | Vrsta žarulje
  LED žarulje | Vrsta žarulje, Napon, Snaga
  Xenon žarulje | Vrsta žarulje, Snaga
  Xenon upravljač (balast) | Broj pinova
  Regulator visine svjetala | Broj pinova
Karoserija | Stanje dijela, Strana ugradnje
  Retrovizori | Broj pinova
  Stakla retrovizora
  Branici
  Blatobrani
  Hauba
  Rešetka hladnjaka
  Amortizer haube / prtljažnika | Duljina, Sila, Hod
  Brave vrata | Broj pinova
  Podizači stakala | Broj pinova
  Kvake vrata
  Zaštita ispod motora | Materijal
  Unutarnje obloge blatobrana
  Kopče i spojnice karoserije | Broj komada
  Vjetrobransko staklo
Kotači i gume | Stanje dijela
  Gume | Dimenzija gume, Sezona, Indeks nosivosti, Indeks brzine, Run Flat, Klasa potrošnje goriva, Klasa prianjanja na mokrom, Buka kotrljanja, DOT (godina proizvodnje)
  Naplatci | Promjer naplatka, Širina naplatka, Raspon vijaka, ET (dubina naplatka), Promjer središnje rupe, Materijal
  Ratkape | Promjer naplatka, Broj komada
  TPMS senzori tlaka
  Ventili guma
  Utezi za balansiranje
Brisači | Stanje dijela
  Metlice brisača | Vrsta metlice, Priključak metlice, Strana ugradnje, Broj komada
  Motor brisača | Napon, Broj pinova
  Mehanizam brisača
  Ruka brisača
  Pumpa tekućine za pranje | Napon
  Posuda tekućine za pranje | Volumen
  Mlaznice za pranje
Ulja i tekućine
  Motorno ulje | ACEA klasifikacija, API klasifikacija
  Antifriz | Boja, Koncentrat
  Ulje mjenjača | Viskoznost, Volumen, Specifikacija, Vrsta mjenjača, API klasifikacija
  Ulje servo upravljača | Volumen, Specifikacija, Boja
  Tekućina za pranje stakla | Volumen, Koncentrat
  AdBlue | Volumen
  Masti i maziva | Volumen
  Aditivi | Volumen
  Sredstva za čišćenje i održavanje | Volumen
Unutrašnjost | Stanje dijela
  Ručice i sajle
  Kopče pojaseva
  Pokrivači sjedala | Materijal, Broj komada
  Patosnice | Materijal, Broj komada
Oprema i dodaci
  Krovni nosači i kutije
  Kuke za vuču
  Lanci za snijeg | Dimenzija gume
  Sigurnosna oprema (prva pomoć, trokut, prsluk)
  Punjači i adapteri | Napon
Alati
  Ručni alat
  Specijalni alat za motor
  Dizalice i nogari
  Dijagnostički uređaji (OBD)
  Pneumatski alat
`;

function parseTree() {
  const out = [];
  for (const raw of TREE.split('\n')) {
    if (!raw.trim()) continue;
    const depth = (raw.match(/^ */)[0].length) / 2;
    const [name, attrs] = raw.trim().split(' | ');
    out.push({ depth, name: name.trim(), attrs: attrs ? attrs.split(',').map((s) => s.trim()) : [] });
  }
  return out;
}

// povećati kad se katalog promijeni – pri pokretanju se tada ponovno uvozi (samo dodaje)
const VERSION = 2;

module.exports = { ATTRIBUTES, parseTree, VERSION };
