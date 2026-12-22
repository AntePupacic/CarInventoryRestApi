# Auto dijelovi – Inventar · REST API (POC)

NestJS + PostgreSQL verzija pozadinskog dijela desktop aplikacije `CarInventoryApp` (Electron + SQLite).
Svi upiti iz `CarInventoryApp/src/main/db.js` i svi IPC pozivi iz `main.js`/`preload.js` prebačeni su u REST endpointe.
Logika (validacije, poruke grešaka, povijest zalihe, uvoz kataloga) je ista kao u desktop aplikaciji.

## Pokretanje

```bash
npm install
cp .env.example .env      # upisati PGPASSWORD i JWT_SECRET
npm run build
npm run start:prod        # ili: npm run start:dev
```

- API: `http://localhost:9000/api`
- Swagger (svi endpointi, isprobavanje): `http://localhost:9000/api/docs` (u Postman se uvozi preko `http://localhost:9000/api/docs-json`)
- Smoke test svih endpointa (dok server radi): `npm run test:smoke`

Baza `car_inventory` mora postojati (`CREATE DATABASE car_inventory ENCODING 'UTF8' TEMPLATE template0;`).
Pri pokretanju se automatski:
1. izvrši `src/database/schema.sql` (idempotentno, `CREATE ... IF NOT EXISTS`), uključujući ekstenziju `unaccent`,
2. prazna baza napuni demo podacima (`seed.js`) i kreira korisnik **bogdan / bogdan123**,
3. uvezu katalozi vozila, kategorija/karakteristika i dijelova (verzije se prate u tablici `app_meta`, umjesto `PRAGMA user_version`).

## Reverse proxy

```
frontend ──HTTPS──> reverse proxy (Caddy / nginx) ──HTTP──> NestJS 127.0.0.1:9000 ──> PostgreSQL
```

Frontend nikad ne zove backend izravno, nego samo `https://<domena>/api/...` preko proxyja.

| `.env` | Zadano | Značenje |
|---|---|---|
| `HOST` | `127.0.0.1` | Nest sluša samo lokalno i izvana nije dostupan bez proxyja |
| `TRUST_PROXY` | `loopback` | `X-Forwarded-For` prihvaća se samo od proxyja na istom računalu, pa je `req.ip` stvarna IP adresa klijenta |
| `CORS_ORIGINS` | prazno | CORS je isključen jer frontend i API dolaze s iste domene preko proxyja |
| `SWAGGER_ENABLED` | `true` | `/api/docs` je javan, bez logina. U produkciji ga treba postaviti na `false` |

Konfiguracije proxyja su u mapi `deploy/`:
- `deploy/Caddyfile` je najjednostavniji za Windows. Instalacija je `winget install CaddyServer.Caddy`, a pokretanje `caddy run --config deploy/Caddyfile`. Caddy sam brine o HTTPS-u.
  - Ima i blok `http://:8080` za mobilnu aplikaciju u lokalnoj mreži (`http://<IP računala>:8080`). Taj blok je samo za razvoj, jer promet nije šifriran. U vatrozidu treba dopustiti TCP 8080 samo na privatnoj mreži, a u produkciji blok obrisati.
- `deploy/nginx.conf` uz to ima i ograničenje broja zahtjeva (5/min po IP-u na `/api/auth/login` i `/refresh`) te TLS.

Ako proxy radi na drugom računalu ili u kontejneru, postavi `HOST=0.0.0.0` i `TRUST_PROXY=<IP proxyja>`, a vatrozidom dopusti port 9000 samo s tog IP-a.

## Sigurnost (JWT)

Svi endpointi osim `POST /api/auth/login` i `POST /api/auth/refresh` traže zaglavlje `Authorization: Bearer <accessToken>`.

To uključuje i slike (`GET /api/images/:name`).

