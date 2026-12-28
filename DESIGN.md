---
name: Uteservering i solen – Malmö
description: Kartografisk solkarta för Malmö — svart planritningspapper, guld sol, verkliga skuggor
colors:
  bg: "#141412"
  surface: "#1d1d1a"
  surface-raised: "#242420"
  surface-border: "#3c3c35"
  ink: "#f4f3ec"
  ink-muted: "#a8a79c"
  sun: "#d4af37"
  sun-strong: "#e8c766"
  sun-leafy: "#857136"
  shade: "#85acc9"
  night: "#8f8f88"
  anomaly: "#e2703f"
  confirm: "#82b085"
  position: "#9a86c9"
typography:
  display:
    fontFamily: "IBM Plex Sans, Segoe UI, sans-serif"
    fontWeight: 700
    letterSpacing: "-0.01em"
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontWeight: 400
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontWeight: 500
rounded:
  sm: "3px"
components:
  button-primary:
    backgroundColor: "{colors.sun}"
    textColor: "#141412"
    rounded: "{rounded.sm}"
    padding: "0.5rem 1.1rem"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sm}"
---

# Design System: Uteservering i solen – Malmö

## Overview

**Creative North Star: "Malmö Urban Grid"**

Malmös byggnader är inte bakgrund, de är det som avgör svaret. Ytorna är
kartografiska: koordinatrutnät, tunna linjer, mätvärden utskrivna i stället
för bara ett betyg. Guld betyder sol.

Systemet ersatte en tidigare "svensk sommarterrass"-värld 2026-08-15. Den
finns kvar i `taggning-tokens.css` för `taggning.html`, som inte omfattas av
det här dokumentet.

- Svart koordinatpapper, guld som enda mättade accent, ljusgrå linjer och text
- Riktiga skuggor, inte illustration
- Platt: inga mjuka skuggor, inga glasytor, inga gradienter på text

## Colors

Variablerna står i `style.css` (`:root`). Canvasvyerna läser dem via
`readTheme()` i `src/shadowShapes.js`, som också har kartfärgerna (`--map-*`,
med reservvärden där).

- **Guld** (`--color-sun` `#d4af37`): solen, "Nu"-knappen, fokusram, markerat
  kort, ordmärket. `--color-sun-strong` `#e8c766` används i canvasvyerna.
  `--color-sun-leafy` `#857136` i dagsremsan: sol som löv troligen skymmer.
  `--color-sun-part` `#9c8232` i dagskurvan: sol på någon sida av huset.
- **Koordinatsvart** (`--color-bg` `#141412`) med 40 px guldrutnät (5 %).
- **Ytor:** `--color-surface` `#1d1d1a`, `--color-surface-raised` `#242420`
  (hover, meddelanden), linjer `--color-surface-border` `#3c3c35`.
- **Text:** `--color-ink` `#f4f3ec`, `--color-ink-muted` `#a8a79c`.
- **Status:** skugga `#85acc9`, mörkt `#8f8f88`, varning `#e2703f`, position
  `#9a86c9`, bekräftat `#82b085`.

**The One Gold Rule.** Guld används bara för solen, primärknappen och fokus.
Skugga, mörkt och varning har andra färger. Påslagna chips och vyflikar fylls
med `--color-ink`, inte guld.

## Typography

IBM Plex Sans (400–700) och IBM Plex Mono (500/600), självhostade i `fonts/`.

- `h1`: 700, `clamp(1.375rem, 1.1rem + 1.3vw, 1.875rem)`.
- Ordmärket ovanför: solikon + "Malmö Solar Grid", 0.875rem, 600, guld.
- Brödtext 0.8125–1rem. Sök- och datumfält minst 1rem (annars zoomar iOS).
- Mono: klockslaget, datumfältet och skalan under dagskurvan. Siffror i kort
  och fakta är sans med `tabular-nums`.

**The Mono-Is-Measurement Rule.** Mono bara för mätvärden, aldrig för knappar,
etiketter eller varumärke.

**The Wordmark-Not-Kicker Rule.** Ordmärket namnger produkten. Lägg inte en
etikett ovanför en rubrik som bara upprepar den.

## Layout

Mobil först. Uppifrån: rubrik, tidspanel (klistrad överst), statusrad, kartan
(46svh, minst 260 px), förklaring, sök, chips, antal och sortering, listan,
sidfot. **Kartan kommer före listan.**

Från 960 px två kolumner: kartan till vänster (klistrad under tidspanelen),
listan till höger (24–30rem), tidspanelen på en rad. Liggande telefon
(höjd ≤ 480 px): tidspanelen klistras inte.

**Minsta träffyta är 44 px** (`--touch`).

Listan visar 24 kort i taget, "Visa 24 till" laddar fler.

## Elevation & Depth

**The Flat Paper Rule.** Lyft med ljusare yta eller guldram, aldrig
`box-shadow`-blur.

## Shapes

3px radie (`--radius`) överallt, även på chips. Ramar 1px; fokus och markerat
kort 2px guld.

## Components

- **Ikoner:** egna SVG i 16×16 med samma linjestil, `src/icons.js`. Alltid
  dekorativa; text eller `aria-label` säger vad de gör. Inga emoji.
- **Tidspanel:** datumstegrare, stort klockslag, "Nu" (guldram, guldfylld när
  appen följer klockan), dagskurva.
- **Dagskurva:** guldyta för hur många ställen som har sol över dagen, dämpat
  guld ovanpå för dem som bara har sol på någon sida av huset, grått
  för SMHI:s moln ovanpå, tidsreglaget ligger i kurvan.
- **Chips:** `button.chip` med ikon och `aria-pressed`. Rullar i sidled på
  mobil, radbryts på bred skärm.
- **Kort:** statusikon, namn och fakta, till höger "Sol till 18:40" /
  "Sol från 16:20" och tid kvar. Kan serveringen ligga på flera sidor av huset:
  "Sol på en sida" / "mot Kalendegatan till 18:40". Under dem en **dagsremsa**
  (5 px): guld där det är sol, dämpat guld där löv troligen skymmer den, halv
  höjd där det bara gäller någon sida, vitt streck vid vald tid. Ingen färgad
  vänsterkant.
- **Detaljdel:** varför sol/skugga, dagens soltider, moln, öppettider,
  alkohol, hur säkert läget är, knappar, "Stämmer det?".
- **Karta** (`mapView.js`): gatunamn, vatten, parker, verkliga skuggor,
  nyp-zoom. Ihålig prick = uteservering ej bekräftad, nedtonad = stängt, halv
  guld och halv skugga = sol på någon sida av huset.
- **Skuggvy** (`isoHero.js`): isometrisk vy av husen runt valt ställe.

## Do's and Don'ts

- **Do** skriva ut mätvärdena ("42 m bort", solhöjd, klockslag).
- **Do** hålla karta och skuggvy bundna till samma byggnader och höjder som
  horisontprofilen.
- **Do** säga när något är gissat (läge, uteservering, träd).
- **Don't** lägga färgad `border-left`/`border-right` tjockare än 1px på kort.
- **Don't** använda emoji som ikoner; lägg till en form i `src/icons.js`.
- **Don't** lägga till mjuka skuggor.
- **Don't** styla om `taggning.html` via denna fil.
