# Historik

Klart arbete, flyttat ordagrant ur `CLAUDE.md`. Gäller inte som instruktioner.

- [x] **Datakvalitetsarbete — se `PLAN-datakvalitet.md`.** Alla sex faser
      avslutade. **Fas 1–2:** byggnadshöjder gissas via typmedian →
      grannskapsmedian istället för platt 15 m; appen hittar 2,8–8,2 %
      fler soliga uteserveringar. **Fas 3:** Geofabrik+osmium-pipeline i
      GitHub Actions ersätter tiled Overpass, mergad och verifierad med
      tre riktiga körningar. **Fas 4:** Overture som höjdkälla utvärderad
      och avslutad **NO-GO** (2026-08-08) — slår inte nuvarande modell på
      byggnader utan känd höjd (MAE 2,56 m mot 1,89 m), täcker bara
      51,4 %. **Fas 5:** Malmö stads serveringstillstånd-register —
      **del A** (2026-08-08) löser 175 `alcohol=unknown`-ställen till
      "ja", hint i taggningslistan. **Del B** (2026-08-11) geokodar och
      visar 246 registerställen som saknas i OSM direkt på kartan
      (streckad markör, tydligt OSM-overifierade, länk till att lägga
      till i OSM) — bl.a. "Andys Burgers", det konkreta "Andy's"-stället.
      **Klart 2026-08-11:** del A+B inkopplade i `refresh-data.yml`
      (`continue-on-error` på alla tre steg, så en tillfällig Malmö-
      server/Nominatim-störning aldrig blockerar kärn-pipelinen), och
      "Dölj i appen"-stöd för del B-platser i taggningslistan (egen
      radtyp, ingen Ja/Nej-toggling — verifierat end-to-end mot riktig
      Firebase: kryssat döljer platsen på solkartan, avkryssat visar
      den igen). `fetch-serving-permit-details.js` fick även en cache
      (samma mönster som geocode-cache.json) eftersom scriptet nu körs
      månadsvis istället för en gång. **Fas 6** (träd, terrass-som-yta,
      Lantmäteriet LiDAR) mätt och avslutad **NO-GO** 2026-08-11 för alla
      tre — se `PLAN-datakvalitet.md` för siffrorna (bl.a. bara 1,2 % av
      terrasserna har ett OSM-taggat träd inom skuggavstånd). Samma dag
      byggdes utanför planen ett **alkoholfilter på kartan** (🍷 Endast
      alkohol-kryssruta, samverkar med sökningen) och en **utökad
      uteservering-hint** (samma register-mönster som alkohol-hinten,
      nu även för OSM-matchade platser — 130 nya hints). Se
      `PLAN-datakvalitet.md` för alla siffror och detaljer.
- [x] **Väder (SMHI:s öppna API) — klart 2026-08-12.** `src/weather.js`
      hämtar en molntäckningsprognos en gång per sidladdning (täcker hela
      ~10-dagarsfönstret i ett anrop, cachas i minnet — verifierat live:
      exakt 1 SMHI-anrop trots flera popup-öppningar/datumbyten). Visas
      som en badge i popupen, bara vid status "Sol" och bara när valt
      datum ligger inom prognosfönstret (annars tyst utelämnad — verifierat
      med ett datum 30 dagar fram). **OBS för framtida sessioner:** det
      gamla API:t (`pmp3g`) jag mindes från träningsdata avvecklades
      2026-03-31 — rätt endpoint är `snow1g`, verifierat live, inte
      antaget. Attribution (CC BY 4.0, till skillnad från CC0-källorna) i
      sidfoten, `#data-credits`.
