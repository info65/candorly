'use strict';

/* =========================================================================
   Candorly – single-page frontend (no framework, no build step)
   ========================================================================= */

const appEl = document.getElementById('app');
const state = { me: null, categories: null, meta: null, lastPath: null };

// ---------- utilities ----------
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const enc = encodeURIComponent;

async function api(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body || {});
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let toastTimer;
function toast(msg, type = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3200);
}

function navigate(path) {
  if (location.hash === '#' + path) router();
  else location.hash = path;
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  const units = [[86400 * 30, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
  if (diff >= 86400 * 60) return formatDate(iso);
  for (const [sec, name] of units) {
    if (diff >= sec) { const n = Math.floor(diff / sec); return `${n} ${name}${n > 1 ? 's' : ''} ago`; }
  }
  return formatDate(iso);
}

function flag(cc) {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
}

function hue(str) {
  let x = 0;
  for (const ch of String(str)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return x % 360;
}

function initials(name) {
  return String(name).replace(/[^\p{L}\p{N}\s&]/gu, '').split(/\s+/).filter((w) => w && w !== '&').slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}

const logo = (name, cls = '') => `<span class="logo ${cls}" style="background:hsl(${hue(name)} 45% 42%)" aria-hidden="true">${h(initials(name))}</span>`;
const avatar = (name, cls = '') => `<span class="avatar ${cls}" style="background:hsl(${hue(name + 'u')} 50% 50%)" aria-hidden="true">${h(initials(name))}</span>`;

// ---------- stars ----------
const STAR_COLORS = ['#c9c8d6', '#e5484d', '#f76b15', '#f2b200', '#73b84a', '#1f9d68'];
const STAR_PATH = 'M12 2.6l2.9 6.2 6.8.8-5 4.7 1.3 6.7L12 17.7l-6 3.3 1.3-6.7-5-4.7 6.8-.8z';
const RATING_LABELS = ['', 'Bad', 'Poor', 'Average', 'Great', 'Excellent'];

function starColor(score) {
  if (!score) return STAR_COLORS[0];
  return STAR_COLORS[Math.max(1, Math.min(5, Math.round(score)))];
}

function scoreLabel(score) {
  if (score == null) return 'No reviews yet';
  if (score >= 4.5) return 'Excellent';
  if (score >= 3.8) return 'Great';
  if (score >= 2.8) return 'Average';
  if (score >= 1.8) return 'Poor';
  return 'Bad';
}

function starRow(fill, size) {
  return Array.from({ length: 5 }, () =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${STAR_PATH}" fill="${fill}"/></svg>`).join('');
}

function stars(score, size = 20) {
  const rounded = score ? Math.round(score * 2) / 2 : 0;
  const pct = (rounded / 5) * 100;
  const label = score ? `Rated ${score} out of 5` : 'Not rated yet';
  return `<span class="stars" role="img" aria-label="${label}"><span class="stars-bg">${starRow('#dddce6', size)}</span><span class="stars-fg" style="width:${pct}%">${starRow(starColor(score), size)}</span></span>`;
}

// ---------- shared components ----------
function bizCard(b) {
  return `<a class="biz-card" href="#/business/${enc(b.slug)}">
    ${logo(b.name)}
    <div class="info">
      <div class="name">${h(b.name)}</div>
      <div class="domain">${h(b.domain)}${b.location ? ` · ${h(b.location)}` : ''}</div>
      <div class="rating-line">${stars(b.score, 18)}
        ${b.score != null ? `<span class="score">${b.score.toFixed(1)}</span><span>${scoreLabel(b.score)}</span><span class="muted">· ${b.review_count} review${b.review_count === 1 ? '' : 's'}</span>`
    : '<span class="muted">No reviews yet</span>'}
      </div>
      ${b.description ? `<p class="desc">${h(b.description)}</p>` : ''}
    </div>
    <span class="pill">${h(b.category_icon)} ${h(b.category_name)}</span>
  </a>`;
}

function reviewCard(r, { showBusiness = false, canReply = false, admin = false } = {}) {
  const me = state.me;
  const isAuthor = me && me.id === r.user_id;
  const replyName = r.business_name;
  return `<article class="review" id="review-${r.id}" data-review="${r.id}">
    <div class="review-head">
      ${showBusiness ? logo(r.business_name, 'logo-sm') : avatar(r.user_name)}
      <div class="who">
        ${showBusiness
    ? `<a href="#/business/${enc(r.business_slug)}">${h(r.business_name)}</a><div class="meta">${h(r.business_domain)}</div>`
    : `<a href="#/user/${r.user_id}">${h(r.user_name)}</a>
           <div class="meta">${flag(r.user_country)} ${h(r.user_country)} · ${r.user_review_count} review${r.user_review_count === 1 ? '' : 's'}</div>`}
      </div>
      ${r.status === 'hidden' ? '<span class="pill hidden-badge">Hidden by moderators</span>' : ''}
    </div>
    <div class="review-top">
      ${stars(r.rating, 22)}
      <time datetime="${h(r.created_at)}" title="${h(formatDate(r.created_at))}">${timeAgo(r.created_at)}${r.updated_at ? ' · edited' : ''}</time>
    </div>
    <h3>${h(r.title)}</h3>
    <p class="body">${h(r.body)}</p>
    <div class="exp"><strong>Date of experience:</strong> ${h(formatDate(r.experience_date))}</div>
    ${r.reply_body ? `<div class="reply">
      <div class="reply-head">${logo(replyName, 'logo-sm')}<strong>Reply from ${h(replyName)}</strong><span class="muted">· ${timeAgo(r.reply_created_at)}</span></div>
      <p>${h(r.reply_body)}</p>
    </div>` : ''}
    <div class="review-actions">
      ${!isAuthor ? `<button class="btn-link ${r.voted ? 'active' : ''}" data-act="useful" aria-pressed="${r.voted ? 'true' : 'false'}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 10v11H3V10h4zm0 0l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/></svg>
        Useful<span class="count">${r.useful_count ? ` (${r.useful_count})` : ''}</span></button>`
    : `<span class="muted small">${r.useful_count} found this useful</span>`}
      <span class="spacer"></span>
      ${canReply ? `<button class="btn-link" data-act="reply">${r.reply_body ? 'Edit reply' : 'Reply'}</button>` : ''}
      ${canReply && r.reply_body ? '<button class="btn-link" data-act="delete-reply">Delete reply</button>' : ''}
      ${isAuthor ? `<a class="btn-link" href="#/business/${enc(r.business_slug)}/write">Edit</a><button class="btn-link" data-act="delete">Delete</button>` : ''}
      ${!isAuthor && !admin ? `<button class="btn-link" data-act="report" ${r.reported ? 'disabled' : ''}>${r.reported ? 'Reported' : 'Report'}</button>` : ''}
    </div>
    <div class="reply-slot"></div>
  </article>`;
}

function pager(page, pages, attr = 'data-page') {
  if (pages <= 1) return '';
  return `<nav class="pager" aria-label="Pagination">
    <button class="btn btn-ghost btn-sm" ${attr}="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Previous</button>
    <span class="muted small">Page ${page} of ${pages}</span>
    <button class="btn btn-ghost btn-sm" ${attr}="${page + 1}" ${page >= pages ? 'disabled' : ''}>Next →</button>
  </nav>`;
}

function modal(html, onMount) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(backdrop);
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop || e.target.closest('[data-close]')) close(); });
  onMount?.(backdrop.firstElementChild, close);
  $('input, select, textarea, button', backdrop)?.focus();
  return close;
}

