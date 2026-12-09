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
  ['banking', 'Banks & Finance', '🏦'],
  ['electronics', 'Electronics & Tech', '💻'],
  ['travel', 'Travel & Holidays', '✈️'],
  ['fashion', 'Fashion & Clothing', '👗'],
  ['home', 'Home & Garden', '🏡'],
  ['food', 'Food & Restaurants', '🍽️'],
  ['health', 'Health & Beauty', '💆'],
  ['auto', 'Cars & Vehicles', '🚗'],
  ['software', 'Software & Apps', '🧩'],
  ['pets', 'Pets & Animals', '🐾'],
];

// [name, domain, category, quality(1-5), location, description]
const BUSINESSES = [
  ['Northwind Savings', 'northwindsavings.example', 'banking', 4.4, 'London, UK', 'Online savings accounts and ISAs with no hidden fees.'],
  ['Copperleaf Bank', 'copperleafbank.example', 'banking', 2.4, 'Dublin, Ireland', 'Current accounts, mortgages and personal loans.'],
  ['Ledgerly Pay', 'ledgerlypay.example', 'banking', 3.6, 'Berlin, Germany', 'International money transfers at the real exchange rate.'],
  ['Voltbay', 'voltbay.example', 'electronics', 4.1, 'Manchester, UK', 'Laptops, phones and smart-home gear delivered next day.'],
  ['Pixelforge Store', 'pixelforge.example', 'electronics', 4.7, 'Amsterdam, Netherlands', 'Cameras, lenses and creator equipment.'],
  ['Circuit Corner', 'circuitcorner.example', 'electronics', 2.1, 'Leeds, UK', 'Refurbished electronics and spare parts.'],
  ['Wanderlane Trips', 'wanderlane.example', 'travel', 4.5, 'Lisbon, Portugal', 'Small-group tours and tailor-made holidays.'],
  ['SkyNest Flights', 'skynest.example', 'travel', 1.9, 'Madrid, Spain', 'Low-cost flight booking across Europe.'],
  ['Harbor & Hill Hotels', 'harborhill.example', 'travel', 3.9, 'Edinburgh, UK', 'Boutique hotels in coastal and highland towns.'],
  ['Thread Theory', 'threadtheory.example', 'fashion', 4.3, 'Paris, France', 'Sustainable basics made from organic cotton.'],
  ['Mossgrove Apparel', 'mossgrove.example', 'fashion', 3.2, 'Bristol, UK', 'Outdoor clothing for walkers and climbers.'],
  ['Kicks Depot', 'kicksdepot.example', 'fashion', 2.7, 'Milan, Italy', 'Trainers and streetwear from top brands.'],
  ['Oak & Ember Furniture', 'oakandember.example', 'home', 4.6, 'Copenhagen, Denmark', 'Handmade solid-wood furniture.'],
  ['GreenThumb Garden Co.', 'greenthumb.example', 'home', 4.0, 'Cardiff, UK', 'Plants, seeds and garden tools.'],
  ['Brightside Plumbing', 'brightsideplumbing.example', 'home', 3.4, 'Birmingham, UK', '24/7 emergency plumbing and boiler repair.'],
  ['Basil Street Kitchen', 'basilstreet.example', 'food', 4.8, 'Rome, Italy', 'Neighbourhood trattoria with fresh pasta daily.'],
  ['Crumb & Co. Bakery', 'crumbandco.example', 'food', 4.2, 'Vienna, Austria', 'Sourdough, pastries and celebration cakes.'],
  ['Speedy Plates Delivery', 'speedyplates.example', 'food', 2.2, 'Glasgow, UK', 'Food delivery from hundreds of local restaurants.'],
  ['Lumen Skincare', 'lumenskincare.example', 'health', 4.4, 'Stockholm, Sweden', 'Clean, dermatologist-tested skincare.'],
  ['Peak Physio Clinic', 'peakphysio.example', 'health', 4.9, 'Manchester, UK', 'Sports injury and rehabilitation clinic.'],
  ['Vital Pharmacy Online', 'vitalpharmacy.example', 'health', 3.0, 'Brussels, Belgium', 'Online pharmacy with prescription delivery.'],
  ['Gearhead Motors', 'gearheadmotors.example', 'auto', 3.5, 'Munich, Germany', 'Approved used cars with 12-month warranty.'],
  ['Rolling Tyre Co.', 'rollingtyre.example', 'auto', 4.3, 'Turin, Italy', 'Tyres fitted at home or at our garages.'],
  ['RoadReady Rentals', 'roadready.example', 'auto', 2.5, 'Nice, France', 'Car and van hire at airports and city centres.'],
  ['Taskwise', 'taskwise.example', 'software', 4.5, 'Remote', 'Project management for small teams.'],
  ['CloudCrate Hosting', 'cloudcrate.example', 'software', 3.1, 'Frankfurt, Germany', 'Managed web hosting and domains.'],
  ['Inkpad Notes', 'inkpad.example', 'software', 4.0, 'Remote', 'Note-taking app that syncs across devices.'],
  ['Pawsome Supplies', 'pawsome.example', 'pets', 4.6, 'Oxford, UK', 'Pet food, toys and accessories delivered monthly.'],
  ['Happy Tails Vet', 'happytailsvet.example', 'pets', 4.2, 'Brighton, UK', 'Friendly veterinary practice with out-of-hours care.'],
  ['Fetch Pet Insurance', 'fetchinsurance.example', 'pets', 2.3, 'Dublin, Ireland', 'Lifetime cover for cats and dogs.'],
];

