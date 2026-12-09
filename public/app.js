'use strict';

/* =========================================================================
   Candorly – frontend single-page (nessun framework, nessuna build)
   ========================================================================= */

const appEl = document.getElementById('app');
const state = { me: null, categories: null, meta: null, lastPath: null };
const DEFAULT_TITLE = 'Candorly – Recensioni sincere da clienti reali';

// ---------- utilities ----------
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const enc = encodeURIComponent;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function api(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body || {});
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Richiesta non riuscita (${res.status})`);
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
  return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'adesso';
  if (diff >= 86400 * 60) return formatDate(iso);
  const units = [[86400 * 30, 'mese', 'mesi'], [86400, 'giorno', 'giorni'], [3600, 'ora', 'ore'], [60, 'minuto', 'minuti']];
  for (const [sec, one, many] of units) {
    if (diff >= sec) return `${plural(Math.floor(diff / sec), one, many)} fa`;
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

// ---------- stelle ----------
const STAR_COLORS = ['#c9c8d6', '#e5484d', '#f76b15', '#f2b200', '#73b84a', '#1f9d68'];
const STAR_PATH = 'M12 2.6l2.9 6.2 6.8.8-5 4.7 1.3 6.7L12 17.7l-6 3.3 1.3-6.7-5-4.7 6.8-.8z';
const RATING_LABELS = ['', 'Pessimo', 'Scarso', 'Nella media', 'Ottimo', 'Eccellente'];
const starsLabel = (n) => plural(n, 'stella', 'stelle');

function starColor(score) {
  if (!score) return STAR_COLORS[0];
  return STAR_COLORS[Math.max(1, Math.min(5, Math.round(score)))];
}

function scoreLabel(score) {
  if (score == null) return 'Ancora nessuna recensione';
  if (score >= 4.5) return 'Eccellente';
  if (score >= 3.8) return 'Ottimo';
  if (score >= 2.8) return 'Nella media';
  if (score >= 1.8) return 'Scarso';
  return 'Pessimo';
}

const fmtScore = (n) => n.toFixed(1).replace('.', ',');

function starRow(fill, size) {
  return Array.from({ length: 5 }, () =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${STAR_PATH}" fill="${fill}"/></svg>`).join('');
}

function stars(score, size = 20) {
  const rounded = score ? Math.round(score * 2) / 2 : 0;
  const pct = (rounded / 5) * 100;
  const label = score ? `Valutazione ${String(score).replace('.', ',')} su 5` : 'Non ancora valutata';
  return `<span class="stars" role="img" aria-label="${label}"><span class="stars-bg">${starRow('#dddce6', size)}</span><span class="stars-fg" style="width:${pct}%">${starRow(starColor(score), size)}</span></span>`;
}

// ---------- componenti condivisi ----------
function bizCard(b) {
  return `<a class="biz-card" href="#/business/${enc(b.slug)}">
    ${logo(b.name)}
    <div class="info">
      <div class="name">${h(b.name)}</div>
      <div class="domain">${h(b.domain)}${b.location ? ` · ${h(b.location)}` : ''}</div>
      <div class="rating-line">${stars(b.score, 18)}
        ${b.score != null ? `<span class="score">${fmtScore(b.score)}</span><span>${scoreLabel(b.score)}</span><span class="muted">· ${plural(b.review_count, 'recensione', 'recensioni')}</span>`
    : '<span class="muted">Ancora nessuna recensione</span>'}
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
           <div class="meta">${flag(r.user_country)} ${h(r.user_country)} · ${plural(r.user_review_count, 'recensione', 'recensioni')}</div>`}
      </div>
      ${r.status === 'hidden' ? '<span class="pill hidden-badge">Nascosta dai moderatori</span>' : ''}
    </div>
    <div class="review-top">
      ${stars(r.rating, 22)}
      <time datetime="${h(r.created_at)}" title="${h(formatDate(r.created_at))}">${timeAgo(r.created_at)}${r.updated_at ? ' · modificata' : ''}</time>
    </div>
    <h3>${h(r.title)}</h3>
    <p class="body">${h(r.body)}</p>
    <div class="exp"><strong>Data dell'esperienza:</strong> ${h(formatDate(r.experience_date))}</div>
    ${r.reply_body ? `<div class="reply">
      <div class="reply-head">${logo(replyName, 'logo-sm')}<strong>Risposta di ${h(replyName)}</strong><span class="muted">· ${timeAgo(r.reply_created_at)}</span></div>
      <p>${h(r.reply_body)}</p>
    </div>` : ''}
    <div class="review-actions">
      ${!isAuthor ? `<button class="btn-link ${r.voted ? 'active' : ''}" data-act="useful" aria-pressed="${r.voted ? 'true' : 'false'}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 10v11H3V10h4zm0 0l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/></svg>
        Utile<span class="count">${r.useful_count ? ` (${r.useful_count})` : ''}</span></button>`
    : `<span class="muted small">${r.useful_count === 1 ? '1 persona l\'ha trovata utile' : `${r.useful_count} persone l'hanno trovata utile`}</span>`}
      <span class="spacer"></span>
      ${canReply ? `<button class="btn-link" data-act="reply">${r.reply_body ? 'Modifica risposta' : 'Rispondi'}</button>` : ''}
      ${canReply && r.reply_body ? '<button class="btn-link" data-act="delete-reply">Elimina risposta</button>' : ''}
      ${isAuthor ? `<a class="btn-link" href="#/business/${enc(r.business_slug)}/write">Modifica</a><button class="btn-link" data-act="delete">Elimina</button>` : ''}
      ${!isAuthor && !admin ? `<button class="btn-link" data-act="report" ${r.reported ? 'disabled' : ''}>${r.reported ? 'Segnalata' : 'Segnala'}</button>` : ''}
    </div>
    <div class="reply-slot"></div>
  </article>`;
}

function pager(page, pages, attr = 'data-page') {
  if (pages <= 1) return '';
  return `<nav class="pager" aria-label="Paginazione">
    <button class="btn btn-ghost btn-sm" ${attr}="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Precedente</button>
    <span class="muted small">Pagina ${page} di ${pages}</span>
    <button class="btn btn-ghost btn-sm" ${attr}="${page + 1}" ${page >= pages ? 'disabled' : ''}>Successiva →</button>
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

function confirmDialog(title, message, confirmLabel = 'Conferma', danger = true) {
  return new Promise((resolve) => {
    modal(`<h2>${h(title)}</h2><p class="muted">${h(message)}</p>
      <div class="actions"><button class="btn btn-ghost" data-close>Annulla</button>
      <button class="btn ${danger ? 'btn-danger' : ''}" data-ok>${h(confirmLabel)}</button></div>`, (el, close) => {
      el.closest('.modal-backdrop').addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target.classList.contains('modal-backdrop')) resolve(false); });
      $('[data-ok]', el).addEventListener('click', () => { close(); resolve(true); });
    });
  });
}

