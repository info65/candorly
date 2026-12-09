'use strict';
process.env.DB_FILE = ':memory:';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');

let server, base;
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}

test('lists, filters and sorts businesses', async () => {
  const c = client();
  const all = await c('GET', '/api/businesses');
  assert.equal(all.data.total, 30);
  const top = await c('GET', '/api/businesses?sort=score&minRating=4');
  assert.ok(top.data.businesses.length > 0);
  assert.ok(top.data.businesses.every((b) => b.score >= 4));
  const scores = top.data.businesses.map((b) => b.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  const cat = await c('GET', '/api/businesses?category=pets');
  assert.equal(cat.data.total, 3);
  const q = await c('GET', '/api/businesses?q=' + encodeURIComponent('100%_'));
  assert.equal(q.status, 200);
});

test('signup, review, edit, one review per business, delete', async () => {
  const c = client();
  const signup = await c('POST', '/api/auth/signup', { name: 'Tester', email: 'tester@example.org', password: 'secret123' });
  assert.equal(signup.status, 201);
  const dup = await client()('POST', '/api/auth/signup', { name: 'Xavier', email: 'TESTER@example.org', password: 'secret123' });
  assert.equal(dup.status, 409);

  const bad = await c('POST', '/api/businesses/voltbay/reviews', { rating: 6, title: 'x', body: 'short', experienceDate: '2026-01-01' });
  assert.equal(bad.status, 400);
  const future = await c('POST', '/api/businesses/voltbay/reviews', { rating: 5, title: 'Great', body: 'A long enough review body text.', experienceDate: '2999-01-01' });
  assert.equal(future.status, 400);

  const before = (await c('GET', '/api/businesses/voltbay')).data.business.review_count;
  const created = await c('POST', '/api/businesses/voltbay/reviews', { rating: 5, title: 'Great shop', body: 'Fast delivery and well packed laptop.', experienceDate: '2026-01-01' });
  assert.equal(created.status, 201);
  const again = await c('POST', '/api/businesses/voltbay/reviews', { rating: 3, title: 'Changed my mind', body: 'The laptop developed a fault later.', experienceDate: '2026-01-01' });
  assert.equal(again.data.updated, true);
  const biz = await c('GET', '/api/businesses/voltbay');
  assert.equal(biz.data.business.review_count, before + 1);
  assert.equal(biz.data.myReview.rating, 3);

  const del = await c('DELETE', `/api/reviews/${created.data.id}`, {});
  assert.equal(del.status, 200);
});

test('auth required, CSRF guard, and cannot delete others reviews', async () => {
  const anon = client();
  assert.equal((await anon('POST', '/api/businesses/voltbay/reviews', {})).status, 401);
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=a' });
  assert.equal(res.status, 415);
  const c = client();
  await c('POST', '/api/auth/login', { email: 'demo@candorly.test', password: 'password123' });
  const someone = (await c('GET', '/api/businesses/voltbay/reviews')).data.reviews[0];
  assert.equal((await c('DELETE', `/api/reviews/${someone.id}`, {})).status, 403);
  assert.equal((await c('POST', '/api/auth/login', { email: 'demo@candorly.test', password: 'wrong' })).status, 401);
});

test('useful votes toggle and reports reach moderation', async () => {
  const c = client();
  await c('POST', '/api/auth/login', { email: 'demo@candorly.test', password: 'password123' });
  const review = (await c('GET', '/api/businesses/skynest/reviews')).data.reviews[0];
  const v1 = await c('POST', `/api/reviews/${review.id}/useful`, {});
  const v2 = await c('POST', `/api/reviews/${review.id}/useful`, {});
  assert.equal(v1.data.voted, !v2.data.voted);
  assert.equal((await c('POST', `/api/reviews/${review.id}/report`, { reason: 'nope' })).status, 400);
  assert.equal((await c('POST', `/api/reviews/${review.id}/report`, { reason: 'Spam or advertising' })).status, 200);
  assert.equal((await c('GET', '/api/admin/reports')).status, 403);

  const admin = client();
  await admin('POST', '/api/auth/login', { email: 'admin@candorly.test', password: 'password123' });
  const reports = await admin('GET', '/api/admin/reports');
  assert.ok(reports.data.flagged.some((r) => r.id === review.id));
  const countBefore = (await admin('GET', '/api/businesses/skynest')).data.business.review_count;
  await admin('POST', `/api/admin/reviews/${review.id}/moderate`, { action: 'hide' });
  assert.equal((await admin('GET', '/api/businesses/skynest')).data.business.review_count, countBefore - 1);
  await admin('POST', `/api/admin/reviews/${review.id}/moderate`, { action: 'restore' });
});

test('claiming requires matching email domain; owners reply but cannot self-review', async () => {
  const c = client();
  await c('POST', '/api/auth/signup', { name: 'Jo', email: 'jo@gmail.example', password: 'secret123' });
  const add = await c('POST', '/api/businesses', { name: 'Jo Shop', domain: 'https://www.joshop.example/about', category: 'fashion' });
  assert.equal(add.status, 201);
  const dupe = await c('POST', '/api/businesses', { name: 'Jo Shop 2', domain: 'joshop.example', category: 'fashion' });
  assert.equal(dupe.status, 409);
  assert.equal((await c('POST', `/api/businesses/${add.data.slug}/claim`, {})).status, 403);

  const owner = client();
  await owner('POST', '/api/auth/signup', { name: 'Jo Owner', email: 'jo@joshop.example', password: 'secret123' });
  assert.equal((await owner('POST', `/api/businesses/${add.data.slug}/claim`, {})).status, 200);
  assert.equal((await owner('POST', `/api/businesses/${add.data.slug}/reviews`, { rating: 5, title: 'Me', body: 'I love my own shop very much.', experienceDate: '2026-01-01' })).status, 403);

  const r = await c('POST', `/api/businesses/${add.data.slug}/reviews`, { rating: 2, title: 'Slow', body: 'Took three weeks to arrive.', experienceDate: '2026-01-01' });
  assert.equal((await c('PUT', `/api/reviews/${r.data.id}/reply`, { body: 'hi' })).status, 403);
  assert.equal((await owner('PUT', `/api/reviews/${r.data.id}/reply`, { body: 'Sorry, we will fix this.' })).status, 200);
  const dash = await owner('GET', '/api/dashboard');
  assert.equal(dash.data.businesses[0].replyRate, 100);
});
