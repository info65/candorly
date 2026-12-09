# Candorly

An open customer-review platform: people review businesses, businesses reply, moderators keep it fair.

## Run it

Requires Node.js 22.5+ (uses the built-in `node:sqlite`, so there are no native dependencies).

```bash
npm install
npm start          # http://localhost:3000  (PORT env var to change)
npm test           # API test suite
npm run reset-db   # wipe and re-seed the demo data on next start
```

The SQLite database is created and seeded automatically in `data/candorly.db` (override with `DB_FILE`).

## Demo accounts (password: `password123`)

| Role | Email |
|---|---|
| Reviewer | `demo@candorly.test` |
| Moderator / admin | `admin@candorly.test` |
| Business owner (Northwind Savings) | `owner@northwindsavings.example` |
| Business owner (others) | `owner@<domain>` for every 3rd seeded business |

## Features

**Consumers**
- Search with live autocomplete, browse 10 categories, filter by minimum score, sort by relevance / score / review count / newest / name
- Business profile: CandorScore, star rating, rating breakdown, about box, “replied to X% of negative reviews”
- Filter reviews by star level (tick the breakdown bars), full-text search in reviews, sort by recent / useful / highest / lowest, pagination
- Write a review: 1–5 star picker, title, text, date of experience. One review per company per person, which can be edited or deleted
- Mark reviews “Useful”, report reviews with a reason
- Public profile page with all of a user's reviews and stats
- Add a company that isn't listed yet (duplicates detected by website domain)

**Businesses**
- Claim a profile by logging in with an email at the company's domain (`you@acme.com` → `acme.com`)
- Dashboard: score, total reviews, last-30-day activity, reply rate, and a queue of reviews awaiting a reply (worst first)
- Public replies to reviews (edit/delete). Owners can't review their own business

**Moderation**
- Admin queue of reported reviews with all report reasons; hide, dismiss or restore
- Hidden reviews are excluded from the score

## CandorScore

A Bayesian average: `(sum of ratings + 3 × 3.5) / (number of reviews + 3)`. A company with a single 5★ review scores 3.9, not 5.0, so established companies with many great reviews rank highest.

## Tech & security

- Express + SQLite (`node:sqlite`), vanilla JS single-page frontend, no build step
- Passwords hashed with scrypt; sessions are random tokens stored hashed, in `HttpOnly` + `SameSite=Lax` cookies
- Mutating API calls must be `application/json` (CSRF guard); all SQL is parameterised; all user content is HTML-escaped; strict Content-Security-Policy
- Rate limits on login, signup, reviews and company creation

## Project layout

```
server.js        Express app and REST API
db.js            schema, password hashing, demo seed data
public/          index.html, app.js (router + views), styles.css
test/            API tests (node:test)
```