**Prikaz na webu:** svaki dio ima polje `show_on_web` (boolean, zadano `true`). Javni API je uklonjen, pa oznaka trenutno nema učinka.
- Postavlja se u `POST /api/parts` / `PUT /api/parts/:id` (`"show_on_web": false`). Ako se polje ne pošalje, kod izmjene ostaje kako je bilo.
- Brza promjena bez slanja cijelog dijela: `PATCH /api/parts/:id/web` `{ "show_on_web": false }` → `{ id, show_on_web }`.
- `GET /api/parts/:id` i pretraga vraćaju `show_on_web`; filter u internoj pretrazi: `showOnWeb=true|false`.

| | |
|---|---|
| Access token | JWT HS256, traje 15 min (`JWT_ACCESS_TTL`), sadrži `sub`, `username` i `ver` |
| Refresh token | nasumičan niz koji traje 7 dana (`REFRESH_TTL_DAYS`). U bazi se sprema samo SHA-256 hash (`refresh_tokens`). Pri svakoj upotrebi zamjenjuje se novim (rotacija) |
| Krađa refresh tokena | ponovna upotreba već iskorištenog tokena opoziva sve sesije korisnika |
| Promjena lozinke / deaktivacija / odjava sa svih uređaja | `users.token_version + 1`, pa svi ranije izdani access tokeni odmah prestaju vrijediti |
| Pogađanje lozinke | nakon 5 neuspjelih pokušaja korisnik se zaključava na 30 s (`users.failed_attempts`, `locked_until`) |
| Lozinke | scrypt sa soli, isti format kao u desktop aplikaciji (postojeći hashevi se mogu prenijeti) |
| Uloge | `users.role`: **admin** (sve: konfiguracija kategorija/karakteristika/proizvođača/vozila, uređivanje i brisanje dijelova, web prikaz, veze, uvoz, backup, korisnici), **worker** (djelatnik: pregled, novi dio, slika, ulaz/izlaz/inventura, vozila za dijelove i skidanje dijelova), **viewer** (samo pregled i izvoz u Excel). Provjera je u globalnom guardu: bez oznake GET smije svatko, a POST/PUT/PATCH/DELETE samo admin; iznimke su označene s `@MinRole('worker' \| 'viewer')`. Uloge mijenja admin (`PATCH /users/:id/role`) – korisnik se tada odjavljuje; mora ostati barem jedan aktivni admin, a admin ne može sam sebi oduzeti prava. Pri migraciji dotadašnji administrator postaje admin, ostali korisnici worker |

Nove tablice i stupci u odnosu na SQLite: `refresh_tokens` te `users.failed_attempts`, `locked_until`, `password_changed_at`, `is_active`, `token_version` i `role` (`is_admin` je zastario, ostaje samo radi migracije).

## Prijevod SQLite → PostgreSQL

| SQLite | PostgreSQL |
|---|---|
| `INTEGER PRIMARY KEY`, `lastInsertRowid` | `GENERATED BY DEFAULT AS IDENTITY`, `RETURNING *` (dodaje se automatski u `DatabaseService.run`) |
| `REAL` | `double precision` |
| `datetime('now','localtime')` | `LOCALTIMESTAMP(0)` (vraća se kao tekst `YYYY-MM-DD HH:MM:SS`) |
| `COLLATE NOCASE` | `lower(...)` (+ jedinstveni indeks `lower(username)`) |
| korisnička funkcija `fold()` | SQL funkcija `fold()` preko ekstenzije `unaccent` |
| `group_concat` | `string_agg` |
| `parent_id IS ?` / `id IS NOT ?` | `IS NOT DISTINCT FROM` / `IS DISTINCT FROM` |
| `INSERT OR IGNORE` | `ON CONFLICT DO NOTHING` |
| `date(?, '+1 day')` | `?::date + 1` |
| `VACUUM INTO` (backup) | `pg_dump -Fc` (`PG_DUMP_PATH`) |
| `?` parametri | ostali su `?` u kodu, a `toPg()` ih pretvara u `$1…$n` |

Transakcije (`tx`) koriste `AsyncLocalStorage`, pa ugniježđeni pozivi rade unutar iste transakcije, kao u originalu.

