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

// Podrobni teren (1 m namesto 6 m) iz tal lidarja, kjer mreža 6 m zabriše pomembne oblike (terase, oporni zidovi).
// Pravokotnik se razširi na celice mreže terena; rob se zvezno spoji z grobo mrežo. Koordinate D96/TM.
export const DETAIL = [
  // Podpeca: terasa za hišo (oporni zid ~3,4 m, ravna ploščad, strm breg nad njo)
  { x0: 488222, y0: 148958, x1: 488290, y1: 149010 }
];
