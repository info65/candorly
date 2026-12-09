'use strict';
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { open, hashPassword, verifyPassword } = require('./db');

const db = open();
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_DAYS = 30;

// CandorScore = Bayesian average: pulls businesses with few reviews toward a neutral prior,
// so one 5-star review does not outrank hundreds of 4.8s.
const PRIOR_N = 3;
const PRIOR_MEAN = 3.5;
const SCORE_SQL = `CASE WHEN COUNT(r.id) = 0 THEN NULL
  ELSE ROUND((SUM(r.rating) + ${PRIOR_N * PRIOR_MEAN}) * 1.0 / (COUNT(r.id) + ${PRIOR_N}), 1) END`;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '50kb' }));

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
  });
  next();
});

// ---------- helpers ----------
const nowIso = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function text(value, field, { min = 0, max = 1000, optional = false } = {}) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v && optional) return '';
  if (v.length < min) fail(400, min <= 1 ? `Il campo «${field}» è obbligatorio` : `Il campo «${field}» deve contenere almeno ${min} caratteri`);
  if (v.length > max) fail(400, `Il campo «${field}» può contenere al massimo ${max} caratteri`);
  return v;
}

function normalizeDomain(input) {
  let d = String(input || '').trim().toLowerCase();
  d = d.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) || d.length > 253) fail(400, 'Inserisci un sito web valido, es. esempio.it');
  return d;
}

function slugify(s) {
  return s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 60) || 'business';
}

function likeTerm(q) {
  return `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
}

function pageParams(query, size) {
  const page = Math.max(1, Math.min(1000, parseInt(query.page, 10) || 1));
  return { page, size, offset: (page - 1) * size };
}

const wrap = (fn) => (req, res, next) => {
  try {
    const out = fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (err) { next(err); }
};

// ---------- auth / sessions ----------
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore */ }
    }
  }
  return out;
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires.toISOString());
  res.cookie('sid', token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires, path: '/',
  });
}

app.use((req, _res, next) => {
  req.user = null;
  const token = parseCookies(req.headers.cookie).sid;
  if (token) {
    req.user = db.prepare(`SELECT u.id, u.name, u.email, u.role, u.country, u.created_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), nowIso()) || null;
  }
  next();
});

// Mutating API calls must be JSON: blocks cross-site HTML form posts (CSRF) on top of SameSite cookies.
app.use('/api', (req, _res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.is('application/json')) {
    return next(new HttpError(415, 'Richiesta non valida: atteso application/json'));
  }
  next();
});

const requireUser = (req) => req.user || fail(401, 'Devi prima accedere');
const requireAdmin = (req) => (requireUser(req).role === 'admin' ? req.user : fail(403, 'Riservato agli amministratori'));

// Tiny in-memory rate limiter for auth endpoints.
const attempts = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const entry = attempts.get(key) || { count: 0, reset: now + windowMs };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + windowMs; }
  entry.count++;
  attempts.set(key, entry);
  if (entry.count > max) fail(429, 'Troppi tentativi. Riprova tra qualche minuto.');
}

function publicUser(u) {
  return u && { id: u.id, name: u.name, email: u.email, role: u.role, country: u.country, createdAt: u.created_at,
    ownsBusinesses: db.prepare('SELECT slug, name FROM businesses WHERE claimed_by = ?').all(u.id) };
}

app.get('/api/me', wrap((req) => ({ user: publicUser(req.user) })));