## Mapiranje: desktop poziv → REST

| Desktop (`api.db(...)` / IPC) | REST |
|---|---|
| `auth:login` / `auth:logout` / `auth:me` / `auth:changePassword` | `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` |
| — (novo) | `POST /auth/refresh` · `GET/POST /users` · `PATCH /users/:id/active` · `PATCH /users/:id/role` |
| `listCategories` / `saveCategory` / `deleteCategory` | `GET /categories` · `POST /categories` · `PUT /categories/:id` · `DELETE /categories/:id` |
| `categoryPath` | `GET /categories/:id/path` |
| `effectiveAttributes` | `GET /categories/:id/effective-attributes` |
| `categoryAttributeIds` / `setCategoryAttributes` | `GET /categories/:id/attributes` · `PUT /categories/:id/attributes` |
| `listAttributes` / `saveAttribute` / `deleteAttribute` | `GET /attributes` · `POST /attributes` · `PUT /attributes/:id` · `DELETE /attributes/:id` |
| `listManufacturers` / `saveManufacturer` / `deleteManufacturer` | `GET /manufacturers` · `POST` · `PUT /:id` · `DELETE /:id` |
| `listMakes` / `saveMake` / `deleteMake` | `GET /vehicles/makes` · `POST /vehicles/makes` · `PUT/DELETE /vehicles/makes/:id` |
| `listModels` / `saveModel` / `deleteModel` | `GET /vehicles/makes/:makeId/models` · `POST /vehicles/models` · `PUT/DELETE /vehicles/models/:id` |
| `listTypes` / `saveType` / `deleteType` / `getVehicleType` | `GET /vehicles/models/:modelId/types` · `POST /vehicles/types` · `PUT/DELETE/GET /vehicles/types/:id` |
| `importCategoryCatalog` / `importVehicleCatalog` / `importPartCatalog` | `POST /catalog/categories/import` · `/catalog/vehicles/import` · `/catalog/parts/import` |
| `searchParts` | `GET /parts?q=&categoryId=&…` ili `POST /parts/search` (filter u tijelu) |
| `getFacets` | `GET /parts/facets?categoryId=…` ili `POST /parts/facets` |
| `getStats` | `GET /parts/stats` |
| `getPart` / `savePart` / `part:delete` | `GET /parts/:id` · `POST /parts` · `PUT /parts/:id` · `DELETE /parts/:id` |
| — (novo) prikaz na webu | `PATCH /parts/:id/web` `{show_on_web}` |
| `adjustStock` / `countStock` | `POST /parts/:id/stock/adjust` `{delta, note}` · `POST /parts/:id/stock/count` `{counted, note}` |
| — (novo) lokacije | `GET/POST /locations` · `PUT/DELETE /locations/:id` · `POST /parts/:id/stock/transfer` `{from, to, quantity, note}` |
| `addRelation` / `deleteRelation` | `POST /parts/:id/relations` `{relatedPartId, type, note}` · `DELETE /relations/:id` |
| — (novo) dijelovi po vozilu | `GET /vehicle-parts?q=vw golf 7 1.6 tdi` · `GET /vehicle-parts/vehicles?q=` · `GET /vehicle-parts/types/:id` · `GET /vehicle-parts/models/:id` |
| — (novo) vozila za dijelove | `GET/POST /donor-vehicles` · `GET /donor-vehicles/:id` · `POST /donor-vehicles/:id/parts` · `DELETE /donor-vehicles/:id/parts/:partId` |
| `listStockMovements` | `GET /stock-movements?from=&to=&type=&partId=&categoryId=&q=&limit=&offset=` |
| `export:excel` | `POST /export/parts` `{filter, description}` ili `GET /export/parts?…` → .xlsx |
| `export:movements` | `POST /export/stock-movements` `{filter, description}` → .xlsx |
| `app:pickImage` | `POST /images` (multipart, polje `file`) → `{image}` · `GET /images/:name` |
| `app:backup` | `GET /app/backup` (pg_dump datoteka) |
| `app:info` | `GET /app/info` |
| `app:openDataFolder`, `export:open` | samo za desktop, nema ih u API-ju |

