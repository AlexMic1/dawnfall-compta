const test = require('node:test');
const assert = require('node:assert/strict');
const { traiter, vue, vueSoiree } = require('../apps-script/Domaine.js');

const ONGLETS = ['Membres', 'Marchandises', 'Soirees', 'Participants', 'Lots', 'Concernes', 'Mouvements', 'Virements', 'Journal'];

function nouvelleBase() {
  const base = Object.fromEntries(ONGLETS.map(o => [o, []]));
  const m = (id, statut = 'Membre', etat = 'valide') => ({ id, discord_id: 'd' + id, pseudo: id, statut, etat_acces: etat, fondateur: '', demande_le: '', valide_par: '', valide_le: '' });
  base.Membres.push(m('A', 'Admin'), m('B'), m('C'), m('T', 'Tresorier'), m('X', 'Membre', 'en_attente'));
  base.Membres[0].fondateur = 'oui';
  base.Marchandises.push({ id: 'atl', nom: 'Atlasium', unite: 'SCU' });
  return base;
}

// Joue une action au nom d'un membre. La base n'est modifiée que si l'action réussit, comme sur le serveur.
let compteur = 0;
function jouer(base, qui, action, d = {}) {
  const copie = structuredClone(base);
  const ctx = { moi: copie.Membres.find(m => m.id === qui), maintenant: '2026-12-18T20:00:00Z', nouvelId: p => `${p}${++compteur}` };
  const r = traiter(copie, ctx, action, d);
  Object.assign(base, copie);
  return r.resultat;
}
const cid = () => `c${++compteur}`;

// Par défaut, une soirée d'avant la 1.3 (lot commun) : les tests d'origine vérifient que l'ancienne règle ne change pas.
// soireeExemple(base, 'acheteur') : une soirée ouverte depuis la 1.3 (stock par acheteur).
function soireeExemple(base, calcul = '') {
  const { soiree_id } = jouer(base, 'A', 'ouvrirSoiree', { nom: 'Test' });
  base.Soirees.find(x => x.id === soiree_id).calcul = calcul;
  jouer(base, 'B', 'participer', { soiree_id });
  jouer(base, 'C', 'participer', { soiree_id });
  return soiree_id;
}

test('scénario 1 de bout en bout : soldes et virements de la spec', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 100, montant_total: 100000 });
  jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 50, montant_total: 60000 });
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 150, montant_total: 250000 });
  const v = vueSoiree(base, s);
  assert.deepEqual(v.soldes, { A: 130000, B: 90000, C: -220000 });
  assert.deepEqual(v.virements, [{ de: 'C', a: 'A', montant: 130000 }, { de: 'C', a: 'B', montant: 90000 }]);
});

test('scénario 2 : deux ventes du même lot au-delà du stock, la seconde est refusée', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 100, montant_total: 100000 });
  jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 80, montant_total: 100000 });
  assert.throws(() => jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 30, montant_total: 40000 }), /stock/i);
  assert.equal(base.Mouvements.filter(m => m.type === 'vente').length, 1);
});

test('scénario 3 : saisie après clôture refusée pour un Membre', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  jouer(base, 'A', 'cloturer', { soiree_id: s });
  assert.throws(() => jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 1, montant_total: 1 }), /clôturée/);
});

test('scénario 4 : double envoi avec le même identifiant, une seule ligne', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const d = { client_id: 'meme', soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 10, montant_total: 1000 };
  jouer(base, 'A', 'saisir', d);
  const r = jouer(base, 'A', 'saisir', d);
  assert.equal(r.deja, true);
  assert.equal(base.Mouvements.length, 1);
});

test('scénario 5 : un membre non validé ne voit rien et ne fait rien', () => {
  const base = nouvelleBase();
  soireeExemple(base);
  const v = vue(base, base.Membres.find(m => m.id === 'X'));
  assert.deepEqual(Object.keys(v), ['moi']);
  assert.throws(() => jouer(base, 'X', 'ouvrirSoiree'), /validé/);
});