const FIRST = ['Alex', 'Sam', 'Jordan', 'Priya', 'Mateo', 'Chloe', 'Liam', 'Aisha', 'Noah', 'Elena', 'Ravi', 'Grace', 'Tom', 'Sofia', 'Daniel', 'Yuki', 'Hannah', 'Omar', 'Lucia', 'Ben', 'Zara', 'Marco', 'Ella', 'Kofi', 'Isla', 'Leo', 'Mia', 'Finn', 'Nora', 'Ivan'];
const LAST = ['B.', 'C.', 'D.', 'F.', 'G.', 'H.', 'K.', 'L.', 'M.', 'N.', 'P.', 'R.', 'S.', 'T.', 'W.'];
const COUNTRIES = ['GB', 'IE', 'DE', 'FR', 'IT', 'ES', 'NL', 'PT', 'SE', 'DK', 'BE', 'AT', 'US', 'CA', 'AU'];

const TEMPLATES = {
  5: [
    ['Absolutely brilliant', 'Couldn\'t be happier with {name}. Everything was smooth from start to finish and the team went out of their way to help. Highly recommended.'],
    ['Five stars, no hesitation', 'Fast, friendly and exactly as described. This is my third time using {name} and they have been consistently excellent.'],
    ['Exceeded my expectations', 'I was a bit nervous at first but {name} made the whole process easy. Clear communication and great value for money.'],
    ['Best in the business', 'Tried a few alternatives before finding {name}. Nothing comes close for quality and customer care.'],
  ],
  4: [
    ['Very good overall', 'Good experience with {name}. Minor delay at one point, but they kept me informed and sorted everything out quickly.'],
    ['Solid and reliable', '{name} did what they promised. Not the cheapest option, but you get what you pay for. Would use again.'],
    ['Happy customer', 'Helpful staff and a decent price. The website could be a little easier to use, but no real complaints.'],
  ],
  3: [
    ['It was okay', 'Average experience with {name}. Nothing went badly wrong, but nothing stood out either. Customer service took a while to reply.'],
    ['Mixed feelings', 'Some parts were great and others were frustrating. {name} has potential but needs to work on consistency.'],
    ['Fine, but room to improve', 'Got what I needed in the end, though it took longer than advertised. Communication could be better.'],
  ],
  2: [
    ['Disappointing', 'Expected more from {name}. Had to chase them several times before getting an answer, and the result was below what was promised.'],
    ['Not great', 'Slow responses and an unhelpful support team. Eventually resolved, but I probably won\'t come back.'],
  ],
  1: [
    ['Avoid', 'Terrible experience with {name}. Nobody took responsibility and I\'m still waiting for my refund weeks later.'],
    ['Very poor service', 'Hidden charges, no apology and the support chat just closed on me. Really frustrating.'],
    ['Would give zero if I could', 'Nothing worked as described and customer service was impossible to reach. Save yourself the hassle.'],
  ],
};

const OWNER_REPLIES = {
  high: ['Thank you so much for the kind words! We\'re delighted you had a great experience and look forward to seeing you again.', 'Thanks for taking the time to leave a review. It means a lot to the whole team!'],
  low: ['We\'re sorry to hear about your experience. This isn\'t the standard we aim for. Please contact our support team with your reference number so we can put this right.', 'Thank you for the honest feedback. We\'ve shared this with the team and would love the chance to resolve it. Please get in touch with us directly.'],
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

    const adminId = Number(insUser.run('Candorly Admin', 'admin@candorly.test', demoHash, 'admin', 'GB', iso(now - 500 * DAY)).lastInsertRowid);
    insUser.run('Demo User', 'demo@candorly.test', demoHash, 'user', 'GB', iso(now - 30 * DAY));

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
        ownerId = Number(insUser.run(`${name} Team`, `owner@${domain}`, demoHash, 'user', 'GB', iso(now - 600 * DAY)).lastInsertRowid);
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
