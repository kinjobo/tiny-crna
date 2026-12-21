// Skupne nastavitve cevovoda za 3D model Črne.
// Vse koordinate so v D96/TM (EPSG:3794, metri). Lokalni koordinatni sistem modela ima izhodišče v ORIGIN.

export const AREA = [486500, 146000, 490800, 149800]; // xmin, ymin, xmax, ymax
export const ORIGIN = [488500, 147900];                // približno središče Črne (Center)
export const GRID = 1;                                  // ločljivost rastrov tal in krošenj (m)

export const CACHE = new URL('../../.lidar-cache/', import.meta.url);
export const DERIVED = new URL('../../.lidar-cache/derived/', import.meta.url);
export const OUT = new URL('../../public/city/', import.meta.url);

export const OSM_BBOX = [46.452, 14.818, 46.490, 14.874]; // S, W, N, E (malo širše od AREA)
export const OVERPASS = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';

export const gridSize = () => [Math.round((AREA[2] - AREA[0]) / GRID), Math.round((AREA[3] - AREA[1]) / GRID)];
