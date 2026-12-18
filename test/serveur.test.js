// Fait tourner les 3 fichiers Apps Script ensemble, avec un faux Google (Sheet en mémoire, faux Discord).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fauxGoogle({ serveurs }) {
  const feuilles = {};
  const feuille = nom => {
    const cellules = []; // lignes de tableaux
    return {
      getLastRow: () => cellules.length,
      getMaxRows: () => 1000, getMaxColumns: () => 26,
      setFrozenRows() {},
      getRange: (ligne, col, n, m) => ({
        setValues(v) { v.forEach((l, i) => { cellules[ligne - 1 + i] = l.map(x => (typeof x === 'string' && x.startsWith("'") ? x.slice(1) : x)); }); return this; },
        getValues: () => cellules.slice(ligne - 1, ligne - 1 + n).map(l => l.slice(col - 1, col - 1 + m)),
        setFontWeight() { return this; }, setNumberFormat() { return this; },
      }),
      cellules,
    };
  };
  const props = {};
  let uuid = 0;
  const ctx = {
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => feuilles[n], insertSheet: n => (feuilles[n] = feuille(n)) }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...props }), getProperty: k => props[k] ?? null,
      setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; },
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
  ctx.appeler = (action, donnees, session) => vm.runInContext('doPost', ctx)({ postData: { contents: JSON.stringify({ action, donnees, session }) } });
  ctx.feuilles = feuilles;
  return ctx;
}

test('premier connecté = Admin fondateur, membre du serveur validé tout seul, les autres en attente', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const a = g.appeler('connexion', { code: 'A' });
  assert.equal(a.ok, true);
  assert.equal(a.data.etat.moi.statut, 'Admin');
  assert.equal(a.data.etat.moi.fondateur, true);
  const b = g.appeler('connexion', { code: 'B' });
  assert.equal(b.data.etat.moi.etat_acces, 'valide');
  // L'identifiant Discord (19 chiffres) est gardé tel quel, sans arrondi.
  assert.equal(g.feuilles.Membres.cellules[2][1], '1234567890123456789B');
});

test('hors serveur : en attente, ne voit rien', () => {
  const g = fauxGoogle({ serveurs: [] });
  g.appeler('connexion', { code: 'A' });
  const x = g.appeler('connexion', { code: 'X' });
  assert.equal(x.data.etat.moi.etat_acces, 'en_attente');
  const etat = g.appeler('etat', {}, x.data.session);
  assert.deepEqual(Object.keys(etat.data), ['moi']);
});

test('soirée complète à travers le serveur, données relues depuis le Sheet', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  const sb = g.appeler('connexion', { code: 'B' }).data.session;
  const ouvrir = g.appeler('ouvrirSoiree', { nom: '=1+1' }, sa);
  const sid = ouvrir.data.resultat.soiree_id;
  assert.equal(g.feuilles.Soirees.cellules[1][1], '=1+1'); // stocké comme texte (apostrophe consommée par Sheets)
  g.appeler('participer', { soiree_id: sid }, sb);
  const m = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  const achat = g.appeler('saisir', { client_id: 'c1', soiree_id: sid, type: 'achat', marchandise_id: m, quantite: 10, montant_total: 1000 }, sa);
  const lot = achat.data.resultat.lot_id;
  const vente = g.appeler('saisir', { client_id: 'c2', soiree_id: sid, type: 'vente', lot_id: lot, quantite: 10, montant_total: 3000 }, sb);
  assert.equal(vente.ok, true);
  const refus = g.appeler('saisir', { client_id: 'c3', soiree_id: sid, type: 'vente', lot_id: lot, quantite: 1, montant_total: 3 }, sb);
  assert.deepEqual([refus.ok, /stock/i.test(refus.erreur)], [false, true]);
  const etat = g.appeler('etat', {}, sa).data;
  const s = etat.soirees.find(x => x.id === sid);
  const [ida, idb] = etat.membres.map(x => x.id);
  assert.deepEqual(s.decompte.soldes, { [ida]: 2000, [idb]: -2000 });
  assert.ok(g.feuilles.Journal.cellules.length >= 6);
});

test('session inconnue refusée', () => {
  const g = fauxGoogle({ serveurs: [] });
  const r = g.appeler('etat', {}, 'faux');
  assert.equal(r.ok, false);
  assert.match(r.erreur, /Session/);
});