test('scénario 6 : un Membre qui force une action de Trésorier est refusé', () => {
  const base = nouvelleBase();
  assert.throws(() => jouer(base, 'B', 'validerAcces', { membre_id: 'X', accepter: true }), /Trésoriers/);
  assert.throws(() => jouer(base, 'T', 'changerStatut', { membre_id: 'B', statut: 'Admin' }), /Admins/);
  assert.throws(() => jouer(base, 'A', 'changerStatut', { membre_id: 'A', statut: 'Membre' }), /fondateur/);
  jouer(base, 'T', 'validerAcces', { membre_id: 'X', accepter: true });
  assert.equal(base.Membres.find(m => m.id === 'X').etat_acces, 'valide');
});

test('scénario 7 : retrait d\u2019un participant, avec et sans redistribution', () => {
  for (const redistribuer of [true, false]) {
    const base = nouvelleBase();
    const s = soireeExemple(base);
    const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 10, montant_total: 3000 });
    jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 10, montant_total: 6000 });
    jouer(base, 'B', 'retirerParticipant', { soiree_id: s, membre_id: 'C', redistribuer });
    const v = vueSoiree(base, s);
    assert.equal(Object.values(v.soldes).reduce((a, b) => a + b, 0), 0);
    assert.equal(v.soldes.C || 0, redistribuer ? 0 : 1000);
  }
});

test('scénario 8 : report du stock et vente à la soirée suivante, dans les deux règles', () => {
  for (const benefice of ['achat', 'vente']) {
    const base = nouvelleBase();
    const s1 = soireeExemple(base); // A, B, C
    const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s1, type: 'achat', marchandise_id: 'atl', quantite: 100, montant_total: 90000 });
    jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s1, type: 'vente', lot_id, quantite: 40, montant_total: 66000 });
    assert.throws(() => jouer(base, 'A', 'cloturer', { soiree_id: s1 }), /stock restant/);
    jouer(base, 'A', 'cloturer', { soiree_id: s1, stock: { [lot_id]: { choix: 'report', garde_par: 'B', benefice } } });

    const { soiree_id: s2 } = jouer(base, 'T', 'ouvrirSoiree', { nom: 'Suite' }); // seul T participe
    const r = jouer(base, 'T', 'reprendreLot', { lot_id, soiree_id: s2 });
    jouer(base, 'T', 'saisir', { client_id: cid(), soiree_id: s2, type: 'vente', lot_id: r.lot_id, quantite: 60, montant_total: 84000 });
    const v = vueSoiree(base, s2);
    // A récupère les 54 000 restants avancés ; bénéfice 30 000.
    if (benefice === 'achat') assert.deepEqual(v.soldes, { A: 64000, B: 10000, C: 10000, T: -84000 });
    else assert.deepEqual(v.soldes, { A: 54000, T: -54000 });
  }
});

test('virement réglé : marqué par le payeur, il sort de ce qui reste dû', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 100, montant_total: 100000 });
  jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 50, montant_total: 60000 });
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 150, montant_total: 250000 });
  assert.throws(() => jouer(base, 'B', 'marquerRegle', { soiree_id: s, de: 'C', a: 'A', montant: 130000 }), /paie/);
  jouer(base, 'C', 'marquerRegle', { soiree_id: s, de: 'C', a: 'A', montant: 130000 });
  assert.deepEqual(vueSoiree(base, s).virements, [{ de: 'C', a: 'B', montant: 90000 }]);
  // Correction après clôture : la vente valait 253 000, l'ajustement apparaît.
  jouer(base, 'A', 'cloturer', { soiree_id: s });
  const vente = base.Mouvements.find(m => m.type === 'vente');
  jouer(base, 'T', 'corriger', { mouvement_id: vente.id, client_id: cid(), quantite: 150, montant_total: 253000, membre_id: 'C' });
  assert.deepEqual(vueSoiree(base, s).virements, [{ de: 'C', a: 'B', montant: 91000 }, { de: 'C', a: 'A', montant: 1000 }]);
});

