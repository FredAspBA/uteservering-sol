# Datakällor — inventering

Referensmaterial från genomgången 2026-08-07 av vilka källor som finns för
byggnader, solposition, skuggor, alkohol och uteservering. Handlingsplanen
ligger i `PLAN-datakvalitet.md`; det här är underlaget bakom den.

Kompletterat 2026-12-28 med en genomgång av alternativ till OSM, se
avsnittet närmast nedan. Flera rader längre ner är rättade i samma veva.

## Alternativ till OSM (genomgång 2026-12-28)

**Slutsats: behåll OSM som stomme och komplettera.** Ingen annan källa har
både ställen, taggen `outdoor_seating`, byggnader och en licens som tillåter
att datan lagras i repot. Två kompletteringar är värda besväret: Malmö stads
trädkronor (byggt samma dag, fas 8 i `PLAN-datakvalitet.md`), och Overtures
positioner för de registerställen som ligger tydligt fel (inte byggt).

Allt som står som "mätt" är kört mot riktiga filer 2026-12-28 i appens bbox
(`55.558,12.895,55.615,13.035`), **före omskrivningen av appen samma dag**. Då
fanns 943 OSM-ställen och 257 registerställen; nu är det 1116 ställen, 131 bara
ur registret, i ett större område. Skripten var engångskod och är inte sparade.

