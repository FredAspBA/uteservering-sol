# CLAUDE.md — projektkontext för uteservering-sol

Den här filen läses automatiskt av Claude Code i nya konversationer. Den
sammanfattar vad projektet är, hur det hänger ihop, vilka beslut som tagits
och vad som är kvar att göra — så att en ny session kan fortsätta utan att
tappa tråden. Uppdatera den när något väsentligt ändras.

## Vad det är

En statisk webbapp som visar vilka uteserveringar i Malmö som har direkt
solljus just nu (eller vid valfri tid/datum), med hänsyn till skuggor från
riktiga byggnaders läge och höjd — inte bara om solen är uppe.

- **Live sol-app:** https://fredaspba.github.io/uteservering-sol/
- **Live taggningslista:** https://fredaspba.github.io/uteservering-sol/taggning.html
- **Repo:** https://github.com/FredAspBA/uteservering-sol (konto `FredAspBA`)
- **Hosting:** GitHub Pages från `main`-branchen (rot). Push till `main` →
  bygg + deploy automatiskt (~30–60 s).
- **Språk i UI och kommentarer mot användaren:** svenska.

## Att göra härnäst (uppdatera i takt med att saker blir klara)

Prioriterat överst. Bocka av / ta bort rader när de är gjorda.

- [ ] **Prova kartans nypzoom på en riktig telefon** (iPhone/Safari och
      gärna Android). Provad 2026-12-28 med simulerad touch i Chrome vid
      375 px, inte på en fysisk skärm.
- [ ] **Synka in Fredriks OSM-taggningar.** Fredrik taggar löpande i OSM
      (konto `FredAspBark`) — hittills bl.a. `alcohol=yes` på Hygge Mat & Bar.
      De kommer in med den månatliga `refresh-data.yml`-körningen (kan också
      startas för hand). `npm run fetch-data` är bara reserv, se Datapipeline.
      Verifiera efteråt att de nya värdena syns i appen/listan.
- [ ] **Lägg till saknade ställen i OSM (numera "trevligt att ha", inte
      blockerande).** Fas 5 del B visar redan 246 sådana ställen (bl.a.
      "Andys Burgers") direkt på kartan, tydligt OSM-overifierade — men de
      blir en riktig, kvalitetsgranskad OSM-post (och en exakt position
      istället för en ungefärlig geokodning) först när någon faktiskt
      lägger till dem i OSM. Fredrik lägger till i OSM (konto
      `FredAspBark`); stället flyttas då automatiskt över till att vara en
      vanlig terrass vid nästa datasynk (försvinner ur unverified-venues,
      dyker upp i terraces.geojson).
- [ ] **(Ev., låg prioritet numera.) Web Worker för skuggberäkningen.**
      Spike 2026-08-15: **PROVEN MÖJLIG** — postMessage fungerar. Hindren är
      borta sedan 2026-12-28: shadow.js är turf-fri, så workern behöver inget
      CDN-beroende och SRI-beslutet står orört. MEN nyttan är till största
      delen redan tagen. De ~8,6 s som stod här hade ingen dokumenterad
      mätmetod; profilering 2026-12-27 gav hela beräkningskedjan till ~288 ms,
      och efter nyttolastfixen, turf-borttagningen och chunkningen är
      huvudtrådens längsta obrutna bit **3,0 ms**. En worker skulle flytta
      ~60 ms totalt, mot en ny workerfil, omskriven `dataLoad.js` och
      async-rippel genom `computeOne`/`computeTimeline`. Bygg den bara om en
      riktig mätning på en riktig telefon visar att det behövs. Uppmätt i
      Chromium 2026-12-28: noll blockerande uppgifter >50 ms vid laddning.
- [ ] **Löpande:** verifiera att "Dölj i appen" / "Uteservering: Nej" fortsatt
      döljer rätt ställen när listan växer, och håll `data/geocode-cache.json`
      med (ny geokodning sker bara för nya dubblettfilialer).

