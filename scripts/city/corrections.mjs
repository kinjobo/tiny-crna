// Ročni popravki modela, kjer so prosti podatki zastareli (lidar 2014–15) ali objektov ni v katastru
// stavb. Obrisi so odčitani z ortofota DOF 2023 (GURS) ob opisu domačinov. Koordinate D96/TM.
// Drevesa iz lidarja, ki stojijo na mestu takšnega objekta, model odstrani.
//   k: 'canopy' (nadstrešek: streha na stebrih) ali 'greenhouse' (rastlinjak); h: višina v m
// Lokali, ki jih OSM še navaja, a jih ni več (sporočil uporabnik): ime in vrsta se ne prevzameta ne za stavbo ne za napis
export const OSM_CLOSED = [
  'Pri Drofelniku' // Center 37, gostilna zaprta že več let (2026-12-23)
];

// Stavbe, ki jih ni več, a jih lidar 2023 še vidi ali jih ima le OSM (stari uvoz katastra): id iz OSM ali katastra
export const DEMOLISHED = [
  454494793 // stavba za Hišo Matevž (Center 104), podrta; v katastru je ni več (sporočil uporabnik, 2026-12-23)
];

export const STRUCTURES = [
  // Podpeca: za hišo je namesto drevesa terasa z nadstreškom in rastlinjak
  { k: 'canopy', x0: 488252.3, y0: 148983.1, x1: 488257.5, y1: 148986.5, h: 2.6 },
  { k: 'greenhouse', x0: 488258.3, y0: 148984.8, x1: 488260.3, y1: 148986.4, h: 2.2 }
];

// Stadioni: mere izmerjene na ortofotu DOF 2023 (rdeča tartanska steza, trava), OSM ima le pravokotnik.
//   c: središče (D96), ang: smer daljše osi v stopinjah od vzhoda proti severu; grass: travnati pravokotnik [dolžina, širina];
//   pitch: nogometno igrišče znotraj trave (črte); track: atletska steza (half: pol dolžine ravnine, r: zunanji polmer
//   zavoja, lanes: število prog, lane: širina proge); stands: tribune v sistemu stadiona (u vzdolž osi, v počez, od središča),
//   v0 rob pri igrišču, v1 zadnji rob, rows: vrste sedežev, roof: višina strehe zadaj (0 = brez strehe), k: 'stand' | 'bench'
export const STADIUMS = [
  {
    name: 'Stadion NK Peca', osm: 305435317, c: [487913.7, 147634.5], ang: 24.0,
    grass: [104, 65], pitch: [100, 60],
    track: { half: 44.2, r: 39.5, lanes: 4, lane: 1.22 },
    stands: [
      { k: 'stand', u0: 12, u1: 32, v0: 42, v1: 48, rows: 5, roof: 5.2 },
      { k: 'bench', u0: -34, u1: 6, v0: 42.4, v1: 44.6, rows: 2, roof: 0 }
    ]
  }
];

// Podrobni teren (1 m namesto 6 m) iz tal lidarja, kjer mreža 6 m zabriše pomembne oblike (terase, oporni zidovi).
// Pravokotnik se razširi na celice mreže terena; rob se zvezno spoji z grobo mrežo. Koordinate D96/TM.
export const DETAIL = [
  // Podpeca: terasa za hišo (oporni zid ~3,4 m, ravna ploščad, strm breg nad njo)
  { x0: 488222, y0: 148958, x1: 488290, y1: 149010 }
];