- [x] **Fixa de 12 anomaly-fallen — klart 2026-08-12.** Hypotesen från
      fas 6 (stor way-polygons centroid i fel byggnad) visade sig vara
      **fel** vid närmare diagnos — verkliga orsaken: punkten låg
      genuint innanför två olika OSM-byggnadsvägar för samma fysiska
      byggnad samtidigt (t.ex. "Studio Malmö" + "Story Hotel Studio
      Malmo"). `findHomeBuilding()` i `src/shadow.js` returnerar nu en
      `Set` av alla byggnader som genuint innehåller punkten, inte bara
      den närmaste. Verifierat: exakt 12 terrasser gick anomaly→sol,
      inget annat ändrades. Se `PLAN-datakvalitet.md` fas 6 för hela
      diagnosen.
- [x] **Favoriter — klart 2026-08-15.** Lätt localStorage-stöd för att spara
      favoritställen (★/☆ knapp i popupen), med filtrering ("Endast favoriter"
      checkbox). Samma mönster som röstloggen, ingen Firebase-integrering. E2E
      testad: toggle, filter, unfilter.
- [x] **Fyll byggnadsluckor.** Löst strukturellt av fas 3 (Geofabrik+osmium
      ersätter tiled Overpass, som var källan till 504-rutorna) —
      byggnader gick 23 251 → 25 099 i samma veva. Ta bort den här raden
      helt vid nästa städning av listan.
- [x] **MALMÖ URBAN GRID-omdesign — klart 2026-08-16.** Hela sol-appen
      byggd om från grunden till en svart/guld kartografisk identitet
      (se `DESIGN.md`), riktning vald av Fredrik 2026-08-15 via
      `/shape` (4-alternativs-runda). Leaflet + OSM-kaklan är helt
      borttagna — ersatta av `src/isoHero.js`, en canvas-baserad
      isometrisk "skuggkarta" som visar RIKTIGA byggnader inom 200 m
      från det fokuserade resultatet, extruderade efter riktig höjd,
      med skuggor beräknade av exakt samma fysik som `computeShading()`
      (skugglängd = höjd / tan(solhöjd)) — den byggnad vars skugga
      faktiskt når fram highlightas i guld. Resultaten visas som en
      virtualiserad lista av "building-cards" (kompakt rad + lazy-
      expanderad detalj, samma mönster som den gamla popup-on-open) i
      stället för kartnålar. All affärslogik (`shadow.js`, `sun.js`,
      `votes.js`, `favorites.js`, `weather.js`, `cloudVotes.js`)
      oförändrad. `taggning.html` är medvetet UNDANTAGEN — den läser nu
      `taggning-tokens.css` (fryst kopia av den gamla paletten) i
      stället för `style.css`, så det delade taggningsverktyget ser ut
      exakt som förut. Känt, oåtgärdat gap: knappar/filter/notiser
      använder fortfarande ärvda emoji som ikoner (📍🍷⭐👍👎☁️⚠️➕) —
      bara statusglyferna (sol/skugga/mörkt/osäker) fick egen-ritad SVG;
      se `DESIGN.md` Do's and Don'ts. Verifierat live via DOM/JS-
      inspektion (sök, filter, favoriter, röster, datum-stegrare,
      "nära mig", 375px mobilbredd) — inga skärmdumpar kunde tas
      denna session (Browser-panelen visades inte), så inspektera
      visuellt vid nästa tillfälle.
- [x] **Kart-/byggnadsvy-växling — klar 2026-08-20** (implementation över
      8 tasks, se `docs/superpowers/plans/2026-08-19-map-view-toggle.md`,
      spec `docs/superpowers/specs/2026-08-18-map-view-toggle-design.md`).
      Ny modul `src/mapView.js` (syskon till `isoHero.js`, orörd) ritar
      byggnader rakt uppifrån + statusfärgade terrasspunkter, med
      pan/zoom/klick-för-att-fokusera och ett eget litet grid-index
      (återanvänder `buildGrid()`/`queryNearby()`, nyexporterade från
      `shadow.js`). "Karta"/"Byggnader"-knapparna ovanför hero-ytan
      minns valt läge i `localStorage`. "Visa mig"-knappen hämtar en
      engångsposition (`getCurrentPosition`, aldrig `watchPosition`,
      aldrig lagrad) och ritar en egen lila prick (`--color-position`,
      `#9a86c9`, se `DESIGN.md`). Kortets detaljvy fick gatunamn +
      "Öppna i kartor"-länk + avstånd (`cardDetailHtml()` i
      `src/app.js`). Verifierat live (DOM/JS, inga skärmdumpar möjliga
      denna session): klick på en kart-punkt fokuserar rätt kort,
      panorering flyttar vyn, "Visa mig" visar rätt laddnings-/nekad-/
      fel-meddelanden och inaktiverar knappen under hämtning, tid-
      slidern animerar Byggnader-vyn fortfarande utan regression,
      gatunamn/Maps-länk stämmer, alla tre nya knappar är ≥44×44px, och
      resultatlistan förblir en fullständig tangentbordsväg till varje
      terrass oavsett hero-läge (spec §6:s Sam-persona-löfte).
      **Task 8:s verifiering hittade 2026-08-20 ett CSS-fel som gjorde
      växlingen visuellt verkningslös** (`#iso-canvas`/`#map-canvas`
      satte `display: block` och `.map-controls` `display: flex` direkt
      på ID/class-selektorn i `style.css`, vilket alltid vann över
      webbläsarens inbyggda `[hidden] { display: none }` oavsett vad
      `src/app.js`s `heroMode`-växling satte `.hidden` till — så båda
      hero-canvasarna renderades staplade samtidigt och "Visa mig"-raden
      flöt ovanpå Byggnader-scenen). **Fixat samma dag**, samma
      session: tre `[hidden]`-regler tillagda i `style.css` (efter
      `.map-controls`-blocket, samma mönster som redan fanns för
      `#load-more-button[hidden]` på rad 896). Omverifierat live i båda
      lägen vid 1280px och 375px: `getComputedStyle(el).display` blir nu
      korrekt `"none"` för den inaktiva canvasen/kontrollraden i alla
      fall, och hero-boxens höjd är en enkel 220–282px istället för
      dubblerad.
- [x] **Zoom på pekskärm i kartvyn — klart 2026-12-28.** Kartan gick bara
      att zooma med mushjul. Ett nyp zoomade inte utan kastade dessutom
      kartan i sidled (~1 km), eftersom båda fingrarna styrde samma
      panorering. Nu: nyp med två fingrar (punkten mellan fingrarna ligger
      kvar under dem), plus-/minusknappar på 44×44 px som också nås med
      tangentbord, och ny hjälptext under kartan. Samma gränser som förut,
      200–6000 m. Provat i Chrome med touch via webbläsarens egen inmatning
      vid 375 px och med mus och tangentbord vid 1280 px. Inte provat på en
      fysisk telefon.
- [x] **Kartvyn behåller zoomen och ritar hela ytan — klart 2026-12-28.**
      Ett valt ställe (punkt på kartan, kort i listan, sökträff eller
      "nära mig") satte alltid tillbaka zoomen till 1000 m. Nu flyttas bara
      mittpunkten, och kartan öppnar fortfarande på 1000 m. Dessutom ritades
      bara en kvadrat mitt på kartan: 57 % av bredden vid 375 px och 22 % vid
      1280 px, och punkter utanför den gick inte att trycka på. Nu ritas allt
      som syns. Tom högerkant på breda skärmar betyder att husdatan slutar
      där. Den tomma statusraden bredvid "Visa mig" göms. Ritningstid med 4x
      strypt CPU i standardvyn: 25 → 49 ms vid 375 px, 17 → 54 ms vid
      1280 px. Fullt utzoomad är den oförändrad. Rättades också: filter
      följt av zoom innan datan laddats kraschade kartan. Provat i huvudlös
      Chrome vid 375 px (touch) och 1280 px (mus), inte på en fysisk telefon.
- [x] **Kartvyn zoomar närmare — klart 2026-12-28.** Fredrik provade
      nypzoomen på sin telefon: den fungerar, men det gick inte att komma
      nära nog. Gränsen är flyttad från 200 till 25 m radie. Vid 375 px visar kartan då
      ~95 × 61 m i stället för ~760 × 490 m. Vid 200 m låg 761 av 1187
      punkter närmare varandra än 14 px, vid 25 m är det 182 (de ligger
      inom ~4 m från en annan). Provat i Chrome vid 375 px (touch) och
      1280 px (mus och tangentbord).

## 2026-12-28: sol/skugga förberäknad, ny sol-app

- Horisontprofiler vid databygget i stället för Turf-raycasting i
  webbläsaren. `src/shadow.js`, `dataLoad.js`, `cloudVotes.js` och
  CDN-skripten borttagna ur sol-appen. Web Worker-punkten blev därmed
  överflödig.
- Det egna huset räknas nu med, och sittplatsen gissas (fas 7 i
  `PLAN-datakvalitet.md`). Registerdubbletter slagna ihop.
- Soltider per ställe, dagskurva, sortering, fler filter, ny karta, delbar
  länk, installerbar app, egna ikoner i stället för emoji (inte i
  `taggning.html`). Skuggvyn var spegelvänd och skrevs om.
- Stadens träd ger varningen "mycket lövskugga" (fas 8). Senare samma dag kom
  träden på privat mark med (laserskannade kronor), och ungefärliga klockslag
  för lövskuggan där de håller.
- Sol per sida av huset när ingen vet vilken sida serveringen ligger på, och
  serveringstillstånden kopplade till 42 fler OSM-ställen (fas 7).
- Från #8 följde avrundningen till 6 decimaler med: `buildings.geojson` gick
  från 10,8 till 7,8 MB. Resten av #8 (Turf-fri `shadow.js`, laddning i bitar)
  gällde kod som inte finns kvar. 22 ställen med två lika nära fasader bytte
  gissad plats, träffsäkerheten är oförändrad (fas 7).
- Tester (`npm test`) och `test.yml`.

## 2026-12-28: kartan först

- Ny design ("riktning A" av tre skisser): kartan fyller skärmen, tre förslag
  i en panel, resten i en lista med hopfällbara grupper. Gult och blått på vitt
  i stället för svart och guld, Familjen Grotesk i stället för IBM Plex.
- Borttaget: isometriska skuggvyn (`isoHero.js`), dagskurvan och
  sorteringsmenyn. Kartan visar i stället vilket hus som tar solen.
- Nytt: bakåtknappen stänger panelen, positionen hämtas direkt för den som
  redan gett lov, "Minst 1 h sol".