Klart arbete står i `docs/historik.md`. Därifrån gäller fortfarande:
- SMHI: endpointen är `snow1g`. `pmp3g` är avvecklad.
- `findHomeBuilding()` returnerar en `Set`: en punkt kan ligga i flera
  OSM-byggnader samtidigt.
- `taggning.html` läser `taggning-tokens.css`, inte `style.css`.
- Sätter en regel i `style.css` `display` på ett element som göms med
  `hidden` behövs också en `[hidden]`-regel, annars syns det ändå.
- Känt gap: knappar, filter och notiser har kvar emoji som ikoner.

## Dokumentation i repot

- `PLAN-datakvalitet.md` — handlingsplanen för datakvalitet (fas 1–6),
  med uppmätta siffror, utmaningar och motåtgärder per fas.
- `DATAKALLOR.md` — inventering av datakällor för byggnader, sol, skuggor,
  alkohol och uteservering: licenser, kostnad, länkar, och vad som valdes
  bort och varför. Innehåller även mejlmallen för begäran om allmän handling.
- `PRODUCT.md` — produktschema (plattform, användare, syfte, positionering,
  principer) enligt `impeccable`-skillets format. Läs vid produktbeslut
  (t.ex. nya funktioner) för att stämma av mot syfte och principer.

## Kör och deploya

