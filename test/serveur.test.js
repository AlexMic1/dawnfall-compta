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

test('V2 : colonnes lisibles à côté des ids, mises à jour quand un pseudo change', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  const sid = g.appeler('ouvrirSoiree', { nom: 'S' }, sa).data.resultat.soiree_id;
  const m = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  g.appeler('saisir', { client_id: 'c1', soiree_id: sid, type: 'achat', marchandise_id: m, quantite: 10, montant_total: 1000 }, sa);
  const col = (onglet, nom) => g.feuilles[onglet].cellules[0].indexOf(nom);
  const mv = g.feuilles.Mouvements.cellules;
  assert.equal(col('Mouvements', 'membre_id_pseudo'), col('Mouvements', 'membre_id') + 1);
  assert.equal(mv[1][col('Mouvements', 'marchandise_nom')], 'Atlasium');
  assert.equal(mv[1][col('Mouvements', 'membre_id_pseudo')], 'joueurA');
  assert.equal(g.feuilles.Lots.cellules[1][col('Lots', 'marchandise_nom')], 'Atlasium');
  g.appeler('changerPseudo', { pseudo: 'Ghost' }, sa);
  assert.equal(g.feuilles.Mouvements.cellules[1][col('Mouvements', 'membre_id_pseudo')], 'Ghost');
});

test('V2 : installer() migre un Sheet de la V1 sans perdre de données', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  const m = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  // Remet l'onglet Marchandises dans la disposition V1.
  g.feuilles.Marchandises.cellules.splice(0, Infinity, ['id', 'nom', 'unite', 'cree_par', 'cree_le'], [m, 'Atlasium', 'SCU', 'Mx', '2026']);
  const avant = g.appeler('etat', {}, sa).data.marchandises;
  assert.equal(avant[0].nom, 'Atlasium');
  require('node:vm').runInContext('installer()', g);
  assert.deepEqual([...g.feuilles.Marchandises.cellules[0]], ['id', 'nom', 'unite', 'cree_par', 'cree_par_pseudo', 'cree_le', 'alias']);
  assert.equal(g.appeler('etat', {}, sa).data.marchandises[0].nom, 'Atlasium');
});

test('V2 : un onglet qui rétrécit (fusion) ne garde pas de vieille ligne', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  const m1 = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  const m2 = g.appeler('ajouterMarchandise', { nom: 'Atlassium', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  assert.equal(g.appeler('fusionnerMarchandises', { source_id: m2, cible_id: m1 }, sa).ok, true);
  assert.equal(g.feuilles.Marchandises.getLastRow(), 2);
  assert.equal(g.appeler('etat', {}, sa).data.marchandises.length, 1);
});

test('catalogue : l\'onglet Catalogue (base de la corpo) est envoyé à la page, en-têtes et erreurs ignorés', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  assert.deepEqual(g.appeler('etat', {}, sa).data.catalogue, []); // pas d'onglet : la page garde sa liste de secours
  g.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Catalogue').getRange(1, 1, 4, 2).setValues([['EN', 'FR'], ['Iron', 'Fer'], ['Agricium', 'Agricium'], ['', '']]);
  assert.deepEqual(g.appeler('etat', {}, sa).data.catalogue, [['Iron', 'Fer'], ['Agricium', 'Agricium']]);
});