app.post('/api/auth/signup', wrap((req, res) => {
  rateLimit(`signup:${req.ip}`, 10, 15 * 60000);
  const name = text(req.body.name, 'Nome', { min: 2, max: 60 });
  const email = text(req.body.email, 'Email', { min: 3, max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Inserisci un indirizzo email valido');
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (password.length < 8) fail(400, 'La password deve contenere almeno 8 caratteri');
  if (password.length > 200) fail(400, 'La password è troppo lunga');
  const country = text(req.body.country, 'Paese', { max: 2, optional: true }).toUpperCase();
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) fail(409, 'Esiste già un account con questa email');
  const id = Number(db.prepare('INSERT INTO users (name, email, password_hash, country, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, email, hashPassword(password), country, nowIso()).lastInsertRowid);
  createSession(res, id);
  res.status(201);
  return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) };
}));

app.post('/api/auth/login', wrap((req, res) => {
  rateLimit(`login:${req.ip}`, 20, 15 * 60000);
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) fail(401, 'Email o password non corretti');
  createSession(res, user.id);
  return { user: publicUser(user) };
}));

app.post('/api/auth/logout', wrap((req, res) => {
  const token = parseCookies(req.headers.cookie).sid;
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie('sid', { path: '/' });
  return { ok: true };
}));

// ---------- categories & businesses ----------
app.get('/api/categories', wrap(() => ({
  categories: db.prepare(`SELECT c.*, COUNT(b.id) AS business_count FROM categories c
    LEFT JOIN businesses b ON b.category_id = c.id GROUP BY c.id ORDER BY c.name`).all(),
})));

const BIZ_SELECT = `SELECT b.id, b.slug, b.name, b.domain, b.description, b.location, b.created_at,
  b.claimed_by IS NOT NULL AS claimed, c.slug AS category_slug, c.name AS category_name, c.icon AS category_icon,
  COUNT(r.id) AS review_count, ${SCORE_SQL} AS score
  FROM businesses b JOIN categories c ON c.id = b.category_id
  LEFT JOIN reviews r ON r.business_id = b.id AND r.status = 'published'`;

