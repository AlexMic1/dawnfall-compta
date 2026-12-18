// Fait tourner les 3 fichiers Apps Script ensemble, avec un faux Google (Sheet en mémoire, faux Discord).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fauxGoogle } = require('./faux-google.js');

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

test('la page et le serveur lisent les montants de la même façon', () => {
  const extraire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').match(/function lireMontant[\s\S]*?\n}/)[0];
  assert.equal(extraire('docs/app.js'), extraire('apps-script/Calcul.js'));
});