test('arrivée tardive : OFF sur les lots existants, ON sur les nouveaux', () => {
  const base = nouvelleBase();
  const { soiree_id: s } = jouer(base, 'A', 'ouvrirSoiree');
  const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 1, montant_total: 1 });
  jouer(base, 'B', 'participer', { soiree_id: s });
  assert.equal(base.Concernes.find(c => c.lot_id === lot_id && c.membre_id === 'B').actif, 'non');
  base.Marchandises.push({ id: 'gold', nom: 'Or', unite: 'SCU' });
  const r = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'gold', quantite: 1, montant_total: 1 });
  assert.equal(base.Concernes.find(c => c.lot_id === r.lot_id && c.membre_id === 'B').actif, 'oui');
  assert.throws(() => jouer(base, 'B', 'basculerConcerne', { lot_id, membre_id: 'A', actif: false }), /Confirme/);
});

test('un Membre annule sa saisie tant que la soirée est ouverte, pas celle d\u2019un autre', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { mouvement_id } = jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 1, montant_total: 10 });
  assert.throws(() => jouer(base, 'C', 'annuler', { mouvement_id }), /propres/);
  jouer(base, 'B', 'annuler', { mouvement_id });
  assert.equal(base.Mouvements[0].etat, 'annule');
});

test('une valeur qui ressemble à une formule est neutralisée à l\u2019écriture', () => {
  const { neutraliser } = require('../apps-script/Domaine.js');
  assert.equal(neutraliser('=IMPORTXML("x")'), '\'=IMPORTXML("x")');
  assert.equal(neutraliser('@moi'), '\'@moi');
  assert.equal(neutraliser('Atlasium'), 'Atlasium');
  assert.equal(neutraliser('{"a":1}'), '{"a":1}');
});

test('on ne peut pas retirer la dernière personne concernée d\u2019un lot qui a un résultat', () => {
  const base = nouvelleBase();
  const { soiree_id: s } = jouer(base, 'A', 'ouvrirSoiree');
  const { lot_id } = jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: 10, montant_total: 100 });
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 10, montant_total: 300 });
  assert.throws(() => jouer(base, 'A', 'basculerConcerne', { lot_id, membre_id: 'A', actif: false }), /acheteur reste/);
  assert.throws(() => jouer(base, 'A', 'regleLot', { lot_id, parts: { A: 0 } }), /acheteur garde/);
  assert.equal(base.Concernes.find(c => c.lot_id === lot_id).actif, 'oui');
});

// ---- V2 ----
const achat = (base, qui, s, q = 100, m = 100000) => jouer(base, qui, 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id: 'atl', quantite: q, montant_total: m });

test('V2 : un acheteur reste concerné et garde une part', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'B', s);
  assert.throws(() => jouer(base, 'A', 'basculerConcerne', { lot_id, membre_id: 'B', actif: false, confirme: true }), /acheteur reste/);
  jouer(base, 'A', 'basculerConcerne', { lot_id, membre_id: 'C', actif: false, confirme: true });
  jouer(base, 'A', 'retirerParticipant', { soiree_id: s, membre_id: 'B', redistribuer: true });
  assert.equal(base.Concernes.find(c => c.lot_id === lot_id && c.membre_id === 'B').actif, 'oui');
});

test('V2 : un acheteur arrivé après la création du lot devient concerné', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  jouer(base, 'T', 'participer', { soiree_id: s });
  achat(base, 'T', s, 10, 10000);
  assert.equal(base.Concernes.find(c => c.lot_id === lot_id && c.membre_id === 'T').actif, 'oui');
});

test('V2 : ajouter un participant, avec ou sans les lots existants', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  assert.throws(() => jouer(base, 'B', 'ajouterParticipant', { soiree_id: s, membre_id: 'X' }), /accès/);
  jouer(base, 'B', 'ajouterParticipant', { soiree_id: s, membre_id: 'T', sur_lots_existants: true });
  assert.equal(base.Concernes.find(c => c.lot_id === lot_id && c.membre_id === 'T').actif, 'oui');
  assert.throws(() => jouer(base, 'B', 'ajouterParticipant', { soiree_id: s, membre_id: 'T' }), /déjà/);
});

