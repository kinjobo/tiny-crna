# Živa Črna

Interaktivni 3D zemljevid Črne na Koroškem. Projekt je zgrajen z Vite in MapLibre GL JS.

## Zagon

```sh
npm install
npm run dev
```

## Funkcije

- 3D stavbe v Črni z višino kapi in obliko strehe iz lidarskih točk (glej spodaj)
- 3D teren iz državnega lidarskega modela reliefa **DMR1** (GURS, 1 m) prek GeoHub-SI; zunaj Slovenije javne Terrarium ploščice (Mapzen)
- **letalski posnetki po poplavah avgusta 2023** (Direkcija RS za vode, GeoHub-SI, do ~26 cm/px), prekrivajo satelitsko podlago Esri, kjer obstajajo
- **lidar relief 2023–2025** (GURS, prikaz ZRC SAZU) kot izbirni sloj
- iskanje po naslovih in krajih prek Nominatim/OpenStreetMap (ob potrditvi z Enter, največ 1 zahteva na sekundo)
- sprotno vreme in napoved prek Open-Meteo
- ponazoritev cestnega prometa (ni pravi promet)
- odzivna zasnova vmesnika za mobilne naprave

## Državni podatki z GeoHub-SI

Storitve na `geohub.gov.si` ne pošiljajo CORS glav, zato jih aplikacija bere prek proxyja v
`vite.config.js` (poti `/geohub-dof2023`, `/geohub-lidar2325`, `/geohub-dmr1`). Proxy deluje v
`npm run dev` in `npm run preview`. Pri objavi statične mape `dist/` je treba enake poti nastaviti
na spletnem strežniku (npr. nginx `proxy_pass`), sicer ti sloji ostanejo prazni, teren pa pade
nazaj na Terrarium ploščice.

Ploščice posnetkov so na strežniku v D96/TM (EPSG:3794); `src/geohub.js` jih sproti preslika v
Web Mercator. DMR1 strežnik vrne že v Web Mercator (`exportImage`).

## Oblika stavb iz lidarja

`public/data/buildings-lidar.geojson` nastane s skripto:

```sh
npm run lidar:buildings
```

Skripta prenese obrise stavb iz OpenStreetMap (Overpass) in klasificirane lidarske oblake točk ARSO
(2014–15, ploščice 1 km² v D96/TM, ~1,4 GB) v `.lidar-cache/` (ni v gitu). Za vsako stavbo vzame
točke razreda 6 (stavbe) znotraj obrisa in točke razreda 2 (tla) okoli nje. Stena sega do višine
kapi, streha pa je sestavljena iz celic 1,5 m z dejansko višino strehe. Stavbe brez lidarskih točk
(npr. novejše) dobijo višino iz OSM ali privzetih 7 m.

Za novejše stanje lahko v `.lidar-cache/` namesto ARSO ploščic odložiš GKOT ploščice CLSS 2023–25
s [clss.si](https://clss.si) in zaženeš `node scripts/lidar-buildings.mjs` (brez `--download`).

Opomba: DMR1 je različica 2022 (pred poplavami). Novejši lidar 2023–2025 je javno dostopen le kot
prikaz reliefa, ne kot višinski podatki, zato je oblika terena še iz DMR1.

## 3D maketa: podatki in cevovod

Podatki za maketo so v `public/city/` (že pripravljeni). Ponovno jih zgradiš tako:

```sh
npm run lidar:buildings   # prenese ARSO lidar (LAZ) in OSM v .lidar-cache/
npm run city:gurs         # kataster stavb in zbirni kataster GJI za občino (GURS) v .lidar-cache/gurs/
npm run city:ortho        # ortofoto DOF 2023 (GURS, GeoHub-SI): vrste tal po 2 m celicah v .lidar-cache/derived/
npm run city:extract      # en prehod čez lidar: tla, krošnje, točke stavb (~10–15 min)
npm run city:build        # teren, drevesa, strehe, OSM -> public/city/*.json|bin
npm run city:buses        # vozni red (GTFS) -> public/city/buses.json
```

- **Stavbe**: obrisi, število etaž, leto izgradnje in višine so iz katastra stavb GURS (Javni geodetski
  podatki, [JGP](https://ipi.eprostor.gov.si/jgp/), CC BY 4.0; uporabljen je nadzemni tloris). Ime,
  naslov in namembnost se prevzamejo iz OSM, kjer se obrisa ujemata. Stavba, ki je v OSM, v katastru
  pa ne, ostane le, če jo potrdi lidar. Podatkov o lastnikih skripta ne bere.
- **Strehe**: za vsako stavbo se lidarskim točkam (razred 6, pri stolpih tudi 0/1/5) robustno
  prilagodijo predloge ravna, enokapnica, dvokapnica in štirikapnica; zvoniki in dimniki so ločeni deli.
  Stavbe, zgrajene po letu 2014 (lidar jih še ne pozna), dobijo dvokapnico iz katastrskih višin in etaž.
- **Drevesa**: lokalni maksimumi v modelu višine krošenj (1 m), iglavci/listavci po obliki krošnje.
  Lidar je iz let 2014–15, zato se drevesa preverijo na ortofotu DOF 2023 (posnetki 2021–2023): drevo,
  ki ga ortofoto ne kaže več (posek, nova gradnja), se odstrani, tla pod njim dobijo barvo trave ali prsti.
- **Skalovje**: strma pobočja (nad 40–55°) in sive površine z ortofota na pobočjih nad 25–35° (skalni
  izdanki, melišča) so na tleh obarvane sivo; na najbolj skalnatih mestih stojijo nizkopoligonske skale.
- **Markirane poti**: planinske in gorskokolesarske poti ter ferate iz relacij OSM (`route=hiking|foot|mtb`)
  in poti z oznako `mtb:scale`; planinske rdeče črtkano, gorskokolesarske vijolično, ferate pikčasto.
- **Ročni popravki** (`scripts/city/corrections.mjs`): manjši objekti, ki jih ni v katastru ne v lidarju
  (nadstreški, rastlinjaki), z obrisi, odčitanimi z ortofota.
- **Avtobusi**: nacionalni vozni red IJPP v formatu GTFS (DUJPP, objavljen na [NAP](https://www.nap.si),
  licenca CC BY-SA 4.0). Položaj avtobusa je izračunan iz voznega reda (ni sprotnega sledenja); vozijo
  po cesti iz OSM. Avtomobili so simulirani (podatkov o sprotnem prometu za Črno ni).
- **Ulične svetilke**: svetila javne razsvetljave iz zbirnega katastra gospodarske javne infrastrukture
  (GURS, JGP, CC BY 4.0; vrsta objekta 2111 »Svetilo«) na izmerjenih položajih s pravo višino droga.

Parametri URL za preizkušanje: `?t=HH:MM` (ura, nato teče naprej) in `?c=x,y[,razdalja]`
(začetni pogled v lokalnih metrih okoli središča Črne).
