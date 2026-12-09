'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'candorly.db');

// ---------- password hashing ----------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// ---------- schema ----------
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  country       TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS businesses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  domain      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  description TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  claimed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id     INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  experience_date TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT,
  UNIQUE (business_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_business ON reviews(business_id, status);
CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews(user_id);

CREATE TABLE IF NOT EXISTS replies (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id  INTEGER NOT NULL UNIQUE REFERENCES reviews(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS votes (
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (review_id, user_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id  INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL,
  details    TEXT NOT NULL DEFAULT '',
  resolved   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (review_id, user_id)
);
`;

// ---------- seed data ----------
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CATEGORIES = [
  ['banche', 'Banche e finanza', '🏦'],
  ['elettronica', 'Elettronica e tecnologia', '💻'],
  ['viaggi', 'Viaggi e vacanze', '✈️'],
  ['moda', 'Moda e abbigliamento', '👗'],
  ['casa', 'Casa e giardino', '🏡'],
  ['ristoranti', 'Cibo e ristoranti', '🍽️'],
  ['salute', 'Salute e bellezza', '💆'],
  ['auto', 'Auto e motori', '🚗'],
  ['software', 'Software e app', '🧩'],
  ['animali', 'Animali domestici', '🐾'],
];

// [name, domain, category, quality(1-5), location, description] (all fictional)
const BUSINESSES = [
  ['Banca Tramontana', 'bancatramontana.example', 'banche', 4.4, 'Milano', 'Conti deposito e libretti di risparmio online, senza costi nascosti.'],
  ['Credito Ramerino', 'creditoramerino.example', 'banche', 2.4, 'Firenze', 'Conti correnti, mutui e prestiti personali.'],
  ['Ledgerly Pay', 'ledgerlypay.example', 'banche', 3.6, 'Torino', 'Bonifici internazionali al tasso di cambio reale.'],
  ['Voltbay', 'voltbay.example', 'elettronica', 4.1, 'Bologna', 'Portatili, smartphone e domotica con consegna il giorno dopo.'],
  ['Pixelforge Store', 'pixelforge.example', 'elettronica', 4.7, 'Milano', 'Fotocamere, obiettivi e attrezzatura per creator.'],
  ['Angolo Circuiti', 'angolocircuiti.example', 'elettronica', 2.1, 'Napoli', 'Elettronica ricondizionata e ricambi.'],
  ['Wanderlane Viaggi', 'wanderlane.example', 'viaggi', 4.5, 'Roma', 'Tour in piccoli gruppi e viaggi su misura.'],
  ['SkyNest Voli', 'skynest.example', 'viaggi', 1.9, 'Bergamo', 'Prenotazione di voli low cost in tutta Europa.'],
  ['Hotel Porto & Colle', 'portoecolle.example', 'viaggi', 3.9, 'Genova', 'Hotel boutique sulla costa e in collina.'],
  ['Trama Lab', 'tramalab.example', 'moda', 4.3, 'Milano', 'Capi basic sostenibili in cotone biologico.'],
  ['Muschio Outdoor', 'muschiooutdoor.example', 'moda', 3.2, 'Trento', 'Abbigliamento per escursionisti e arrampicatori.'],
  ['Kicks Depot', 'kicksdepot.example', 'moda', 2.7, 'Milano', 'Sneakers e streetwear dei migliori marchi.'],
  ['Rovere & Brace Arredamenti', 'rovereebrace.example', 'casa', 4.6, 'Udine', 'Mobili artigianali in legno massello.'],
  ['Pollice Verde Garden', 'polliceverde.example', 'casa', 4.0, 'Verona', 'Piante, sementi e attrezzi da giardino.'],
  ['Idraulica Lato Sole', 'idraulicalatosole.example', 'casa', 3.4, 'Bari', 'Pronto intervento idraulico e assistenza caldaie 24 ore su 24.'],
  ['Trattoria Via del Basilico', 'viadelbasilico.example', 'ristoranti', 4.8, 'Roma', 'Trattoria di quartiere con pasta fresca tutti i giorni.'],
  ['Forno Briciola', 'fornobriciola.example', 'ristoranti', 4.2, 'Bologna', 'Pane a lievito madre, pasticceria e torte per le feste.'],
  ['Piatti Veloci Delivery', 'piattiveloci.example', 'ristoranti', 2.2, 'Milano', 'Consegna a domicilio da centinaia di ristoranti locali.'],
  ['Lumen Skincare', 'lumenskincare.example', 'salute', 4.4, 'Firenze', 'Skincare naturale, testata dermatologicamente.'],
  ['Centro Fisio Vetta', 'fisiovetta.example', 'salute', 4.9, 'Padova', 'Fisioterapia sportiva e riabilitazione.'],
  ['Farmacia Vitale Online', 'farmaciavitale.example', 'salute', 3.0, 'Palermo', 'Farmacia online con consegna a domicilio.'],
  ['Gearhead Motors', 'gearheadmotors.example', 'auto', 3.5, 'Modena', 'Auto usate selezionate con 12 mesi di garanzia.'],
  ['Rotola Pneus', 'rotolapneus.example', 'auto', 4.3, 'Torino', 'Pneumatici montati a domicilio o nelle nostre officine.'],
  ['RoadReady Noleggi', 'roadready.example', 'auto', 2.5, 'Catania', 'Noleggio auto e furgoni in aeroporto e in centro città.'],
  ['Taskwise', 'taskwise.example', 'software', 4.5, 'Da remoto', 'Gestione progetti per piccoli team.'],
  ['CloudCrate Hosting', 'cloudcrate.example', 'software', 3.1, 'Milano', 'Hosting web gestito e domini.'],
  ['Inkpad Note', 'inkpad.example', 'software', 4.0, 'Da remoto', 'App per appunti sincronizzata su tutti i dispositivi.'],
  ['Pawsome Shop', 'pawsome.example', 'animali', 4.6, 'Torino', 'Cibo, giochi e accessori per animali con consegna mensile.'],
  ['Clinica Veterinaria Coda Felice', 'codafelice.example', 'animali', 4.2, 'Pisa', 'Clinica veterinaria con pronto soccorso notturno.'],
  ['Fido Assicura', 'fidoassicura.example', 'animali', 2.3, 'Roma', 'Polizze a vita per cani e gatti.'],
];

const FIRST = ['Alessandro', 'Giulia', 'Marco', 'Francesca', 'Luca', 'Chiara', 'Matteo', 'Sara', 'Davide', 'Elena', 'Andrea', 'Martina', 'Stefano', 'Valentina', 'Simone', 'Federica', 'Lorenzo', 'Alessia', 'Giorgio', 'Silvia', 'Paolo', 'Laura', 'Riccardo', 'Anna', 'Fabio', 'Elisa', 'Nicola', 'Sofia', 'Emanuele', 'Beatrice'];
const LAST = ['B.', 'C.', 'D.', 'F.', 'G.', 'L.', 'M.', 'N.', 'P.', 'R.', 'S.', 'T.', 'V.', 'Z.', 'A.'];
const COUNTRIES = ['IT', 'IT', 'IT', 'IT', 'IT', 'IT', 'IT', 'IT', 'CH', 'SM', 'FR', 'DE', 'ES', 'AT', 'BE'];

const TEMPLATES = {
  5: [
    ['Assolutamente fantastico', 'Non potrei essere più soddisfatto di {name}. Tutto è filato liscio dall\'inizio alla fine e il personale è stato disponibilissimo. Consigliatissimo.'],
    ['Cinque stelle senza esitazione', 'Veloci, cortesi ed esattamente come descritto. È la terza volta che mi affido a {name} e sono sempre stati eccellenti.'],
    ['Ha superato le mie aspettative', 'All\'inizio ero un po\' titubante, ma {name} ha reso tutto semplice. Comunicazione chiara e ottimo rapporto qualità-prezzo.'],
    ['I migliori del settore', 'Ho provato diverse alternative prima di trovare {name}. Nessuno si avvicina per qualità e assistenza clienti.'],
  ],
  4: [
    ['Molto bene nel complesso', 'Buona esperienza con {name}. C\'è stato un piccolo ritardo, ma mi hanno tenuto aggiornato e hanno risolto tutto in fretta.'],
    ['Seri e affidabili', '{name} ha mantenuto le promesse. Non è l\'opzione più economica, ma la qualità si paga. Ci tornerò.'],
    ['Cliente soddisfatto', 'Personale disponibile e prezzo onesto. Il sito potrebbe essere un po\' più semplice da usare, ma nessun vero problema.'],
  ],
  3: [
    ['Nella norma', 'Esperienza nella media con {name}. Niente è andato storto, ma niente mi ha colpito. L\'assistenza ha impiegato un po\' a rispondere.'],
    ['Sensazioni contrastanti', 'Alcune cose ottime, altre frustranti. {name} ha del potenziale ma deve essere più costante.'],
    ['Va bene, ma si può migliorare', 'Alla fine ho ottenuto ciò che mi serviva, anche se ci è voluto più tempo del previsto. La comunicazione potrebbe essere migliore.'],
  ],
  2: [
    ['Deludente', 'Mi aspettavo di più da {name}. Ho dovuto sollecitarli più volte prima di avere una risposta e il risultato è stato inferiore a quanto promesso.'],
    ['Non un granché', 'Risposte lente e assistenza poco utile. Alla fine il problema è stato risolto, ma probabilmente non tornerò.'],
  ],
  1: [
    ['Da evitare', 'Esperienza pessima con {name}. Nessuno si è preso la responsabilità e dopo settimane aspetto ancora il rimborso.'],
    ['Servizio scadente', 'Costi nascosti, nessuna scusa e la chat di assistenza si è chiusa da sola. Davvero frustrante.'],
    ['Darei zero stelle se potessi', 'Niente funzionava come descritto e l\'assistenza era impossibile da contattare. Risparmiatevi il fastidio.'],
  ],
};

const OWNER_REPLIES = {
  high: ['Grazie mille per le belle parole! Siamo felici che la tua esperienza sia stata positiva e speriamo di rivederti presto.', 'Grazie per aver dedicato del tempo a lasciare una recensione. Per tutto il team significa molto!'],
  low: ['Ci dispiace molto per la tua esperienza: non è lo standard che vogliamo offrire. Contatta il nostro servizio clienti indicando il numero di riferimento, così possiamo rimediare.', 'Grazie per il feedback sincero. Lo abbiamo condiviso con il team e vorremmo avere l\'occasione di risolvere. Contattaci direttamente.'],
};

function pickRating(rand, quality) {
  // sample around quality with some spread, skewed by polarity
  const r = quality + (rand() + rand() + rand() - 1.5) * 1.8;
  return Math.max(1, Math.min(5, Math.round(r)));
}

function seed(db) {
  const rand = mulberry32(42);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const now = Date.now();
  const DAY = 86400000;
  const iso = (t) => new Date(t).toISOString();

  db.exec('BEGIN');
  try {
    const insCat = db.prepare('INSERT INTO categories (slug, name, icon) VALUES (?, ?, ?)');
    const catIds = {};
    for (const [slug, name, icon] of CATEGORIES) catIds[slug] = Number(insCat.run(slug, name, icon).lastInsertRowid);

    const insUser = db.prepare('INSERT INTO users (name, email, password_hash, role, country, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    const demoHash = hashPassword('password123');

    const adminId = Number(insUser.run('Amministratore Candorly', 'admin@candorly.test', demoHash, 'admin', 'IT', iso(now - 500 * DAY)).lastInsertRowid);
    insUser.run('Utente Demo', 'demo@candorly.test', demoHash, 'user', 'IT', iso(now - 30 * DAY));

    const reviewerIds = [];
    for (let i = 0; i < 70; i++) {
      const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`;
      const id = insUser.run(name, `reviewer${i + 1}@candorly.test`, demoHash, 'user', pick(COUNTRIES), iso(now - (100 + rand() * 900) * DAY)).lastInsertRowid;
      reviewerIds.push(Number(id));
    }

    const insBiz = db.prepare('INSERT INTO businesses (slug, name, domain, category_id, description, location, claimed_by, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insReview = db.prepare('INSERT INTO reviews (business_id, user_id, rating, title, body, experience_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const insReply = db.prepare('INSERT INTO replies (review_id, user_id, body, created_at) VALUES (?, ?, ?, ?)');
    const insVote = db.prepare('INSERT OR IGNORE INTO votes (review_id, user_id) VALUES (?, ?)');

    BUSINESSES.forEach(([name, domain, cat, quality, location, description], idx) => {
      // every third business is claimed by an owner account using an email at its domain
      let ownerId = null;
      if (idx % 3 === 0) {
        ownerId = Number(insUser.run(`Team ${name}`, `owner@${domain}`, demoHash, 'user', 'IT', iso(now - 600 * DAY)).lastInsertRowid);
      }
      const slug = domain.replace(/\.example$/, '');
      const bizId = Number(insBiz.run(slug, name, domain, catIds[cat], description, location, ownerId, adminId, iso(now - 700 * DAY)).lastInsertRowid);

      const count = 6 + Math.floor(rand() * 22);
      const shuffled = [...reviewerIds].sort(() => rand() - 0.5).slice(0, count);
      for (const userId of shuffled) {
        const rating = pickRating(rand, quality);
        const [title, body] = pick(TEMPLATES[rating]);
        const created = now - Math.floor(rand() * 420) * DAY - Math.floor(rand() * DAY);
        const experienced = created - Math.floor(rand() * 14) * DAY;
        const reviewId = Number(insReview.run(bizId, userId, rating, title, body.replaceAll('{name}', name),
          iso(experienced).slice(0, 10), iso(created)).lastInsertRowid);

        if (ownerId && rand() < (rating <= 2 ? 0.85 : 0.4)) {
          insReply.run(reviewId, ownerId, pick(rating <= 2 ? OWNER_REPLIES.low : OWNER_REPLIES.high), iso(created + DAY));
        }
        const votes = Math.floor(rand() * rand() * 9);
        for (let v = 0; v < votes; v++) insVote.run(reviewId, pick(reviewerIds));
      }
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function open() {
  if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  if (db.prepare('SELECT COUNT(*) AS n FROM categories').get().n === 0) seed(db);
  return db;
}

module.exports = { open, hashPassword, verifyPassword };