test('V2 : renommer et fusionner des marchandises', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { marchandise_id } = jouer(base, 'A', 'ajouterMarchandise', { nom: 'Atlassium', unite: 'SCU' });
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'achat', marchandise_id, quantite: 5, montant_total: 500 });
  assert.throws(() => jouer(base, 'B', 'renommerMarchandise', { marchandise_id, nom: 'X' }), /Trésoriers/);
  assert.throws(() => jouer(base, 'T', 'renommerMarchandise', { marchandise_id, nom: 'atlasium' }), /Fusionne/);
  jouer(base, 'T', 'fusionnerMarchandises', { source_id: marchandise_id, cible_id: 'atl' });
  assert.equal(base.Marchandises.length, 1);
  assert.ok(base.Lots.every(l => l.marchandise_id === 'atl'));
  assert.match(base.Marchandises[0].alias, /Atlassium/);
  assert.equal(jouer(base, 'B', 'ajouterMarchandise', { nom: 'atlassium', unite: 'SCU' }).marchandise_id, 'atl');
});

test('V2 : rouvrir une soirée annule la perte de clôture, puis on reclôture autrement', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  jouer(base, 'A', 'cloturer', { soiree_id: s, stock: { [lot_id]: { choix: 'perte' } } });
  assert.throws(() => jouer(base, 'B', 'rouvrirSoiree', { soiree_id: s }), /Trésoriers/);
  jouer(base, 'T', 'rouvrirSoiree', { soiree_id: s });
  assert.equal(base.Mouvements.filter(m => m.type === 'perte' && m.etat === 'actif').length, 0);
  jouer(base, 'A', 'cloturer', { soiree_id: s, stock: { [lot_id]: { choix: 'report', garde_par: 'A', benefice: 'achat' } } });
  assert.equal(base.Lots.find(l => l.id === lot_id).etat, 'reporte');
});

test('V2 : rouvrir refusé si le stock reporté a été repris', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  jouer(base, 'A', 'cloturer', { soiree_id: s, stock: { [lot_id]: { choix: 'report', garde_par: 'A', benefice: 'achat' } } });
  const s2 = soireeExemple(base);
  jouer(base, 'A', 'reprendreLot', { lot_id, soiree_id: s2 });
  assert.throws(() => jouer(base, 'T', 'rouvrirSoiree', { soiree_id: s }), /repris/);
});

test('V2 : renommer une soirée et annuler un réglé', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 100, montant_total: 160000 });
  jouer(base, 'B', 'renommerSoiree', { soiree_id: s, nom: 'Run Atlasium' });
  assert.equal(base.Soirees[0].nom, 'Run Atlasium');
  const avant = vueSoiree(base, s).virements;
  const v = avant[0];
  jouer(base, v.de, 'marquerRegle', { soiree_id: s, de: v.de, a: v.a, montant: v.montant });
  const rid = base.Virements.at(-1).id;
  assert.throws(() => jouer(base, 'X' === v.de ? 'A' : (v.de === 'B' ? 'A' : 'B'), 'annulerRegle', { virement_id: rid }), /Trésorier/);
  jouer(base, v.de, 'annulerRegle', { virement_id: rid });
  assert.deepEqual(vueSoiree(base, s).virements, avant);
});

test('V2 : purge seulement si tout est réglé, et le cumul ne bouge pas', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 100, montant_total: 160000 });
  jouer(base, 'A', 'cloturer', { soiree_id: s });
  assert.throws(() => jouer(base, 'T', 'purgerSoiree', { soiree_id: s }), /Admins/);
  assert.throws(() => jouer(base, 'A', 'purgerSoiree', { soiree_id: s }), /virements/);
  for (const v of vueSoiree(base, s).virements) jouer(base, 'A', 'marquerRegle', { soiree_id: s, de: v.de, a: v.a, montant: v.montant });
  const solde = id => vue(base, base.Membres[0]).soldes[id] || 0;
  const cumulAvant = ['A', 'B', 'C'].map(solde);
  jouer(base, 'A', 'purgerSoiree', { soiree_id: s });
  assert.equal(base.Soirees.length, 0);
  assert.equal(base.Mouvements.length, 0);
  assert.deepEqual(['A', 'B', 'C'].map(solde), cumulAvant);
});

test('V2 : corriger change le type ou le lot d’une saisie', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s);
  const m = base.Mouvements.at(-1);
  jouer(base, 'A', 'corriger', { mouvement_id: m.id, client_id: cid(), type: 'butin', quantite: 100, montant_total: 0 });
  const actifs = base.Mouvements.filter(x => x.etat === 'actif');
  assert.equal(actifs.length, 1);
  assert.equal(actifs[0].type, 'butin');
  assert.equal(actifs[0].lot_id, lot_id);
});

