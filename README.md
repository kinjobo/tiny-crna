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
npm run city:extract      # en prehod čez lidar: tla, krošnje, točke stavb (~10–15 min)
npm run city:build        # teren, drevesa, strehe, OSM -> public/city/*.json|bin
npm run city:buses        # vozni red (GTFS) -> public/city/buses.json
```

- **Strehe**: za vsako stavbo se lidarskim točkam (razred 6, pri stolpih tudi 0/1/5) robustno
  prilagodijo predloge ravna, enokapnica, dvokapnica in štirikapnica; zvoniki in dimniki so ločeni deli.
- **Drevesa**: lokalni maksimumi v modelu višine krošenj (1 m), iglavci/listavci po obliki krošnje.
- **Avtobusi**: nacionalni vozni red IJPP v formatu GTFS (DUJPP, objavljen na [NAP](https://www.nap.si),
  licenca CC BY-SA 4.0). Položaj avtobusa je izračunan iz voznega reda (ni sprotnega sledenja); vozijo
  po cesti iz OSM. Avtomobili so simulirani (podatkov o sprotnem prometu za Črno ni).
- **Ulične svetilke**: OSM jih za Črno nima, zato so postavljene ob ceste v naseljih (ponazoritev).

Parametri URL za preizkušanje: `?t=HH:MM` (ura, nato teče naprej) in `?c=x,y[,razdalja]`
(začetni pogled v lokalnih metrih okoli središča Črne).
