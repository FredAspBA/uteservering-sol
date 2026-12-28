# CLAUDE.md — projektkontext för uteservering-sol

Den här filen läses automatiskt av Claude Code i nya konversationer. Den
sammanfattar vad projektet är, hur det hänger ihop, vilka beslut som tagits
och vad som är kvar att göra — så att en ny session kan fortsätta utan att
tappa tråden. Uppdatera den när något väsentligt ändras.

## Vad det är

En statisk webbapp som visar vilka uteserveringar i Malmö som har sol vid
valfri tid och dag, och hur länge den stannar, med hänsyn till skuggor från
byggnadernas läge och höjd.

- **Live sol-app:** https://fredaspba.github.io/uteservering-sol/
- **Live taggningslista:** https://fredaspba.github.io/uteservering-sol/taggning.html
- **Repo:** https://github.com/FredAspBA/uteservering-sol (konto `FredAspBA`)
- **Hosting:** GitHub Pages från `main`-branchen (rot). Push till `main` →
  bygg + deploy automatiskt (~30–60 s).
- **Språk i UI och kommentarer mot användaren:** svenska.

## Att göra härnäst (uppdatera i takt med att saker blir klara)

Prioriterat överst. Bocka av / ta bort rader när de är gjorda.

- [ ] **Synka in Fredriks OSM-taggningar.** Fredrik taggar löpande i OSM
      (konto `FredAspBark`) — hittills bl.a. `alcohol=yes` på Hygge Mat & Bar.
      De kommer in med den månatliga `refresh-data.yml`-körningen (kan också
      startas för hand). `npm run fetch-data` är bara reserv, se Datapipeline.
      Verifiera efteråt att de nya värdena syns i appen/listan.
- [ ] **Samla in "Stämmer det?"-svar** (`/votes`). De kan visa vilken sida av
      huset som är rätt. Bara 18 av 1093 ställen har en inritad yta i OSM
      (`leisure=outdoor_seating`), för resten räknas varje tänkbar sida.
- [ ] **108 ställen finns bara i Malmö stads register** och har ungefärlig
      position (inte blockerande).
- [ ] **Prova den nya designen på en riktig telefon** (iPhone/Safari och gärna
      Android), och i Firefox: nypzoom, tangentbordet i sökningen, datumväljaren
      och bakåtknappen. Bara provad med simulerad touch i Chrome.
- [ ] **Löpande:** kontrollera att "Dölj i appen" / "Uteservering: Nej"
      döljer rätt ställen, och håll `data/geocode-cache.json` med.

Klart arbete står i `docs/historik.md`. Därifrån gäller fortfarande:
- SMHI: endpointen är `snow1g`. `pmp3g` är avvecklad.
- `taggning.html` läser `taggning-tokens.css`, inte `style.css`.
- `style.css` har en global `[hidden] { display: none !important }`.
- `taggning.html` använder fortfarande emoji, Firebase-SDK och Google Fonts.
  Sol-appen gör inget av det.

## Dokumentation i repot

- `PLAN-datakvalitet.md` — handlingsplanen för datakvalitet (fas 1–7),
  med uppmätta siffror per fas. Fas 7: var sitter gästerna?
- `DATAKALLOR.md` — inventering av datakällor för byggnader, sol, skuggor,
  alkohol och uteservering: licenser, kostnad, länkar, och vad som valdes
  bort och varför. Innehåller även mejlmallen för begäran om allmän handling.
- `PRODUCT.md` — produktschema (plattform, användare, syfte, positionering,
  principer) enligt `impeccable`-skillets format. Läs vid produktbeslut
  (t.ex. nya funktioner) för att stämma av mot syfte och principer.

## Kör och deploya

```
npm install
npm start               # http://localhost:5500 (inte file://, appen använder fetch)
npm test                # node --test, körs även i .github/workflows/test.yml
npm run build-app-data  # bygger data/app/*.json, ~20 s
npm run validate-seats  # mäter hur bra sittplatserna gissas
```
Deploy = commit + push till `main` (Pages bygger om automatiskt).
`gh` CLI finns på `C:\Program Files\GitHub CLI\gh.exe` (inte i PATH).
Service workern registreras på localhost bara med `?sw=1`.

