'use strict';

const tallennus = {
  lue(avain) {
    try {
      return localStorage.getItem(avain);
    } catch {
      return null;
    }
  },
  kirjoita(avain, arvo) {
    try {
      localStorage.setItem(avain, arvo);
    } catch {

    }
  }
};

// Asetukset-popover
const valikko = document.getElementById('asetukset-valikko');
const tekstiNappi = document.getElementById('teksti-nappi');

if (valikko && tekstiNappi) {
  // Asetukset toimivat vain JavaScriptillä, joten ne näytetään vasta nyt
  valikko.closest('.asetukset')?.removeAttribute('hidden');

  const asetaIsoTeksti = (paalla) => {
    document.documentElement.classList.toggle('iso-teksti', paalla);
    tekstiNappi.setAttribute('aria-pressed', String(paalla));
  };

  asetaIsoTeksti(tallennus.lue('pohjanpiha-iso-teksti') === '1');

  tekstiNappi.addEventListener('click', () => {
    const paalla = tekstiNappi.getAttribute('aria-pressed') !== 'true';
    asetaIsoTeksti(paalla);
    tallennus.kirjoita('pohjanpiha-iso-teksti', paalla ? '1' : '0');
  });

  valikko.addEventListener('toggle', (tapahtuma) => {
    if (tapahtuma.newState === 'open') {
      tekstiNappi.focus();
    }
  });
}

// Rajapinta
const API_URL = 'https://vectorsigma.org/briefer/api/v1';
const ASIAKAS = 3; // N03
const KIELI = 'fi';
const MAX_UUDELLEENYRITYKSET = 3;
const MAX_SIVUJA = 50;

class RajapintaVirhe extends Error {
  constructor(laji, tila) {
    super(laji);
    this.laji = laji;
    this.tila = tila;
  }
}

const odota = (ms) => new Promise((valmis) => setTimeout(valmis, ms));

const luoUrl = (polku) => {
  const url = new URL(`${API_URL}${polku}`);
  url.searchParams.set('customer', String(ASIAKAS));
  url.searchParams.set('lang', KIELI);
  return url;
};

// Hakee JSONin. 429: odottaa ja yrittää uudelleen, lopulta luovuttaa.
const haeJson = async (url, ilmoita) => {
  for (let yritys = 0; ; yritys += 1) {
    let vastaus;
    try {
      vastaus = await fetch(url);
    } catch {
      throw new RajapintaVirhe('verkko', 0);
    }

    if (vastaus.status === 429) {
      if (yritys >= MAX_UUDELLEENYRITYKSET) {
        throw new RajapintaVirhe('ruuhka', 429);
      }
      const ohje = Number(vastaus.headers.get('Retry-After'));
      const sekuntia = Number.isFinite(ohje) && ohje > 0 ? Math.min(ohje, 30) : 2 ** (yritys + 1);
      ilmoita(
        `Palvelin on kiireinen. Yritetään uudelleen ${sekuntia} sekunnin kuluttua ` +
        `(yritys ${yritys + 1}/${MAX_UUDELLEENYRITYKSET}).`
      );
      await odota(sekuntia * 1000);
      continue;
    }

    if (!vastaus.ok) {
      throw new RajapintaVirhe('http', vastaus.status);
    }

    try {
      return await vastaus.json();
    } catch {
      throw new RajapintaVirhe('data', vastaus.status);
    }
  }
};

const virheViesti = (virhe) => {
  if (virhe instanceof RajapintaVirhe) {
    if (virhe.laji === 'ruuhka') {
      return 'Virhe: palvelin on juuri nyt ruuhkautunut, eikä tietoja saatu ladattua usean yrityksen jälkeen. Yritä hetken kuluttua uudelleen.';
    }
    if (virhe.laji === 'verkko') {
      return 'Virhe: yhteyttä palvelimeen ei saatu. Tarkista verkkoyhteytesi ja yritä uudelleen.';
    }
    if (virhe.laji === 'data') {
      return 'Virhe: palvelimen vastaus oli odottamattomassa muodossa. Yritä hetken kuluttua uudelleen.';
    }
    return `Virhe: tietojen lataus epäonnistui (virhekoodi ${virhe.tila}). Yritä hetken kuluttua uudelleen.`;
  }
  return 'Virhe: tietojen lataus epäonnistui. Yritä uudelleen.';
};