Filter dijelova u GET zahtjevu: `attrFilters` se šalje kao JSON, npr. `attrFilters={"9":["Ventiliran"]}`.
Endpointi koji su u originalu vraćali `true` sada vraćaju `{ "success": true }`.
Greške imaju oblik `{ statusCode, message }` s porukama iz originala. Status je 400 za neispravan unos, 401 za prijavu, 404 kad zapis ne postoji, 409 za duplikat ili konflikt i 429 kad je prijava zaključana.

## Količina po lokaciji

Isti dio može biti na više lokacija (tablica `part_locations`). `parts.quantity` je uvijek zbroj po lokacijama, a `parts.location` popis lokacija, pa ih ne treba mijenjati izravno u bazi.

- Šifrarnik lokacija je `/api/locations`: čita ga svatko prijavljen, a uređuje samo admin. Novi naziv vrijedi odmah za sve dijelove. Briše se samo lokacija bez zalihe.
- Lokacija koje nema u šifrarniku, a pošalje se uz dio ili zalihu, dodaje se sama (radi starije verzije aplikacije).
- `GET /api/parts/:id` vraća `locations: [{ id, location, quantity }]` (`location: ""` = bez lokacije).
- `POST` / `PUT /api/parts` primaju cijeli popis u `locations`. Bez njega vrijede `quantity` i `location`, ali samo dok je dio na jednoj lokaciji.
- Ulaz, izlaz i inventura primaju `location`. Obavezna je samo kad je dio na više lokacija, a kod ulaza i inventure može biti nova.
- Filter dijelova prima `locationId`; uz `inStock=true` vraća samo dijelove kojih na toj lokaciji ima.
- Premještaj ne mijenja ukupnu količinu, a u povijesti ima vrstu `transfer`.
- Pri prvom pokretanju postojeća količina svakog dijela upisuje se na njegovu dosadašnju lokaciju.
- Vozilo za dijelove uvijek je na jednoj lokaciji.

## Vozila za dijelove (donor vozila)

Cijelo vozilo je stavka u inventaru u kategoriji **„Vozila za dijelove”**. Kao i svaki dio ima cijenu, lokaciju i zalihu, a promjene se bilježe u povijesti zalihe. Vozilo se pojavljuje i u običnoj pretrazi i u Excel izvozu.
Karakteristike te kategorije su VIN, godina proizvodnje, kilometraža, boja vozila, vrsta goriva, vrsta mjenjača, oznaka motora, snaga motora i stanje vozila.

```http
POST /api/donor-vehicles
{ "vehicle": "vw 7 1.6tdi", "vin": "WVWZZZAUZFW123456", "year": 2015, "mileage_km": 210000,
  "color": "Siva metalik", "transmission": "Ručni", "condition": "Nevozno", "price": 1500, "location": "Dvorište B" }
→ { "id": 331, "name": "Auto za dijelove – Volkswagen Golf VII (5G1) 1.6 TDI (2015)",
    "vehicle": { "kind": "type", "id": 1, "label": "Volkswagen Golf VII (5G1) 1.6 TDI" } }
```

- **Prepoznavanje vozila:** `vehicle` se upisuje tekstom, a pretraga je ista kao kod `/vehicle-parts`. Umjesto teksta može se poslati `vehicleTypeId` ili `vehicleModelId`.
  - Ako upit pogađa samo model („octavia 3”), vozilo se veže uz cijeli model.
  - Ako pogađa više motora („golf 7 tdi”), API vraća 409 s popisom ponuđenih vozila i njihovim id-jevima.