## Filkarta

Sol-appen (`index.html`, `style.css`, `fonts.css`, `fonts/`), se `DESIGN.md`:

| Modul i `src/` | Innehåll |
|---|---|
| `app.js` | Tillstånd (tid, filter, vy, valt ställe), kopplar ihop delarna, `?s= ?d= ?t=`-länkar, röster. Börja med `init()`, `setTime()`, `render()`, `show()` |
| `rows.js`, `place.js`, `sides.js` | Raderna i listorna; panelen för ett ställe och beskedet (`verdict()`); orden för "sol på en sida" |
| `ranking.js` | Filter, sortering, grupperna och de tre förslagen (rena funktioner) |
| `mapView.js`, `shadowShapes.js` | Kartan (canvas); skuggornas form och färgerna ur `style.css` |
| `horizon.js`, `leaf.js`, `day.js`, `sun.js`, `timeline.js` | Horisontprofil, lövprofil, dagens sol- och lövtider, solens läge, reglaget och dagsremsan |
| `geo.js`, `heights.js` | Plan geometri och byggnadshöjder, delas med `scripts/` |
| `venues.js`, `city.js` | Laddar `data/app/venues.json` och `city.json` |
| `clock.js`, `hours.js`, `labels.js` | Alltid Malmötid; öppettider; typnamn |
| `dom.js`, `icons.js`, `pwa.js` | `h()` och `arrange()`, egna SVG-ikoner, registrering av `sw.js` |
| `cloud.js`, `votes.js`, `favorites.js`, `weather.js` | Firebase via REST, röster, favoriter, SMHI-moln |
| `vendor/suncalc.js` | SunCalc (ingen CDN) |

- `sw.js` + `manifest.json` — installerbar app. Hela appen sparas som en
  ögonblicksbild; väntar högst 1 s på nätet, sedan visas sparad version.
  Höj `VERSION` bara om typsnitt eller ikon byts ut.
- `taggning.html` + `src/tagging.js` + `taggning.css` — taggningslistan (se
  nedan). Läser `taggning-tokens.css`, inte `style.css`.
- `scripts/fetch-data-geofabrik.js` — huvudvägen för OSM-data (ställen,
  byggnader, `basemap.geojson`); `check-data-drift.js` är ±20 %-grinden.
  `fetch-data.js` (Overpass) är manuell reserv.
- `scripts/build-app-data.js` — bygger `data/app/`.
  `validate-seat-position.js` — validering.
- `scripts/lib/` — `seat-position.js` (var gästerna sitter),
  `venue-horizon.js`, `register-match.js` (samma ställe i registret och OSM),
  `tree-shade.js` (andel av solen bakom träd, och när), `city-trees.js`,
  `tree-canopy.js` (laserytor → runda kronor),
  `area.js` (området som hämtas), `named-places.js` (avstånd till en adress),
  `city.js`, `basemap.js`, `sea.js`, `opening-hours.js`,
  `slim-building.js`, `terrace-categories.js`, `write-geojson-lines.js`.
- `scripts/fetch-serving-permits.js`, `fetch-serving-permit-details.js`,
  `geocode-unverified-venues.js` — Malmö stads register (fas 5), skriver
  `serving-permits*.json` och `unverified-venues.geojson`.
- `scripts/fetch-city-trees.js` — stadens träd, skriver `city-trees.json`.
  `fetch-tree-canopy.js` — laserskannade kronor (även privat mark) nära
  sittplatserna, skriver `canopy-trees.json`. Körs efter den förra.
- `scripts/build-tagging-list.js` — bygger `data/tagging-list.json`.
- `scripts/overture-height-experiment.py` — engångsförsök, NO-GO (fas 4).
- `database.rules.json` — Firebase-regler (publiceras manuellt, se nedan).

## Datapipeline (OSM → appen)

