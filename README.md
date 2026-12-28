# Uteservering i solen – Malmö

Visar vilka uteserveringar i Malmö som har sol, vid valfri tid och dag, och
hur länge den stannar, med hänsyn till skuggor från byggnaderna runt omkring.
Drygt 1100 ställen i centrala Malmö, Västra hamnen, Kirseberg, Limhamn,
Slottsstaden, Fridhem, Erikslust, Fågelbacken, Nobel och Dalaplan.

**Live:** https://fredaspba.github.io/uteservering-sol/

## Publicera ändringar (GitHub Pages)

Sidan hostas gratis via GitHub Pages direkt från `main`-branchen av det här
repot. Så fort du pushar till `main` byggs och uppdateras den publika sidan
automatiskt (tar oftast under en minut):

```
git add -A
git commit -m "..."
git push
```

## Köra appen lokalt

Appen är statisk men måste köras via en webbserver (inte `file://`):

```
npm install
npm start          # http://localhost:5500
```

Service workern (`sw.js`) registreras på localhost bara med `?sw=1`.

## Test

```
npm test                 # node --test
npm run validate-seats   # hur bra sittplatserna gissas
```

## Uppdatera data

Sker automatiskt en gång i månaden (`.github/workflows/refresh-data.yml`).
Efter ändrad data eller beräkningskod:

```
npm run build-app-data   # data/app/venues.json och city.json, ~20 s
```

Hämta för hand:

```
npm run fetch-data                  # Overpass, reserv, 20–40 min
npm run fetch-serving-permits       # Malmö stads register
npm run fetch-serving-permit-details
npm run geocode-unverified-venues
npm run fetch-city-trees            # träd på allmän mark
npm run fetch-tree-canopy           # laserskannade kronor, 276 MB, ~30 s
npm run build-tagging-list
npm run build-app-data
```

`npm run fetch-data-geofabrik` (kräver `osmium`) är workflowets väg.

## Hur sol och skugga räknas

Vid databygget räknas för varje ställe en horisontprofil: hur högt husen når
på himlen i varje riktning. Webbläsaren jämför solens höjd med profilen.

- Var gästerna sitter är oftast uppskattat: 3 m framför fasaden mot gatan,
  om ingen uteservering är inritad i OSM. Det egna huset kan skugga.
- ~80 % av hushöjderna är uppskattade.
- Träd ger en varning, med ungefärliga klockslag där de håller ("trolig
  lövskugga till 18:45"), men ändrar inte soltiderna.
- Markiser, parasoller och markhöjd räknas inte.
- Inte testat på riktig telefon eller i Safari/Firefox.

## Sök och "Stämmer det?"

Sökfältet söker på namn, gata och typ. När den visade tiden är inom 30
minuter från nu kan man svara om sol/skugga stämmer. Svaret sparas i
`localStorage` och skickas till den delade loggen. Svaren kan exporteras och
rensas i sidfoten.

### Delad röstlagring (Firebase)

Utöver den lokala loggen skickas varje röst även till en gemensam
Firebase Realtime Database (projektet `uteservering-040-sol`), så att
**allas** bedömningar hamnar på ett ställe för analys. Konfigurationen
ligger i `src/firebase-config.js` (värdena är identifierare, inte
hemligheter — säkerheten sköts av databasens regler).

Reglerna finns i `database.rules.json` och klistras in under
Build -> Realtime Database -> fliken "Rules" i Firebase Console
(console.firebase.google.com), följt av "Publish". De gör loggen
append-only: vem som helst kan lägga till en röst (appen har ingen
inloggning), men ingen kan läsa, ändra eller radera via appen. Datan
läser du själv i Firebase Console under Realtime Database -> Data,
eller exporterar som JSON därifrån.

Om nätverket/Firebase strular fungerar appen exakt som innan —
rösterna sparas alltid lokalt först.

## Gemensam taggningslista (taggning.html)

`taggning.html` är en fristående sida (samma sajt: `.../taggning.html`) för
att tillsammans beta av vilka ställen som behöver uppdateras i
OpenStreetMap. Den listar alla ställen från `data/tagging-list.json`
(genereras från `terraces.geojson` med `npm run build-tagging-list`) och
ger per ställe tre Ja/Nej-val — **alkohol**, **uteservering**, **OSM
uppdaterat** — plus en direktlänk till stället i OSM.

Kryssrutornas läge delas live via Firebase Realtime Database under noden
`/tagging`, så att alla med länken redigerar samma lista i realtid (ingen
inloggning behövs — tänkt för att kunna dela med en vän).

### Dölj ställen från sol-appen

Taggningslistan styr även vad sol-appen (`index.html`) visar. Ett ställe
göms från kartan om det i den delade `/tagging`-datan har antingen
`outdoor: "no"` (någon tryckt **Uteservering: Nej**) eller `exclude: true`
(kryssat **Dölj i appen**). Sol-appen läser `/tagging` en gång vid
inläsning (`fetchTagging` i `src/cloud.js`) och filtrerar bort dessa
ställen — ändringar syns vid nästa sidladdning.
Om Firebase inte svarar visas allt (kartan är aldrig beroende av synken).

Säkerhetsmodell (se `/tagging`-reglerna i `database.rules.json`): till
skillnad från `/votes` är noden avsiktligt **läs- och skrivbar utan
inloggning** så att en vän kan gå med via länken. För att begränsa
skadeverkan:
- Hela `/tagging`-noden saknar `.write`, så ingen enskild begäran kan
  radera hela trädet — skrivningar tillåts bara per ställe (`$placeId`).
- Varje skrivning valideras strikt till de tre yes/no-fälten, så ingen kan
  injicera godtycklig data.
- Noden innehåller bara kryssrutestatus för publika OSM-platser — inga
  personuppgifter.

Publicera reglerna på samma sätt som röst-reglerna: klistra in hela
`database.rules.json` under Realtime Database -> Rules i Firebase Console
och tryck "Publish".

## Säkerhet

- All text från OSM och registret sätts som textnoder (`h()` i `src/dom.js`).
- Sol-appen laddar inga skript eller typsnitt utifrån. `taggning.html`
  använder Firebase-SDK och Google Fonts.
- **Firebase-regler:** se ovan — append-only för röster, strikt validering.
- Ingen inloggning och inga personuppgifter utöver frivilliga svar.

## Känd sårbarhet i utvecklingsberoende

`npm audit` flaggar en kritisk sårbarhet i `@xmldom/xmldom` (transitivt via
`osmtogeojson`). Det paketet används enbart lokalt i datascripten
för att tolka **JSON** (inte XML), och körs aldrig i
webbappen eller mot opålitlig indata, så risken bedöms som låg. Uppdatera
gärna `osmtogeojson` om en fixad version släpps.
