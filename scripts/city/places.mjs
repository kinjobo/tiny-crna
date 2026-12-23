// Kraji z info kartico (gostilne, kavarne, trgovine, javne ustanove). Ročno zbrano s spletnih strani občine,
// TIC in ustanov ter iz OSM; stanje 22. 12. 2026. Kraj se pripne na stavbo, v kateri je naslov iz registra
// naslovov GURS; kraji zunaj makete se preskočijo. Osebnih imen in osebnih e-naslovov ne zapisujemo.
//   addr: naslov (ulica ali naselje + hišna številka, dodatek z malo črko); at: naslov iz registra za iskanje stavbe, če addr v njem še ni
//   hours, offer: prosto besedilo za kartico; phone: seznam; src: od kod so podatki
const CRNA = 'https://www.crna.si/index.php/gostinska-ponudba';
const VISIT = id => `https://visit-crna.si/objava/${id}`;

export const PLACES = [
  {
    name: 'Gostilna Rešer', kind: 'gostilna in picerija', icon: '🍽', addr: 'Center 102',
    offer: 'Malice in kosila, pice, slovenska kuhinja, kavarna.',
    hours: 'pon–sob 9:00–21:00; ned in prazniki 12:00–20:00',
    phone: ['02 82 39 750', '031 429 501'], web: 'https://www.facebook.com/resergos/', src: [VISIT(214869), CRNA]
  },
  {
    name: 'Hiša Matevž', kind: 'gostilna in prenočišča', icon: '🍽', addr: 'Center 104',
    offer: 'Prenovljena gostilna Pri Matevžu (od leta 1850): domače jedi, koroške posebnosti, meniji za skupine; 16 sob z zajtrkom.',
    phone: ['031 66 44 55'], mail: 'info@hisamatevz.si', web: 'https://hisamatevz.si/', src: ['https://hisamatevz.si/kulinarika/']
  },
  {
    name: 'Okrepčevalnica & Picerija Kurnik', kind: 'okrepčevalnica in picerija', icon: '🍕', addr: 'Center 20',
    offer: 'Okrepčevalnica s pico in kavo v središču kraja.',
    hours: 'pon–čet 8:00–21:00; pet–sob 10:00–23:30; ned 10:00–18:00',
    phone: ['064 231 003', '070 286 071'], src: [VISIT(214868), CRNA]
  },
  {
    name: 'Kavarna Senica 4 you', kind: 'kavarna in slaščičarna', icon: '🍰', addr: 'Center 100',
    offer: 'Kavarna in slaščičarna ob avtobusni postaji: sladice, sladoled, pica, toast.',
    hours: 'pon–čet 6:30–22:00; pet–sob 6:30–23:00; ned 8:00–21:00 (okt.–jun. pon–čet do 21:00, ned do 20:00)',
    phone: ['064 136 116'], web: 'http://www.okraski-senica.si/o-nas/', src: [VISIT(214863), CRNA]
  },
  {
    name: 'Kava bar Urška', kind: 'kavarna', icon: '☕', addr: 'Center 117',
    hours: 'pon–sob 8:00–22:00; ned in prazniki 8:00–21:00',
    phone: ['02 823 93 26', '041 607 206'], web: 'https://www.facebook.com/kavabar.urska', src: [VISIT(214867), CRNA]
  },
  {
    name: 'Bar Izložba', kind: 'kavarna', icon: '☕', addr: 'Rudarjevo 5a',
    offer: 'Kavarna z bar ponudbo pijač.',
    hours: 'pon–pet 6:00–21:00; sob 6:00–13:00',
    phone: ['02 823 93 26', '041 607 206'], web: 'https://www.facebook.com/kavabar.urska', src: [VISIT(214865), CRNA]
  },
  {
    name: 'Gostišče pri Mojci', kind: 'gostišče', icon: '🍽', addr: 'Koprivna 46',
    offer: 'Slovenska kuhinja in kavarna.', hours: 'vsak dan 15:00–20:00',
    phone: ['02 82 39 215', '031 852 723'], src: [VISIT(214861), CRNA]
  },
  {
    name: 'Na trati', kind: 'hiša za goste', icon: '🛏', addr: 'Center 124a', at: 'Center 124', // 124a v registru še ni
    offer: 'Družinski penzion: 4 dvoposteljne sobe in družinski apartma, zajtrk z domačimi sestavinami, izposoja koles in vodeni gorskokolesarski izleti; okoljski znak EU.',
    phone: ['031 212 282'], web: 'https://natrati.com/', src: [VISIT(698141), VISIT(1344089)]
  },
  {
    name: 'Indoor glamping Pajtl', kind: 'glamping', icon: '🛏', addr: 'Center 29',
    offer: 'Dva glamping apartmaja pod streho v prenovljeni hiši kulturne dediščine, vse leto; apartma Breza z IR savno.',
    phone: ['040 207 897'], web: 'https://pajtl.si/', src: [VISIT(1303979)]
  },
  {
    name: 'Apartma Krnes', kind: 'apartma', icon: '🛏', addr: 'Center 153a',
    offer: 'Sodobno opremljen apartma v novejši stavbi z dvigalom.',
    phone: ['041 675 967'], src: [VISIT(1303906)]
  },
  {
    name: 'TIC Topla brunarica', kind: 'apartma in info točka', icon: 'ℹ', addr: 'Podpeca 68',
    offer: 'Apartma za štiričlansko družino; info točka o geologiji doline Tople in čebelarska zbirka v nadstropju.',
    phone: ['02 87 04 820', '041 743 442'], mail: 'tic@crna.si', src: [VISIT(535948)]
  },
  {
    name: 'Koča na Pikovem', kind: 'planinska koča', icon: '🏠', addr: 'Podpeca 11',
    offer: 'Slovenska kuhinja, žar, kavarna.', hours: 'sre–sob 9:00–20:00; ned 9:00–19:00',
    phone: ['051 606 265'], web: 'https://www.facebook.com/kocanapikovem1/', src: [VISIT(262750)]
  },
  {
    name: 'Izletniška kmetija Smrečnik Gorza', kind: 'turistična kmetija', icon: '🐄', addr: 'Ludranski Vrh 25a',
    offer: 'Izletniška kmetija s slovensko kuhinjo.', hours: 'tor–pet 10:00–21:00; sob–ned 9:00–22:00',
    phone: ['02 82 38 027', '041 782 330'], src: [VISIT(262747)]
  },
  {
    name: 'Turistična kmetija Juvan', kind: 'turistična kmetija', icon: '🐄', addr: 'Javorje 24',
    hours: 'po dogovoru', phone: ['031 275 241'], src: [VISIT(257657)]
  },
  {
    name: 'Planinsko turistična kmetija Kumer', kind: 'turistična kmetija in planinski dom', icon: '🐄', addr: 'Koprivna 28',
    offer: 'Prenočišča v sobah in apartmaju, prostor za šotore.',
    hours: 'apr.–sep. vsak dan 8:00–22:00; okt.–mar. 8:00–20:00',
    phone: ['02 82 38 310', '041 289 085'], src: [VISIT(214852)]
  },
  {
    name: 'Mercator', kind: 'trgovina z živili', icon: '🛒', addr: 'Rudarjevo 16',
    hours: 'pon–sob 7:00–20:00; ned in prazniki zaprto', src: ['OpenStreetMap']
  },
  {
    name: 'Petrol Žerjav', kind: 'bencinski servis', icon: '⛽', addr: 'Žerjav 3a',
    hours: 'pon–pet 7:00–20:00; sob 7:00–16:00; ned 8:00–13:00',
    phone: ['02 829 91 00'], web: 'http://www.petrol.si/bencinski-servisi/podrobno/714', src: ['OpenStreetMap']
  },
  {
    name: 'Turistično-informacijski center Črna', kind: 'TIC', icon: 'ℹ', addr: 'Center 23',
    offer: 'Turistične informacije; zbirno mesto za spust z Olimpline (zipline z Navrškega vrha, rezervacija obvezna).',
    hours: 'pon–pet 9:00–16:00; sob 9:00–12:00 (ob vikendih tudi po spustih Olimpline)',
    phone: ['02 870 48 20', '041 743 442'], mail: 'tic@crna.si', web: 'https://visit-crna.si/',
    src: ['https://www.crna.si/index.php/kontakti', VISIT(214860)]
  },
  {
    name: 'Občina Črna na Koroškem', kind: 'občina', icon: '🏛', addr: 'Center 101',
    offer: 'Sedež občinske uprave.',
    phone: ['02 87 048 10'], web: 'https://www.crna.si/', src: ['https://www.crna.si/index.php/kontakti']
  },
  {
    name: 'Osnovna šola Črna na Koroškem', kind: 'osnovna šola', icon: '🏫', addr: 'Center 142',
    phone: ['02 870 41 40'], mail: 'tajnistvo@os-crna.si', web: 'https://www.os-crna.si/', src: ['https://www.os-crna.si/']
  },
  {
    name: 'Podružnična šola Žerjav', kind: 'osnovna šola (podružnica)', icon: '🏫', addr: 'Žerjav 24',
    phone: ['02 82 39 037'], web: 'https://www.os-crna.si/podatki-o-podrunici-erjav/', src: ['https://www.os-crna.si/']
  }
];