// Apufunktiot: ei koskaan "null" tai "undefined" näkyviin
const puhdas = (arvo) => {
  if (typeof arvo !== 'string' && typeof arvo !== 'number') return '';
  const teksti = String(arvo).trim();
  return ['null', 'undefined', 'NaN'].includes(teksti) ? '' : teksti;
};

const pvm = (teksti) => {
  const osat = /^(\d{4})-(\d{2})-(\d{2})/.exec(teksti);
  return osat ? `${Number(osat[3])}.${Number(osat[2])}.${osat[1]}` : teksti;
};

const ensimmainen = (olio, avaimet) => {
  for (const avain of avaimet) {
    const teksti = puhdas(olio?.[avain]);
    if (teksti) return teksti;
  }
  return '';
};

const kuvaUrl = (olio) => {
  for (const avain of ['image', 'image_url', 'img', 'photo', 'picture', 'thumbnail', 'kuva']) {
    let arvo = olio?.[avain];
    if (arvo && typeof arvo === 'object') arvo = arvo.url ?? arvo.src;
    const teksti = puhdas(arvo);
    if (teksti) {
      try {
        return new URL(teksti, `${API_URL}/`).href;
      } catch {
        return '';
      }
    }
  }
  return '';
};

// Tapahtuman tiedot (rajapinnan asiakastiedot): etusivu, esiintyjät ja yhteydenotto
const asiakasOsio = document.getElementById('asiakas-osio');
const asiakasTila = document.getElementById('asiakas-tila');
const asiakasSailio = document.getElementById('asiakas');
const asiakasUudelleen = document.getElementById('asiakas-uudelleen');
const asiakasLinkki = document.getElementById('asiakas-linkki');

// [otsikko, avaimet, avaimilla, yhdistä rivit, linkkityyppi]
const KENTAT = [
  ['Ajankohta', ['dates'], false, true, ''],
  ['Paikkakunta', ['town', 'city'], false, false, ''],
  ['Osoite', ['address', 'street', 'street_address', 'osoite'], false, false, ''],
  ['Aukioloajat', ['opening_hours', 'openingHours', 'hours', 'open_hours', 'aukioloajat'], true, false, ''],
  ['Yhteyshenkilö', ['contact_person', 'contactPerson', 'contact', 'yhteyshenkilo'], false, false, ''],
  ['Puhelin', ['phone', 'puhelin'], false, false, 'tel'],
  ['Sähköposti', ['email', 'sahkoposti'], false, false, 'mailto']
];

const rivit = (arvo, avaimilla = false) => {
  const yksinkertainen = puhdas(arvo);
  if (yksinkertainen) return [pvm(yksinkertainen)];
  if (Array.isArray(arvo)) return arvo.flatMap((alkio) => rivit(alkio, avaimilla));
  if (arvo && typeof arvo === 'object') {
    const auki = puhdas(arvo.open ?? arvo.opens ?? arvo.from);
    const kiinni = puhdas(arvo.close ?? arvo.closes ?? arvo.to);
    if (auki && kiinni) {
      const paiva = puhdas(arvo.day ?? arvo.paiva ?? arvo.weekday);
      return [`${paiva ? `${paiva}: ` : ''}${auki}–${kiinni}`];
    }
    return Object.entries(arvo).flatMap(([avain, osa]) => {
      const osat = rivit(osa, avaimilla);
      if (osat.length === 0) return [];
      return [avaimilla ? `${avain}: ${osat.join(', ')}` : osat.join(', ')];
    });
  }
  return [];
};

// Puhelinnumero ja sähköposti tehdään napautettaviksi linkeiksi
const arvoSolmu = (teksti, linkki) => {
  if (linkki === 'tel') {
    const numero = teksti.replace(/[^\d+]/g, '');
    if (numero) {
      const a = document.createElement('a');
      a.href = `tel:${numero}`;
      a.textContent = teksti;
      return a;
    }
  }
  if (linkki === 'mailto' && teksti.includes('@') && !/\s/.test(teksti)) {
    const a = document.createElement('a');
    a.href = `mailto:${teksti}`;
    a.textContent = teksti;
    return a;
  }
  return document.createTextNode(teksti);
};