```
npm install
npm start           # startar scripts/static-server.js på http://localhost:5500
```
Måste köras via server (inte file://) eftersom appen hämtar .geojson med fetch.
Deploy = `git add -A && git commit && git push` (Pages bygger om automatiskt).
`gh` CLI finns på `C:\Program Files\GitHub CLI\gh.exe` (inte i PATH).

## Filkarta

- `index.html` + `src/app.js` — sol-appen (MALMÖ URBAN GRID, se
  `DESIGN.md`): datum-stegrare, tid-slider, isometrisk skuggkarta ELLER
  topp-vy-karta (växlingsbara, se `src/mapView.js` nedan), sök/filter,
  "nära mig"-knappar, resultatlista av building-cards (kompakt rad +
  lazy-expanderad detalj med sol/skugga + typ + alkohol + gatunamn/Maps-
  länk/avstånd + tumme upp/ner). Ingen Leaflet/tredjeparts-kartmotor
  sedan 2026-08-16.
- `src/isoHero.js` — canvas-renderare för skuggkartan (Byggnader-läget).
  Läser riktiga byggnader (samma `buildings`-index som `shadow.js`) inom
  200 m från det fokuserade resultatet, extruderar isometriskt efter
  riktig höjd, beräknar skuggor med samma formel som `computeShading()`.
  Anropas `setFocus()` bara vid fokusbyte (kortklick), `render()` varje
  tidsreglage-tick.
- `src/mapView.js` — canvas-renderare för Karta-läget (tillagt
  2026-08-19, se ovan). Syskon till `isoHero.js`, rör den filen inte.
  Factory-mönster: `createMapView(canvas, controlsEl, {onSelectTerrace})`
  returnerar `{setData, render, panTo, hasScene}`. Ritar byggnader rakt
  uppifrån (linjer, ingen extrudering) + statusfärgade terrasspunkter
  (`STATUS_COLORS`, exporterad från `app.js`), med pan/zoom/klick-för-
  att-fokusera och "Visa mig"-positionsprick. Zoom (200–6000 m radie) med
  mushjul, nyp med två fingrar eller plus-/minusknapparna, som ligger i
  `#map-controls` och därför göms med den i Byggnader-läget. Öppnar på
  1000 m; `panTo()` flyttar bara mittpunkten och behåller zoomen. Hela den
  synliga ytan ritas (`queryVisible()`), inte bara kvadraten som radien mäter.
- `src/shadow.js` — skuggberäkning (raycasting mot byggnader, spatialt
  rutnätsindex). `src/sun.js` — SunCalc-wrapper. `src/dataLoad.js` — laddar
  geojson + förbereder byggnader/terrasser.
- `src/votes.js` + `src/cloudVotes.js` — tumme upp/ner (lokalt i
  localStorage + delat till Firebase). `cloudVotes.js` har även
  `fetchExcludedKeys()` som sol-appen använder för att dölja ställen.
- `src/weather.js` — SMHI-molntäckningsprognos, ett anrop per sidladdning
  (cachas i minnet, hela ~10-dagarsfönstret på en gång). Badge i det
  expanderade kortet bara vid status "Sol" och bara inom prognosfönstret.
- `taggning.html` + `src/tagging.js` + `taggning.css` — gemensam
  taggningslista (se nedan). Läser `taggning-tokens.css` (fryst kopia av
  den gamla garden-paletten från före 2026-08-16-omdesignen), INTE
  `style.css` — se den filens egen kommentar innan du ändrar palett/
  typsnitt i endera filen.
- `DESIGN.md` — visuellt designsystem för sol-appen (palett, typografi,
  komponenter, Do's/Don'ts), skrivet från den byggda MALMÖ URBAN GRID-
  världen 2026-08-16. Gäller INTE `taggning.html`.
- `scripts/fetch-data.js` — hämtar terrasser + byggnader från Overpass →
  `data/terraces.geojson`, `data/buildings.geojson`. Manuellt
  reservalternativ sedan fas 3 (se nedan); inte längre huvudvägen där.
- `scripts/fetch-data-geofabrik.js` + `.github/workflows/refresh-data.yml`
  — fas 3, huvudvägen för datahämtning (Geofabrik + osmium, se
  `PLAN-datakvalitet.md` fas 3 för status). `scripts/check-data-drift.js`
  är ±20 %-grinden mellan dem och en commit.
- `scripts/lib/slim-building.js`, `scripts/lib/terrace-categories.js` —
  delade regler (taggar att behålla, vilka ställen som räknas som
  terrass) mellan `fetch-data.js` och `fetch-data-geofabrik.js`, så de
  två hämtningsvägarna inte kan divergera. `scripts/lib/write-geojson-
  lines.js` — en feature per rad, sorterat på OSM-id (håller `.git` litet).
- `scripts/build-tagging-list.js` — bygger `data/tagging-list.json` (+ geokodar
  dubblettfilialer, cachar i `data/geocode-cache.json`).
- `scripts/fetch-serving-permits.js` — fas 5 del A: hämtar Malmö stads
  serveringstillstånd-register, matchar mot `data/terraces.geojson` →
  `data/serving-permits.json`. Se `PLAN-datakvalitet.md` fas 5.
- `scripts/fetch-serving-permit-details.js` — fas 5 del B-underlag: hämtar
  detaljsidor för de omatchade registerställena → `data/serving-permit-
  details.json` (uteservering- och allmänhet-flaggorna), cachad per
  registerId i `data/serving-permit-details-cache.json` (radera filen för
  att tvinga en fullständig omhämtning).
- `scripts/geocode-unverified-venues.js` — fas 5 del B: geokodar
  registerställen utan OSM-motsvarighet (Nominatim, cachad i `data/
  geocode-forward-cache.json`) → `data/unverified-venues.geojson`, som
  `src/dataLoad.js` slår ihop med `terraces.geojson` i minnet. Rör aldrig
  `terraces.geojson` själv. Se `PLAN-datakvalitet.md` fas 5 för
  precisions-förbehållet (Sveriges glesa OSM-adresstäckning).
- `scripts/overture-height-experiment.py` — engångs-valideringsskript (Python,
  se `PLAN-datakvalitet.md` fas 4) som jämförde Overture Maps' byggnadshöjder
  mot nuvarande gissningsmodell; slutsats NO-GO, byggs inte in i pipelinen.
  Kräver `pip install -r scripts/requirements.txt` (repots enda Python-
  beroende, `duckdb`) — körs med `python scripts/overture-height-experiment.py`.
- `database.rules.json` — Firebase-regler (måste publiceras manuellt, se nedan).
- `src/yieldToBrowser.js` — lämnar tillbaka kontrollen till webbläsaren
  mellan bitar av långt arbete. Används av `src/app.js` (omberäkning) och
  `src/dataLoad.js` (laddning).
- `src/favorites.js` — favoriter i localStorage (`isFavorite`,
  `toggleFavorite`, `getAllFavorites`, `clearAllFavorites`). Används av
  kortets favoritknapp och av "Endast favoriter"-filtret i `app.js`.

### Karta över `src/app.js`

Lång fil, men uppdelad i tydliga block. **Läs bara det block du ska ändra
i** — hela filen behöver sällan läsas. Blocken ligger i denna ordning uppifrån
och ner; radnummer utelämnas med flit (de ruttnar vid varje ändring, använd
`grep -n "function namnet" src/app.js`).

Sedan MALMÖ URBAN GRID-omdesignen 2026-08-16 är "markers" ersatt av
"entries" (ett per terrass, med `.card` = DOM-noden om den är renderad,
annars `null` — se `renderVisibleList()`s kommentar för varför bara de
synliga korten har DOM alls).

| Block | Innehåll |
|-------|----------|
| Konstanter & DOM | `MALMO_CENTER`, `STATUS_LABELS`, `STATUS_COLORS`, `STATUS_RANK`, `cssVar()`, DOM-referenser, modultillstånd (`terraces`, `buildings`, `entries`, `filteredSorted`, `focusedEntry`, `isoHero`) |
| Tid & beräkning | `minutesToHHMM()`, `dateFromInputs()`, `setInputsToNow()`, `stepDate()`, `predictionSnapshot()`, `computeOne()` |
| Mini-dagstidslinje | `TIMELINE_STEP_MINUTES`, `computeTimeline()`, `timelineHtml()`, `timelineSectionHtml()`, `ensureTimeline()` |
| Verksamhetstyp & alkohol | `VENUE_LABELS`, `venueInfo()`, `venueLineHtml()`, `unverifiedNoticeHtml()` |
| Kort (kompakt + detalj) | `STATUS_ICON_SVG`, `whySummary()`, `explainHtml()`, `cardDetailHtml()`, `cardSummaryInnerHtml()`, `buildCardNode()` (bygger en gång), `refreshCardSummary()` (patchar varje tick — läs kommentaren innan du lägger till `.innerHTML` här), `toggleExpand()`, `refreshCardDetail()` |
| Lista, filter, sortering | `compareEntries()`, `renderVisibleList()`, `applyFilters()`, `loadMoreButton`-hantering |
| Skuggkarta | `focusEntry()`, `renderIsoHero()` — se även `src/isoHero.js` |
| Röster & favoriter | `updateVoteCount()`, `wireCardActions()` (kopplar tumme upp/ner + favoritknappen i det expanderade kortet) |
| Omberäkning | `CHUNK_SIZE`, `yieldToBrowser()`, `recompute()` — se **Prestanda** nedan innan du rör dessa |
| Filter | `applyFilters()` — text + "Endast alkohol" + "Endast favoriter" i ett svep |
| "Närmast mig" | `EARTH_RADIUS_M`, `haversineMeters()`, `findNearestMatching()`, `findNearestSunny()`, `findNearestSunnyWithAlcohol()` |
| Start | `downloadVotesJson()`, `debounce()`, `init()` + alla `addEventListener`-kopplingar sist i filen |

## Datapipeline (OSM → appen)

Data hämtas inte vid sidladdning, utan sparas som statiska filer. Sedan
fas 3 sköts det automatiskt: `refresh-data.yml` körs månadsvis (och kan
triggas manuellt via `workflow_dispatch`) och kör i tur och ordning
Geofabrik+osmium (terrasser/byggnader) → ±20 %-grinden → fas 5 del A
(serveringstillstånd) → fas 5 del B (detaljsidor + geokodning av
OSM-saknade ställen) → `build-tagging-list` → committar bara vid faktisk
ändring. De tre fas 5-stegen har `continue-on-error`, så en tillfällig
Malmö-server/Nominatim-störning aldrig blockerar terrass-/
byggnadsuppdateringen.

`scripts/fetch-data.js` (Overpass) finns kvar som manuellt
reservalternativ — för en engångskörning, eller om Geofabrik/osmium av
någon anledning inte går att använda:

```
npm run fetch-data           # ~20–40 min: Overpass i rutor, tål 429/504 med backoff
npm run build-tagging-list   # regenererar tagging-list.json (geokodning cachad)
git add -A && git commit -m "Refresh OSM data" && git push
```

Detaljer:
- Bbox täcker centrala Malmö + Limhamn, Slottsstaden, Fridhem, Erikslust,
  Fågelbacken, Nobel, Dalaplan. Byggnadsfrågan delas i rutor (annars 504).
- Terrasfrågan tar caféer/restauranger/barer/pubbar/glass/snabbmat/bagerier
  m.m. som INTE har `outdoor_seating=no` (de flesta saknar taggen helt i
  Malmö — ~877 av 938 har "okänd" alkohol, ~760 saknar uteservering-tagg).
- Byggnadsgeometrin bufras ~0,5 m och förenklas redan i fetch-scriptet
  (inte i webbläsaren) — annars frös sidan i 60–90 s vid ~900 terrasser.

## Prestanda (viktigt — lätt att råka regressa)

Med ~940 terrasser och ~25 000 byggnader måste allt tungt undvikas i
hot-path. **Uppmätt i Chromium 2026-12-28** (Playwright, se Verifiering
nedan), mot den lokala servern:

| Steg | Tid |
|------|-----|
| Hämta `buildings.geojson` (7,3 MB okomprimerat, localhost) | ~169 ms |
| `JSON.parse` — går INTE att chunka | ~35 ms |
| `prepareBuildings` synkront | ~22 ms |
| `prepareBuildingsChunked` (det som körs) | ~19 ms, längsta bit 3,0 ms |
| `findHomeBuilding` ×943 | ~4 ms |
| Tid till första kortet i listan | ~408 ms |
| Blockerande uppgifter >50 ms | **inga**, varken vid laddning eller omberäkning |

Den tidigare siffran "kall laddning ~8,6 s" stod här utan dokumenterad
mätmetod och stämmer inte med något mätbart. Nedladdningen dominerar numera
(1,08 MB gzip över nätet). Nycklar i `src/shadow.js`:
- Spatialt rutnätsindex, cellstorlek `GRID_CELL_DEG = 0.001` (~100 m). Större
  celler = fler kandidatbyggnader per stråle = mycket långsammare.
- Byggnader bufras i fetch-scriptet, inte i browsern.
- Billig cirkel-mot-strålsegment-förfiltrering före den dyrare kant-för-kant-
  skärningsberäkningen.
- Koordinaterna i `data/buildings.geojson` är avrundade till 6 decimaler
  (~0,1 m) i `slimBuilding()`. Avrunda ALDRIG hårdare än buffringens 0,5 m,
  och återinför inte full flyttalsprecision: det dubblar gzip-storleken.
- `src/app.js` kör omberäkning i CHUNK_SIZE-bitar med `await` mellan, så
  huvudtråden inte fryser.
- `src/dataLoad.js` gör samma sak vid laddning, via
  `prepareBuildingsChunked()`. Längsta obrutna bit 3,0 ms i stället för ett
  block på ~22 ms (~109 ms på en telefon fem gånger långsammare, alltså en
  lång uppgift). Den synkrona `prepareBuildings()` finns kvar (scripts
  använder den) och delar implementation med den chunkade via generatorn
  `prepareBuildingsSteps()` — ändra i generatorn, inte i drivrutinerna, så
  kan de inte divergera.
- `PREPARE_CHUNK_SIZE` är 5000 och är UPPMÄTT, inte gissat — tabellen står i
  `shadow.js`. Varje yield kostar ~1,4 ms i en riktig browser, så för små
  bitar är dyrt: 2500 mätte 39 ms totalt mot 19 ms för 5000, utan att ge
  kortare bitar. Terrassloopen i `dataLoad.js` är medvetet INTE chunkad (4 ms
  arbete, fem yields hade kostat mer än de sparat).
- Yield-funktionen bor i `src/yieldToBrowser.js` (MessageChannel, inte
  setTimeout — se den filens kommentar innan du byter).
- Kartvyn (`src/mapView.js`) fullt utzoomad ritar ~26 000 huskonturer på
  ~80 ms (~300 ms med 4x strypt CPU, mätt i huvudlös Chrome på datorn),
  därför ritar gester om högst en gång per bildruta (`queueRender()`).
  Standardvyn ritar ~3 500 hus vid 375 px och ~5 700 vid 1280 px, ~50 ms med
  4x strypt CPU. `queryVisible()` söker bara där det finns data: fullt
  utzoomad vid 1280 px är ytan ~62 × 14 km, mest tomma rutor i indexet. Att
  samla alla konturer i en enda path var mycket långsammare (~2,3 s) i ett
  prov 2026-12-28.
- Ingen Web Worker än, och den är inte längre prioriterad. Se Att göra
  härnäst för varför.

## Firebase (delad data)

- Projekt: `uteservering-040-sol`, Realtime Database (INTE Firestore —
  Firestore-API:t är avstängt). Config i `src/firebase-config.js` (publika
  identifierare, inte hemligheter).
- Noder: `/votes` (append-only tumme upp/ner, ej läsbar utifrån) och
  `/tagging` (delad taggningslista, läs- och skrivbar utan inloggning).
- **Reglerna i `database.rules.json` måste publiceras manuellt** av
  kontoägaren: Firebase Console → Build → Realtime Database → fliken "Rules"
  → klistra in hela filen → Publish. (Publish-knappen syns bara när något
  ändrats i rutan.) Claude kan INTE publicera regler (kräver inloggning),
  men kan verifiera via REST (`curl` mot `...firebasedatabase.app/<nod>.json`).
- Alla nuvarande regler ÄR publicerade och verifierade per 2026-07-22.

## Taggningslistan (taggning.html)

Gemensamt verktyg för att beta av vilka ställen som behöver uppdateras i
OSM. Delas via länk (ingen inloggning) — tänkt för att jobba tillsammans med
en vän. Kryssläget synkas live via Firebase `/tagging`.

- Per ställe: Ja/Nej för **Alkohol** och **Uteservering** (visas bara när
  värdet är okänt i OSM), **OSM uppdaterat** (Ja/Nej), en **"Dölj i
  appen"**-kryssruta, **"⧉ Kopiera taggar"** (kopierar t.ex.
  `outdoor_seating=yes` att klistra in i OSM), och namnet länkar direkt till
  OSM:s redigerare (`/edit?node=…`).