// ---- 1.3 : stock par acheteur ----

test('1.3 : une nouvelle soirée suit la règle par acheteur ; stock_de, bénéficiaires et partage sont gardés', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { soiree_id: neuve } = jouer(base, 'A', 'ouvrirSoiree', {});
  assert.equal(base.Soirees.find(x => x.id === neuve).calcul, 'acheteur');
  const { lot_id } = achat(base, 'A', s, 10, 10000);
  achat(base, 'B', s, 10, 20000);
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 10, montant_total: 50000, stock_de: 'B', beneficiaires: ['C', 'B'] });
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'perte', lot_id, quantite: 2, stock_de: 'A', partage: true });
  const [v, p] = base.Mouvements.slice(-2);
  assert.deepEqual([v.stock_de, v.beneficiaires, p.stock_de, p.partage], ['B', 'C:1,B:1', 'A', 'oui']);
  // Vente : B remboursé 20 000, bénéfice 30 000 entre C et B. Perte de 2 000 partagée entre A, B, C.
  const soldes = vueSoiree(base, s).soldes;
  assert.equal(Object.values(soldes).reduce((a, b) => a + b, 0), 0);
  assert.ok(Math.abs(soldes.B - (20000 + 15000 - 667)) <= 1, String(soldes.B)); // à l'arrondi près
  assert.throws(() => jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 9, montant_total: 1, stock_de: 'A' }), /Stock insuffisant/);
});

test('1.3 : l\'ancienne règle ignore les champs de la nouvelle', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s, 10, 10000);
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 5, montant_total: 9000, stock_de: 'A', beneficiaires: ['C'] });
  const v = base.Mouvements.at(-1);
  assert.deepEqual([v.stock_de, v.beneficiaires], ['', '']);
});

test('1.3 : clôture, chacun garde son stock ; on en ramène une partie, puis on retire le reste', () => {
  const base = nouvelleBase();
  const s1 = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'A', s1, 46, 276000);
  achat(base, 'B', s1, 66, 396000);
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s1, type: 'vente', lot_id, quantite: 46, montant_total: 734000, stock_de: 'A' });
  jouer(base, 'A', 'cloturer', { soiree_id: s1 });
  assert.equal(base.Lots.find(l => l.id === lot_id).etat, 'reporte');
  const avant = vueSoiree(base, s1).soldes;

  const s2 = soireeExemple(base, 'acheteur');
  assert.throws(() => jouer(base, 'C', 'ramenerStock', { lot_id, membre_id: 'B', soiree_id: s2, quantite: 70 }), /Quantité/);
  const r = jouer(base, 'C', 'ramenerStock', { lot_id, membre_id: 'B', soiree_id: s2, quantite: 30 });
  const rep = base.Mouvements.find(m => m.lot_id === r.lot_id && m.type === 'report');
  assert.deepEqual([rep.membre_id, Number(rep.quantite), Number(rep.montant_total)], ['B', 30, 180000]);
  // La soirée d'origine ne change pas d'un aUEC ; il reste 36 SCU à B.
  assert.deepEqual(vueSoiree(base, s1).soldes, avant);
  assert.deepEqual(vueSoiree(base, s1).lots[lot_id].stock_par_membre, { B: { quantite: 36, cout: 216000 } });
  assert.throws(() => jouer(base, 'T', 'rouvrirSoiree', { soiree_id: s1 }), /repris/);
  // B vend ses 30 SCU ramenés : remboursé 180 000.
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s2, type: 'vente', lot_id: r.lot_id, quantite: 30, montant_total: 300000, stock_de: 'B' });
  assert.equal(vueSoiree(base, s2).soldes.B, 180000 + 40000);

  assert.throws(() => jouer(base, 'C', 'retirerStock', { lot_id, membre_id: 'B' }), /propriétaire/);
  jouer(base, 'B', 'retirerStock', { lot_id, membre_id: 'B' });
  assert.equal(base.Lots.find(l => l.id === lot_id).etat, 'repris');
  assert.deepEqual(vueSoiree(base, s1).soldes, avant);
});