const piirraAsiakas = (data) => {
  let tiedot = data?.customer ?? data?.data ?? data;
  if (Array.isArray(tiedot)) tiedot = tiedot[0];

  const kentat = [];
  for (const [otsikko, avaimet, avaimilla, yhdista, linkki] of KENTAT) {
    const avain = avaimet.find((a) => rivit(tiedot?.[a], avaimilla).length > 0);
    if (!avain) continue;
    const osat = rivit(tiedot[avain], avaimilla);
    kentat.push([otsikko, yhdista ? [osat.join(', ')] : osat, linkki]);
  }

  asiakasSailio.replaceChildren();
  if (kentat.length === 0) {
    asiakasTila.textContent = 'Tapahtuman tietoja ei löytynyt.';
    return;
  }

  const dl = document.createElement('dl');
  for (const [otsikko, osat, linkki] of kentat) {
    const dt = document.createElement('dt');
    dt.textContent = otsikko;
    const dd = document.createElement('dd');
    if (osat.length === 1) {
      dd.append(arvoSolmu(osat[0], linkki));
    } else {
      const ul = document.createElement('ul');
      ul.className = 'rivit';
      for (const osa of osat) {
        const li = document.createElement('li');
        li.append(arvoSolmu(osa, linkki));
        ul.append(li);
      }
      dd.append(ul);
    }
    dl.append(dt, dd);
  }
  asiakasSailio.append(dl);
  asiakasTila.textContent = '';
};

const lataaAsiakas = async () => {
  if (!asiakasOsio) return;
  asiakasOsio.hidden = false;
  asiakasLinkki?.removeAttribute('hidden');
  asiakasUudelleen.hidden = true;
  asiakasTila.classList.remove('virhe');
  asiakasSailio.replaceChildren();
  asiakasTila.textContent = 'Ladataan…';

  try {
    const data = await haeJson(luoUrl('/customer'), (viesti) => {
      asiakasTila.textContent = viesti;
    });
    piirraAsiakas(data);
  } catch (virhe) {
    asiakasTila.textContent = virheViesti(virhe);
    asiakasTila.classList.add('virhe');
    asiakasUudelleen.hidden = false;
  }
};

asiakasUudelleen?.addEventListener('click', lataaAsiakas);

// Esiintyjälista: haku, päiväsuodatus ja lajittelu ladatulle datalle
const lista = document.getElementById('esiintyjat');