function confirmDialog(title, message, confirmLabel = 'Confirm', danger = true) {
  return new Promise((resolve) => {
    modal(`<h2>${h(title)}</h2><p class="muted">${h(message)}</p>
      <div class="actions"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn ${danger ? 'btn-danger' : ''}" data-ok>${h(confirmLabel)}</button></div>`, (el, close) => {
      el.closest('.modal-backdrop').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target.classList.contains('modal-backdrop')) resolve(false); });
      $('[data-ok]', el).addEventListener('click', () => { close(); resolve(true); });
    });
  });
}

function requireLogin(next) {
  if (state.me) return true;
  navigate(`/login?next=${enc(next || currentRoute().full)}`);
  toast('Please log in to continue');
  return false;
}

// Business-name autocomplete used by the home and "write a review" pages.
function attachSuggest(input, box, hrefFor, onSubmit) {
  let items = [];
  let active = -1;
  const paint = () => {
    $$('a', box).forEach((a, i) => a.classList.toggle('active', i === active));
  };
  const load = debounce(async () => {
    const q = input.value.trim();
    if (!q) { box.innerHTML = ''; return; }
    try {
      const { results } = await api('GET', `/api/suggest?q=${enc(q)}`);
      items = results;
      active = -1;
      box.innerHTML = results.map((b) => `<a href="#${hrefFor(b)}">${logo(b.name, 'logo-sm')}
        <span><strong>${h(b.name)}</strong><br><span class="muted small">${h(b.domain)}</span></span>
        <span class="s-meta">${b.score != null ? `${stars(b.score, 14)} ${b.score.toFixed(1)}` : 'No reviews'}</span></a>`).join('')
        + (onSubmit ? `<a href="#/search?q=${enc(q)}">🔎 <span>Search all results for “${h(q)}”</span></a>` : '');
    } catch { box.innerHTML = ''; }
  }, 150);
  input.addEventListener('input', load);
  input.addEventListener('keydown', (e) => {
    const links = $$('a', box);
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(links.length - 1, active + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(-1, active - 1); paint(); }
    else if (e.key === 'Enter' && active >= 0 && links[active]) { e.preventDefault(); links[active].click(); }
    else if (e.key === 'Escape') { box.innerHTML = ''; }
  });
  document.addEventListener('click', (e) => { if (!box.contains(e.target) && e.target !== input) box.innerHTML = ''; });
  return () => items;
}

async function getCategories() {
  if (!state.categories) state.categories = (await api('GET', '/api/categories')).categories;
  return state.categories;
}

// ---------- header / nav ----------
function renderNav() {
  const el = $('#nav-user');
  const me = state.me;
  if (!me) {
    el.innerHTML = `<a href="#/login">Log in</a><a class="btn btn-brand btn-sm" href="#/signup">Sign up</a>`;
    return;
  }
  el.innerHTML = `<div class="nav-menu">
    <button aria-haspopup="true" aria-expanded="false">${avatar(me.name)}<span>${h(me.name.split(' ')[0])}</span></button>
    <div class="dropdown" role="menu">
      <a href="#/user/${me.id}" role="menuitem">My reviews</a>
      <a href="#/dashboard" role="menuitem">Business dashboard</a>
      ${me.role === 'admin' ? '<a href="#/admin" role="menuitem">Moderation</a>' : ''}
      <button data-logout role="menuitem">Log out</button>
    </div></div>`;
  const menu = $('.nav-menu', el);
  const btn = $('button', menu);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', () => menu.classList.remove('open'));
  $('[data-logout]', el).addEventListener('click', async () => {
    await api('POST', '/api/auth/logout');
    state.me = null;
    renderNav();
    toast('You have been logged out');
    navigate('/');
  });
}

$('#header-search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = e.target.q.value.trim();
  navigate(`/search${q ? `?q=${enc(q)}` : ''}`);
  e.target.q.blur();
});

// =========================================================================
// Views
// =========================================================================

async function viewHome() {
  const [cats, recent, top] = await Promise.all([
    getCategories(),
    api('GET', '/api/reviews/recent'),
    api('GET', '/api/businesses?sort=score&minRating=4'),
  ]);
  const totalBiz = cats.reduce((s, c) => s + c.business_count, 0);
  appEl.innerHTML = `
  <section class="hero">
    <div class="container">
      <h1>Find companies you can <em>trust</em>. Read reviews from people like you.</h1>
      <p class="lead">Real experiences, written by real customers. Search a company, read what others say, then share your own.</p>
      <div class="search-xl">
        <form id="hero-search" role="search">
          <input name="q" placeholder="Search a company or website…" aria-label="Search a company" autocomplete="off">
          <button class="btn btn-brand">Search</button>
        </form>
        <div class="suggest" id="hero-suggest"></div>
      </div>
      <div class="hero-stats">
        <div><strong>${totalBiz}</strong>companies listed</div>
        <div><strong>${cats.length}</strong>categories</div>
        <div><strong>100%</strong>free for reviewers</div>
      </div>
    </div>
  </section>

  <section class="section container">
    <div class="section-head"><h2>Explore categories</h2><a href="#/categories">See all →</a></div>
    <div class="cat-grid">${cats.map((c) => `<a class="cat-tile" href="#/category/${enc(c.slug)}">
      <span class="icon">${h(c.icon)}</span><span class="name">${h(c.name)}</span>
      <span class="muted small">${c.business_count} companies</span></a>`).join('')}</div>
  </section>

  <section class="section container">
    <div class="section-head"><h2>Recent reviews</h2></div>
    <div class="review-grid">${recent.reviews.map((r) => `<div class="mini-review">
      <div class="who">${avatar(r.user_name)}<div><a href="#/user/${r.user_id}"><strong>${h(r.user_name)}</strong></a><div class="muted small">${timeAgo(r.created_at)}</div></div></div>
      ${stars(r.rating, 18)}
      <strong>${h(r.title)}</strong>
      <div class="body">${h(r.body)}</div>
      <a class="biz" href="#/business/${enc(r.business_slug)}">${logo(r.business_name, 'logo-sm')}<span><strong>${h(r.business_name)}</strong><br><span class="muted small">${h(r.business_domain)}</span></span></a>
    </div>`).join('')}</div>
  </section>

  <section class="section container">
    <div class="section-head"><h2>Top-rated companies</h2><a href="#/search?sort=score">See more →</a></div>
    ${top.businesses.slice(0, 6).map(bizCard).join('')}
  </section>

  <section class="section container">
    <div class="cta-band">
      <div><h2>Are you a business?</h2><p>List your company for free, reply to reviews and build trust with your customers.</p></div>
      <a class="btn btn-light" href="#/add-business">List your business</a>
    </div>
  </section>`;

  const form = $('#hero-search');
  attachSuggest(form.q, $('#hero-suggest'), (b) => `/business/${enc(b.slug)}`, true);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = form.q.value.trim();
    navigate(`/search${q ? `?q=${enc(q)}` : ''}`);
  });
}

