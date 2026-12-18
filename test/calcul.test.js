const test = require('node:test');
const assert = require('node:assert/strict');
const { calculerSoiree, virementsMinimaux, cumulerSoldes, lireMontant } = require('../apps-script/Calcul.js');

// Raccourcis pour écrire les scénarios.
const achat = (lot, membre, quantite, montant) => ({ lot_id: lot, type: 'achat', quantite, montant_total: montant, membre_id: membre });
const vente = (lot, membre, quantite, montant) => ({ lot_id: lot, type: 'vente', quantite, montant_total: montant, membre_id: membre });
const perte = (lot, membre, quantite) => ({ lot_id: lot, type: 'perte', quantite, montant_total: 0, membre_id: membre });
const butin = (lot, membre, quantite) => ({ lot_id: lot, type: 'butin', quantite, montant_total: 0, membre_id: membre });
const lot = (id, concernes, regle_pertes = 'partage') => ({ id, regle_pertes, concernes: concernes.map(c => typeof c === 'string' ? { membre_id: c, parts: 1 } : c) });
const ordre = ['A', 'B', 'C', 'D'];

test('scénario 1 : exemple de la spec, A +130 000, B +90 000, C -220 000', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B', 'C'])],
    mouvements: [achat('L1', 'A', 100, 100000), achat('L1', 'B', 50, 60000), vente('L1', 'C', 150, 250000)],
  });
  assert.deepEqual(r.soldes, { A: 130000, B: 90000, C: -220000 });
  assert.equal(r.resultat, 90000);
  assert.deepEqual(virementsMinimaux(r.soldes), [
    { de: 'C', a: 'A', montant: 130000 },
    { de: 'C', a: 'B', montant: 90000 },
  ]);
});

test('stock non vendu : les acheteurs ne sont remboursés que de ce qui est vendu', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B'])],
    mouvements: [achat('L1', 'A', 100, 100000), vente('L1', 'B', 50, 80000)],
  });
  // Coût consommé 50 000, résultat 30 000 (15 000 chacun).
  assert.deepEqual(r.soldes, { A: 65000, B: -65000 });
  assert.equal(r.lots.L1.stock, 50);
});

test('perte partagée : le coût perdu est remboursé et pèse sur tous', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B'])],
    mouvements: [achat('L1', 'A', 100, 100000), vente('L1', 'B', 50, 80000), perte('L1', 'B', 50)],
  });
  // Remboursé 100 000, résultat 80 000 - 100 000 = -20 000 (-10 000 chacun).
  assert.deepEqual(r.soldes, { A: 90000, B: -90000 });
  assert.equal(r.resultat, -20000);
});

test('perte à la charge de l\u2019acheteur : le coût perdu n\u2019est pas remboursé', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B'], 'acheteur')],
    mouvements: [achat('L1', 'A', 100, 100000), vente('L1', 'B', 50, 80000), perte('L1', 'B', 50)],
  });
  // Remboursé 50 000, résultat 30 000 (15 000 chacun).
  assert.deepEqual(r.soldes, { A: 65000, B: -65000 });
});

test('butin : entre au coût zéro et fait baisser le coût moyen', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B'])],
    mouvements: [achat('L1', 'A', 50, 100000), butin('L1', 'B', 50), vente('L1', 'B', 100, 300000)],
  });
  assert.equal(r.lots.L1.cout_moyen, 1000);
  assert.deepEqual(r.soldes, { A: 200000, B: -200000 });
});

test('scénario 9 : parts inégales et montant non divisible, la somme fait zéro', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', [{ membre_id: 'A', parts: 2 }, 'B', 'C'])],
    mouvements: [achat('L1', 'A', 3, 1000), vente('L1', 'B', 3, 2001)],
  });
  // Résultat 1001 : A 500,5 / B 250,25 / C 250,25.
  const somme = Object.values(r.soldes).reduce((s, v) => s + v, 0);
  assert.equal(somme, 0);
  for (const v of Object.values(r.soldes)) assert.ok(Number.isInteger(v));
  assert.equal(r.soldes.B + 2001 - 250, 0); // B arrondi à 250, le reste va à A (plus de parts).
  assert.equal(r.soldes.A, 1501);
});