if (lista) {
  const haku = document.getElementById('haku');
  const tila = document.getElementById('tila');
  const tyokalut = document.getElementById('tyokalut');
  const uudelleen = document.getElementById('uudelleen');
  const varasisalto = document.getElementById('varasisalto');
  const paivaRyhma = document.getElementById('luokka-ryhma');
  const paivaSailio = document.getElementById('luokat');
  const jarjestysNapit = [...document.querySelectorAll('[data-jarjesta]')];

  const jarjestysNimet = { aika: 'esiintymisajan mukaan', nimi: 'nimen mukaan' };

  let kohteet = [];
  let paivat = [];
  let paiva = 'kaikki';
  let jarjestys = 'aika';
  let vainTahdet = false;

  // Tähdellä merkityt keikat säilyvät selaimessa uudelleenlatauksen yli
  const TAHDET_AVAIN = 'pohjanpiha-tahdet';
  const tahtiSuodatin = document.getElementById('tahti-suodatin');

  const lueTahdet = () => {
    try {
      const arvo = JSON.parse(tallennus.lue(TAHDET_AVAIN));
      return new Set(Array.isArray(arvo) ? arvo.filter((a) => typeof a === 'string') : []);
    } catch {
      return new Set();
    }
  };

  let tahdet = lueTahdet();

  const tallennaTahdet = () => {
    tallennus.kirjoita(TAHDET_AVAIN, JSON.stringify([...tahdet]));
  };

  const tahtiMaara = () => kohteet.filter((kohde) => tahdet.has(kohde.id)).length;

  const paivitaTahtiSuodatin = () => {
    if (!tahtiSuodatin) return;
    tahtiSuodatin.textContent = `Vain tähdellä merkityt (${tahtiMaara()})`;
    tahtiSuodatin.setAttribute('aria-pressed', String(vainTahdet));
  };

  const asetaTila = (teksti, onVirhe = false) => {
    tila.textContent = teksti;
    tila.classList.toggle('virhe', onVirhe);
  };

  const paivaNimi = (arvo) => {
    const jarjestysnumero = paivat.indexOf(arvo) + 1;
    return jarjestysnumero > 0 ? `Päivä ${jarjestysnumero} (${pvm(arvo)})` : pvm(arvo);
  };

  const muotoile = (raaka, indeksi) => {
    const jasenet = Array.isArray(raaka.members) ? raaka.members.map(puhdas).filter(Boolean) : [];
    const kohde = {
      indeksi,
      nimi: ensimmainen(raaka, ['artist', 'name', 'title']) || 'Nimetön esiintyjä',
      lava: ensimmainen(raaka, ['stage']),
      paiva: ensimmainen(raaka, ['day']),
      alkaa: ensimmainen(raaka, ['start']),
      kesto: ensimmainen(raaka, ['length_min']),
      genre: ensimmainen(raaka, ['genre']),
      jasenet,
      kuva: kuvaUrl(raaka)
    };
    // Tähtimerkinnän tunniste: rajapinnan id, tai muuten nimi + päivä + aika + lava
    kohde.id = puhdas(raaka.id) || [kohde.nimi, kohde.paiva, kohde.alkaa, kohde.lava].join('|');
    kohde.hakuteksti = [kohde.nimi, kohde.lava, kohde.genre, ...jasenet].join(' ').toLowerCase();
    return kohde;
  };

  const luoKortti = (kohde) => {
    const li = document.createElement('li');

    // Kuvapaikka on aina samankokoinen: puuttuvan tai rikkinäisen kuvan tilalla on neutraali paikkamerkki
    const luoPaikkamerkki = () => {
      const paikka = document.createElement('div');
      paikka.className = 'kuva kuva-tyhja';
      paikka.setAttribute('aria-hidden', 'true');
      return paikka;
    };

    if (kohde.kuva) {
      const kuva = document.createElement('img');
      kuva.className = 'kuva';
      kuva.src = kohde.kuva;
      kuva.alt = `Esiintyjän ${kohde.nimi} kuva`;
      kuva.width = 800;
      kuva.height = 600;
      kuva.loading = 'lazy';
      kuva.decoding = 'async';
      kuva.addEventListener('error', () => kuva.replaceWith(luoPaikkamerkki()));
      li.append(kuva);
    } else {
      li.append(luoPaikkamerkki());
    }

    const otsikko = document.createElement('h3');
    otsikko.textContent = kohde.nimi;
    li.append(otsikko);

    const lisaaRivi = (teksti, luokkaNimi) => {
      if (!teksti) return;
      const p = document.createElement('p');
      if (luokkaNimi) p.className = luokkaNimi;
      p.textContent = teksti;
      li.append(p);
    };

    const aika = [
      kohde.paiva ? paivaNimi(kohde.paiva) : '',
      kohde.alkaa ? `klo ${kohde.alkaa.replace(':', '.')}` : ''
    ].filter(Boolean).join(', ');
    lisaaRivi([aika, kohde.lava].filter(Boolean).join(' · '));
    lisaaRivi(kohde.genre, 'luokka');
    lisaaRivi(kohde.kesto ? `Kesto: ${kohde.kesto} min` : '');
    lisaaRivi(kohde.jasenet.length ? `Kokoonpano: ${kohde.jasenet.join(', ')}` : '');

    const tahti = document.createElement('button');
    tahti.type = 'button';
    tahti.className = 'suodatin tahti';
    tahti.textContent = 'Merkitse tähdellä';
    tahti.setAttribute('aria-label', `Merkitse tähdellä: ${kohde.nimi}`);
    tahti.setAttribute('aria-pressed', String(tahdet.has(kohde.id)));
    tahti.addEventListener('click', () => {
      if (tahdet.has(kohde.id)) tahdet.delete(kohde.id);
      else tahdet.add(kohde.id);
      tallennaTahdet();

      if (vainTahdet) {
        // Kortti poistuu näkymästä, joten fokus siirretään suodatinnapille
        paivita();
        tahtiSuodatin?.focus();
      } else {
        tahti.setAttribute('aria-pressed', String(tahdet.has(kohde.id)));
        paivitaTahtiSuodatin();
      }
    });
    li.append(tahti);

    return li;
  };

  const paivita = () => {
    const hakusana = haku.value.trim();
    const pienella = hakusana.toLowerCase();

    let nakyvat = kohteet.filter(
      (kohde) =>
        (paiva === 'kaikki' || kohde.paiva === paiva) &&
        (!vainTahdet || tahdet.has(kohde.id)) &&
        (!pienella || kohde.hakuteksti.includes(pienella))
    );

    nakyvat = [...nakyvat].sort((a, b) => {
      if (jarjestys === 'nimi') return a.nimi.localeCompare(b.nimi, 'fi');
      return a.paiva.localeCompare(b.paiva) || a.alkaa.localeCompare(b.alkaa) || a.indeksi - b.indeksi;
    });

    lista.replaceChildren(...nakyvat.map(luoKortti));

    paivaSailio.querySelectorAll('button').forEach((nappi) => {
      nappi.setAttribute('aria-pressed', String(nappi.dataset.paiva === paiva));
    });
    jarjestysNapit.forEach((nappi) => {
      nappi.setAttribute('aria-pressed', String(nappi.dataset.jarjesta === jarjestys));
    });

    paivitaTahtiSuodatin();

    if (nakyvat.length === 0) {
      asetaTila(
        vainTahdet && tahtiMaara() === 0
          ? 'Et ole vielä merkinnyt yhtään esiintyjää tähdellä. Merkitse esiintyjiä listasta tai poista suodatus.'
          : 'Haulla ei löytynyt yhtään esiintyjää. Kokeile toista hakusanaa tai valitse "Kaikki".'
      );
      return;
    }

    const sana = nakyvat.length === 1 ? 'esiintyjä' : 'esiintyjää';
    asetaTila(
      `Näytetään ${nakyvat.length} ${sana} ${kohteet.length}:sta. ` +
      `Päivä: ${paiva === 'kaikki' ? 'kaikki päivät' : paivaNimi(paiva)}. ` +
      `Haku: ${hakusana ? `"${hakusana}"` : 'ei hakua'}. ` +
      `${vainTahdet ? 'Vain tähdellä merkityt. ' : ''}` +
      `Järjestys: ${jarjestysNimet[jarjestys]}.`
    );
  };

  const rakennaPaivat = () => {
    paivat = [...new Set(kohteet.map((kohde) => kohde.paiva).filter(Boolean))].sort();
    paivaSailio.replaceChildren();
    paiva = 'kaikki';
    paivaRyhma.hidden = paivat.length < 2;
    if (paivat.length < 2) return;

    for (const arvo of ['kaikki', ...paivat]) {
      const nappi = document.createElement('button');
      nappi.type = 'button';
      nappi.className = 'suodatin';
      nappi.dataset.paiva = arvo;
      nappi.setAttribute('aria-pressed', String(arvo === paiva));
      nappi.textContent = arvo === 'kaikki' ? 'Kaikki' : paivaNimi(arvo);
      paivaSailio.append(nappi);
    }
  };

  // Hakee kaikki sivut (next) yhteen listaan
  const haeKaikki = async (ilmoita) => {
    const kaikki = [];
    const nahdyt = new Set();
    let url = luoUrl('/items');

    for (let sivu = 1; url && sivu <= MAX_SIVUJA; sivu += 1) {
      if (nahdyt.has(url.href)) break;
      nahdyt.add(url.href);
      if (sivu > 1) ilmoita(`Ladataan… (sivu ${sivu})`);

      const data = await haeJson(url, ilmoita);
      if (Array.isArray(data)) {
        kaikki.push(...data);
        break;
      }
      for (const avain of ['items', 'data', 'results']) {
        if (Array.isArray(data?.[avain])) {
          kaikki.push(...data[avain]);
          break;
        }
      }
      url = seuraavaUrl(data, url);
    }
    return kaikki;
  };

  const seuraavaUrl = (data, nykyinen) => {
    const seuraava = data?.next ?? data?.links?.next ?? data?.pagination?.next;
    if (typeof seuraava !== 'string' || !seuraava.trim()) return null;

    let url;
    if (/^(https?:\/\/|\/|\?)/.test(seuraava)) {
      try {
        url = new URL(seuraava, nykyinen);
      } catch {
        return null;
      }
    } else {
      url = new URL(nykyinen.href);
      url.searchParams.set('cursor', seuraava);
    }
    if (!url.searchParams.has('customer')) url.searchParams.set('customer', String(ASIAKAS));
    if (!url.searchParams.has('lang')) url.searchParams.set('lang', KIELI);
    return url;
  };

  const lataa = async () => {
    tyokalut.hidden = true;
    uudelleen.hidden = true;
    lista.replaceChildren();
    lista.setAttribute('aria-busy', 'true');
    asetaTila('Ladataan…');

    try {
      const raa = await haeKaikki((viesti) => asetaTila(viesti));
      kohteet = raa
        .filter((rivi) => rivi && typeof rivi === 'object')
        .map(muotoile);

      if (kohteet.length === 0) {
        asetaTila('Esiintyjiä ei löytynyt tällä hetkellä.');
        return;
      }

      rakennaPaivat();
      varasisalto.hidden = true;
      tyokalut.hidden = false;
      paivita();
    } catch (virhe) {
      asetaTila(virheViesti(virhe), true);
      uudelleen.hidden = false;
    } finally {
      lista.removeAttribute('aria-busy');
    }
  };

  paivaSailio.addEventListener('click', (tapahtuma) => {
    const nappi = tapahtuma.target.closest('button[data-paiva]');
    if (!nappi) return;
    paiva = nappi.dataset.paiva;
    paivita();
  });

  jarjestysNapit.forEach((nappi) => {
    nappi.addEventListener('click', () => {
      jarjestys = nappi.dataset.jarjesta;
      paivita();
    });
  });

  tahtiSuodatin?.addEventListener('click', () => {
    vainTahdet = !vainTahdet;
    paivita();
  });

  haku.addEventListener('input', paivita);
  uudelleen.addEventListener('click', lataa);

  // Haetaan peräkkäin, ettei rajapinta ruuhkaudu turhaan
  lataa().then(lataaAsiakas);
}

