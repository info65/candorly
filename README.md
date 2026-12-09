# Candorly

Piattaforma di recensioni aperta: le persone recensiscono le aziende, le aziende rispondono, i moderatori garantiscono la correttezza.

## Avvio

Richiede Node.js 22.5+ (usa il modulo integrato `node:sqlite`, quindi nessuna dipendenza nativa).

```bash
npm install
npm start          # http://localhost:3000  (variabile PORT per cambiarla)
npm test           # test delle API
npm run reset-db   # cancella e ricrea i dati dimostrativi al prossimo avvio
```

Il database SQLite viene creato e popolato automaticamente in `data/candorly.db` (modificabile con `DB_FILE`).

## Account dimostrativi (password: `password123`)

| Ruolo | Email |
|---|---|
| Utente | `demo@candorly.test` |
| Moderatore / amministratore | `admin@candorly.test` |
| Titolare d'azienda (Banca Tramontana) | `owner@bancatramontana.example` |
| Altri titolari | `owner@<dominio>` per un'azienda dimostrativa su tre |

## Funzionalità

**Utenti**
- Ricerca con suggerimenti in tempo reale, 10 categorie, filtro per punteggio minimo, ordinamento per pertinenza / punteggio / numero di recensioni / più recenti / nome
- Pagina azienda: CandorScore, stelle, distribuzione delle valutazioni, informazioni, «ha risposto al X% delle recensioni negative»
- Filtro delle recensioni per stelle, ricerca nel testo, ordinamento (più recenti / più utili / valutazione più alta / più bassa), paginazione
- Scrittura di una recensione: da 1 a 5 stelle, titolo, testo, data dell'esperienza. Una recensione per persona e per azienda, modificabile ed eliminabile
- Voto «Utile», segnalazione delle recensioni con motivazione
- Profilo pubblico con tutte le recensioni dell'utente
- Aggiunta di aziende non ancora presenti (duplicati riconosciuti dal dominio del sito)

**Aziende**
- Rivendicazione del profilo accedendo con un'email del dominio aziendale (`tu@azienda.it` → `azienda.it`)
- Dashboard: punteggio, recensioni totali, attività degli ultimi 30 giorni, tasso di risposta, elenco delle recensioni in attesa di risposta (prima le peggiori)
- Risposte pubbliche alle recensioni (modificabili ed eliminabili). I titolari non possono recensire la propria azienda

**Moderazione**
- Coda delle recensioni segnalate con tutti i motivi; possibilità di nascondere, ignorare o ripristinare
- Le recensioni nascoste non contano nel punteggio

## CandorScore

Media bayesiana: `(somma delle valutazioni + 3 × 3,5) / (numero di recensioni + 3)`. Un'azienda con una sola recensione da 5★ ottiene 3,9 e non 5,0, così le aziende con molte ottime recensioni restano in cima.

## Tecnologia e sicurezza

- Express + SQLite (`node:sqlite`), frontend single-page in JavaScript puro, nessuna build
- Password con hash scrypt; sessioni con token casuali salvati come hash, in cookie `HttpOnly` + `SameSite=Lax`
- Le chiamate API che modificano dati devono essere `application/json` (protezione CSRF); query SQL parametrizzate; contenuti degli utenti sempre resi sicuri (escape HTML); Content-Security-Policy restrittiva
- Limiti di frequenza su accesso, registrazione, recensioni e creazione di aziende

## Struttura

```
server.js        app Express e API REST
db.js            schema, hash delle password, dati dimostrativi
public/          index.html, app.js (router + pagine), styles.css
test/            test delle API (node:test)
```