- Dubbletter (kedjor som Espresso House, 17 st) får gatuadress + "Flera
  lokaler"-badge. Adress kommer från `addr:street` där den finns, annars
  reverse-geokodad via Nominatim (cachad).
- Framstegsstapel ("X av N klara"), snabbfilter, "Dölj klara"-kryssruta.
- **Koppling till sol-appen:** ett ställe göms från kartan om det i
  `/tagging` har `outdoor: "no"` (Uteservering: Nej) ELLER `exclude: true`
  (Dölj i appen). Sol-appen läser `/tagging` en gång vid start
  (`fetchExcludedKeys`) och filtrerar bort dem. Syns vid nästa sidladdning.

## Säkerhet — beslut som tagits

- **XSS:** all OSM-data (namn, byggnadsnamn) escapas / sätts via textContent
  före DOM-inmatning. Aldrig innerHTML med data.
- **SRI:** CDN-scriptet (SunCalc) är versionslåst med integrity-hash. Turf.js
  laddas inte längre alls — `src/shadow.js` och `src/dataLoad.js` är turf-fria
  sedan 2026-12-28, så appen har ett tredjepartsskript mindre på kritiska vägen.
- **Firebase `/votes`:** append-only, ej läsbar, strikt validerad.
- **Firebase `/tagging`:** avsiktligt öppen (länkdelning utan konto), men
  hela noden saknar `.write` (går ej att radera i en begäran), varje
  skrivning valideras till exakta yes/no/boolean-fält, och innehåller bara
  kryssrutestatus för publika platser — inga personuppgifter.