// Yhteydenottolomake
const lomake = document.getElementById('yhteydenotto');

if (lomake) {
  const valmis = document.getElementById('valmis');
  const kentat = [...lomake.querySelectorAll('input, textarea')];

  const virheteksti = (kentta) => {
    if (!kentta.value.trim()) {
      return {
        name: 'Kirjoita nimesi.',
        email: 'Kirjoita sähköpostiosoitteesi.',
        message: 'Kirjoita viesti.'
      }[kentta.name];
    }
    if (kentta.type === 'email' && kentta.validity.typeMismatch) {
      return 'Sähköpostiosoite ei näytä oikealta. Kokeile muotoa nimi@esimerkki.fi.';
    }
    return '';
  };

  const asetaVirhe = (kentta, teksti) => {
    const virheElementti = document.getElementById(`${kentta.id}-virhe`);
    virheElementti.textContent = teksti ? `Virhe: ${teksti}` : '';
    if (teksti) {
      kentta.setAttribute('aria-invalid', 'true');
    } else {
      kentta.removeAttribute('aria-invalid');
    }
  };

  lomake.addEventListener('submit', (tapahtuma) => {
    tapahtuma.preventDefault();
    valmis.textContent = '';

    let ensimmainenVirhe = null;
    for (const kentta of kentat) {
      const teksti = virheteksti(kentta);
      asetaVirhe(kentta, teksti);
      if (teksti && !ensimmainenVirhe) ensimmainenVirhe = kentta;
    }

    if (ensimmainenVirhe) {
      ensimmainenVirhe.focus();
      return;
    }

    tallennus.kirjoita(
      'pohjanpiha-pyynto',
      JSON.stringify({
        nimi: lomake.elements.name.value.trim(),
        sahkoposti: lomake.elements.email.value.trim(),
        viesti: lomake.elements.message.value.trim(),
        aika: new Date().toISOString()
      })
    );
    lomake.reset();
    valmis.textContent =
      'Pyyntö on valmis. Se on tallennettu tähän selaimeen, mutta sivusto ei vielä lähetä sitä järjestäjille.';
  });

  kentat.forEach((kentta) => {
    kentta.addEventListener('input', () => {
      if (kentta.hasAttribute('aria-invalid')) {
        asetaVirhe(kentta, virheteksti(kentta));
      }
    });
  });
}