app.get('/api/businesses', wrap((req) => {
  const where = [];
  const params = [];
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q) {
    where.push("(b.name LIKE ? ESCAPE '\\' OR b.domain LIKE ? ESCAPE '\\' OR b.description LIKE ? ESCAPE '\\')");
    params.push(likeTerm(q), likeTerm(q), likeTerm(q));
  }
  if (req.query.category) { where.push('c.slug = ?'); params.push(String(req.query.category)); }
  const minRating = parseFloat(req.query.minRating);
  const having = Number.isFinite(minRating) && minRating > 0 ? `HAVING score >= ${Math.min(5, minRating)}` : '';
  const sorts = {
    relevance: 'review_count DESC, score DESC',
    score: 'score IS NULL, score DESC, review_count DESC',
    reviews: 'review_count DESC',
    newest: 'b.created_at DESC',
    name: 'b.name COLLATE NOCASE ASC',
  };
  const order = sorts[req.query.sort] || sorts.relevance;
  const { page, size, offset } = pageParams(req.query, 12);
  const base = `${BIZ_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} GROUP BY b.id ${having}`;
  const total = db.prepare(`SELECT COUNT(*) AS n FROM (${base})`).get(...params).n;
  const businesses = db.prepare(`${base} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, size, offset);
  return { businesses, total, page, pages: Math.max(1, Math.ceil(total / size)) };
}));

app.get('/api/suggest', wrap((req) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return { results: [] };
  return {
    results: db.prepare(`${BIZ_SELECT} WHERE b.name LIKE ? ESCAPE '\\' OR b.domain LIKE ? ESCAPE '\\'
      GROUP BY b.id ORDER BY review_count DESC LIMIT 6`).all(likeTerm(q), likeTerm(q)),
  };
}));

function getBusiness(slug) {
  return db.prepare(`${BIZ_SELECT} WHERE b.slug = ? GROUP BY b.id`).get(String(slug)) || fail(404, 'Azienda non trovata');
}

app.get('/api/businesses/:slug', wrap((req) => {
  const business = getBusiness(req.params.slug);
  const raw = db.prepare(`SELECT claimed_by FROM businesses WHERE id = ?`).get(business.id);
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of db.prepare(`SELECT rating, COUNT(*) AS n FROM reviews WHERE business_id = ? AND status = 'published' GROUP BY rating`).all(business.id)) {
    dist[row.rating] = row.n;
  }
  const neg = db.prepare(`SELECT COUNT(*) AS total, COUNT(rp.id) AS replied FROM reviews r LEFT JOIN replies rp ON rp.review_id = r.id
    WHERE r.business_id = ? AND r.status = 'published' AND r.rating <= 2`).get(business.id);
  const myReview = req.user
    ? db.prepare('SELECT id, rating, title, body, experience_date, status FROM reviews WHERE business_id = ? AND user_id = ?').get(business.id, req.user.id) || null
    : null;
  return {
    business: {
      ...business,
      distribution: dist,
      negativeReplyRate: neg.total ? Math.round((neg.replied / neg.total) * 100) : null,
      isOwner: !!req.user && raw.claimed_by === req.user.id,
    },
    myReview,
  };
}));

app.post('/api/businesses', wrap((req, res) => {
  const user = requireUser(req);
  rateLimit(`addbiz:${user.id}`, 10, 60 * 60000);
  const name = text(req.body.name, 'Nome dell\'azienda', { min: 2, max: 80 });
  const domain = normalizeDomain(req.body.domain);
  const category = db.prepare('SELECT id FROM categories WHERE slug = ?').get(String(req.body.category || '')) || fail(400, 'Scegli una categoria');
  const description = text(req.body.description, 'Descrizione', { max: 500, optional: true });
  const location = text(req.body.location, 'Località', { max: 80, optional: true });
  const existing = db.prepare('SELECT slug FROM businesses WHERE domain = ?').get(domain);
  if (existing) { res.status(409); return { error: 'Questa azienda è già presente su Candorly', slug: existing.slug }; }
  let slug = slugify(domain.replace(/\.[a-z]+$/, ''));
  for (let i = 2; db.prepare('SELECT 1 FROM businesses WHERE slug = ?').get(slug); i++) slug = `${slugify(domain)}-${i}`;
  db.prepare(`INSERT INTO businesses (slug, name, domain, category_id, description, location, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(slug, name, domain, category.id, description, location, user.id, nowIso());
  res.status(201);
  return { slug };
}));

// Claiming: the user's email must be at the business's domain (e.g. jane@acme.com claims acme.com).
app.post('/api/businesses/:slug/claim', wrap((req) => {
  const user = requireUser(req);
  const biz = db.prepare('SELECT id, domain, claimed_by FROM businesses WHERE slug = ?').get(req.params.slug) || fail(404, 'Azienda non trovata');
  if (biz.claimed_by === user.id) return { ok: true };
  if (biz.claimed_by) fail(409, 'Questa azienda è già stata rivendicata');
  const emailDomain = user.email.split('@')[1].toLowerCase();
  if (emailDomain !== biz.domain && !emailDomain.endsWith('.' + biz.domain)) {
    fail(403, `Per rivendicare questa azienda, accedi con un indirizzo email @${biz.domain}`);
  }
  db.prepare('UPDATE businesses SET claimed_by = ? WHERE id = ?').run(user.id, biz.id);
  return { ok: true };
}));

// ---------- reviews ----------
const REVIEW_SELECT = `SELECT r.id, r.business_id, r.user_id, r.rating, r.title, r.body, r.experience_date, r.status,
  r.created_at, r.updated_at, u.name AS user_name, u.country AS user_country,
  (SELECT COUNT(*) FROM reviews r2 WHERE r2.user_id = u.id AND r2.status = 'published') AS user_review_count,
  (SELECT COUNT(*) FROM votes v WHERE v.review_id = r.id) AS useful_count,
  EXISTS (SELECT 1 FROM votes v WHERE v.review_id = r.id AND v.user_id = ?) AS voted,
  EXISTS (SELECT 1 FROM reports rp WHERE rp.review_id = r.id AND rp.user_id = ?) AS reported,
  rep.body AS reply_body, rep.created_at AS reply_created_at, rep.updated_at AS reply_updated_at,
  b.name AS business_name, b.slug AS business_slug, b.domain AS business_domain
  FROM reviews r JOIN users u ON u.id = r.user_id JOIN businesses b ON b.id = r.business_id
  LEFT JOIN replies rep ON rep.review_id = r.id`;

function viewerArgs(req) {
  const id = req.user ? req.user.id : -1;
  return [id, id];
}

app.get('/api/businesses/:slug/reviews', wrap((req) => {
  const biz = db.prepare('SELECT id FROM businesses WHERE slug = ?').get(req.params.slug) || fail(404, 'Azienda non trovata');
  const where = ["r.business_id = ?", "r.status = 'published'"];
  const params = [biz.id];
  const stars = String(req.query.stars || '').split(',').map(Number).filter((n) => n >= 1 && n <= 5);
  if (stars.length) { where.push(`r.rating IN (${stars.map(() => '?').join(',')})`); params.push(...stars); }
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q) { where.push("(r.title LIKE ? ESCAPE '\\' OR r.body LIKE ? ESCAPE '\\')"); params.push(likeTerm(q), likeTerm(q)); }
  if (req.query.replied === '1') where.push('rep.id IS NOT NULL');
  const sorts = {
    recent: 'r.created_at DESC',
    useful: 'useful_count DESC, r.created_at DESC',
    highest: 'r.rating DESC, r.created_at DESC',
    lowest: 'r.rating ASC, r.created_at DESC',
  };
  const order = sorts[req.query.sort] || sorts.recent;
  const { page, size, offset } = pageParams(req.query, 10);
  const whereSql = 'WHERE ' + where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM reviews r LEFT JOIN replies rep ON rep.review_id = r.id ${whereSql}`).get(...params).n;
  const reviews = db.prepare(`${REVIEW_SELECT} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...viewerArgs(req), ...params, size, offset);
  return { reviews, total, page, pages: Math.max(1, Math.ceil(total / size)) };
}));

