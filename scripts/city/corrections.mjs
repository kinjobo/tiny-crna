// Ročni popravki modela, kjer so prosti podatki zastareli (lidar 2014–15) ali objektov ni v katastru
// stavb. Obrisi so odčitani z ortofota DOF 2023 (GURS) ob opisu domačinov. Koordinate D96/TM.
// Drevesa iz lidarja, ki stojijo na mestu takšnega objekta, model odstrani.
//   k: 'canopy' (nadstrešek: streha na stebrih) ali 'greenhouse' (rastlinjak); h: višina v m
export const STRUCTURES = [
  // Podpeca: za hišo je namesto drevesa terasa z nadstreškom in rastlinjak
  { k: 'canopy', x0: 488252.3, y0: 148983.1, x1: 488257.5, y1: 148986.5, h: 2.6 },
  { k: 'greenhouse', x0: 488258.3, y0: 148984.8, x1: 488260.3, y1: 148986.4, h: 2.2 }
];
