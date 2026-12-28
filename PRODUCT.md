# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary — allmänheten i Malmö.** Vem som helst i Malmö (eller på besök) som
vill hitta en solig uteservering just nu, eller vid ett valt klockslag/datum
när man planerar att gå ut. Används mest på mobilen, ofta i farten (på plats
eller på väg).

**Sekundär — Fredrik + en vän, datakuratering.** Ett delat, inloggningsfritt
verktyg (`taggning.html`, länkdelning) där de tillsammans beta av vilka
ställen som behöver rättade OSM-taggar (alkohol, uteservering). Deras
ändringar matar tillbaka in i vad allmänheten ser på solkartan.

## Product Purpose

Visar vilka uteserveringar i Malmö som har direkt solljus just nu (eller vid
valfri tid/datum), med hänsyn till verkliga skuggor från omkringliggande
byggnaders position och höjd — inte bara om solen är uppe. Framgång = en
besökare litar på kartan för att faktiskt hitta en solig plats, och
sol/skugga-bedömningen stämmer överens med verkligheten (mätt via
tumme-upp/ner-röster).

## Positioning

Till skillnad från att bara kolla "är solen uppe" räknar appen skuggorna från
byggnadernas läge och (ofta uppskattade) höjder för varje ställe, och säger
hur länge solen stannar. Var gästerna sitter är oftast en uppskattning.

## Operating Context

- Statisk, installerbar webbapp (karta med tre förslag, och lista), ingen
  backend. Data hämtas månadsvis av GitHub Actions (Geofabrik/OSM + Malmö
  stads register), räknas om till `data/app/*.json` och testas före commit.
- Hostas gratis på GitHub Pages, deploy = push till `main`.
- Delad data (röster, taggningsstatus) via Firebase Realtime Database, utan
  inloggning för någon användare.
- Taggningslistan är ett fristående arbetsflöde: kryssa av Ja/Nej per
  ställe, länk direkt till OSM:s redigerare, synkas live mellan de två som
  använder den.

## Capabilities and Constraints

- Täcker centrala Malmö + Västra hamnen, Kirseberg, Limhamn, Slottsstaden, Fridhem, Erikslust,
  Fågelbacken, Nobel, Dalaplan — 1116 ställen.
- Sol/skugga ur en förberäknad horisontprofil per ställe (hus inom 2 km,
  även det egna). Träd ger en varning, ibland med ungefärliga klockslag,
  men ändrar inte soltiderna. Markiser, parasoller och markhöjd räknas inte.
- Byggnadshöjd är för ~80 % en uppskattning (typmedian → grannskapsmedian →
  15 m). Overture/LiDAR utvärderade och avfärdade (NO-GO).
- Molnprognos från SMHI inom prognosfönstret: vid tidsreglaget, och för det
  valda stället när det är sol.
- Alkoholfilter, baserat på OSM-taggar + Malmö stads register.
- Firebase `/votes` är append-only och oläsbar utifrån; `/tagging` är
  avsiktligt läs-/skrivbar utan inloggning men strikt fältvaliderad och
  saknar `.write` på hela noden.
- Inget konto/inloggning krävs för någon del av appen.

## Brand Commitments

Inget formellt varumärke. Namnet är beskrivande ("Uteservering i solen –
Malmö"). Allt UI-språk och all text mot användaren är svenska — detta är en
bindande begränsning, inte en tillfällig standard.

## Evidence on Hand

Ingen extern evidens (inga testimonials, ingen press). Produktens egen
insamlade data (tumme upp/ner-röster i Firebase) fungerar som löpande
kvalitetssignal för skuggberäkningens träffsäkerhet — framtida arbete får
inte hitta på siffror utöver vad som faktiskt loggats.

## Product Principles

1. **Verklig skugga, inte gissning.** Varje förenkling (byggnadshöjd,
   sittplats) ska vara medvetet vald och dokumenterad, inte en genväg som
   göms för användaren.
2. **Data är opt-in och transparent.** Ovanverifierade ställen (t.ex. från
   serveringstillståndsregistret) visas tydligt markerade som sådana,
   aldrig som om de vore lika säkra som OSM-verifierad data.
3. **Gratis och underhållsfritt i drift.** Statisk hosting, automatiserad
   månatlig datapipeline, inga backend-kostnader — hållbart för ett
   sidoprojekt utan löpande drifttid.
4. **Svenska rakt igenom.** Målgruppen är Malmöbor; inget UI-språkval, ingen
   engelsk text mot slutanvändaren.
5. **Skydda den delade datan.** Öppna, inloggningsfria Firebase-noder
   (taggning, röster) ska vara robusta mot missbruk genom strikt
   fältvalidering och append-only-mönster, inte genom att stänga ute
   samarbete.

## Accessibility & Inclusion

**44px WCAG-tryckytor: bekräftat krav** (2026-08-19). Alla interaktiva
kontroller ska ha minst 44×44px träffyta (`--touch` i `style.css`).

Ingen annan formell tillgänglighetsstandard fastställd utöver detta.