- **Automatski popunjeno iz tipa vozila:** gorivo, oznaka motora i snaga.
- **Provjere:** VIN mora imati 17 znakova i ne smije se ponavljati. Vrijednosti za mjenjač i stanje moraju biti s popisa dopuštenih.
- **Skinuti dio:** `POST /api/donor-vehicles/:id/parts` sa `{ name, category_id, price, … }` kreira dio koji:
  - dobiva ista vozila kao donor
  - ima „Stanje dijela” postavljeno na „Rabljeno”
  - ima opis „Skinuto s vozila za dijelove: …”
  - vezan je uz donor-vozilo vezom `kit`

  Postojeći dio veže se sa `{ "partId": 123 }`.
- **Pregled:** `GET /api/donor-vehicles/:id` vraća detalje vozila, popis skinutih dijelova i njihov zbroj. `GET /api/donor-vehicles` vraća popis vozila s VIN-om, kilometražom, brojem skinutih dijelova i vrijednošću dijelova na zalihi.
- **Količina vozila je uvijek 1.** Vozilo je jedan komad: pri unosu se količina uvijek postavlja na 1, a API ne dopušta količinu veću od 1 (ni kroz `PUT /parts/:id`, ulaz zalihe ni inventuru). Kad se auto potpuno rastavi ili proda, zaliha mu se spušta na 0 kao i svakom dijelu (`/parts/:id/stock/...`). Skinuti dijelovi mogu imati više komada.

## Dijelovi po vozilu

`GET /api/vehicle-parts?q=vw golf 7 1.6 tdi` vraća sve dijelove za to vozilo, grupirane po glavnim grupama i kategorijama:

```json
{
  "vehicle": { "kind": "type", "label": "Volkswagen Golf VII (5G1) 1.6 TDI", ... },
  "match": "type",
  "summary": { "parts": 135, "in_stock": 0, "low_stock": 135, "quantity": 0, "value": 0, "categories": 93 },
  "groups": [
    { "name": "Kočioni sustav", "part_count": 17, "categories": [
        { "path": "Kočioni sustav › Kočione pločice", "parts": [ { "article_no": "0 986 494 721", "fit": "type", ... } ] } ] }
  ],
  "alternatives": { "types": [], "models": [] }
}
```

- **Pretraga vozila** razumije skraćenice i oznake:
  - `7` = `VII`, `vw` = `Volkswagen`, `merc` = `Mercedes`
  - oznaku motora (`clha`) i gorivo
  - godinu (`golf 2015` traži modele proizvedene te godine)
- **Što se vraća:** ako upit pogađa sam model („golf 7”), vraća se cijeli model sa svim motorima. Ako upit sadrži i motor („golf 7 1.6 tdi”), vraća se samo taj tip. Ostala pogođena vozila nalaze se u `alternatives`, pa ih klijent može ponuditi na odabir.
- **Polje `fit`:** `type` znači da je dio vezan točno uz taj motor, a `model` da vrijedi za sve motore modela. Kod modela polje `fits_types` navodi motore uz koje je dio vezan.
- **Dodatni filteri:**
  - `partQ`: pretraga unutar dijelova vozila, npr. `pločice`
  - `categoryId`: samo jedna kategorija
  - `inStock=true`: samo dijelovi na zalihi
  - `lowStock=true`: samo dijelovi s niskom zalihom
- Excel za jedno vozilo: `GET /api/export/parts?vehicleTypeId=<id>`.

## Struktura

```
src/main.ts                      bootstrap, Swagger, CORS, globalni filter grešaka
src/database/schema.sql          shema (Postgres)
src/database/database.service.ts pool, all/get/run/tx, ?→$n
src/database/sql.ts              SUBTREE, ANCESTORS, NORM_SQL, fold, strip…
src/database/catalog/            seed.js, vehicle-catalog.js, category-catalog.js, part-catalog.json, excel.js (iz CarInventoryApp)
src/auth/                        JWT guard (globalni), login/refresh/logout, korisnici
src/inventory/                   categories, vehicles (+proizvođači), parts, vehicle-parts, donor-vehicles, stock, catalog, export
src/app/app.controller.ts        slike, backup, info
test/smoke.mjs                   smoke test svih endpointa
```
