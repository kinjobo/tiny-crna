# Živa Črna

Interaktivni 3D zemljevid Črne na Koroškem. Projekt je zgrajen z Vite in MapLibre GL JS.

## Zagon

```sh
npm install
npm run dev
```

## Funkcije

- 3D stavbe in isometrični pogled
- iskanje po naslovih in krajih prek Nominatim/OpenStreetMap
- sprotno vreme prek Open-Meteo
- skrita/vidna izhodiščna plast stavb, oznak in simuliranega cestnega prometa
- odzivna vmesnik zasnova za mobilne naprave
- 3D stavbe iz OpenMapTiles podatkovnih slojev
- izbirna satelitska podlaga Esri/Maxar za pogled iz zraka
- relief iz javnih DMV ploščic (za uradne GURS LiDAR/DMV datoteke je v kodo dodan ločen DEM-sloj, ko je dostopen publikacijiski vir)
