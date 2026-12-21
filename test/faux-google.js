// Faux Google pour faire tourner le serveur Apps Script sous Node (tests et démo locale).
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fauxGoogle({ serveurs, sansCache = false }) {
  let ctx_cache;
  const feuilles = {};
  const feuille = nom => {
    const cellules = []; // lignes de tableaux
    const objet = {
      appels: 0,
      getLastRow: () => cellules.length,
      getLastColumn: () => Math.max(0, ...cellules.map(l => (l || []).length)),
      getMaxRows: () => 1000, getMaxColumns: () => 26,
      setFrozenRows() {},
      getDataRange() { return this.getRange(1, 1, cellules.length, this.getLastColumn()); },
      getRange: (ligne, col, n, m) => ({
        setValues(v) { objet.appels++; v.forEach((l, i) => { cellules[ligne - 1 + i] = l.map(x => (typeof x === 'string' && x.startsWith("'") ? x.slice(1) : x)); }); return this; },
        getValues: () => (objet.appels++, cellules).slice(ligne - 1, ligne - 1 + n).map(l => l.slice(col - 1, col - 1 + m)),
        setFontWeight() { return this; }, setNumberFormat() { return this; },
        clearContent() { objet.appels++; if (ligne - 1 + n >= cellules.length) cellules.length = ligne - 1; else for (let i = 0; i < n; i++) cellules[ligne - 1 + i] = []; return this; },
      }),
      cellules,
    };
    return objet;
  };
  const props = {};
  const cache = new Map(); // faux cache : pas d'expiration
  ctx_cache = cache;
  let uuid = 0;
  const ctx = {
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => feuilles[n], insertSheet: n => (feuilles[n] = feuille(n)) }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...props }), getProperty: k => props[k] ?? null,
      setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; },
    }) },
    CacheService: { getScriptCache: () => (sansCache ? null : {
      get: k => cache.get(k) ?? null, put: (k, v) => { cache.set(k, v); },
      getAll: ks => Object.fromEntries(ks.filter(k => cache.has(k)).map(k => [k, cache.get(k)])),
      putAll: o => { for (const [k, v] of Object.entries(o)) cache.set(k, v); },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: () => `${String(++uuid).padStart(8, "0")}-aaaa-bbbb` },
    UrlFetchApp: { fetch: (url, opt) => {
      const corps = url.endsWith('/token') ? { access_token: 'tok-' + opt.payload.code }
        : url.endsWith('/users/@me') ? { id: '1234567890123456789' + opt.headers.Authorization.slice(-1), username: 'joueur' + opt.headers.Authorization.slice(-1) }
          : serveurs;
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(corps) };
    } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
  };
  Object.assign(props, { DISCORD_CLIENT_ID: 'id', DISCORD_CLIENT_SECRET: 's', DISCORD_GUILD_ID: 'dawnfall', REDIRECT_URI: 'https://x' });
  vm.createContext(ctx);
  for (const f of ['Calcul.js', 'Domaine.js', 'Code.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script', f), 'utf8'), ctx, { filename: f });
  vm.runInContext('installer()', ctx);
  ctx.appeler = (action, donnees, session, extra = {}) => vm.runInContext('doPost', ctx)({ postData: { contents: JSON.stringify({ action, donnees, session, ...extra }) } });
  ctx.cache = ctx_cache;
  // Compte les appels au Sheet (lectures et écritures), pour les tests de réactivité.
  ctx.compter = () => { let n = 0; for (const f of Object.values(feuilles)) n += f.appels; return n; };
  ctx.feuilles = feuilles;
  return ctx;
}

module.exports = { fauxGoogle };
