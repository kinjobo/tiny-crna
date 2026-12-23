// Kraji z info kartico (gostilne, kavarne, trgovine, javne ustanove). Ročno zbrano s spletnih strani občine,
// TIC in ustanov ter iz OSM; stanje 22. 12. 2026. Kraj se pripne na stavbo, v kateri je naslov iz registra
// naslovov GURS; kraji zunaj makete se preskočijo. Osebnih imen in osebnih e-naslovov ne zapisujemo.
//   addr: naslov kot v registru (ulica ali naselje + hišna številka, dodatek z malo črko)
//   hours, offer: prosto besedilo za kartico; phone: seznam; src: od kod so podatki
const CRNA = 'https://www.crna.si/index.php/gostinska-ponudba';
const VISIT = id => `https://visit-crna.si/objava/${id}`;

export const PLACES = [
  {
    name: 'Restavracija Planika', kind: 'restavracija', icon: '🍽', addr: 'Center 153',
    offer: 'Slovenska kuhinja, kavarna in pijače.',
    hours: 'pon–pet 11:00–14:00; po dogovoru 10:00–20:00',
    phone: ['041 339 975', '051 692 586'], web: 'http://www.restavracija-planika.si/', src: [VISIT(214860), CRNA]
  },
  {
    name: 'Gostilna Rešer', kind: 'gostilna in picerija', icon: '🍽', addr: 'Center 102',
    offer: 'Malice in kosila, pice, slovenska kuhinja, kavarna.',
    hours: 'pon–sob 9:00–21:00; ned in prazniki 12:00–20:00',
    phone: ['02 82 39 750', '031 429 501'], web: 'https://www.facebook.com/resergos/', src: [VISIT(214869), CRNA]
  },
  {
    name: 'Pri Drofelniku', kind: 'gostilna', icon: '🍽', addr: 'Center 37',
    hours: 'pon–čet 8:00–23:00; pet–sob 8:00–2:00; ned in prazniki 9:00–22:00', src: ['OpenStreetMap']
  },
  {
    name: 'Okrepčevalnica & Picerija Kurnik', kind: 'okrepčevalnica in picerija', icon: '🍕', addr: 'Center 20',
    offer: 'Okrepčevalnica in picerija.',
    phone: ['064 231 003', '070 286 071'], src: [CRNA]
  },
  {
    name: 'Kavarna Senica 4 you', kind: 'kavarna in slaščičarna', icon: '🍰', addr: 'Center 100',
    offer: 'Kavarna in slaščičarna.',
    phone: ['064 136 116'], web: 'http://www.okraski-senica.si/o-nas/', src: [VISIT(214863), CRNA]
  },
  {
    name: 'Kava bar Urška', kind: 'kavarna', icon: '☕', addr: 'Center 117',
    hours: 'pon–sob 8:00–22:00; ned 8:00–21:00 (OSM)',
    phone: ['02 823 93 26'], web: 'https://www.facebook.com/kavabar.urska', src: [CRNA, 'OpenStreetMap']
  },
  {
    name: 'Bar Izložba', kind: 'kavarna', icon: '☕', addr: 'Rudarjevo 5a',
    offer: 'Kavarna z bar ponudbo pijač.',
    hours: 'pon–pet 6:00–21:00; sob 6:00–13:00',
    phone: ['02 823 93 26', '041 607 206'], web: 'https://www.facebook.com/kavabar.urska', src: [VISIT(214865), CRNA]
  },
  {
    name: 'Gostišče pri Mojci', kind: 'gostišče', icon: '🍽', addr: 'Koprivna 46',
    phone: ['02 82 39 215', '031 852 723'], src: [VISIT(214861), CRNA]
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