`refresh-data.yml` körs månadsvis (och via `workflow_dispatch`):
Geofabrik+osmium → ±20 %-grinden → register (fas 5 A och B,
`continue-on-error`) → stadens träd och trädkronor (samma) → `build-tagging-list` → `build-app-data` → `npm test`
→ commit om något ändrats.

Skydd: om stadens server är nere, eller registret krympt mer än 20 %, används
förra gångens register och körningen visar en varning (hände 2026-12-27 och
28). Nätfel sparas aldrig som "ingen adress". `test/data.test.js` stoppar
commiten om för få ställen finns kvar. Registerställen utanför området i
`area.js` visas inte.

**Efter ändrad data eller ändring i `horizon.js`, `heights.js` eller
`scripts/lib/` måste `npm run build-app-data` köras**, annars syns inget i
appen. Manuell reserv:

```
npm run fetch-data           # ~20–40 min via Overpass; kontrollera att basemap.geojson finns
npm run build-tagging-list
npm run build-app-data
```

`data/app/venues.json` (~390 kB gz) räcker för listan och all sol/skugga;
`city.json` (~760 kB gz) är kartan och laddas efteråt.

Sittplatsen (`seat-position.js`): `yta` (inritad `leisure=outdoor_seating`),
`ute` (punkten ligger redan utomhus), `fasad` (3 m framför fasaden mot
gatan, adressgatan först), `osaker`. Det egna huset räknas som alla andra.
Senaste körningen: 1093 ställen — yta 18, ute 38, fasad 863, osäker 174.

**Sidor.** Vet ingen vilken sida av huset serveringen ligger på räknas alla
gatusidor inom 12 m från den närmaste, högst fyra (490 ställen har minst två).
I `venues.json` ligger bästa gissningen i `seat`/`horizon`/`leaf` och resten i
`sides`; i appen är allt `venue.sides`. "Sol på en sida" är `moment.part`
(`day.js`). `treeShade` är snittet av sidorna.

**Registret i appen.** Tillstånd kopplas till OSM-ställen på namn och adress
(`matchByAddress`) eller avstånd (`sameAs`). Ingen träff betyder "inget
serveringstillstånd hittat", aldrig "nej": 6 av 29 ställen utan träff hade
alkohol enligt Fredriks taggning. `indoorPermit` = tillståndet gäller inte ute.