## Kända begränsningar / att göra

- **Ställen som saknas helt i OSM** (t.ex. "Andys Burgers") visas sedan
  fas 5 del B ändå, om de har ett serveringstillstånd hos Malmö stad —
  men bara med en **ungefärlig** geokodad position (streckad markör,
  tydlig ⚠️-notis, se `PLAN-datakvalitet.md` fas 5). Ställen som varken
  finns i OSM eller i det registret syns fortfarande inte alls. Fredrik
  taggar i OSM (konto `FredAspBark`) för att ge dem en exakt position;
  när nya taggar gjorts, vänta ~1 h (Overpass-uppdatering, om
  `fetch-data.js` används) eller till nästa månatliga `refresh-data.yml`-
  körning (Geofabrik-vägen).
- En Espresso House-filial fick ingen adress vid geokodning (Nominatim tom
  träff) — OSM-länken skiljer den ändå.
- Byggnadshöjd gissas när OSM saknar `height`/`building:levels` (~80 % av
  byggnaderna): först uppmätt median för byggnadstypen, annars medianen för
  omgivande höjdtaggade byggnader, och först i sista hand 15 m (~1 500 st).
  Gissningarna är ungefärliga. Overture och LiDAR är utvärderade och
  bortvalda (NO-GO), se `PLAN-datakvalitet.md` fas 4 och 6.