test('1.3 : annuler un stock ramené le remet dans le stock reporté', () => {
  const base = nouvelleBase();
  const s1 = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'B', s1, 10, 10000);
  jouer(base, 'A', 'cloturer', { soiree_id: s1 });
  const s2 = soireeExemple(base, 'acheteur');
  const r = jouer(base, 'B', 'ramenerStock', { lot_id, membre_id: 'B', soiree_id: s2 });
  assert.equal(base.Lots.find(l => l.id === lot_id).etat, 'repris');
  const transfert = base.Mouvements.find(m => m.type === 'transfert');
  assert.throws(() => jouer(base, 'B', 'annuler', { mouvement_id: transfert.id }), /annule le report/);
  const rep = base.Mouvements.find(m => m.lot_id === r.lot_id && m.type === 'report');
  jouer(base, 'T', 'annuler', { mouvement_id: rep.id });
  assert.equal(base.Mouvements.find(m => m.id === transfert.id).etat, 'annule');
  assert.equal(base.Lots.find(l => l.id === lot_id).etat, 'reporte');
});

test('1.3 : clôture « perdu », la perte reste à chaque propriétaire', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'A', s, 10, 10000);
  jouer(base, 'A', 'cloturer', { soiree_id: s, stock: { [lot_id]: { choix: 'perte' } } });
  assert.equal(base.Lots.find(l => l.id === lot_id).etat, 'termine');
  assert.deepEqual(vueSoiree(base, s).soldes, {});
});

// ---- 1.4 : partage figé sur chaque vente, butin à part, notes ----

const { figerPartages } = require('../apps-script/Domaine.js');

test('1.4 : un joueur arrivé après une vente ne change pas cette vente', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'A', s, 100, 100000);
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 50, montant_total: 80000, stock_de: 'A' });
  assert.equal(base.Mouvements.at(-1).beneficiaires, 'A:1,B:1,C:1');
  const avant = vueSoiree(base, s).soldes;
  jouer(base, 'T', 'participer', { soiree_id: s });
  jouer(base, 'T', 'basculerConcerne', { lot_id, membre_id: 'T', actif: true });
  jouer(base, 'A', 'regleLot', { lot_id, parts: { B: 3 } });
  assert.deepEqual(vueSoiree(base, s).soldes, avant); // ni le nouveau, ni les parts du lot ne touchent la vente faite
  // Vente suivante à 4, parts choisies dans la vente : B 2 parts.
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 50, montant_total: 70000, stock_de: 'A', beneficiaires: [{ membre_id: 'A', parts: 1 }, { membre_id: 'B', parts: 2 }, { membre_id: 'C', parts: 1 }, { membre_id: 'T', parts: 1 }] });
  const apres = vueSoiree(base, s);
  // Vente 1 : 30 000 / 3. Vente 2 : 20 000 / 5 parts.
  assert.ok(Math.abs(apres.soldes.T - 4000) <= 1, String(apres.soldes.T));
  assert.ok(Math.abs(apres.soldes.B - (10000 + 8000)) <= 1, String(apres.soldes.B));
  const ventes = apres.lots[lot_id].ventes;
  assert.equal(ventes.length, 2);
  assert.deepEqual(ventes[1].parts, { A: 1, B: 2, C: 1, T: 1 });
});

test('1.4 : le propriétaire du stock vendu est toujours dans le partage', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'A', s, 10, 10000);
  jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 10, montant_total: 16000, stock_de: 'A', beneficiaires: ['B'] });
  assert.equal(base.Mouvements.at(-1).beneficiaires, 'B:1');
  const soldes = vueSoiree(base, s).soldes; // le calcul ajoute A : 6 000 entre A et B
  assert.ok(Math.abs(soldes.A - 13000) <= 1 && Math.abs(soldes.B + 13000) <= 1, JSON.stringify(soldes));
});