// Uutiset etusivulla
const uutisLista = document.getElementById('news');

if (uutisLista) {
  const uutisOsio = document.getElementById('uutiset');
  const uutisTila = document.getElementById('uutiset-tila');
  const uutisUudelleen = document.getElementById('uutiset-uudelleen');
  const LUETUT_AVAIN = 'pohjanpiha-luetut-uutiset';
  const UUTISIA = 3;

  const lueLuetut = () => {
    try {
      const arvo = JSON.parse(tallennus.lue(LUETUT_AVAIN));
      return new Set(Array.isArray(arvo) ? arvo.filter((a) => typeof a === 'string') : []);
    } catch {
      return new Set();
    }
  };

  const tallennaLuetut = (joukko) => {
    tallennus.kirjoita(LUETUT_AVAIN, JSON.stringify([...joukko]));
  };

  // Teksti säilytetään sellaisenaan (ei trimmausta, ei muunnoksia)
  const merkkijono = (arvo) => (typeof arvo === 'string' ? arvo : '');

  const asetaLuettu = (li, nappi, luettu) => {
    li.dataset.read = String(luettu);
    nappi.setAttribute('aria-pressed', String(luettu));
  };

  const luoUutinen = (uutinen, luetut) => {
    const li = document.createElement('li');
    li.dataset.id = uutinen.id;

    const aika = document.createElement('time');
    aika.textContent = pvm(uutinen.date);
    if (/^\d{4}-\d{2}-\d{2}/.test(uutinen.date)) aika.dateTime = uutinen.date.slice(0, 10);

    const otsikko = document.createElement('h3');
    otsikko.textContent = uutinen.title;

    const teksti = document.createElement('p');
    teksti.textContent = uutinen.text;

    const nappi = document.createElement('button');
    nappi.type = 'button';
    nappi.className = 'suodatin';
    nappi.textContent = 'Merkitse luetuksi';
    asetaLuettu(li, nappi, luetut.has(uutinen.id));

    nappi.addEventListener('click', () => {
      const joukko = lueLuetut();
      const uusi = nappi.getAttribute('aria-pressed') !== 'true';
      if (uusi) joukko.add(uutinen.id);
      else joukko.delete(uutinen.id);
      tallennaLuetut(joukko);
      asetaLuettu(li, nappi, uusi);
    });

    li.append(aika, otsikko, teksti, nappi);
    return li;
  };

  const lataaUutiset = async () => {
    uutisUudelleen.hidden = true;
    uutisTila.classList.remove('virhe');
    uutisTila.textContent = 'Ladataan…';
    uutisOsio.hidden = false;

    try {
      const data = await haeJson(luoUrl('/news'), (viesti) => {
        uutisTila.textContent = viesti;
      });
      const raa = Array.isArray(data) ? data : data?.items;
      if (!Array.isArray(raa)) throw new RajapintaVirhe('data', 200);

      const uutiset = raa
        .filter((rivi) => rivi && typeof rivi === 'object')
        .map((rivi, indeksi) => {
          const date = merkkijono(rivi.date);
          const title = merkkijono(rivi.title);
          return {
            indeksi,
            id: puhdas(rivi.id) || `${date}-${title}`,
            date,
            title,
            text: merkkijono(rivi.text)
          };
        })
        .sort((a, b) => b.date.localeCompare(a.date) || a.indeksi - b.indeksi)
        .slice(0, UUTISIA);

      const luetut = lueLuetut();
      uutisLista.replaceChildren(...uutiset.map((u) => luoUutinen(u, luetut)));
      if (uutiset.length === 0) {
        uutisOsio.hidden = true;
      } else {
        uutisTila.textContent = '';
      }
    } catch (virhe) {
      uutisLista.replaceChildren();
      uutisTila.textContent = `Uutisia ei voitu ladata juuri nyt. ${virheViesti(virhe)}`;
      uutisTila.classList.add('virhe');
      uutisUudelleen.hidden = false;
    }
  };

  uutisUudelleen.addEventListener('click', lataaUutiset);
  lataaAsiakas().then(lataaUutiset);
}

// Yhteydenottosivulla tiedot haetaan heti (etusivulla ennen uutisia, esiintyjäsivulla listan jälkeen)
if (asiakasOsio && !lista && !uutisLista) {
  lataaAsiakas();
}