app.get('/api/reviews/recent', wrap((req) => ({
  reviews: db.prepare(`${REVIEW_SELECT} WHERE r.status = 'published' AND r.rating >= 4 ORDER BY r.created_at DESC LIMIT 8`).all(...viewerArgs(req)),
})));

function validateReview(body) {
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'Scegli una valutazione da 1 a 5 stelle');
  const title = text(body.title, 'Titolo', { min: 3, max: 100 });
  const reviewBody = text(body.body, 'Recensione', { min: 20, max: 4000 });
  const date = String(body.experienceDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) fail(400, 'Inserisci la data della tua esperienza');
  if (date > nowIso().slice(0, 10)) fail(400, 'La data dell\'esperienza non può essere nel futuro');
  return { rating, title, body: reviewBody, date };
}

// Create or update the current user's review of a business (one review per user per business).
app.post('/api/businesses/:slug/reviews', wrap((req, res) => {
  const user = requireUser(req);
  rateLimit(`review:${user.id}`, 30, 60 * 60000);
  const biz = db.prepare('SELECT id, claimed_by FROM businesses WHERE slug = ?').get(req.params.slug) || fail(404, 'Azienda non trovata');
  if (biz.claimed_by === user.id) fail(403, 'Non puoi recensire un\'azienda che gestisci');
  const v = validateReview(req.body);
  const existing = db.prepare('SELECT id FROM reviews WHERE business_id = ? AND user_id = ?').get(biz.id, user.id);
  if (existing) {
    db.prepare('UPDATE reviews SET rating = ?, title = ?, body = ?, experience_date = ?, updated_at = ? WHERE id = ?')
      .run(v.rating, v.title, v.body, v.date, nowIso(), existing.id);
    return { id: existing.id, updated: true };
  }
  const id = Number(db.prepare(`INSERT INTO reviews (business_id, user_id, rating, title, body, experience_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(biz.id, user.id, v.rating, v.title, v.body, v.date, nowIso()).lastInsertRowid);
  res.status(201);
  return { id, updated: false };
}));

function getReview(id) {
  return db.prepare(`SELECT r.*, b.claimed_by FROM reviews r JOIN businesses b ON b.id = r.business_id WHERE r.id = ?`).get(Number(id)) || fail(404, 'Recensione non trovata');
}

app.delete('/api/reviews/:id', wrap((req) => {
  const user = requireUser(req);
  const review = getReview(req.params.id);
  if (review.user_id !== user.id && user.role !== 'admin') fail(403, 'Puoi eliminare solo le tue recensioni');
  db.prepare('DELETE FROM reviews WHERE id = ?').run(review.id);
  return { ok: true };
}));

app.post('/api/reviews/:id/useful', wrap((req) => {
  const user = requireUser(req);
  const review = getReview(req.params.id);
  if (review.user_id === user.id) fail(400, 'Non puoi votare la tua recensione');
  const had = db.prepare('SELECT 1 FROM votes WHERE review_id = ? AND user_id = ?').get(review.id, user.id);
  if (had) db.prepare('DELETE FROM votes WHERE review_id = ? AND user_id = ?').run(review.id, user.id);
  else db.prepare('INSERT INTO votes (review_id, user_id) VALUES (?, ?)').run(review.id, user.id);
  const count = db.prepare('SELECT COUNT(*) AS n FROM votes WHERE review_id = ?').get(review.id).n;
  return { voted: !had, count };
}));

const REPORT_REASONS = ['Recensione falsa o a pagamento', 'Contenuti offensivi o illegali', 'Contiene dati personali', 'Non riguarda un\'esperienza reale', 'Spam o pubblicità', 'Altro'];

app.post('/api/reviews/:id/report', wrap((req) => {
  const user = requireUser(req);
  const review = getReview(req.params.id);
  const reason = REPORT_REASONS.includes(req.body.reason) ? req.body.reason : fail(400, 'Scegli un motivo');
  const details = text(req.body.details, 'Dettagli', { max: 1000, optional: true });
  db.prepare(`INSERT INTO reports (review_id, user_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (review_id, user_id) DO UPDATE SET reason = excluded.reason, details = excluded.details, resolved = 0`)
    .run(review.id, user.id, reason, details, nowIso());
  return { ok: true };
}));

// Business owner replies
app.put('/api/reviews/:id/reply', wrap((req) => {
  const user = requireUser(req);
  const review = getReview(req.params.id);
  if (review.claimed_by !== user.id) fail(403, 'Solo il titolare dell\'azienda può rispondere');
  const body = text(req.body.body, 'Risposta', { min: 2, max: 2000 });
  db.prepare(`INSERT INTO replies (review_id, user_id, body, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (review_id) DO UPDATE SET body = excluded.body, updated_at = excluded.created_at`)
    .run(review.id, user.id, body, nowIso());
  return { ok: true };
}));

app.delete('/api/reviews/:id/reply', wrap((req) => {
  const user = requireUser(req);
  const review = getReview(req.params.id);
  if (review.claimed_by !== user.id && user.role !== 'admin') fail(403, 'Solo il titolare dell\'azienda può eliminare questa risposta');
  db.prepare('DELETE FROM replies WHERE review_id = ?').run(review.id);
  return { ok: true };
}));

// ---------- users ----------
app.get('/api/users/:id', wrap((req) => {
  const user = db.prepare('SELECT id, name, country, created_at FROM users WHERE id = ?').get(Number(req.params.id)) || fail(404, 'Utente non trovato');
  const isSelf = req.user && req.user.id === user.id;
  const reviews = db.prepare(`${REVIEW_SELECT} WHERE r.user_id = ? ${isSelf ? '' : "AND r.status = 'published'"} ORDER BY r.created_at DESC LIMIT 100`)
    .all(...viewerArgs(req), user.id);
  const usefulTotal = db.prepare('SELECT COUNT(*) AS n FROM votes v JOIN reviews r ON r.id = v.review_id WHERE r.user_id = ?').get(user.id).n;
  return { user: { ...user, isSelf }, reviews, usefulTotal };
}));

// ---------- business dashboard ----------
app.get('/api/dashboard', wrap((req) => {
  const user = requireUser(req);
  const owned = db.prepare(`${BIZ_SELECT} WHERE b.claimed_by = ? GROUP BY b.id ORDER BY b.name`).all(user.id);
  return {
    businesses: owned.map((b) => {
      const last30 = db.prepare(`SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE business_id = ? AND status = 'published' AND created_at > ?`)
        .get(b.id, new Date(Date.now() - 30 * 86400000).toISOString());
      const replied = db.prepare(`SELECT COUNT(rep.id) AS n FROM reviews r LEFT JOIN replies rep ON rep.review_id = r.id WHERE r.business_id = ? AND r.status = 'published'`).get(b.id).n;
      const awaiting = db.prepare(`${REVIEW_SELECT} WHERE r.business_id = ? AND r.status = 'published' AND rep.id IS NULL ORDER BY r.rating ASC, r.created_at DESC LIMIT 20`)
        .all(...viewerArgs(req), b.id);
      return {
        ...b,
        last30Count: last30.n,
        last30Avg: last30.avg ? Math.round(last30.avg * 10) / 10 : null,
        replyRate: b.review_count ? Math.round((replied / b.review_count) * 100) : null,
        awaiting,
      };
    }),
  };
}));

// ---------- admin moderation ----------
app.get('/api/admin/reports', wrap((req) => {
  requireAdmin(req);
  const flagged = db.prepare(`${REVIEW_SELECT} WHERE r.id IN (SELECT review_id FROM reports WHERE resolved = 0) ORDER BY r.created_at DESC`).all(...viewerArgs(req));
  const reportsFor = db.prepare(`SELECT rp.id, rp.reason, rp.details, rp.created_at, u.name AS reporter
    FROM reports rp JOIN users u ON u.id = rp.user_id WHERE rp.review_id = ? AND rp.resolved = 0 ORDER BY rp.created_at`);
  const hidden = db.prepare(`${REVIEW_SELECT} WHERE r.status = 'hidden' ORDER BY r.created_at DESC LIMIT 50`).all(...viewerArgs(req));
  const stats = db.prepare(`SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM businesses) AS businesses,
    (SELECT COUNT(*) FROM reviews) AS reviews, (SELECT COUNT(*) FROM reports WHERE resolved = 0) AS open_reports`).get();
  return { flagged: flagged.map((r) => ({ ...r, reports: reportsFor.all(r.id) })), hidden, stats };
}));

app.post('/api/admin/reviews/:id/moderate', wrap((req) => {
  requireAdmin(req);
  const review = getReview(req.params.id);
  const action = req.body.action;
  if (action === 'hide') db.prepare("UPDATE reviews SET status = 'hidden' WHERE id = ?").run(review.id);
  else if (action === 'restore') db.prepare("UPDATE reviews SET status = 'published' WHERE id = ?").run(review.id);
  else if (action !== 'dismiss') fail(400, 'Azione sconosciuta');
  if (action !== 'restore') db.prepare('UPDATE reports SET resolved = 1 WHERE review_id = ?').run(review.id);
  return { ok: true };
}));

app.get('/api/meta', wrap(() => ({ reportReasons: REPORT_REASONS })));

// ---------- static & errors ----------
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Pagina non trovata')));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((err, _req, res, _next) => {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Si è verificato un errore' : err.message });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Candorly in esecuzione su http://localhost:${PORT}`));
}

module.exports = app;