- Skuggor längre än 500 m (mycket låg sol) fångas inte.
- `npm audit`: `@xmldom/xmldom` (via osmtogeojson) flaggas, men används bara
  lokalt i fetch-scriptet mot JSON — låg risk. Se README.

## Fallback

Git-taggen `v1-classic-design` är en ögonblicksbild av den tidigare, svalare
designen (före sommarträdgårds-omdesignen) om man vill jämföra/återgå.

## Arbetssätt som fungerat bra

Fredrik vill att man bygger på och redirectar vid behov, verifierar i
webbläsaren och är ärlig om vad som testats kontra inte.

**Molnsessioner HAR en webbläsare.** Chromium och Playwright är
förinstallerade (`createRequire(import.meta.url)("playwright")` — vanlig
ESM-`import` hittar den inte från scratchpad). Kör `node
scripts/static-server.js` i bakgrunden och gå mot `http://localhost:5500`.
Två förbehåll: `cdn.jsdelivr.net` är blockerad, så SunCalc måste serveras
lokalt via `page.route()` (hämta den riktiga med `npm install --no-save
suncalc@1.9.0`), och Firebase/SMHI/Google Fonts går inte att nå — appen
degraderar med varningar, vilket är väntat och inte ett fel. Mät
blockerande uppgifter med en `PerformanceObserver` på `longtask`, installerad
via `page.addInitScript()` så den hinner före sidans egna skript. Testa gärna i en NY flik om en flik blivit seg (händer efter
många tunga sidladdningar i samma session). Skärmbilder kan ibland timeouta
i testmiljön — DOM-frågor via javascript_tool är då pålitligare.