| Källa | Kan ersätta | Fördelar | Nackdelar | Bedömning |
|---|---|---|---|---|
| **OSM** (idag) | – | Enda öppna källan med `outdoor_seating`. Fredrik kan rätta själv. Ett flöde för ställen och byggnader | 762 av 943 ställen saknar `outdoor_seating`. Höjd saknas på ~80 % av husen. Träd nästan inte alls. ODbL smittar härledda databaser | **Behåll** |
| **[Malmö stads öppna data](https://opendata.malmo.se/en)** | Byggnadsytor, träd | CC0, inget konto, uppdateras löpande. Laserskannade trädkronor från juli 2024 | Inga serveringar. Inga hushöjder i filerna. Bara Malmö | **Komplettera (träd)** |
| **[Overture Places](https://docs.overturemaps.org/guides/places)** | Ställen | CDLA-Permissive/Apache/CC0, ingen OSM-data i, ny version varje månad, inget konto | Ingen uppgift om uteservering. Dubbletter, bolagsnamn och stängda ställen följer med | **Komplettera (positioner)** |
| **Overture Buildings** | Byggnadshöjd | Fler hus med höjd än OSM | Fortfarande bara Microsofts ML-höjder i december 2026, samma som föll i fas 4 | **NO-GO står kvar** |
| **[Foursquare OS Places](https://docs.foursquare.com/data-products/docs/places-os-data-schema)** | Ställen | Apache 2.0 | `outdoorseating` finns i betalversionens schema, inte bekräftat i den öppna. Ingår redan delvis i Overture | **Nej**, ta Overture |
| **[Google Places](https://developers.google.com/maps/documentation/places/web-service/data-fields)** | Ställen, uteservering | Fältet `outdoorSeating`, troligen bäst täckning | Villkoren stoppar oss, se nedan | **Uteslutet** |
| **[Lantmäteriet Byggnad](https://geotorget.lantmateriet.se/geodataprodukter/byggnad-nedladdning-vektor-api)** | Byggnadsytor | Officiell, CC BY 4.0, avgiftsfri | Konto och juridisk prövning. Hittade inget höjdattribut | **Nej**, Malmös fil är enklare |

### Ställen: Overture mot OSM (mätt)

- 82 % av våra namngivna OSM-ställen (750 av 915) finns i Overture. Median
  för lägesskillnaden är 8,7 m. Kontroll med ställena flyttade 700 m gav
  0,5–1,2 % träffar, så matchningen är inte slump.
- Omvänt saknas alltså nästan vart femte OSM-ställe. Ett byte vore ett
  steg bakåt, även bortsett från att uteserveringstaggen försvinner.
- **Registerställena är där Overture gör nytta, men bara mot grova fel.** Av
  de 257 ställen som saknas i OSM och bara har geokodad position finns 137
  (53 %) i Overture med samma eller nästan samma namn och samma gatuadress.
  31 av dem ligger mer än 50 m från vår punkt.
- Facit finns för 63 av de 137, i form av ett OSM-ställe på samma adress. När
  punkterna skiljer mer än 50 m låg Overture rätt i 6 fall av 6 (vår punkt
  var 83–630 m fel, Overtures 3–16 m). När de ligger nära varandra är vår
  geokodning minst lika bra. **Regel: byt position bara när avståndet är över
  50 m.** Då byter 4–15 av de 31 sol/skugga-status beroende på klockslag
  (kört med riktiga `computeShading()`).
- 736 matställen med confidence ≥ 0,77 finns varken i `terraces.geojson`
  eller i registret. **Läs det som ett tak, inte som saknade ställen.**
  Många är inomhus (Emporia), bolagsnamn eller nedlagda, och ställen med
  `outdoor_seating=no` räknas med eftersom vi filtrerar bort dem. Siffran är
  inte avstämd mot hela OSM (Overpass svarade inte). Bra som tipslista för
  taggning, inte som data att visa direkt.

### Träd: omprövar NO-GO från fas 6 (mätt)

Fas 6 avfärdade träd för att OSM var för glest. Malmö stad har två
CC0-lager som ändrar det:

- [Träd](https://opendata-api.malmo.se/dataset/trad): 94 339 inventerade träd
  på allmän platsmark, ofta med krondiameter men utan höjd.
- [Trädkrontäckning 2024](https://opendata-api.malmo.se/dataset/tradkrontackning-2024):
  all grönska över 2 m, laserskannad i juli 2024. Omfattar även privat mark.

| Terrasser med träd inom | OSM (fas 6) | Malmö, träd | Malmö, kronor ≥ 10 m² |
|---|---|---|---|
| 8 m | 1,2 % | 5,4 % | 20,0 % |
| 15 m | 3,9 % | 29,2 % | 50,5 % |

Effekten på appen: andel av ställena som appen kallar soliga men där en
krona står mellan stället och solen. **Kronhöjden är antagen**, den finns inte
i lagret, så spannet är 6–15 m höga träd:

| Tidpunkt | Soliga enligt appen | Troligen i trädskugga |
|---|---|---|
| 21 juni 15:00 | 1 095 | 3–8 % |
| 21 juni 18:00 | 875 | 7–24 % |
| 21 juni 20:00 | 497 | 29–51 % |
| 1 sept 17:00 | 828 | 9–30 % |

Det är i nivå med eller större än hela vinsten av bättre höjdgissning i
fas 1 (+2,8–8,2 %). Beräkningen räknar inte med sol som slinker in under
kronan, eller att träden är kala på vintern, så den lutar åt för mycket
skugga. Kronorna inom 60 m från en terrass blir ~0,6 MB gzip mot
byggnadernas 1,08 MB.

### Byggnader: Malmös primärkarta mot OSM (mätt)

Ytorna är ungefär likvärdiga. 17 % av kommunens hus ≥ 20 m² saknas i OSM,
men 3 492 av 4 364 är under 50 m², alltså mest förråd och garage. Bara 28
terrasser har ett saknat hus ≥ 200 m² inom 50 m. Primärkartan har bara fälten
`TYP` och `STATUS`, ingen höjd, och är enligt kommunen inte komplett. Inget
skäl att byta. Att lägga till småhusen med gissad höjd skulle göra skuggorna
sämre.

### Höjd: läget har ändrats sedan augusti

- Kommunen laserskannade i juli 2024 (enligt kronlagrets beskrivning) och har
  en [3D-stadsmodell](https://malmo.se/Bo-och-leva/Bygga-och-bo/Lantmateri-kartor-och-matning/Stadens-kartor/3D-stadsmodell.html)
  som det går att beställa utdrag ur. Pris och licens är inte kontrollerade,
  malmo.se gick inte att öppna från molnsessionen. **Billigaste nästa steg är ett mejl** till
  `sbk.geodata@malmo.se` (GIS-enheten, står som kontakt för primärkartan) med
  frågan om hushöjder kan släppas som öppna data. Mallen längst ner går att återanvända.
- Lantmäteriets Laserdata Skog täcker Malmö med skanning från **2025-03-07**
  (~0,6 punkter/m² enligt katalogen). Fas 6-argumentet "föråldrad data"
  gäller alltså inte längre. Punkttätheten och kontokravet gör det.
- Ythöjdmodellen finns över Malmö från **2026-04-22**, men ser fortfarande ut
  att vara avgiftsbelagd.

### Varför Google är uteslutet

Priset är inte hindret, det är [EES-villkoren](https://cloud.google.com/terms/maps-platform/eea)
(gäller Sverige, lästa 2026-12-28):

- Innehåll från Places får inte visas på eller bredvid *någon* karta, bortsett
  från koordinater och `place_id`.
- Namn och adresser får inte kopieras och sparas. Koordinater får sparas i
  högst 30 dagar.
- Koordinater från Places får inte användas för punkt-i-polygon-analys, vilket
  är exakt vad skuggberäkningen gör.

Använd därför inte Google Maps som facit vid OSM-taggning heller.

## Byggnader — geometri och höjd

Höjd är appens största felkälla (~80 % av byggnaderna saknar höjdtagg i
OSM), så det är här källvalet spelar mest roll.

| Källa | Höjddata | Licens | Kostnad | Status |
|---|---|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org) via Overpass | `height` 0,4 %, `building:levels` 19,3 % | ODbL | Gratis | **Används idag** |
| [Overture Maps](https://docs.overturemaps.org/guides/buildings/) | height + levels, ML-härledd där OSM saknar | ODbL/CDLA per tema | Gratis | **NO-GO** (2026-08-08, se `PLAN-datakvalitet.md` fas 4 — slår inte nuvarande modell). Kontrollerat igen 2026-12-28: höjderna kommer fortfarande från Microsofts ML |
| [Lantmäteriet Laserdata NH](https://www.lantmateriet.se/sv/geodata/vara-produkter/produktlista/laserdata-nedladdning-nh/) | Verklig taknock via LiDAR, 0,5–1 pkt/m² | CC0 | Gratis, men **kräver Geotorget-konto** | **NO-GO** (2026-08-11, se `PLAN-datakvalitet.md` fas 6 — gles/föråldrad data, kontokrav, Overture-precedenset). Nyare produkt finns: Laserdata Skog, Malmö skannat 2025-03-07, CC BY 4.0 enligt villkoren från 2026-05-20 |
| [Lantmäteriet Byggnad Nedladdning, vektor](https://www.lantmateriet.se/sv/geodata/vara-produkter/produktlista/byggnad-nedladdning-vektor/) | Byggnadsyta + ändamål; inget höjdattribut hittat | CC BY 4.0 | Gratis, men kräver konto och juridisk prövning | Bortvald 2026-12-28, Malmös primärkarta är enklare |
| [Malmö stad, Byggnader-primärkarta](https://opendata-api.malmo.se/dataset/byggnader-primarkarta) | Ingen höjd | CC0 | Gratis, inget konto | Mätt 2026-12-28, inget skäl att byta från OSM |
| [Lantmäteriet Ythöjdmodell (DSM)](https://www.lantmateriet.se/sv/geodata/vara-produkter/produktlista/ytmodell-fran-flygbilder/) | Bäst — ytmodell inkl. tak, Malmö senast 2026-04-22 | Egna villkor | **Avgift** via Geotorget (inte bekräftat mot prislistan 2026-12-28) | Uteslutet |

Sedan fas 3 hämtas byggnaderna ur
[Geofabrik-extrakt](https://download.geofabrik.de/europe/sweden.html) med
[osmium](https://osmcode.org/osmium-tool/); Overpass är manuell reserv.

**Kartunderlaget** (gator, vatten, parker, träd, inritade uteserveringar)
tas ur samma Geofabrik-utdrag till `data/basemap.geojson` (ODbL).

**Malmö stads öppna data** ([opendata.malmo.se](https://opendata.malmo.se/),
undersökt 2026-12-28, allt nedan är CC0):

- **Träd: används.** 94 000 träd på allmän mark med kronans bredd, uppdateras
  dagligen. Ingen höjd. Hämtas av `scripts/fetch-city-trees.js`.
- **Uteserveringar, markupplåtelser: finns inte** som datamängd. Se
  [stadens sida om uteserveringar](https://malmo.se/For-foretag-och-verksamheter/Verksamhet-pa-offentliga-platser/Oppna-en-uteservering.html)
  för hur tillstånden ges.
- **Byggnader (primärkartan):** ytor med typ och status, inga höjder. Ger
  inget utöver OSM.
- **Trädkrontäckning 2024:** all grönska över 2 m ur laserdata, även på privat
  mark, 276 MB. **Används** för träd som inventeringen saknar eller inte har
  mätt. Hämtas av `scripts/fetch-tree-canopy.js`.

## Solposition

**Ingen åtgärd behövs.** [SunCalc](https://github.com/mourner/suncalc)
ligger inom ~0,01° från NOAA:s referensalgoritm i både azimut och
elevation. Båda bygger på Jean Meeus *Astronomical Algorithms*. Vårt fel
från byggnadshöjder är storleksordningar större — att byta solalgoritm
vore att slipa på fel ände.

Alternativ som övervägdes och valdes bort: NREL SPA (overkill, avsett för
solcellsanläggningar), astronomy-engine (ingen mätbar vinst här).

## Väder

**Byggt 2026-08-12** (`src/weather.js`) — det här avsnittet beskrev
tidigare ett medvetet scope-val att INTE inkludera väder; det beslutet
reviderades. Appens skuggberäkning visar fortfarande bara *geometriskt
möjligt solljus vid klar himmel*, men popupen kompletteras nu med en
molntäckningsbadge när det är relevant (status "Sol", inom prognosfönstret).

| Källa | Innehåll | Licens | Kostnad | Status |
|---|---|---|---|---|
| [SMHI öppna data, Meteorologisk prognos (snow1g)](https://opendata.smhi.se/metfcst/snow1gv1) | Molntäckning (`cloud_area_fraction`, oktal 0–8) + fler parametrar, ~10 dagars prognos | **CC BY 4.0** (attribution krävs) | Gratis, ingen nyckel | **Används** |

**Viktigt för framtida sessioner:** det äldre API:t (`pmp3g`, det jag
mindes från träningsdata) avvecklades **2026-03-31** — rätt endpoint är
`snow1g`, en annan URL-struktur. Verifierat live innan bygget, inte
antaget. Se `src/weather.js`s kommentar för detaljer.

Alternativ inte undersökta: SMHI har fler API:er (observationer,
analyser) som inte var relevanta här — prognosen (framåtblickande) är
vad en "ska jag gå nu/idag/imorgon"-app faktiskt behöver.

## Skuggmetod

Nuvarande (sedan 2026-12-28): en horisontprofil per ställe, räknad vid
databygget (`src/horizon.js`). Tidigare: raycasting mot byggnadspolygoner med
spatialt rutnätsindex.

Alternativ som finns:

- **GPU/WebGL shadow mapping** — så gör [ShadeMap](https://shademap.app/about/).
  Snabbare, men löser inte vårt faktiska problem (höjddata).
- **2.5D-skuggalgoritm direkt på DSM-raster** —
  [metodbeskrivning](https://www.mdpi.com/2220-9964/10/9/583).
- **[Googles Solar API](https://developers.google.com/maps/documentation/solar/data-layers)**
  levererar färdiga GeoTIFF:er med DSM *och* `hourlyShade`, alltså inga
  egna skuggberäkningar alls. **Betalt per anrop** → uteslutet.

Kända blinda fläckar i vår metod, oavsett datakälla:

1. **Träd saknades helt** när detta skrevs. Stort för uteserveringar — halva Malmös terrasser
   står under en lönn i juli. LiDAR fångar trädkronor; `natural=tree` i
   OSM är glest. **Mätt 2026-08-11** (`PLAN-datakvalitet.md` fas 6): bara
   1,2 % av terrasserna har ett OSM-taggat träd inom verkligt
   skuggavstånd (8 m) — inte att detta blinda fält är litet i
   verkligheten, bara att vår enda gratiskälla för trädpositioner (OSM)
   är för gles för att bygga på. NO-GO att åtgärda med OSM-data.
   **Omprövat 2026-12-28:** stadens träd och laserkronor används nu, se fas 8 i
   `PLAN-datakvalitet.md`.
2. **Terrass = punkt, inte yta.** (Inritade ytor och fasadpunkter samplas nu
   med flera punkter, se `scripts/lib/venue-horizon.js`.) En stråle från en koordinat; halva
   uteserveringen kan ligga i sol. **Mätt 2026-08-11:** av de 113
   way-taggade terrasserna (12 % av 939) har bara ~12 (1,3 % av alla) en
   polygon liten nog att rimligen vara en sittyta — resten är oftast
   hela byggnadsfotavtryck eller torg. NO-GO: multi-strålsraycast skulle
   sampla fel utrymme för de flesta av dem, inte förbättra precisionen.
3. **Marklutning ignoreras.** Försumbart i Malmö.

## Alkohol — serveringstillstånd

| Källa | Innehåll | Åtkomst |
|---|---|---|
| [Malmö stads restaurangregister](https://restaurang.malmo.se/AlktWebbforms/Restaurants) | Gällande serveringstillstånd, serveringstider, uppdateras varje natt | **Publikt**, detaljsidor på `/Show/{id}` |
| Malmö stad, begäran om allmän handling | Samma data som fil | `tillstandsenheten@malmo.se`, gratis digitalt |
| [Folkhälsomyndighetens Alkoholregistret](https://www.folkhalsomyndigheten.se/nyheter-och-press/nyhetsarkiv/2017/november/register-for-uppgifter-om-alkoholtillstand-byter-namn/) | Nationellt, alla tillstånd sedan 2008 | **Kräver registrering** — ej öppna data |
| Kommersiella restaurangregister | Nationellt | Betalt |

**Viktigt:** ett serveringstillstånd säger att stället får servera
alkohol — inte att det har uteservering.

## Uteservering

Ingen öppen datakälla löser detta helt, men **fas 5 (2026-08-08–12,
`PLAN-datakvalitet.md`) täcker en meningsfull del**: Malmö stads
serveringstillstånd-register har en `Serveringstyp: Uteservering`-flagga
på varje ställes detaljsida (`restaurang.malmo.se/.../Show/{id}`) — inte
publicerad som en fristående lista, men skrapningsbar. Ger en hint i
taggningslistan för 130 OSM-platser vars `outdoor_seating`-tagg saknas
(av totalt ~760), plus 108 platser som saknas i OSM helt men visas på
kartan ändå (ungefärlig position). **För de återstående platserna, och
för exakt position överlag, förblir OSM-taggning
(`outdoor_seating`) via taggningslistan vägen.**

## Licenser — vad de betyder för oss

- **CC0** (Malmö stads öppna data, delar av Lantmäteriet): "no rights reserved". Använd hur som helst, även
  kommersiellt, utan attribution, utan att licensen smittar. Mest
  tillåtande som finns.
- **CC BY 4.0** (Lantmäteriets avgiftsfria produkter sedan februari 2025,
  SMHI): fritt att använda, men källan måste anges.
- **CDLA-Permissive 2.0 / Apache 2.0** (Overture Places): fritt att använda
  och slå ihop. Behåll licens- och upphovstexten när datan distribueras.
- **ODbL** (OSM, Overture Buildings): *share-alike för databaser*.
  Attribution krävs, och härledda **databaser** måste släppas under ODbL.
  Oproblematiskt för en karta i en hobbyapp — vi anger OSM som källa —
  men relevant om vi någon gång distribuerar en sammanslagen databas.

Notera: CC0 betyder inte att *åtkomsten* är gratis eller friktionsfri.
Lantmäteriet kräver konto för nedladdning, och vissa produkter i samma
familj är avgiftsbelagda trots att andra är öppna. Licens och prislapp är
två olika saker.

## Mall — begäran om allmän handling

Skickad till `tillstandsenheten@malmo.se` 2026-08-07. Sparad för
återanvändning (påminnelse, eller andra kommuner).

> **Ämne:** Begäran om allmän handling – förteckning över stadigvarande
> serveringstillstånd
>
> Hej,
>
> Jag vill med stöd av offentlighetsprincipen begära ut en förteckning
> över de stadigvarande serveringstillstånd som Malmö stad har beviljat
> och som är gällande i dag.
>
> Om möjligt önskar jag följande uppgifter per tillstånd:
>
> - serveringsställets namn
> - besöksadress
> - tillståndshavare och organisationsnummer
> - typ av tillstånd (allmänheten/slutet sällskap, samt omfattning)
> - uppgift om tillståndet omfattar uteservering, om det framgår
>
> Jag tar tacksamt emot uppgifterna i maskinläsbart format, exempelvis
> Excel eller CSV, om det finns tillgängligt utan merarbete. Annars går
> PDF bra.
>
> Bakgrunden är att jag driver ett ideellt hobbyprojekt — en öppen webbapp
> som visar vilka uteserveringar i Malmö som har sol just nu. Uppgifterna
> skulle användas för att visa korrekt information om vilka ställen som
> serverar alkohol.
>
> Om begäran medför en avgift ber jag er återkomma med besked om
> kostnaden innan handlingen expedieras.
>
> Med vänlig hälsning
> Fredrik Asplund

Bra att veta: man har rätt att vara anonym vid begäran om allmän handling,
men här är det enklare att uppge namn eftersom de ska mejla tillbaka en
fil. Avgift tas normalt ut först från och med tionde sidan på papper —
digitalt är det i regel gratis.

Kontaktuppgifter i övrigt: telefon 040-34 55 50 (vardagar 13–15),
besöksadress Fänriksgatan 1 (endast bokade besök), postadress
Arbetsmarknads- och socialförvaltningen, 205 80 Malmö.