test('concernés par lot : un membre OFF ne touche rien sur ce lot', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B']), lot('L2', ['A', 'B', { membre_id: 'C', parts: 1, actif: false }])],
    mouvements: [
      achat('L1', 'A', 10, 1000), vente('L1', 'A', 10, 3000),
      achat('L2', 'B', 10, 1000), vente('L2', 'B', 10, 3000),
    ],
  });
  assert.deepEqual(r.soldes, { A: 0, B: 0 });
  assert.equal(r.soldes.C, undefined);
});

test('les mouvements annulés sont ignorés', () => {
  const r = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B'])],
    mouvements: [achat('L1', 'A', 10, 1000), { ...vente('L1', 'B', 10, 5000), etat: 'annule' }, vente('L1', 'B', 10, 3000)],
  });
  assert.deepEqual(r.soldes, { A: 2000, B: -2000 });
});

test('une vente au-delà du stock du lot est refusée', () => {
  assert.throws(() => calculerSoiree({
    ordre,
    lots: [lot('L1', ['A'])],
    mouvements: [achat('L1', 'A', 10, 1000), vente('L1', 'A', 11, 3000)],
  }), /stock/i);
});

test('un lot avec un résultat et personne de concerné est refusé', () => {
  assert.throws(() => calculerSoiree({
    ordre,
    lots: [lot('L1', [{ membre_id: 'A', parts: 1, actif: false }])],
    mouvements: [achat('L1', 'A', 10, 1000), vente('L1', 'A', 10, 3000)],
  }), /concernée/i);
});

test('report de stock : entrée "report" créditée à l\u2019acheteur d\u2019origine', () => {
  // Soirée 1 : A achète 100 pour 100 000, vend 40 pour 60 000, reporte 60.
  const s1 = calculerSoiree({
    ordre,
    lots: [lot('L1', ['A', 'B'])],
    mouvements: [achat('L1', 'A', 100, 100000), vente('L1', 'B', 40, 60000)],
  });
  assert.deepEqual(s1.soldes, { A: 50000, B: -50000 });
  assert.deepEqual(s1.lots.L1.report_par_acheteur, { A: 60000 });
  // Soirée 2 : le lot reporté se vend 90 000 ; bénéfice à C et D.
  const s2 = calculerSoiree({
    ordre,
    lots: [lot('L2', ['C', 'D'])],
    mouvements: [{ lot_id: 'L2', type: 'report', quantite: 60, montant_total: 60000, membre_id: 'A' }, vente('L2', 'C', 60, 90000)],
  });
  assert.deepEqual(s2.soldes, { A: 60000, C: -75000, D: 15000 });
});

test('virements : le moins de virements possible avec plusieurs créanciers et débiteurs', () => {
  const v = virementsMinimaux({ A: 100, B: 50, C: -120, D: -30 });
  assert.equal(v.reduce((s, x) => s + x.montant, 0), 150);
  assert.ok(v.length <= 3);
});

test('cumul : un virement réglé sort du solde', () => {
  const total = cumulerSoldes([{ A: 100, B: -100 }, { A: -30, B: 30 }], [{ de: 'B', a: 'A', montant: 50 }]);
  assert.deepEqual(total, { A: 20, B: -20 });
});

test('montants rapides', () => {
  assert.equal(lireMontant('1.7M'), 1700000);
  assert.equal(lireMontant('1,7 M'), 1700000);
  assert.equal(lireMontant('250k'), 250000);
  assert.equal(lireMontant('1 761 000'), 1761000);
  assert.equal(lireMontant('1\u202f761\u202f000'), 1761000);
  assert.equal(lireMontant('12,5'), 12.5);
  assert.equal(lireMontant('abc'), null);
  assert.equal(lireMontant('-5'), null);
});