test('1.4 : la migration fige les partages sans changer un seul solde', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'A', s, 100, 100000);
  achat(base, 'B', s, 50, 60000);
  jouer(base, 'A', 'regleLot', { lot_id, parts: { C: 0.5 } });
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 60, montant_total: 90000, stock_de: 'A' });
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 20, montant_total: 40000, stock_de: 'B', beneficiaires: ['B', 'C'] });
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'perte', lot_id, quantite: 10, stock_de: 'A', partage: true });
  // Comme avant la 1.4 : listes vides ou sans parts.
  const ventes = base.Mouvements.filter(m => m.type !== 'achat');
  ventes[0].beneficiaires = ''; ventes[1].beneficiaires = 'B,C'; ventes[2].beneficiaires = '';
  const avant = vueSoiree(base, s).soldes;
  assert.equal(figerPartages(base), 3);
  assert.deepEqual(ventes.map(m => m.beneficiaires), ['A:1,B:1,C:0.5', 'B:1,C:0.5', 'A:1,B:1,C:0.5']);
  assert.deepEqual(vueSoiree(base, s).soldes, avant);
  assert.equal(figerPartages(base), 0); // relancer installer ne change rien
});

test('1.4 : l\'ancienne règle n\'est pas touchée par la migration', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base);
  const { lot_id } = achat(base, 'A', s, 10, 10000);
  jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id, quantite: 5, montant_total: 9000 });
  assert.equal(figerPartages(base), 0);
  assert.equal(base.Mouvements.at(-1).beneficiaires, '');
});

test('1.4 : un butin va dans son propre lot, et se ramène dans un lot butin', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { lot_id: achete } = achat(base, 'A', s, 100, 100000);
  const { lot_id: butin } = jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s, type: 'butin', marchandise_id: 'atl', quantite: 50 });
  assert.notEqual(achete, butin);
  assert.equal(base.Lots.find(l => l.id === butin).butin, 'oui');
  const { lot_id: encore } = jouer(base, 'C', 'saisir', { client_id: cid(), soiree_id: s, type: 'butin', marchandise_id: 'atl', quantite: 5 });
  assert.equal(encore, butin);
  // Vente du butin : tout est bénéfice. L'achat de A n'est pas remboursé plus lentement.
  jouer(base, 'A', 'saisir', { client_id: cid(), soiree_id: s, type: 'vente', lot_id: butin, quantite: 50, montant_total: 50000, stock_de: 'B' });
  const c = vueSoiree(base, s).lots;
  assert.equal(c[achete].cout_moyen, 1000);
  assert.equal(c[butin].ventes[0].gain, 50000);
  // L'ancienne règle garde un seul lot.
  const s2 = soireeExemple(base);
  const { lot_id: l1 } = achat(base, 'A', s2, 10, 10000);
  const { lot_id: l2 } = jouer(base, 'B', 'saisir', { client_id: cid(), soiree_id: s2, type: 'butin', marchandise_id: 'atl', quantite: 5 });
  assert.equal(l1, l2);
});

test('1.4 : clôture avec perte partagée entre les présents', () => {
  const base = nouvelleBase();
  const s = soireeExemple(base, 'acheteur');
  const { lot_id } = achat(base, 'A', s, 30, 30000);
  jouer(base, 'A', 'cloturer', { soiree_id: s, stock: { [lot_id]: { choix: 'perte', partage: true } } });
  const p = base.Mouvements.at(-1);
  assert.deepEqual([p.type, p.partage, p.beneficiaires], ['perte', 'oui', 'A:1,B:1,C:1']);
  const soldes = vueSoiree(base, s).soldes; // A paie 30 000, la perte se partage : chacun -10 000
  assert.ok(Math.abs(soldes.A - 20000) <= 1 && Math.abs(soldes.B + 10000) <= 1, JSON.stringify(soldes));
});

test('1.4 : notes partagées, seulement pour les participants ou la gestion', () => {
  const base = nouvelleBase();
  base.Notes = [];
  const s = soireeExemple(base, 'acheteur');
  jouer(base, 'B', 'ajouterNote', { soiree_id: s, texte: '  Prix Elespo à Area18 : 16 000  ' });
  assert.deepEqual([base.Notes[0].membre_id, base.Notes[0].texte], ['B', 'Prix Elespo à Area18 : 16 000']);
  assert.throws(() => jouer(base, 'B', 'ajouterNote', { soiree_id: s, texte: ' ' }), /Écris une note/);
  assert.equal(vue(base, base.Membres.find(m => m.id === 'B')).notes.length, 1);
});
