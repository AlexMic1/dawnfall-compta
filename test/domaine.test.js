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

function soireeExemple(base) {
  const { soiree_id } = jouer(base, 'A', 'ouvrirSoiree', { nom: 'Test' });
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
  assert.throws(() => jouer(base, 'A', 'basculerConcerne', { lot_id, membre_id: 'A', actif: false }), /au moins une personne/);
  assert.throws(() => jouer(base, 'A', 'regleLot', { lot_id, parts: { A: 0 } }), /au moins une personne/);
  assert.equal(base.Concernes.find(c => c.lot_id === lot_id).actif, 'oui');
});