function requireLogin(next) {
  if (state.me) return true;
  navigate(`/login?next=${enc(next || currentRoute().full)}`);
  toast('Accedi per continuare');
  return false;
}

// Suggerimenti automatici sul nome dell'azienda (home e pagina "scrivi una recensione").
function attachSuggest(input, box, hrefFor, onSubmit) {
  let active = -1;
  const paint = () => {
    $$('a', box).forEach((a, i) => a.classList.toggle('active', i === active));
  };
  const load = debounce(async () => {
    const q = input.value.trim();
    if (!q) { box.innerHTML = ''; return; }
    try {
      const { results } = await api('GET', `/api/suggest?q=${enc(q)}`);
      active = -1;
      box.innerHTML = results.map((b) => `<a href="#${hrefFor(b)}">${logo(b.name, 'logo-sm')}
        <span><strong>${h(b.name)}</strong><br><span class="muted small">${h(b.domain)}</span></span>
        <span class="s-meta">${b.score != null ? `${stars(b.score, 14)} ${fmtScore(b.score)}` : 'Nessuna recensione'}</span></a>`).join('')
        + (onSubmit ? `<a href="#/search?q=${enc(q)}">🔎 <span>Cerca tutti i risultati per “${h(q)}”</span></a>` : '');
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
}

async function getCategories() {
  if (!state.categories) state.categories = (await api('GET', '/api/categories')).categories;
  return state.categories;
}

const companiesCount = (n) => plural(n, 'azienda', 'aziende');

// ---------- header / menu ----------
function renderNav() {
  const el = $('#nav-user');
  const me = state.me;
  if (!me) {
    el.innerHTML = `<a href="#/login">Accedi</a><a class="btn btn-brand btn-sm" href="#/signup">Registrati</a>`;
    return;
  }
  el.innerHTML = `<div class="nav-menu">
    <button aria-haspopup="true" aria-expanded="false">${avatar(me.name)}<span>${h(me.name.split(' ')[0])}</span></button>
    <div class="dropdown" role="menu">
      <a href="#/user/${me.id}" role="menuitem">Le mie recensioni</a>
      <a href="#/dashboard" role="menuitem">Dashboard aziendale</a>
      ${me.role === 'admin' ? '<a href="#/admin" role="menuitem">Moderazione</a>' : ''}
      <button data-logout role="menuitem">Esci</button>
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
    toast('Sei uscito dal tuo account');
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
// Pagine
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
      <h1>Trova aziende di cui ti puoi <em>fidare</em>. Leggi le recensioni di persone come te.</h1>
      <p class="lead">Esperienze reali, scritte da clienti veri. Cerca un'azienda, leggi cosa ne pensano gli altri e poi racconta la tua.</p>
      <div class="search-xl">
        <form id="hero-search" role="search">
          <input name="q" placeholder="Cerca un'azienda o un sito web…" aria-label="Cerca un'azienda" autocomplete="off">
          <button class="btn btn-brand">Cerca</button>
        </form>
        <div class="suggest" id="hero-suggest"></div>
      </div>
      <div class="hero-stats">
        <div><strong>${totalBiz}</strong>aziende presenti</div>
        <div><strong>${cats.length}</strong>categorie</div>
        <div><strong>100%</strong>gratis per chi recensisce</div>
      </div>
    </div>
  </section>

  <section class="section container">
    <div class="section-head"><h2>Esplora le categorie</h2><a href="#/categories">Vedi tutte →</a></div>
    <div class="cat-grid">${cats.map((c) => `<a class="cat-tile" href="#/category/${enc(c.slug)}">
      <span class="icon">${h(c.icon)}</span><span class="name">${h(c.name)}</span>
      <span class="muted small">${companiesCount(c.business_count)}</span></a>`).join('')}</div>
  </section>

  <section class="section container">
    <div class="section-head"><h2>Recensioni recenti</h2></div>
    <div class="review-grid">${recent.reviews.map((r) => `<div class="mini-review">
      <div class="who">${avatar(r.user_name)}<div><a href="#/user/${r.user_id}"><strong>${h(r.user_name)}</strong></a><div class="muted small">${timeAgo(r.created_at)}</div></div></div>
      ${stars(r.rating, 18)}
      <strong>${h(r.title)}</strong>
      <div class="body">${h(r.body)}</div>
      <a class="biz" href="#/business/${enc(r.business_slug)}">${logo(r.business_name, 'logo-sm')}<span><strong>${h(r.business_name)}</strong><br><span class="muted small">${h(r.business_domain)}</span></span></a>
    </div>`).join('')}</div>
  </section>

  <section class="section container">
    <div class="section-head"><h2>Le aziende più apprezzate</h2><a href="#/search?sort=score">Vedi altre →</a></div>
    ${top.businesses.slice(0, 6).map(bizCard).join('')}
  </section>

  <section class="section container">
    <div class="cta-band">
      <div><h2>Hai un'azienda?</h2><p>Inserisci gratis la tua azienda, rispondi alle recensioni e conquista la fiducia dei tuoi clienti.</p></div>
      <a class="btn btn-light" href="#/add-business">Inserisci la tua azienda</a>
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
    <h1>Sfoglia per categoria</h1>
    <p class="muted">Confronta le migliori aziende di ogni categoria, ordinate per CandorScore.</p>
    <div class="cat-grid">${cats.map((c) => `<a class="cat-tile" href="#/category/${enc(c.slug)}">
      <span class="icon">${h(c.icon)}</span><span class="name">${h(c.name)}</span>
      <span class="muted small">${companiesCount(c.business_count)}</span></a>`).join('')}</div>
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

  const title = cat ? `Le migliori in ${cat.name}` : q ? `Risultati per “${q}”` : 'Tutte le aziende';
  appEl.innerHTML = `<div class="container page">
    <div class="breadcrumbs"><a href="#/">Home</a> › ${cat ? `<a href="#/categories">Categorie</a> › ${h(cat.name)}` : 'Ricerca'}</div>
    <h1>${cat ? h(cat.icon) + ' ' : ''}${h(title)}</h1>
    <div class="search-layout">
      <aside class="filters card">
        <form id="filter-form">
          <div class="filter-group">
            <h3>Cerca</h3>
            <input class="input" name="q" value="${h(q)}" placeholder="Nome o sito dell'azienda">
          </div>
          <div class="filter-group">
            <h3>Categoria</h3>
            <select class="input" name="category">
              <option value="">Tutte le categorie</option>
              ${cats.map((c) => `<option value="${h(c.slug)}" ${c.slug === category ? 'selected' : ''}>${h(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="filter-group">
            <h3>CandorScore</h3>
            ${[['', 'Qualsiasi'], ['3', '3,0+'], ['4', '4,0+'], ['4.5', '4,5+']].map(([v, l]) => `<label class="radio-row">
              <input type="radio" name="minRating" value="${v}" ${String(minRating) === v ? 'checked' : ''}>
              ${v ? stars(Number(v), 14) : ''} ${l}</label>`).join('')}
          </div>
          <button class="btn" style="width:100%">Applica filtri</button>
        </form>
      </aside>
      <section>
        <div class="results-head">
          <span class="muted">${data.total === 1 ? '1 azienda trovata' : `${data.total} aziende trovate`}</span>
          <label class="small muted">Ordina per
            <select class="input" id="sort" style="width:auto;display:inline-block;padding:6px 10px;margin-left:6px">
              ${[['relevance', 'Più pertinenti'], ['score', 'CandorScore più alto'], ['reviews', 'Più recensioni'], ['newest', 'Più recenti'], ['name', 'Nome A–Z']]
    .map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
        </div>
        ${data.businesses.length ? data.businesses.map(bizCard).join('') : `<div class="card empty"><div class="big">🔍</div>
          <p>Nessuna azienda corrisponde alla ricerca.</p></div>`}
        ${pager(data.page, data.pages)}
        <div class="card" style="margin-top:20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <span>Non trovi l'azienda che cerchi?</span>
          <a class="btn btn-ghost btn-sm" href="#/add-business${q ? `?name=${enc(q)}` : ''}">Aggiungila a Candorly</a>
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
  document.title = `Recensioni di ${b.name} | Candorly`;

  appEl.innerHTML = `
  <section class="biz-hero">
    <div class="container">
      <div class="breadcrumbs"><a href="#/">Home</a> › <a href="#/category/${enc(b.category_slug)}">${h(b.category_name)}</a> › ${h(b.name)}</div>
      <div class="biz-hero-inner">
        ${logo(b.name, 'logo-xl')}
        <div class="title">
          <h1>${h(b.name)} ${b.claimed ? '<span class="pill pill-ok" title="Questa azienda ha verificato di essere titolare del profilo">✓ Profilo rivendicato</span>' : '<span class="pill">Profilo non rivendicato</span>'}</h1>
          <div class="muted">Recensioni <strong>${total}</strong> · ${h(scoreLabel(b.score))}</div>
          <div class="big-score">${stars(b.score, 30)} ${b.score != null ? `<span class="num">${fmtScore(b.score)}</span>` : ''}
            <a href="#/guidelines" class="small muted" title="Come viene calcolato il CandorScore">ⓘ CandorScore</a></div>
        </div>
        <div class="biz-actions">
          ${b.isOwner ? `<a class="btn" href="#/dashboard">Gestisci le recensioni</a>` : `<a class="btn btn-brand" href="#/business/${enc(b.slug)}/write">${myReview ? 'Modifica la tua recensione' : 'Scrivi una recensione'}</a>`}
          <a class="btn btn-ghost" href="https://${h(b.domain)}" target="_blank" rel="noopener noreferrer nofollow">Visita ${h(b.domain)} ↗</a>
        </div>
      </div>
    </div>
  </section>

  <div class="container page">
    <div class="biz-layout">
      <section>
        ${!b.isOwner && !myReview ? `<div class="write-prompt">${state.me ? avatar(state.me.name) : avatar('Tu')}
          <a href="#/business/${enc(b.slug)}/write"><strong>Scrivi una recensione</strong></a>
          <div class="prompt-stars">${[1, 2, 3, 4, 5].map((n) => `<a href="#/business/${enc(b.slug)}/write?rating=${n}" aria-label="Valuta ${starsLabel(n)}" title="${RATING_LABELS[n]}">
            <svg viewBox="0 0 24 24" width="26" height="26"><path d="${STAR_PATH}" fill="#dddce6"/></svg></a>`).join('')}</div>
        </div>` : ''}
        <div class="review-toolbar">
          <input class="input" id="rv-q" type="search" placeholder="Cerca nelle recensioni…" value="${h(filters.q)}">
          <select class="input" id="rv-sort" aria-label="Ordina le recensioni">
            ${[['recent', 'Più recenti'], ['useful', 'Più utili'], ['highest', 'Valutazione più alta'], ['lowest', 'Valutazione più bassa']]
    .map(([v, l]) => `<option value="${v}" ${v === filters.sort ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div id="reviews"><div class="loading">Caricamento delle recensioni…</div></div>
      </section>

      <aside class="sidebar">
        <div class="card">
          <h3>Distribuzione delle valutazioni</h3>
          <p class="muted small">Seleziona le stelle per filtrare le recensioni.</p>
          ${[5, 4, 3, 2, 1].map((n) => `<label class="dist-row">
            <input type="checkbox" value="${n}" class="star-filter" ${filters.stars.includes(String(n)) ? 'checked' : ''}>
            <span>${starsLabel(n)}</span>
            <span class="dist-bar"><span style="width:${pct(b.distribution[n])}%;background:${STAR_COLORS[n]}"></span></span>
            <span class="pct">${pct(b.distribution[n])}%</span>
          </label>`).join('')}
        </div>
        <div class="card">
          <h3>Informazioni su ${h(b.name)}</h3>
          ${b.description ? `<p>${h(b.description)}</p>` : '<p class="muted">Ancora nessuna descrizione.</p>'}
          <p class="small muted">${h(b.category_icon)} ${h(b.category_name)}${b.location ? `<br>📍 ${h(b.location)}` : ''}<br>🌐 ${h(b.domain)}</p>
          ${b.negativeReplyRate != null ? `<p class="small"><strong>Ha risposto al ${b.negativeReplyRate}%</strong> delle recensioni negative</p>` : ''}
        </div>
        ${!b.claimed ? `<div class="card">
          <h3>È la tua azienda?</h3>
          <p class="small muted">Rivendica questo profilo per rispondere alle recensioni e vedere le statistiche. Ti servirà un indirizzo email <strong>@${h(b.domain)}</strong>.</p>
          <button class="btn btn-ghost btn-sm" id="claim-btn">Rivendica il profilo</button>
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
    box.innerHTML = `${filtered ? `<p class="muted small">${data.total === 1 ? '1 recensione corrispondente' : `${data.total} recensioni corrispondenti`} · <button class="btn-link" id="clear-filters">Rimuovi filtri</button></p>` : ''}
      ${data.reviews.length ? data.reviews.map((r) => reviewCard(r, { canReply: b.isOwner })).join('')
    : `<div class="card empty"><div class="big">💬</div><p>${filtered ? 'Nessuna recensione corrisponde ai filtri.' : 'Ancora nessuna recensione. Scrivi tu la prima!'}</p></div>`}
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
      toast('Profilo rivendicato! Ora puoi rispondere alle recensioni.');
      router();
    } catch (err) { toast(err.message, 'error'); }
  });

  await loadReviews();
}

async function viewWriteStart() {
  appEl.innerHTML = `<div class="container page">
    <div class="medium" style="margin-top:0">
      <h1>Scrivi una recensione</h1>
      <p class="muted">Cerca l'azienda che vuoi recensire. La tua esperienza sincera aiuta gli altri a scegliere e le aziende a migliorare.</p>
      <div class="search-xl" style="max-width:none">
        <form id="write-search" role="search"><input name="q" placeholder="Cerca un'azienda o un sito web…" aria-label="Cerca un'azienda" autocomplete="off" autofocus>
        <button class="btn btn-brand">Cerca</button></form>
        <div class="suggest" id="write-suggest"></div>
      </div>
      <p class="small muted" style="margin-top:18px">Non la trovi? <a href="#/add-business">Aggiungi l'azienda a Candorly</a> e scrivi tu la prima recensione.</p>
      <h2 style="margin-top:36px">Aziende popolari</h2>
      <div id="popular"></div>
    </div>
  </div>`;
  const form = $('#write-search');
  attachSuggest(form.q, $('#write-suggest'), (b) => `/business/${enc(b.slug)}/write`, false);
  form.addEventListener('submit', (e) => { e.preventDefault(); navigate(`/search?q=${enc(form.q.value.trim())}`); });
  const { businesses } = await api('GET', '/api/businesses?sort=reviews');
  $('#popular').innerHTML = businesses.slice(0, 6).map((b) => `<a class="biz-card" href="#/business/${enc(b.slug)}/write">${logo(b.name)}
    <div class="info"><div class="name">${h(b.name)}</div><div class="domain">${h(b.domain)}</div></div>
    <span class="btn btn-ghost btn-sm">Recensisci</span></a>`).join('');
}

async function viewWrite({ params, query }) {
  if (!requireLogin()) return;
  const { business: b, myReview } = await api('GET', `/api/businesses/${enc(params.slug)}`);
  if (b.isOwner) {
    appEl.innerHTML = `<div class="container"><div class="card narrow empty"><div class="big">🙅</div>
      <h2>Gestisci questa azienda</h2><p>Per garantire recensioni imparziali, i titolari non possono recensire la propria azienda.</p>
      <a class="btn" href="#/business/${enc(b.slug)}">Torna a ${h(b.name)}</a></div></div>`;
    return;
  }
  let rating = myReview?.rating || Number(query.rating) || 0;
  const today = new Date().toISOString().slice(0, 10);

  appEl.innerHTML = `<div class="container page"><div class="medium" style="margin-top:0">
    <div class="card">
      <div class="biz-chip">${logo(b.name)}<div><strong>${h(b.name)}</strong><div class="muted small">${h(b.domain)}</div></div>
        <a class="small" style="margin-left:auto" href="#/business/${enc(b.slug)}">Torna alle recensioni</a></div>
      <h1 style="font-size:1.7rem">${myReview ? 'Modifica la tua recensione' : 'Valuta la tua esperienza recente'}</h1>
      ${myReview?.status === 'hidden' ? '<div class="form-error">Questa recensione è stata nascosta dai moderatori. Modificarla non la renderà di nuovo pubblica automaticamente.</div>' : ''}
      <form id="review-form" novalidate>
        <div class="form-error" id="form-error" role="alert"></div>
        <div class="field">
          <label id="rating-label">La tua valutazione</label>
          <div class="star-picker" role="radiogroup" aria-labelledby="rating-label">
            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" data-star="${n}" aria-label="${starsLabel(n)}: ${RATING_LABELS[n]}">
              <svg viewBox="0 0 24 24" width="40" height="40"><path d="${STAR_PATH}" fill="#dddce6"/></svg></button>`).join('')}
            <span class="label" id="star-label"></span>
          </div>
        </div>
        <div class="field">
          <label for="f-body">Raccontaci la tua esperienza</label>
          <textarea class="input" id="f-body" name="body" maxlength="4000" placeholder="Cosa ti è piaciuto e cosa no? In cosa è brava questa azienda e cosa potrebbe migliorare? Sii sincero, utile e costruttivo.">${h(myReview?.body || '')}</textarea>
          <div class="char-count" id="body-count"></div>
        </div>
        <div class="field">
          <label for="f-title">Dai un titolo alla tua recensione</label>
          <input class="input" id="f-title" name="title" maxlength="100" placeholder="Qual è la cosa più importante da sapere?" value="${h(myReview?.title || '')}">
        </div>
        <div class="field">
          <label for="f-date">Data dell'esperienza</label>
          <input class="input" id="f-date" name="experienceDate" type="date" max="${today}" value="${h(myReview?.experience_date || '')}" style="max-width:220px">
        </div>
        <ul class="tips muted">
          <li>Racconta solo la tua esperienza personale e reale.</li>
          <li>Non inserire dati personali come numeri di telefono o numeri d'ordine.</li>
          <li>Le recensioni che violano le nostre <a href="#/guidelines">linee guida</a> possono essere rimosse.</li>
        </ul>
        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px">
          <a class="btn btn-ghost" href="#/business/${enc(b.slug)}">Annulla</a>
          <button class="btn btn-brand" type="submit">${myReview ? 'Aggiorna la recensione' : 'Pubblica la recensione'}</button>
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
    $('#star-label').textContent = n ? RATING_LABELS[n] : 'Scegli una valutazione';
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
    const missing = 20 - len;
    c.textContent = len < 20 ? (missing === 1 ? 'Manca ancora 1 carattere' : `Mancano ancora ${missing} caratteri`) : `${len} / 4000`;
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
    if (!rating) { err.textContent = 'Scegli una valutazione in stelle.'; return; }
    const btn = $('button[type=submit]', f);
    btn.disabled = true;
    try {
      const res = await api('POST', `/api/businesses/${enc(b.slug)}/reviews`, payload);
      toast(res.updated ? 'La tua recensione è stata aggiornata.' : 'Grazie! La tua recensione è online.');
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
    <h1 style="font-size:1.8rem">${isLogin ? 'Bentornato' : 'Crea il tuo account'}</h1>
    <p class="muted">${isLogin ? 'Accedi per scrivere recensioni, votare e rispondere.' : 'Unisciti a Candorly per raccontare le tue esperienze. È gratis.'}</p>
    <form id="auth-form" novalidate>
      <div class="form-error" id="form-error" role="alert"></div>
      ${isLogin ? '' : `<div class="field"><label for="a-name">Nome visualizzato</label><input class="input" id="a-name" name="name" autocomplete="name" placeholder="es. Marco R." required></div>`}
      <div class="field"><label for="a-email">Email</label><input class="input" id="a-email" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="a-pw">Password</label><input class="input" id="a-pw" name="password" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required minlength="8">
        ${isLogin ? '' : '<div class="hint">Almeno 8 caratteri.</div>'}</div>
      ${isLogin ? '' : `<div class="field"><label for="a-country">Paese</label><select class="input" id="a-country" name="country">
        <option value="">Preferisco non dirlo</option>${['IT', 'CH', 'SM', 'VA', 'FR', 'DE', 'AT', 'ES', 'PT', 'BE', 'NL', 'GB', 'IE', 'US', 'CA', 'AU', 'SE', 'DK', 'PL']
    .map((c) => `<option value="${c}" ${c === 'IT' ? 'selected' : ''}>${flag(c)} ${c}</option>`).join('')}</select></div>`}
      <button class="btn btn-brand" style="width:100%">${isLogin ? 'Accedi' : 'Crea account'}</button>
    </form>
    <p class="small muted" style="margin-top:18px;text-align:center">${isLogin
    ? `Sei nuovo su Candorly? <a href="#/signup?next=${enc(next)}">Crea un account</a>`
    : `Hai già un account? <a href="#/login?next=${enc(next)}">Accedi</a>`}</p>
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
      toast(isLogin ? `Bentornato, ${user.name}!` : 'Benvenuto su Candorly!');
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
  const avg = reviews.length ? fmtScore(reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) : '–';
  appEl.innerHTML = `<div class="container page">
    <div class="profile-head">${avatar(user.name, 'avatar-lg')}
      <div><h1 style="margin:0">${h(user.name)}</h1>
      <div class="muted">${flag(user.country)} ${h(user.country)} · Iscritto dal ${formatDate(user.created_at)}</div></div>
    </div>
    <div class="stat-row">
      <div class="stat"><div class="k">Recensioni</div><div class="v">${reviews.length}</div></div>
      <div class="stat"><div class="k">Valutazione media data</div><div class="v">${avg}</div></div>
      <div class="stat"><div class="k">Voti «Utile» ricevuti</div><div class="v">${usefulTotal}</div></div>
    </div>
    <h2>${user.isSelf ? 'Le tue recensioni' : `Recensioni di ${h(user.name)}`}</h2>
    <div style="max-width:800px">
      ${reviews.length ? reviews.map((r) => reviewCard(r, { showBusiness: true })).join('')
    : `<div class="card empty"><div class="big">✍️</div><p>Ancora nessuna recensione.</p>${user.isSelf ? '<a class="btn btn-brand" href="#/write">Scrivi la tua prima recensione</a>' : ''}</div>`}
    </div>
  </div>`;
}

async function viewDashboard() {
  if (!requireLogin('/dashboard')) return;
  const { businesses } = await api('GET', '/api/dashboard');
  if (!businesses.length) {
    appEl.innerHTML = `<div class="container page"><div class="card medium">
      <h1>Dashboard aziendale</h1>
      <p>Non gestisci ancora nessuna azienda. Ecco come iniziare:</p>
      <ol class="prose">
        <li><strong>Trova la tua azienda</strong> su Candorly, oppure <a href="#/add-business">aggiungila</a> se non è ancora presente.</li>
        <li>Nella pagina della tua azienda, clicca <strong>«Rivendica il profilo»</strong>.</li>
        <li>Devi aver effettuato l'accesso con un indirizzo email del dominio della tua azienda (es. <code>tu@tuaazienda.it</code> per <code>tuaazienda.it</code>).</li>
      </ol>
      <p class="muted small">Una volta rivendicato il profilo, potrai rispondere pubblicamente alle recensioni e seguire l'andamento della tua valutazione.</p>
      <a class="btn" href="#/search">Trova la tua azienda</a>
    </div></div>`;
    return;
  }
  appEl.innerHTML = `<div class="container page">
    <h1>Dashboard aziendale</h1>
    ${businesses.map((b) => `<section class="card dash-biz">
      <div class="dash-biz-head">${logo(b.name)}<div class="grow"><h2 style="margin:0">${h(b.name)}</h2><span class="muted">${h(b.domain)}</span></div>
        <a class="btn btn-ghost btn-sm" href="#/business/${enc(b.slug)}">Vedi la pagina pubblica</a></div>
      <div class="stat-row">
        <div class="stat"><div class="k">CandorScore</div><div class="v">${b.score != null ? fmtScore(b.score) : '–'}</div>${stars(b.score, 14)}</div>
        <div class="stat"><div class="k">Recensioni totali</div><div class="v">${b.review_count}</div></div>
        <div class="stat"><div class="k">Ultimi 30 giorni</div><div class="v">${b.last30Count}</div><span class="small muted">${b.last30Avg != null ? `media ${fmtScore(b.last30Avg)}★` : 'nessuna nuova recensione'}</span></div>
        <div class="stat"><div class="k">Tasso di risposta</div><div class="v">${b.replyRate != null ? b.replyRate + '%' : '–'}</div></div>
      </div>
      <h3>In attesa di risposta (${b.awaiting.length}${b.awaiting.length === 20 ? '+' : ''})</h3>
      <p class="muted small">Prima le valutazioni più basse. Rispondere alle recensioni negative dimostra ai clienti che tieni a loro.</p>
      ${b.awaiting.length ? b.awaiting.map((r) => reviewCard(r, { canReply: true })).join('') : '<p class="muted">🎉 Hai risposto a tutte le recensioni.</p>'}
    </section>`).join('')}
  </div>`;
}

async function viewAdmin({ query }) {
  if (!requireLogin('/admin')) return;
  if (state.me.role !== 'admin') {
    appEl.innerHTML = '<div class="container"><div class="card narrow empty"><div class="big">🔒</div><h2>Solo per i moderatori</h2><p>Non hai accesso a questa pagina.</p></div></div>';
    return;
  }
  const tab = query.tab === 'hidden' ? 'hidden' : 'reported';
  const { flagged, hidden, stats } = await api('GET', '/api/admin/reports');
  const list = tab === 'hidden' ? hidden : flagged;
  appEl.innerHTML = `<div class="container page">
    <h1>Moderazione</h1>
    <div class="stat-row">
      <div class="stat"><div class="k">Utenti</div><div class="v">${stats.users}</div></div>
      <div class="stat"><div class="k">Aziende</div><div class="v">${stats.businesses}</div></div>
      <div class="stat"><div class="k">Recensioni</div><div class="v">${stats.reviews}</div></div>
      <div class="stat"><div class="k">Segnalazioni aperte</div><div class="v">${stats.open_reports}</div></div>
    </div>
    <div class="tabs">
      <button class="${tab === 'reported' ? 'active' : ''}" data-tab="reported">Segnalate (${flagged.length})</button>
      <button class="${tab === 'hidden' ? 'active' : ''}" data-tab="hidden">Nascoste (${hidden.length})</button>
    </div>
    <div style="max-width:820px">
      ${list.length ? list.map((r) => `${reviewCard(r, { showBusiness: true, admin: true })
    .replace('<div class="reply-slot"></div>', `
        ${r.reports ? `<div class="report-box"><strong>${plural(r.reports.length, 'segnalazione', 'segnalazioni')}</strong> · scritta da <a href="#/user/${r.user_id}">${h(r.user_name)}</a>
          <ul>${r.reports.map((p) => `<li><strong>${h(p.reason)}</strong>, segnalata da ${h(p.reporter)}${p.details ? `: “${h(p.details)}”` : ''} <span class="muted">(${timeAgo(p.created_at)})</span></li>`).join('')}</ul></div>` : ''}
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
          ${tab === 'hidden'
    ? `<button class="btn btn-sm" data-mod="restore" data-id="${r.id}">Ripristina</button>`
    : `<button class="btn btn-ghost btn-sm" data-mod="dismiss" data-id="${r.id}">Ignora le segnalazioni</button><button class="btn btn-danger btn-sm" data-mod="hide" data-id="${r.id}">Nascondi la recensione</button>`}
        </div><div class="reply-slot"></div>`)}`).join('')
    : `<div class="card empty"><div class="big">✅</div><p>${tab === 'hidden' ? 'Nessuna recensione nascosta.' : 'Nessuna segnalazione aperta. Tutto tranquillo.'}</p></div>`}
    </div>
  </div>`;
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => navigate(`/admin${b.dataset.tab === 'hidden' ? '?tab=hidden' : ''}`)));
  $$('[data-mod]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('POST', `/api/admin/reviews/${b.dataset.id}/moderate`, { action: b.dataset.mod });
      toast({ hide: 'Recensione nascosta', dismiss: 'Segnalazioni ignorate', restore: 'Recensione ripristinata' }[b.dataset.mod]);
      router();
    } catch (err) { toast(err.message, 'error'); }
  }));
}

async function viewAddBusiness({ query }) {
  if (!requireLogin()) return;
  const cats = await getCategories();
  appEl.innerHTML = `<div class="container page"><div class="card medium" style="margin-top:0">
    <h1>Aggiungi un'azienda</h1>
    <p class="muted">Non trovi un'azienda su Candorly? Aggiungila, così tu e gli altri potrete recensirla. Chiunque può aggiungere un'azienda; i titolari possono rivendicarla in seguito.</p>
    <form id="biz-form" novalidate>
      <div class="form-error" id="form-error" role="alert"></div>
      <div class="field"><label for="b-name">Nome dell'azienda</label><input class="input" id="b-name" name="name" value="${h(query.name || '')}" required maxlength="80"></div>
      <div class="field"><label for="b-domain">Sito web</label><input class="input" id="b-domain" name="domain" placeholder="esempio.it" required>
        <div class="hint">Usiamo il sito web per assicurarci che ogni azienda compaia una sola volta.</div></div>
      <div class="field"><label for="b-cat">Categoria</label><select class="input" id="b-cat" name="category" required>
        <option value="">Scegli una categoria…</option>${cats.map((c) => `<option value="${h(c.slug)}">${h(c.icon)} ${h(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="b-loc">Località <span class="muted">(facoltativa)</span></label><input class="input" id="b-loc" name="location" maxlength="80" placeholder="es. Milano"></div>
      <div class="field"><label for="b-desc">Breve descrizione <span class="muted">(facoltativa)</span></label><textarea class="input" id="b-desc" name="description" maxlength="500" style="min-height:90px"></textarea></div>
      <div style="display:flex;justify-content:flex-end;gap:10px"><a class="btn btn-ghost" href="#/">Annulla</a><button class="btn btn-brand">Aggiungi l'azienda</button></div>
    </form>
  </div></div>`;
  $('#biz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#form-error');
    err.textContent = '';
    try {
      const { slug } = await api('POST', '/api/businesses', Object.fromEntries(new FormData(e.target)));
      state.categories = null;
      toast('Azienda aggiunta! Scrivi tu la prima recensione.');
      navigate(`/business/${enc(slug)}`);
    } catch (ex) {
      if (ex.status === 409 && ex.data.slug) {
        err.innerHTML = `${h(ex.message)}. <a href="#/business/${enc(ex.data.slug)}">Vai alla sua pagina →</a>`;
      } else err.textContent = ex.message;
    }
  });
}

function viewGuidelines() {
  appEl.innerHTML = `<div class="container page"><div class="card medium prose" style="margin-top:0">
    <h1>Come funziona Candorly</h1>
    <p>Candorly è una piattaforma di recensioni aperta. Chiunque abbia un account può recensire qualsiasi azienda, e ogni azienda può rispondere pubblicamente.</p>
    <h2>Il CandorScore</h2>
    <p>Ogni azienda riceve un CandorScore da 1,0 a 5,0. È una <strong>media bayesiana</strong> di tutte le valutazioni pubblicate: al totale di ogni azienda aggiungiamo tre valutazioni «neutre» da 3,5 stelle, così un'azienda con una sola recensione da 5 stelle non supera un'azienda con centinaia di ottime recensioni. Più recensioni ha un'azienda, più il punteggio si avvicina alla sua media reale.</p>
    <ul>
      <li><strong>4,5–5,0</strong> Eccellente</li><li><strong>3,8–4,4</strong> Ottimo</li><li><strong>2,8–3,7</strong> Nella media</li><li><strong>1,8–2,7</strong> Scarso</li><li><strong>1,0–1,7</strong> Pessimo</li>
    </ul>
    <h2>Linee guida per le recensioni</h2>
    <ul>
      <li>Le recensioni devono basarsi su un'esperienza reale e personale.</li>
      <li>Una sola recensione per persona e per azienda. Puoi modificarla o eliminarla in qualsiasi momento.</li>
      <li>Niente incitamento all'odio, minacce, dati personali o pubblicità.</li>
      <li>I titolari non possono recensire la propria azienda, né pagare, eliminare o modificare le recensioni.</li>
    </ul>
    <h2>Segnalazioni e moderazione</h2>
    <p>Chiunque può segnalare una recensione che ritiene contraria a queste linee guida. I nostri moderatori esaminano ogni segnalazione e possono nascondere le recensioni che violano le regole. Le recensioni nascoste non contano più nel CandorScore.</p>
    <h2>Per le aziende</h2>
    <p>Rivendica il profilo della tua azienda accedendo con un indirizzo email del dominio aziendale. Le aziende con profilo rivendicato possono rispondere alle recensioni e vedere le statistiche nella dashboard aziendale.</p>
  </div></div>`;
}

// ---------- azioni sulle recensioni (event delegation) ----------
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
      if (await confirmDialog('Eliminare la tua recensione?', 'La recensione e l\'eventuale risposta verranno eliminate definitivamente.', 'Elimina')) {
        await api('DELETE', `/api/reviews/${id}`);
        toast('Recensione eliminata');
        router();
      }
    } else if (act === 'report') {
      if (!state.meta) state.meta = await api('GET', '/api/meta');
      modal(`<h2>Segnala questa recensione</h2><p class="muted small">Spiegaci perché pensi che questa recensione violi le nostre linee guida. I nostri moderatori la esamineranno.</p>
        <form id="report-form"><div class="form-error" role="alert"></div>
        ${state.meta.reportReasons.map((r, i) => `<label class="radio-row"><input type="radio" name="reason" value="${h(r)}" ${i === 0 ? 'checked' : ''}> ${h(r)}</label>`).join('')}
        <div class="field" style="margin-top:12px"><label for="rp-details">Dettagli <span class="muted">(facoltativi)</span></label>
        <textarea class="input" id="rp-details" name="details" maxlength="1000" style="min-height:80px"></textarea></div>
        <div class="actions"><button type="button" class="btn btn-ghost" data-close>Annulla</button><button class="btn btn-danger">Invia la segnalazione</button></div></form>`,
      (el, close) => {
        $('#report-form', el).addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api('POST', `/api/reviews/${id}/report`, Object.fromEntries(new FormData(ev.target)));
            close();
            btn.textContent = 'Segnalata';
            btn.disabled = true;
            toast('Grazie, i nostri moderatori la esamineranno.');
          } catch (err) { $('.form-error', el).textContent = err.message; }
        });
      });
    } else if (act === 'reply') {
      const slot = $('.reply-slot', card);
      if (slot.innerHTML) { slot.innerHTML = ''; return; }
      const existing = $('.reply p', card)?.textContent || '';
      slot.innerHTML = `<form class="reply-form"><label class="small" for="rf-${id}"><strong>Risposta pubblica</strong></label>
        <textarea class="input" id="rf-${id}" maxlength="2000" placeholder="Ringrazia chi ha scritto o spiega come risolverai il problema…">${h(existing)}</textarea>
        <div class="row"><button type="button" class="btn btn-ghost btn-sm" data-cancel>Annulla</button><button class="btn btn-sm">Pubblica la risposta</button></div></form>`;
      const form = $('form', slot);
      $('textarea', form).focus();
      $('[data-cancel]', form).addEventListener('click', () => { slot.innerHTML = ''; });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          await api('PUT', `/api/reviews/${id}/reply`, { body: $('textarea', form).value });
          toast('Risposta pubblicata');
          router();
        } catch (err) { toast(err.message, 'error'); }
      });
    } else if (act === 'delete-reply') {
      if (await confirmDialog('Eliminare la tua risposta?', 'La risposta verrà rimossa da questa recensione.', 'Elimina')) {
        await api('DELETE', `/api/reviews/${id}/reply`);
        toast('Risposta eliminata');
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

function notFound(message = 'Non abbiamo trovato questa pagina.', is404 = true) {
  appEl.innerHTML = `<div class="container"><div class="card narrow empty"><div class="big">${is404 ? '🧭' : '⚠️'}</div>
    <h2>${is404 ? 'Pagina non trovata' : 'Si è verificato un errore'}</h2><p>${h(message)}</p><a class="btn" href="#/">Torna alla home</a></div></div>`;
}

async function router() {
  const { path, query } = currentRoute();
  document.title = DEFAULT_TITLE;
  if (path !== state.lastPath) window.scrollTo(0, 0);
  state.lastPath = path;
  for (const [pattern, view] of routes) {
    const params = matchRoute(pattern, path);
    if (!params) continue;
    try {
      await view({ params, query });
    } catch (err) {
      notFound(err.message, err.status === 404);
    }
    return;
  }
  notFound();
}

window.addEventListener('hashchange', router);

(async function init() {
  $('#year').textContent = new Date().getFullYear();
  try { state.me = (await api('GET', '/api/me')).user; } catch { state.me = null; }
  renderNav();
  router();
})();
