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
- cestni promet v 3D maketi po štetju prometa DRSI (gostota in sestava vozil), avtobusi po voznem redu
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
npm run city:gurs         # kataster stavb, register naslovov in zbirni kataster GJI za občino (GURS) v .lidar-cache/gurs/
npm run city:ortho        # ortofoto DOF 2023 (GURS, GeoHub-SI): vrste tal po 2 m celicah v .lidar-cache/derived/
npm run city:extract      # en prehod čez lidar: tla, krošnje, točke stavb (~25 min)
                          # za km kvadrat vzame CLSS 2023 (.lidar-cache/clss/GKOT_x_y.laz, s clss.si), če je, sicer ARSO
npm run city:build        # teren, drevesa, strehe, OSM, štetje prometa (DRSI) -> public/city/*.json|bin
npm run city:buses        # vozni red (GTFS) -> public/city/buses.json
```

- **Stavbe**: obrisi, število etaž, leto izgradnje in višine so iz katastra stavb GURS (Javni geodetski
  podatki, [JGP](https://ipi.eprostor.gov.si/jgp/), CC BY 4.0; uporabljen je nadzemni tloris). Naslov je
  iz registra naslovov GURS (hišne številke, katerih točka leži v obrisu), sicer iz OSM. Ime in
  namembnost se prevzameta iz OSM, kjer se obrisa ujemata. Stavba, ki je v OSM, v katastru
  pa ne, ostane le, če jo potrdi lidar. Podatkov o lastnikih skripta ne bere.
- **Strehe**: za vsako stavbo se lidarskim točkam (razred 6, pri stolpih tudi 0/1/5) robustno
  prilagodijo predloge ravna, enokapnica, dvokapnica in štirikapnica; zvoniki in dimniki so ločeni deli.
  Stavbe, zgrajene po letu snemanja lidarja (lidar jih še ne pozna), dobijo dvokapnico iz katastrskih višin in etaž.
- **Drevesa**: lokalni maksimumi v modelu višine krošenj (1 m), iglavci/listavci po obliki krošnje.
  Drevesa se preverijo še na ortofotu DOF 2023 (posnetki 2021–2023): drevo,
  ki ga ortofoto ne kaže več (posek, nova gradnja), se odstrani, tla pod njim dobijo barvo trave ali prsti.
- **Skalovje**: strma pobočja (nad 40–55°) in sive površine z ortofota na pobočjih nad 25–35° (skalni
  izdanki, melišča) so na tleh obarvane sivo; na najbolj skalnatih mestih stojijo nizkopoligonske skale.
- **Markirane poti**: planinske in gorskokolesarske poti ter ferate iz relacij OSM (`route=hiking|foot|mtb`)
  in poti z oznako `mtb:scale`; planinske rdeče črtkano, gorskokolesarske vijolično, ferate pikčasto.
- **Singletraili** (`scripts/city/gpx-trails.mjs`, GPX v `scripts/city/trails/`): imenovane gorskokolesarske
  steze, ki jih v OSM ni (Žična trail 1–3, The Ridge, Kavsakov vrh Ridge Trail), iz GPX s
  [Trailguide](https://trailguide.net/) (P. Seidl, J. Hercog). Narisane v barvi težavnosti (modra, rdeča,
  črna), z napisi; v gozdu je ob stezi ozek presek, del pod krošnjami pa se vidi prosojno. Nova steza:
  GPX v mapo `trails/` in vrstica v `GPX_TRAILS`.
- **Ročni popravki** (`scripts/city/corrections.mjs`): manjši objekti, ki jih ni v katastru ne v lidarju
  (nadstreški, rastlinjaki), z obrisi, odčitanimi z ortofota.
- **Avtobusi**: nacionalni vozni red IJPP v formatu GTFS (DUJPP, objavljen na [NAP](https://www.nap.si),
  licenca CC BY-SA 4.0). Položaj avtobusa je izračunan iz voznega reda (ni sprotnega sledenja); vozijo
  po cesti iz OSM.
- **Promet** (`scripts/city/traffic-counts.mjs`): povprečni letni dnevni promet (PLDP) in sestava vozil
  (osebna, lahka/srednja/težka tovorna, s prikolico, vlačilci, motorji) iz štetja DRSI
  ([Prometne obremenitve](https://podatki.gov.si/dataset/pldp-karte-prometnih-obremenitev), OPSI, CC BY 4.0;
  `city:build` vzame najnovejše leto) za odseke R2-425 Mežica–Črna, R2-425 Črna–Šentvid in RT-926
  Koprivna–Črna. Odseki so povezani s cestami v OSM (`ref`) od krožišča v središču do roba makete.
  Posamezna vozila so simulirana: dnevna količina in sestava sta iz štetja, porazdelitev po urah,
  delavnikih, sobotah, nedeljah in praznikih ter jutranja in popoldanska migracija na odseku proti Mežici
  pa so tipične za regionalne ceste (ocena, ne meritev števca). Ob nedeljah in praznikih je tovornjakov
  malo (omejitev vožnje), motorji vozijo predvsem poleti. Sprotnih podatkov števcev (promet.si) maketa ne
  uporablja, ker niso prosto dostopni brez registracije.
- **Kraji** (`scripts/city/places.mjs`): gostilne, kavarne, trgovine, TIC, občina in šoli z naslovom,
  ponudbo, delovnim časom in kontaktom, ročno zbrani s strani občine, TIC, ustanov in iz OSM (stanje
  dec. 2026). Kraj se pripne na stavbo s svojim naslovom iz registra; klik na napis ali stavbo odpre kartico.
- **Ulice** (`scripts/city/local-traffic.mjs`): promet po občinskih ulicah je ocenjen iz števila stanovanj ob
  ulici in umerjen na ~1100 gospodinjstev; enosmerne ulice (OSM) imajo en pas v smeri vožnje. Parkirani
  avtomobili stojijo ob hišah in na parkiriščih iz OSM, ne na cesti in brez prekrivanja.
- **Ulične svetilke**: svetila javne razsvetljave iz zbirnega katastra gospodarske javne infrastrukture
  (GURS, JGP, CC BY 4.0; vrsta objekta 2111 »Svetilo«) na izmerjenih položajih s pravo višino droga.

Parametri URL za preizkušanje: `?t=HH:MM` (ura, nato teče naprej) in `?c=x,y[,razdalja]`
(začetni pogled v lokalnih metrih okoli središča Črne).
