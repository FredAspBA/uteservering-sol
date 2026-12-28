---
name: Uteservering i solen – Malmö
description: Kartan först. Gult är sol, blått är skugga, vitt är hus och paneler.
colors:
  ink: "#15204a"
  ink-muted: "#4a5478"
  surface: "#ffffff"
  line: "#d5dbee"
  sun: "#ffb700"
  sun-soft: "#ffdf4d"
  sun-leafy: "#9db34a"
  shade: "#2f4aa0"
  night: "#8d97b5"
  map-land: "#ffe57e"
  map-shadow: "#7f9be0"
typography:
  all:
    fontFamily: "Familjen Grotesk, system-ui, sans-serif"
    fontWeight: "400–700"
rounded:
  control: "12px"
  chip: "22px"
  sheet: "20px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
  chip:
    backgroundColor: "{colors.surface}"
    border: "2px solid {colors.ink}"
    rounded: "{rounded.chip}"
---

# Design System: Uteservering i solen – Malmö

## Overview

**Kartan först.** Kartan fyller skärmen och svarar själv på frågan: marken är
gul där solen når, blå där det är skugga. Ovanpå ligger tre förslag, inte en
lista på tusen ställen. Listan finns ett tryck bort.

Fredrik valde riktningen 2026-12-28 ur tre skisser. Den ersatte svart och guld
("Malmö Urban Grid"). `taggning.html` har egna färger (`taggning-tokens.css`)
och omfattas inte av det här dokumentet.

## Colors

Variablerna står i `style.css` (`:root`). Kartan läser dem via `readTheme()` i
`src/shadowShapes.js`, där kartans övriga färger (`--map-*`) har reservvärden.

- **Gult är sol, blått är skugga**, överallt: marken, prickarna, dagsremsan och
  beskedet. Använd inte färgerna till något annat. Undantag: länkar och
  fokusramar är blå (`--color-shade`).
- **Bläck** (`#15204a`): text, ramar, primärknappen, påslagna filter.
- **Vitt:** hus på kartan, paneler, knappar.
- **Halvt gult, halvt blått:** sol på någon sida av huset, men inte på alla.
- **Lövgrönt** (`--color-sun-leafy`): bara i dagsremsan, sol som löv troligen
  skymmer.
- Låg sol färgar marken varmare (`drawLowSun()` i `mapView.js`).
- Molnprognosen på reglaget går från gult (klart) till grått (mulet).

## Typography

Familjen Grotesk (400–700, en variabel fil), självhostad i `fonts/`. Inget
andra typsnitt. Siffror som ändras har `tabular-nums`.

- Rubrik 26 px (32 på bred skärm), ställets namn 28, klockslag och besked 30.
- Radnamn 17, brödtext 16, uppgifter i rader och skalor 14.
- Sök- och datumfält minst 16 px, annars zoomar iOS in sidan.

## Layout

Tre vyer (`data-view` på `#app`):

- **start:** sök och filter överst, "Närmast dig i solen" med tre numrerade
  förslag, tidsdockan längst ner. Numren står också på kartan. Utan position:
  "Bäst sol på kartan", det säkraste med mest sol av det som syns.
- **list:** allt inom 1 km, eller på kartan, i fyra hopfällbara grupper efter
  hur länge solen stannar. Fem rader per grupp, sedan "Visa 20 till".
- **place:** ett ställe. Kartan visar det valda och en streckad linje till huset
  som tar solen.

Från 960 px (och på liggande telefon): panel till vänster, karta till höger,
tidsdockan svävar över kartan. Förslagen och listan syns då samtidigt.

Panelen ska alltid lämna en bit karta synlig, utom i listan. Det som ska synas
på kartan centreras i den del som inte täcks (`setInsets()`).

**Minsta träffyta är 44 px** (`--touch`).

## Shape & Depth

Ramar 2 px bläck runt allt som ligger på kartan, 1 px `--color-line` mellan
rader. Inga skuggor eller gradienter i gränssnittet: på den här sidan betyder
skugga skugga.

## Components

- **Prick:** gul eller blå med bläckkant. Vit mitt = uteserveringen är inte
  bekräftad. Nedtonad = stängt. Halv av varje = sol på någon sida av huset.
  Samma prick i listan. För det valda stället får varje sida en egen liten prick.
- **Nål:** 32 px med nummer 1–3. Ligger de för tätt knuffas de isär.
- **Rad:** namn, uppgifter, "till 20:30" eller "från 16:20". Det som är osäkert
  skrivs ut på raden och kortas aldrig av.
- **Besked:** gul eller blå ruta med "Sol till 19:05" och varför det tar slut.
  "Sol på en sida" är gul med blå underkant.
- **Dagsremsa:** soluppgång till solnedgång, gult och blått, grönt där löv
  troligen skymmer solen, streck vid vald tid. En remsa per sida när
  serveringen kan ligga på flera.
- **Tidsdocka:** klockslag, datum, "Nu" (fylld när appen följer klockan),
  reglage från soluppgång till solnedgång, molnprognos.
- **Ikoner:** egna SVG i 16×16, `src/icons.js`. Alltid dekorativa. Inga emoji.

## Do's and Don'ts

- **Do** skriva ut mått ("75 m bort", klockslag) och säga när något är gissat.
- **Do** hålla kartan bunden till samma hus och höjder som horisontprofilen.
- **Do** låta varje steg från kartan gå att backa med telefonens bakåtknapp.
- **Don't** öppna med en lång lista.
- **Don't** använda gult eller blått som ren dekoration.
- **Don't** styla om `taggning.html` via den här filen.