`treeShade` är hur stor del av sommarsolen (kl 10–21) som går genom en
trädkrona, 20–100 %. Från 50 % står det "mycket lövskugga" på raden och
stället sorteras lägre. `leaf` är när solen troligen är bakom löv ("trolig
lövskugga till 18:45"), och finns bara där minst 80 % av tänkbara sittplatser
och trädhöjder är överens. Båda gäller maj–oktober och ändrar inte soltiderna.

Kartans skuggor räknar med husets höjd minus 1 m (gästen sitter), samma som
`horizon.js`. Ändras det ena måste det andra ändras, annars säger kartan och
listan olika.

Kartan öppnar på 1000 m, zoomar mellan 25 och 6000 m och behåller zoomen när ett ställe väljs: bara
mittpunkten flyttas, och bara om stället annars skymts (beslut 2026-12-28).
"Nära mig" zoomar däremot så att du och förslagen syns.

## Gränssnittet

Kartan först, vald av Fredrik 2026-12-28 för att slippa den långa utfällda
listan (se `DESIGN.md`). Tre vyer: start, lista, ställe. Varje steg från kartan
är ett steg i `history`, så att telefonens bakåtknapp stänger panelen.
Förslagen utgår från användaren när hen syns på kartan, annars från det som
syns. Listan ligger kvar som den var medan man tittar på ett ställe.
Isometriska skuggvyn (`isoHero.js`), dagskurvan och sorteringsmenyn togs bort
då. De finns i historiken till och med 709fd68.

## Prestanda

Sol/skugga räknas vid databygget, inte i webbläsaren. Appen slår bara upp i
horisontprofilen, och ett steg på tidsreglaget kostar ett par ms. Lägg inte
tung geometri i webbläsaren. Vid varje steg körs bara `renderDock()`,
`paintMap()` och eventuellt `renderPlace()`; urval och sortering görs i
`render()`, högst var 100:e ms. Kartan målar bara det som sticker upp ovanför
panelen, och inget alls i mobilens listvy.

## Firebase (delad data)

- Projekt: `uteservering-040-sol`, Realtime Database (INTE Firestore —
  Firestore-API:t är avstängt). Config i `src/firebase-config.js` (publika
  identifierare, inte hemligheter).
- Noder: `/votes` (append-only tumme upp/ner, ej läsbar utifrån; status `part`
  = sol på en del av sidorna, tumme upp betyder då sol) och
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
  (`fetchTagging` i `src/cloud.js`, `applyTagging` i `app.js`), filtrerar
  bort dem och fyller i uteservering/alkohol som saknas. Syns vid nästa
  sidladdning.

## Säkerhet — beslut som tagits

- **XSS:** all OSM- och registerdata sätts som textnoder via `h()` i
  `src/dom.js`. Aldrig innerHTML med data.
- **Inga CDN-skript i sol-appen.** SunCalc ligger i `src/vendor/`, typsnitten
  i `fonts/`.
- **Firebase `/votes`:** append-only, ej läsbar, strikt validerad.
- **Firebase `/tagging`:** avsiktligt öppen (länkdelning utan konto), men
  hela noden saknar `.write` (går ej att radera i en begäran), varje
  skrivning valideras till exakta yes/no/boolean-fält, och innehåller bara
  kryssrutestatus för publika platser — inga personuppgifter.

## Kända begränsningar / att göra

- Sittplatsen är oftast gissad. Mot 13 inritade ytor är en enda gissad sida
  inte bevisat bättre än den gamla metoden (78,5 % mot 78,0 %). När alla sidor
  är överens stämmer det i 84,8 %, se fas 7.
- Träd ger bara en varning, inte ändrade soltider: höjden är uppskattad ur
  kronans bredd och sittplatsen gissad. Ungefär 60 % av den beräknade
  lövskuggan får inget klockslag. Inte kontrollerat på plats.
- Markiser, parasoller och markhöjd räknas inte.
- ~80 % av hushöjderna är uppskattade: median för byggnadstypen, annars
  grannskapets median, sist 15 m (`src/heights.js`). Overture och LiDAR är
  bortvalda (fas 4 och 6).
- Hus längre bort än 2 km räknas inte.
- Registerställen utan OSM-motsvarighet har ungefärlig geokodad position
  ("osäkert läge"). Ställen som varken finns i OSM eller registret syns inte.
- En Espresso House-filial fick ingen adress vid geokodning.
- `npm audit`: `@xmldom/xmldom` (via osmtogeojson) flaggas, men används bara
  lokalt i datascripten — låg risk. Se README.

## Fallback

Git-taggen `v1-classic-design` är en ögonblicksbild av den tidigare, svalare
designen (före sommarträdgårds-omdesignen) om man vill jämföra/återgå.

## Arbetssätt som fungerat bra

**Föreslå inget som kräver att Fredrik taggar ställe för ställe i OSM.** Han
fastnade där. Hämta hellre ur register, laserdata och liknande.

Fredrik vill att man bygger på och redirectar vid behov, verifierar i
webbläsaren och är ärlig om vad som testats kontra inte.

**Molnsessioner HAR en webbläsare.** Chromium och Playwright är
förinstallerade (`createRequire(import.meta.url)("playwright")` — vanlig
ESM-`import` hittar den inte från scratchpad). Kör `node
scripts/static-server.js` i bakgrunden och gå mot `http://localhost:5500`.
SMHI och Firebase går bara att nå från molnmiljön "uteservering-sol"; annars
visar appen inga moln, vilket är väntat och inte ett fel. Skriv aldrig
testdata till Firebase. `/votes` går inte att städa. Mät blockerande uppgifter
med en `PerformanceObserver` på `longtask`, installerad via
`page.addInitScript()` så den hinner före sidans egna skript. Testa gärna i en
NY flik om en flik blivit seg.
