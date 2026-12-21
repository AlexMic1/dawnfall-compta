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
  g.cache.clear(); // modification à la main : visible une fois le cache expiré (2 minutes en vrai)
  assert.deepEqual(g.appeler('etat', {}, sa).data.catalogue, [['Iron', 'Fer'], ['Agricium', 'Agricium']]);
});

// ---- 1.3 : réactivité (points 46 à 48) ----

test('1.3 cache : une lecture ne touche plus le Sheet, une écriture le vide, une modif à la main attend l\'expiration', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  g.appeler('etat', {}, sa);
  const n0 = g.compter();
  g.appeler('etat', {}, sa);
  assert.equal(g.compter(), n0, 'la 2e lecture vient du cache');
  const sid = g.appeler('ouvrirSoiree', { nom: 'Soirée cache' }, sa).data.resultat.soiree_id;
  // Après l'écriture, la lecture suivante voit la nouvelle soirée.
  assert.ok(g.appeler('etat', {}, sa).data.soirees.some(s => s.id === sid));
  // Une ligne ajoutée à la main n'apparaît pas tout de suite, puis apparaît quand le cache expire.
  const soirees = g.feuilles.Soirees.cellules;
  const ligne = soirees[1].slice(); ligne[0] = 'Smain'; soirees.push(ligne);
  assert.ok(!g.appeler('etat', {}, sa).data.soirees.some(s => s.id === 'Smain'));
  g.cache.clear();
  assert.ok(g.appeler('etat', {}, sa).data.soirees.some(s => s.id === 'Smain'));
});

test('1.3 cache : une lecture partie avant une écriture ne remet pas de données périmées', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  // Lecture lente : on lit le Sheet sous la génération courante…
  const genAvant = g.cache.get('gen');
  const vieux = require('node:vm').runInContext('lireSheet()', g);
  // … pendant qu'une écriture passe.
  g.appeler('ouvrirSoiree', { nom: 'Pendant la lecture' }, sa);
  // La lecture lente range son résultat sous l'ancienne génération (comme chargerBase le ferait).
  g.cache.set(`base:${genAvant}:n`, '1'); g.cache.set(`base:${genAvant}:0`, JSON.stringify(vieux));
  assert.ok(g.appeler('etat', {}, sa).data.soirees.some(s => s.nom === 'Pendant la lecture'));
});

test('1.3 écriture ciblée : une saisie n\'écrit que ses lignes, le Sheet reste identique à une réécriture complète', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  const sb = g.appeler('connexion', { code: 'B' }).data.session;
  const sid = g.appeler('ouvrirSoiree', { nom: 'S' }, sa).data.resultat.soiree_id;
  g.appeler('participer', { soiree_id: sid }, sb);
  const m = g.appeler('ajouterMarchandise', { nom: 'Fer', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  for (let i = 0; i < 20; i++) g.appeler('saisir', { client_id: 'c' + i, soiree_id: sid, type: 'achat', marchandise_id: m, quantite: 1, montant_total: 10 }, i % 2 ? sb : sa);
  const ecrites = [];
  const f = g.feuilles.Mouvements; const gr = f.getRange;
  f.getRange = (l, c, n, k) => { const r = gr(l, c, n, k); const sv = r.setValues; r.setValues = v => { ecrites.push([l, v.length]); return sv.call(r, v); }; return r; };
  const id = g.appeler('etat', {}, sa).data.mouvements[3].id;
  g.appeler('annuler', { mouvement_id: id }, sa);
  f.getRange = gr;
  assert.deepEqual(ecrites, [[5, 1]], 'une seule ligne réécrite (la 4e saisie, ligne 5 du Sheet)');
  // Le Sheet est identique à ce que donnerait une réécriture complète.
  const avant = JSON.stringify(Object.fromEntries(Object.entries(g.feuilles).map(([k, v]) => [k, v.cellules])));
  require('node:vm').runInContext('installer()', g);
  const apres = JSON.stringify(Object.fromEntries(Object.entries(g.feuilles).map(([k, v]) => [k, v.cellules])));
  assert.equal(apres, avant);
});

test('1.3 écriture ciblée : renommer un membre met à jour ses pseudos partout, une fusion vide les lignes en trop', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  const sid = g.appeler('ouvrirSoiree', { nom: 'S' }, sa).data.resultat.soiree_id;
  const m1 = g.appeler('ajouterMarchandise', { nom: 'Fer', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  const m2 = g.appeler('ajouterMarchandise', { nom: 'Fer bis', unite: 'SCU' }, sa).data.resultat.marchandise_id;
  g.appeler('saisir', { client_id: 'x', soiree_id: sid, type: 'achat', marchandise_id: m1, quantite: 1, montant_total: 10 }, sa);
  g.appeler('changerPseudo', { pseudo: 'Ghost' }, sa);
  const col = g.feuilles.Mouvements.cellules[0].indexOf('membre_id_pseudo');
  assert.equal(g.feuilles.Mouvements.cellules[1][col], 'Ghost');
  const r = g.appeler('fusionnerMarchandises', { source_id: m2, cible_id: m1 }, sa);
  assert.equal(r.ok, true, r.erreur);
  assert.equal(g.feuilles.Marchandises.cellules.length, 2, 'en-tête + 1 marchandise');
  // Le journal garde le pseudo du moment (il ne fait qu'ajouter des lignes, comme avant) : on compare le reste.
  const photo = () => JSON.stringify(Object.fromEntries(Object.entries(g.feuilles).filter(([k]) => k !== 'Journal').map(([k, v]) => [k, v.cellules])));
  const avant = photo();
  require('node:vm').runInContext('installer()', g);
  assert.equal(photo(), avant);
});

test('1.3 réponse légère : catalogue seulement s\'il a changé, journal seulement sur demande, temps du serveur', () => {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const sa = g.appeler('connexion', { code: 'A' }).data.session;
  g.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Catalogue').getRange(1, 1, 2, 2).setValues([['Iron', 'Fer'], ['Gold', 'Or']]);
  g.cache.clear();
  const complet = g.appeler('etat', {}, sa);
  assert.ok(complet.data.journal && complet.data.catalogue, 'ancienne page : réponse complète');
  assert.equal(typeof complet.temps, 'number');
  const r1 = g.appeler('etat', {}, sa, { leger: true });
  assert.deepEqual(r1.data.catalogue, [['Iron', 'Fer'], ['Gold', 'Or']]);
  assert.equal(r1.data.journal, undefined);
  const r2 = g.appeler('etat', {}, sa, { leger: true, catalogue_hash: r1.data.catalogue_hash, journal: true });
  assert.equal(r2.data.catalogue, undefined);
  assert.ok(Array.isArray(r2.data.journal));
  const ecr = g.appeler('ouvrirSoiree', { nom: 'S' }, sa, { leger: true, catalogue_hash: r1.data.catalogue_hash });
  assert.equal(ecr.data.etat.catalogue, undefined);
  assert.equal(ecr.data.etat.journal, undefined);
});