async function viewCategories() {
  const cats = await getCategories();
  appEl.innerHTML = `<div class="container page">
    <h1>Browse by category</h1>
    <p class="muted">Compare the best companies in every category, ranked by their CandorScore.</p>
    <div class="cat-grid">${cats.map((c) => `<a class="cat-tile" href="#/category/${enc(c.slug)}">
      <span class="icon">${h(c.icon)}</span><span class="name">${h(c.name)}</span>
      <span class="muted small">${c.business_count} companies</span></a>`).join('')}</div>
  </div>`;
}

async function viewSearch({ params, query }) {
  const cats = await getCategories();
  const category = params.slug || query.category || '';
  const cat = cats.find((c) => c.slug === category);
  const q = query.q || '';
  const sort = query.sort || (category && !q ? 'score' : 'relevance');
  const minRating = query.minRating || '';
  const page = Number(query.page) || 1;

  const qs = new URLSearchParams({ q, category, sort, minRating, page });
  const data = await api('GET', `/api/businesses?${qs}`);

  const go = (changes) => {
    const next = { q, sort, minRating, page: 1, ...changes };
    const p = new URLSearchParams(Object.entries(next).filter(([, v]) => v && v !== 1 && v !== '1'));
    navigate(`${category ? `/category/${enc(category)}` : '/search'}${p.toString() ? '?' + p : ''}`);
  };

  const title = cat ? `Best in ${cat.name}` : q ? `Results for “${q}”` : 'All companies';
  appEl.innerHTML = `<div class="container page">
    <div class="breadcrumbs"><a href="#/">Home</a> › ${cat ? `<a href="#/categories">Categories</a> › ${h(cat.name)}` : 'Search'}</div>
    <h1>${cat ? h(cat.icon) + ' ' : ''}${h(title)}</h1>
    <div class="search-layout">
      <aside class="filters card">
        <form id="filter-form">
          <div class="filter-group">
            <h3>Search</h3>
            <input class="input" name="q" value="${h(q)}" placeholder="Company name or website">
          </div>
          <div class="filter-group">
            <h3>Category</h3>
            <select class="input" name="category">
              <option value="">All categories</option>
              ${cats.map((c) => `<option value="${h(c.slug)}" ${c.slug === category ? 'selected' : ''}>${h(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="filter-group">
            <h3>CandorScore</h3>
            ${[['', 'Any'], ['3', '3.0+'], ['4', '4.0+'], ['4.5', '4.5+']].map(([v, l]) => `<label class="radio-row">
              <input type="radio" name="minRating" value="${v}" ${String(minRating) === v ? 'checked' : ''}>
              ${v ? stars(Number(v), 14) : ''} ${l}</label>`).join('')}
          </div>
          <button class="btn" style="width:100%">Apply filters</button>
        </form>
      </aside>
      <section>
        <div class="results-head">
          <span class="muted">${data.total} compan${data.total === 1 ? 'y' : 'ies'} found</span>
          <label class="small muted">Sort by
            <select class="input" id="sort" style="width:auto;display:inline-block;padding:6px 10px;margin-left:6px">
              ${[['relevance', 'Most relevant'], ['score', 'Highest CandorScore'], ['reviews', 'Most reviews'], ['newest', 'Newest'], ['name', 'Name A–Z']]
    .map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
        </div>
        ${data.businesses.length ? data.businesses.map(bizCard).join('') : `<div class="card empty"><div class="big">🔍</div>
          <p>No companies match your search.</p></div>`}
        ${pager(data.page, data.pages)}
        <div class="card" style="margin-top:20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <span>Can't find the company you're looking for?</span>
          <a class="btn btn-ghost btn-sm" href="#/add-business${q ? `?name=${enc(q)}` : ''}">Add it to Candorly</a>
        </div>
      </section>
    </div>
  </div>`;

  const form = $('#filter-form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const newCat = form.category.value;
    const p = new URLSearchParams(Object.entries({ q: form.q.value.trim(), sort, minRating: form.minRating.value }).filter(([, v]) => v));
    navigate(`${newCat ? `/category/${enc(newCat)}` : '/search'}${p.toString() ? '?' + p : ''}`);
  });
  $$('input[name=minRating]', form).forEach((r) => r.addEventListener('change', () => form.requestSubmit()));
  form.category.addEventListener('change', () => form.requestSubmit());
  $('#sort').addEventListener('change', (e) => go({ sort: e.target.value }));
  $$('[data-page]').forEach((b) => b.addEventListener('click', () => go({ page: Number(b.dataset.page) })));
}

async function viewBusiness({ params, query }) {
  const { business: b, myReview } = await api('GET', `/api/businesses/${enc(params.slug)}`);
  const total = b.review_count;
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  const filters = {
    stars: (query.stars || '').split(',').filter(Boolean),
    sort: query.sort || 'recent',
    q: query.q || '',
    page: Number(query.page) || 1,
  };
  document.title = `${b.name} reviews | Candorly`;

  appEl.innerHTML = `
  <section class="biz-hero">
    <div class="container">
      <div class="breadcrumbs"><a href="#/">Home</a> › <a href="#/category/${enc(b.category_slug)}">${h(b.category_name)}</a> › ${h(b.name)}</div>
      <div class="biz-hero-inner">
        ${logo(b.name, 'logo-xl')}
        <div class="title">
          <h1>${h(b.name)} ${b.claimed ? '<span class="pill pill-ok" title="This company has verified ownership of its profile">✓ Claimed profile</span>' : '<span class="pill">Unclaimed profile</span>'}</h1>
          <div class="muted">Reviews <strong>${total}</strong> · ${h(scoreLabel(b.score))}</div>
          <div class="big-score">${stars(b.score, 30)} ${b.score != null ? `<span class="num">${b.score.toFixed(1)}</span>` : ''}
            <a href="#/guidelines" class="small muted" title="How the CandorScore is calculated">ⓘ CandorScore</a></div>
        </div>
        <div class="biz-actions">
          ${b.isOwner ? `<a class="btn" href="#/dashboard">Manage reviews</a>` : `<a class="btn btn-brand" href="#/business/${enc(b.slug)}/write">${myReview ? 'Edit your review' : 'Write a review'}</a>`}
          <a class="btn btn-ghost" href="https://${h(b.domain)}" target="_blank" rel="noopener noreferrer nofollow">Visit ${h(b.domain)} ↗</a>
        </div>
      </div>
    </div>
  </section>

  <div class="container page">
    <div class="biz-layout">
      <section>
        ${!b.isOwner && !myReview ? `<div class="write-prompt">${state.me ? avatar(state.me.name) : avatar('You')}
          <a href="#/business/${enc(b.slug)}/write"><strong>Write a review</strong></a>
          <div class="prompt-stars">${[1, 2, 3, 4, 5].map((n) => `<a href="#/business/${enc(b.slug)}/write?rating=${n}" aria-label="Rate ${n} star${n > 1 ? 's' : ''}" title="${RATING_LABELS[n]}">
            <svg viewBox="0 0 24 24" width="26" height="26"><path d="${STAR_PATH}" fill="#dddce6"/></svg></a>`).join('')}</div>
        </div>` : ''}
        <div class="review-toolbar">
          <input class="input" id="rv-q" type="search" placeholder="Search reviews…" value="${h(filters.q)}">
          <select class="input" id="rv-sort" aria-label="Sort reviews">
            ${[['recent', 'Most recent'], ['useful', 'Most useful'], ['highest', 'Highest rated'], ['lowest', 'Lowest rated']]
    .map(([v, l]) => `<option value="${v}" ${v === filters.sort ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div id="reviews"><div class="loading">Loading reviews…</div></div>
      </section>

      <aside class="sidebar">
        <div class="card">
          <h3>Rating breakdown</h3>
          <p class="muted small">Tick stars to filter the reviews.</p>
          ${[5, 4, 3, 2, 1].map((n) => `<label class="dist-row">
            <input type="checkbox" value="${n}" class="star-filter" ${filters.stars.includes(String(n)) ? 'checked' : ''}>
            <span>${n}-star</span>
            <span class="dist-bar"><span style="width:${pct(b.distribution[n])}%;background:${STAR_COLORS[n]}"></span></span>
            <span class="pct">${pct(b.distribution[n])}%</span>
          </label>`).join('')}
        </div>
        <div class="card">
          <h3>About ${h(b.name)}</h3>
          ${b.description ? `<p>${h(b.description)}</p>` : '<p class="muted">No description yet.</p>'}
          <p class="small muted">${h(b.category_icon)} ${h(b.category_name)}${b.location ? `<br>📍 ${h(b.location)}` : ''}<br>🌐 ${h(b.domain)}</p>
          ${b.negativeReplyRate != null ? `<p class="small"><strong>Replied to ${b.negativeReplyRate}%</strong> of negative reviews</p>` : ''}
        </div>
        ${!b.claimed ? `<div class="card">
          <h3>Is this your company?</h3>
          <p class="small muted">Claim this profile to reply to reviews and see your stats. You'll need an email address at <strong>${h(b.domain)}</strong>.</p>
          <button class="btn btn-ghost btn-sm" id="claim-btn">Claim this profile</button>
        </div>` : ''}
      </aside>
    </div>
  </div>`;

  const syncUrl = () => {
    const p = new URLSearchParams();
    if (filters.stars.length) p.set('stars', filters.stars.join(','));
    if (filters.sort !== 'recent') p.set('sort', filters.sort);
    if (filters.q) p.set('q', filters.q);
    if (filters.page > 1) p.set('page', filters.page);
    history.replaceState(null, '', `#/business/${enc(b.slug)}${p.toString() ? '?' + p : ''}`);
  };

  const loadReviews = async () => {
    const box = $('#reviews');
    const p = new URLSearchParams({ stars: filters.stars.join(','), sort: filters.sort, q: filters.q, page: filters.page });
    const data = await api('GET', `/api/businesses/${enc(b.slug)}/reviews?${p}`);
    const filtered = filters.stars.length || filters.q;
    box.innerHTML = `${filtered ? `<p class="muted small">${data.total} matching review${data.total === 1 ? '' : 's'} · <button class="btn-link" id="clear-filters">Clear filters</button></p>` : ''}
      ${data.reviews.length ? data.reviews.map((r) => reviewCard(r, { canReply: b.isOwner })).join('')
    : `<div class="card empty"><div class="big">💬</div><p>${filtered ? 'No reviews match these filters.' : 'No reviews yet. Be the first to share your experience!'}</p></div>`}
      ${pager(data.page, data.pages)}`;
    $('#clear-filters')?.addEventListener('click', () => {
      filters.stars = []; filters.q = ''; filters.page = 1;
      $$('.star-filter').forEach((c) => { c.checked = false; });
      $('#rv-q').value = '';
      syncUrl(); loadReviews();
    });
    $$('[data-page]', box).forEach((btn) => btn.addEventListener('click', () => {
      filters.page = Number(btn.dataset.page);
      syncUrl(); loadReviews();
      $('.review-toolbar').scrollIntoView({ behavior: 'smooth' });
    }));
  };

  $$('.star-filter').forEach((c) => c.addEventListener('change', () => {
    filters.stars = $$('.star-filter').filter((x) => x.checked).map((x) => x.value);
    filters.page = 1;
    syncUrl(); loadReviews();
  }));
  $('#rv-sort').addEventListener('change', (e) => { filters.sort = e.target.value; filters.page = 1; syncUrl(); loadReviews(); });
  $('#rv-q').addEventListener('input', debounce((e) => { filters.q = e.target.value.trim(); filters.page = 1; syncUrl(); loadReviews(); }, 300));

  $('#claim-btn')?.addEventListener('click', async () => {
    if (!requireLogin()) return;
    try {
      await api('POST', `/api/businesses/${enc(b.slug)}/claim`);
      state.me = (await api('GET', '/api/me')).user;
      toast('Profile claimed! You can now reply to reviews.');
      router();
    } catch (err) { toast(err.message, 'error'); }
  });

  appEl.reloadReviews = loadReviews;
  await loadReviews();
}

async function viewWriteStart() {
  appEl.innerHTML = `<div class="container page">
    <div class="medium" style="margin-top:0">
      <h1>Write a review</h1>
      <p class="muted">Find the company you want to review. Your honest experience helps others choose and helps companies improve.</p>
      <div class="search-xl" style="max-width:none">
        <form id="write-search" role="search"><input name="q" placeholder="Search a company or website…" aria-label="Search a company" autocomplete="off" autofocus>
        <button class="btn btn-brand">Search</button></form>
        <div class="suggest" id="write-suggest"></div>
      </div>
      <p class="small muted" style="margin-top:18px">Can't find it? <a href="#/add-business">Add the company to Candorly</a> and be the first to review it.</p>
      <h2 style="margin-top:36px">Popular companies</h2>
      <div id="popular"></div>
    </div>
  </div>`;
  const form = $('#write-search');
  attachSuggest(form.q, $('#write-suggest'), (b) => `/business/${enc(b.slug)}/write`, false);
  form.addEventListener('submit', (e) => { e.preventDefault(); navigate(`/search?q=${enc(form.q.value.trim())}`); });
  const { businesses } = await api('GET', '/api/businesses?sort=reviews');
  $('#popular').innerHTML = businesses.slice(0, 6).map((b) => `<a class="biz-card" href="#/business/${enc(b.slug)}/write">${logo(b.name)}
    <div class="info"><div class="name">${h(b.name)}</div><div class="domain">${h(b.domain)}</div></div>
    <span class="btn btn-ghost btn-sm">Review</span></a>`).join('');
}

async function viewWrite({ params, query }) {
  if (!requireLogin()) return;
  const { business: b, myReview } = await api('GET', `/api/businesses/${enc(params.slug)}`);
  if (b.isOwner) {
    appEl.innerHTML = `<div class="container"><div class="card narrow empty"><div class="big">🙅</div>
      <h2>You manage this business</h2><p>To keep reviews fair, business owners can't review their own company.</p>
      <a class="btn" href="#/business/${enc(b.slug)}">Back to ${h(b.name)}</a></div></div>`;
    return;
  }
  let rating = myReview?.rating || Number(query.rating) || 0;
  const today = new Date().toISOString().slice(0, 10);

  appEl.innerHTML = `<div class="container page"><div class="medium" style="margin-top:0">
    <div class="card">
      <div class="biz-chip">${logo(b.name)}<div><strong>${h(b.name)}</strong><div class="muted small">${h(b.domain)}</div></div>
        <a class="small" style="margin-left:auto" href="#/business/${enc(b.slug)}">Back to reviews</a></div>
      <h1 style="font-size:1.7rem">${myReview ? 'Edit your review' : 'Rate your recent experience'}</h1>
      ${myReview?.status === 'hidden' ? '<div class="form-error">This review was hidden by moderators. Editing it will not make it public again automatically.</div>' : ''}
      <form id="review-form" novalidate>
        <div class="form-error" id="form-error" role="alert"></div>
        <div class="field">
          <label id="rating-label">Your rating</label>
          <div class="star-picker" role="radiogroup" aria-labelledby="rating-label">
            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" data-star="${n}" aria-label="${n} star${n > 1 ? 's' : ''}: ${RATING_LABELS[n]}">
              <svg viewBox="0 0 24 24" width="40" height="40"><path d="${STAR_PATH}" fill="#dddce6"/></svg></button>`).join('')}
            <span class="label" id="star-label"></span>
          </div>
        </div>
        <div class="field">
          <label for="f-body">Tell us more about your experience</label>
          <textarea class="input" id="f-body" name="body" maxlength="4000" placeholder="What did you like or dislike? What is this company doing well, or how can they improve? Be honest, helpful and constructive.">${h(myReview?.body || '')}</textarea>
          <div class="char-count" id="body-count"></div>
        </div>
        <div class="field">
          <label for="f-title">Give your review a title</label>
          <input class="input" id="f-title" name="title" maxlength="100" placeholder="What's important for people to know?" value="${h(myReview?.title || '')}">
        </div>
        <div class="field">
          <label for="f-date">Date of experience</label>
          <input class="input" id="f-date" name="experienceDate" type="date" max="${today}" value="${h(myReview?.experience_date || '')}" style="max-width:220px">
        </div>
        <ul class="tips muted">
          <li>Write about your own genuine experience only.</li>
          <li>Don't include personal details like phone numbers or order IDs.</li>
          <li>Reviews that break our <a href="#/guidelines">guidelines</a> may be removed.</li>
        </ul>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px">
          <a class="btn btn-ghost" href="#/business/${enc(b.slug)}">Cancel</a>
          <button class="btn btn-brand" type="submit">${myReview ? 'Update review' : 'Submit review'}</button>
        </div>
      </form>
    </div></div></div>`;

  const picker = $('.star-picker');
  const paint = (n) => {
    $$('[data-star]', picker).forEach((btn) => {
      const v = Number(btn.dataset.star);
      $('path', btn).setAttribute('fill', v <= n ? STAR_COLORS[n] : '#dddce6');
      btn.setAttribute('aria-checked', String(v === rating));
    });
    $('#star-label').textContent = n ? RATING_LABELS[n] : 'Select a rating';
  };
  $$('[data-star]', picker).forEach((btn) => {
    const n = Number(btn.dataset.star);
    btn.addEventListener('mouseenter', () => paint(n));
    btn.addEventListener('focus', () => paint(n));
    btn.addEventListener('click', () => { rating = n; paint(n); });
  });
  picker.addEventListener('mouseleave', () => paint(rating));
  paint(rating);

  const body = $('#f-body');
  const counter = () => {
    const len = body.value.trim().length;
    const c = $('#body-count');
    c.textContent = len < 20 ? `${20 - len} more characters needed` : `${len} / 4000`;
    c.classList.toggle('bad', len > 0 && len < 20);
  };
  body.addEventListener('input', counter);
  counter();

  $('#review-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('#form-error');
    err.textContent = '';
    const payload = { rating, title: f.title.value, body: f.body.value, experienceDate: f.experienceDate.value };
    if (!rating) { err.textContent = 'Please select a star rating.'; return; }
    const btn = $('button[type=submit]', f);
    btn.disabled = true;
    try {
      const res = await api('POST', `/api/businesses/${enc(b.slug)}/reviews`, payload);
      toast(res.updated ? 'Your review has been updated.' : 'Thanks! Your review is now live.');
      navigate(`/business/${enc(b.slug)}`);
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false;
      err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}

function authForm(mode, query) {
  const isLogin = mode === 'login';
  const next = query.next && query.next.startsWith('/') ? query.next : '/';
  appEl.innerHTML = `<div class="container"><div class="card narrow">
    <h1 style="font-size:1.8rem">${isLogin ? 'Welcome back' : 'Create your account'}</h1>
    <p class="muted">${isLogin ? 'Log in to write reviews, vote and reply.' : 'Join Candorly to share your experiences. It\'s free.'}</p>
    <form id="auth-form" novalidate>
      <div class="form-error" id="form-error" role="alert"></div>
      ${isLogin ? '' : `<div class="field"><label for="a-name">Display name</label><input class="input" id="a-name" name="name" autocomplete="name" placeholder="e.g. Alex B." required></div>`}
      <div class="field"><label for="a-email">Email</label><input class="input" id="a-email" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="a-pw">Password</label><input class="input" id="a-pw" name="password" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required minlength="8">
        ${isLogin ? '' : '<div class="hint">At least 8 characters.</div>'}</div>
      ${isLogin ? '' : `<div class="field"><label for="a-country">Country</label><select class="input" id="a-country" name="country">
        <option value="">Prefer not to say</option>${['GB', 'IE', 'US', 'CA', 'AU', 'DE', 'FR', 'IT', 'ES', 'NL', 'PT', 'BE', 'AT', 'SE', 'DK', 'NO', 'FI', 'PL', 'CH']
    .map((c) => `<option value="${c}">${flag(c)} ${c}</option>`).join('')}</select></div>`}
      <button class="btn btn-brand" style="width:100%">${isLogin ? 'Log in' : 'Create account'}</button>
    </form>
    <p class="small muted" style="margin-top:18px;text-align:center">${isLogin
    ? `New to Candorly? <a href="#/signup?next=${enc(next)}">Create an account</a>`
    : `Already have an account? <a href="#/login?next=${enc(next)}">Log in</a>`}</p>
    ${isLogin ? '<p class="small muted" style="text-align:center">Demo: <code>demo@candorly.test</code> / <code>password123</code></p>' : ''}
  </div></div>`;

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('button', f);
    btn.disabled = true;
    $('#form-error').textContent = '';
    try {
      const payload = Object.fromEntries(new FormData(f));
      const { user } = await api('POST', `/api/auth/${isLogin ? 'login' : 'signup'}`, payload);
      state.me = user;
      renderNav();
      toast(isLogin ? `Welcome back, ${user.name}!` : 'Welcome to Candorly!');
      navigate(next);
    } catch (err) {
      $('#form-error').textContent = err.message;
      btn.disabled = false;
    }
  });
}

const viewLogin = ({ query }) => authForm('login', query);
const viewSignup = ({ query }) => authForm('signup', query);

async function viewUser({ params }) {
  const { user, reviews, usefulTotal } = await api('GET', `/api/users/${enc(params.id)}`);
  document.title = `${user.name} | Candorly`;
  const avg = reviews.length ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1) : '–';
  appEl.innerHTML = `<div class="container page">
    <div class="profile-head">${avatar(user.name, 'avatar-lg')}
      <div><h1 style="margin:0">${h(user.name)}</h1>
      <div class="muted">${flag(user.country)} ${h(user.country)} · Member since ${formatDate(user.created_at)}</div></div>
    </div>
    <div class="stat-row">
      <div class="stat"><div class="k">Reviews</div><div class="v">${reviews.length}</div></div>
      <div class="stat"><div class="k">Average rating given</div><div class="v">${avg}</div></div>
      <div class="stat"><div class="k">Useful votes received</div><div class="v">${usefulTotal}</div></div>
    </div>
    <h2>${user.isSelf ? 'Your reviews' : `Reviews by ${h(user.name)}`}</h2>
    <div style="max-width:800px">
      ${reviews.length ? reviews.map((r) => reviewCard(r, { showBusiness: true })).join('')
    : `<div class="card empty"><div class="big">✍️</div><p>No reviews yet.</p>${user.isSelf ? '<a class="btn btn-brand" href="#/write">Write your first review</a>' : ''}</div>`}
    </div>
  </div>`;
}

async function viewDashboard() {
  if (!requireLogin('/dashboard')) return;
  const { businesses } = await api('GET', '/api/dashboard');
  if (!businesses.length) {
    appEl.innerHTML = `<div class="container page"><div class="card medium">
      <h1>Business dashboard</h1>
      <p>You don't manage any businesses yet. Here's how to get started:</p>
      <ol class="prose">
        <li><strong>Find your company</strong> on Candorly, or <a href="#/add-business">add it</a> if it's not listed yet.</li>
        <li>On your company's page, click <strong>“Claim this profile”</strong>.</li>
        <li>You must be logged in with an email address at your company's domain (e.g. <code>you@yourcompany.com</code> for <code>yourcompany.com</code>).</li>
      </ol>
      <p class="muted small">Once claimed, you can reply publicly to reviews and track your rating over time.</p>
      <a class="btn" href="#/search">Find your company</a>
    </div></div>`;
    return;
  }
  appEl.innerHTML = `<div class="container page">
    <h1>Business dashboard</h1>
    ${businesses.map((b) => `<section class="card dash-biz">
      <div class="dash-biz-head">${logo(b.name)}<div class="grow"><h2 style="margin:0">${h(b.name)}</h2><span class="muted">${h(b.domain)}</span></div>
        <a class="btn btn-ghost btn-sm" href="#/business/${enc(b.slug)}">View public page</a></div>
      <div class="stat-row">
        <div class="stat"><div class="k">CandorScore</div><div class="v">${b.score != null ? b.score.toFixed(1) : '–'}</div>${stars(b.score, 14)}</div>
        <div class="stat"><div class="k">Total reviews</div><div class="v">${b.review_count}</div></div>
        <div class="stat"><div class="k">Last 30 days</div><div class="v">${b.last30Count}</div><span class="small muted">${b.last30Avg != null ? `avg ${b.last30Avg}★` : 'no new reviews'}</span></div>
        <div class="stat"><div class="k">Reply rate</div><div class="v">${b.replyRate != null ? b.replyRate + '%' : '–'}</div></div>
      </div>
      <h3>Awaiting your reply (${b.awaiting.length}${b.awaiting.length === 20 ? '+' : ''})</h3>
      <p class="muted small">Lowest ratings first. Replying to negative reviews shows customers you care.</p>
      ${b.awaiting.length ? b.awaiting.map((r) => reviewCard(r, { canReply: true })).join('') : '<p class="muted">🎉 You\'re all caught up.</p>'}
    </section>`).join('')}
  </div>`;
}

async function viewAdmin({ query }) {
  if (!requireLogin('/admin')) return;
  if (state.me.role !== 'admin') {
    appEl.innerHTML = '<div class="container"><div class="card narrow empty"><div class="big">🔒</div><h2>Moderators only</h2><p>You don\'t have access to this page.</p></div></div>';
    return;
  }
  const tab = query.tab === 'hidden' ? 'hidden' : 'reported';
  const { flagged, hidden, stats } = await api('GET', '/api/admin/reports');
  const list = tab === 'hidden' ? hidden : flagged;
  appEl.innerHTML = `<div class="container page">
    <h1>Moderation</h1>
    <div class="stat-row">
      <div class="stat"><div class="k">Users</div><div class="v">${stats.users}</div></div>
      <div class="stat"><div class="k">Businesses</div><div class="v">${stats.businesses}</div></div>
      <div class="stat"><div class="k">Reviews</div><div class="v">${stats.reviews}</div></div>
      <div class="stat"><div class="k">Open reports</div><div class="v">${stats.open_reports}</div></div>
    </div>
    <div class="tabs">
      <button class="${tab === 'reported' ? 'active' : ''}" data-tab="reported">Reported (${flagged.length})</button>
      <button class="${tab === 'hidden' ? 'active' : ''}" data-tab="hidden">Hidden (${hidden.length})</button>
    </div>
    <div style="max-width:820px">
      ${list.length ? list.map((r) => `${reviewCard(r, { showBusiness: true, admin: true })
    .replace('<div class="reply-slot"></div>', `
        ${r.reports ? `<div class="report-box"><strong>${r.reports.length} report${r.reports.length > 1 ? 's' : ''}</strong> · written by <a href="#/user/${r.user_id}">${h(r.user_name)}</a>
          <ul>${r.reports.map((p) => `<li><strong>${h(p.reason)}</strong> by ${h(p.reporter)}${p.details ? `: “${h(p.details)}”` : ''} <span class="muted">(${timeAgo(p.created_at)})</span></li>`).join('')}</ul></div>` : ''}
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
          ${tab === 'hidden'
    ? `<button class="btn btn-sm" data-mod="restore" data-id="${r.id}">Restore</button>`
    : `<button class="btn btn-ghost btn-sm" data-mod="dismiss" data-id="${r.id}">Dismiss reports</button><button class="btn btn-danger btn-sm" data-mod="hide" data-id="${r.id}">Hide review</button>`}
        </div><div class="reply-slot"></div>`)}`).join('')
    : `<div class="card empty"><div class="big">✅</div><p>${tab === 'hidden' ? 'No hidden reviews.' : 'No open reports. Nice and quiet.'}</p></div>`}
    </div>
  </div>`;
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => navigate(`/admin${b.dataset.tab === 'hidden' ? '?tab=hidden' : ''}`)));
  $$('[data-mod]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('POST', `/api/admin/reviews/${b.dataset.id}/moderate`, { action: b.dataset.mod });
      toast({ hide: 'Review hidden', dismiss: 'Reports dismissed', restore: 'Review restored' }[b.dataset.mod]);
      router();
    } catch (err) { toast(err.message, 'error'); }
  }));
}

async function viewAddBusiness({ query }) {
  if (!requireLogin()) return;
  const cats = await getCategories();
  appEl.innerHTML = `<div class="container page"><div class="card medium" style="margin-top:0">
    <h1>Add a company</h1>
    <p class="muted">Can't find a company on Candorly? Add it so you and others can review it. Anyone can add a company; owners can claim it later.</p>
    <form id="biz-form" novalidate>
      <div class="form-error" id="form-error" role="alert"></div>
      <div class="field"><label for="b-name">Company name</label><input class="input" id="b-name" name="name" value="${h(query.name || '')}" required maxlength="80"></div>
      <div class="field"><label for="b-domain">Website</label><input class="input" id="b-domain" name="domain" placeholder="example.com" required>
        <div class="hint">We use the website to make sure each company is only listed once.</div></div>
      <div class="field"><label for="b-cat">Category</label><select class="input" id="b-cat" name="category" required>
        <option value="">Choose a category…</option>${cats.map((c) => `<option value="${h(c.slug)}">${h(c.icon)} ${h(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="b-loc">Location <span class="muted">(optional)</span></label><input class="input" id="b-loc" name="location" maxlength="80" placeholder="City, Country"></div>
      <div class="field"><label for="b-desc">Short description <span class="muted">(optional)</span></label><textarea class="input" id="b-desc" name="description" maxlength="500" style="min-height:90px"></textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:10px"><a class="btn btn-ghost" href="#/">Cancel</a><button class="btn btn-brand">Add company</button></div>
    </form>
  </div></div>`;
  $('#biz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#form-error');
    err.textContent = '';
    try {
      const { slug } = await api('POST', '/api/businesses', Object.fromEntries(new FormData(e.target)));
      state.categories = null;
      toast('Company added! Be the first to review it.');
      navigate(`/business/${enc(slug)}`);
    } catch (ex) {
      if (ex.status === 409 && ex.data.slug) {
        err.innerHTML = `${h(ex.message)}. <a href="#/business/${enc(ex.data.slug)}">Go to its page →</a>`;
      } else err.textContent = ex.message;
    }
  });
}

function viewGuidelines() {
  appEl.innerHTML = `<div class="container page"><div class="card medium prose" style="margin-top:0">
    <h1>How Candorly works</h1>
    <p>Candorly is an open review platform. Anyone with an account can review any company, and every company can respond publicly.</p>
    <h2>The CandorScore</h2>
    <p>Each company gets a CandorScore from 1.0 to 5.0. It is a <strong>Bayesian average</strong> of all published star ratings: we add three “neutral” 3.5-star ratings to every company's total, so a company with one 5-star review doesn't outrank a company with hundreds of excellent reviews. The more reviews a company has, the closer the score gets to its true average.</p>
    <ul>
      <li><strong>4.5–5.0</strong> Excellent</li><li><strong>3.8–4.4</strong> Great</li><li><strong>2.8–3.7</strong> Average</li><li><strong>1.8–2.7</strong> Poor</li><li><strong>1.0–1.7</strong> Bad</li>
    </ul>
    <h2>Review guidelines</h2>
    <ul>
      <li>Reviews must be based on a genuine, first-hand experience.</li>
      <li>One review per person per company. You can edit or delete it at any time.</li>
      <li>No hate speech, threats, personal information or advertising.</li>
      <li>Business owners can't review their own company, and can't pay for, delete or edit reviews.</li>
    </ul>
    <h2>Reporting & moderation</h2>
    <p>Anyone can report a review they believe breaks these guidelines. Our moderators review every report and can hide reviews that break the rules. Hidden reviews no longer count toward the CandorScore.</p>
    <h2>For businesses</h2>
    <p>Claim your company's profile by logging in with an email address at your company's domain. Claimed companies can reply to reviews and see their stats in the business dashboard.</p>
  </div></div>`;
}

// ---------- review actions (event delegation) ----------
appEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('[data-review]');
  const id = card.dataset.review;
  const act = btn.dataset.act;

  if (!requireLogin()) return;
  try {
    if (act === 'useful') {
      const { voted, count } = await api('POST', `/api/reviews/${id}/useful`);
      btn.classList.toggle('active', voted);
      btn.setAttribute('aria-pressed', String(voted));
      $('.count', btn).textContent = count ? ` (${count})` : '';
    } else if (act === 'delete') {
      if (await confirmDialog('Delete your review?', 'This permanently removes your review and any reply to it.', 'Delete')) {
        await api('DELETE', `/api/reviews/${id}`);
        toast('Review deleted');
        router();
      }
    } else if (act === 'report') {
      if (!state.meta) state.meta = await api('GET', '/api/meta');
      modal(`<h2>Report this review</h2><p class="muted small">Tell us why you think this review breaks our guidelines. Our moderators will take a look.</p>
        <form id="report-form"><div class="form-error" role="alert"></div>
        ${state.meta.reportReasons.map((r, i) => `<label class="radio-row"><input type="radio" name="reason" value="${h(r)}" ${i === 0 ? 'checked' : ''}> ${h(r)}</label>`).join('')}
        <div class="field" style="margin-top:12px"><label for="rp-details">Details <span class="muted">(optional)</span></label>
        <textarea class="input" id="rp-details" name="details" maxlength="1000" style="min-height:80px"></textarea></div>
        <div class="actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger">Send report</button></div></form>`,
      (el, close) => {
        $('#report-form', el).addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api('POST', `/api/reviews/${id}/report`, Object.fromEntries(new FormData(ev.target)));
            close();
            btn.textContent = 'Reported';
            btn.disabled = true;
            toast('Thanks, our moderators will review it.');
          } catch (err) { $('.form-error', el).textContent = err.message; }
        });
      });
    } else if (act === 'reply') {
      const slot = $('.reply-slot', card);
      if (slot.innerHTML) { slot.innerHTML = ''; return; }
      const existing = $('.reply p', card)?.textContent || '';
      slot.innerHTML = `<form class="reply-form"><label class="small" for="rf-${id}"><strong>Public reply</strong></label>
        <textarea class="input" id="rf-${id}" maxlength="2000" placeholder="Thank the reviewer or explain how you'll put things right…">${h(existing)}</textarea>
        <div class="row"><button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button><button class="btn btn-sm">Post reply</button></div></form>`;
      const form = $('form', slot);
      $('textarea', form).focus();
      $('[data-cancel]', form).addEventListener('click', () => { slot.innerHTML = ''; });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await api('PUT', `/api/reviews/${id}/reply`, { body: $('textarea', form).value });
          toast('Reply posted');
          router();
        } catch (err) { toast(err.message, 'error'); }
      });
    } else if (act === 'delete-reply') {
      if (await confirmDialog('Delete your reply?', 'The reply will be removed from this review.', 'Delete')) {
        await api('DELETE', `/api/reviews/${id}/reply`);
        toast('Reply deleted');
        router();
      }
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ---------- router ----------
const routes = [
  ['/', viewHome],
  ['/categories', viewCategories],
  ['/search', viewSearch],
  ['/category/:slug', viewSearch],
  ['/business/:slug', viewBusiness],
  ['/business/:slug/write', viewWrite],
  ['/write', viewWriteStart],
  ['/login', viewLogin],
  ['/signup', viewSignup],
  ['/user/:id', viewUser],
  ['/dashboard', viewDashboard],
  ['/admin', viewAdmin],
  ['/add-business', viewAddBusiness],
  ['/guidelines', viewGuidelines],
];

function currentRoute() {
  const raw = location.hash.slice(1) || '/';
  const i = raw.indexOf('?');
  const path = (i >= 0 ? raw.slice(0, i) : raw) || '/';
  const query = Object.fromEntries(new URLSearchParams(i >= 0 ? raw.slice(i + 1) : ''));
  return { path, query, full: raw };
}

function matchRoute(pattern, path) {
  const pp = pattern.split('/');
  const ap = path.split('/');
  if (pp.length !== ap.length) return null;
  const params = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(':')) {
      try { params[pp[i].slice(1)] = decodeURIComponent(ap[i]); } catch { return null; }
    } else if (pp[i] !== ap[i]) return null;
  }
  return params;
}

async function router() {
  const { path, query } = currentRoute();
  document.title = 'Candorly – Honest reviews from real customers';
  if (path !== state.lastPath) window.scrollTo(0, 0);
  state.lastPath = path;
  for (const [pattern, view] of routes) {
    const params = matchRoute(pattern, path);
    if (!params) continue;
    try {
      await view({ params, query });
    } catch (err) {
      appEl.innerHTML = `<div class="container"><div class="card narrow empty"><div class="big">${err.status === 404 ? '🧭' : '⚠️'}</div>
        <h2>${err.status === 404 ? 'Page not found' : 'Something went wrong'}</h2><p>${h(err.message)}</p><a class="btn" href="#/">Go home</a></div></div>`;
    }
    return;
  }
  appEl.innerHTML = `<div class="container"><div class="card narrow empty"><div class="big">🧭</div><h2>Page not found</h2>
    <p>We couldn't find that page.</p><a class="btn" href="#/">Go home</a></div></div>`;
}

window.addEventListener('hashchange', router);

(async function init() {
  $('#year').textContent = new Date().getFullYear();
  try { state.me = (await api('GET', '/api/me')).user; } catch { state.me = null; }
  renderNav();
  router();
})();
