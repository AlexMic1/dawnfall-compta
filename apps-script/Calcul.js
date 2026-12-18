// Moteur de calcul : fonctions pures, sans accès au Sheet.
// Utilisé par Apps Script (fichier global) et par les tests Node.

const ENTREES = ['achat', 'butin', 'report'];

/**
 * Calcule les soldes d'une soirée.
 * entree.ordre : ids des membres dans l'ordre d'inscription (départage des arrondis).
 * entree.lots : [{ id, regle_pertes: 'partage'|'acheteur', concernes: [{ membre_id, parts, actif }] }]
 * entree.mouvements : [{ lot_id, type, quantite, montant_total, membre_id, etat }]
 * Solde > 0 : on lui doit. Solde < 0 : il doit.
 */
function calculerSoiree(entree) {
  const exact = {};
  const parts = {};
  const ajouter = (id, montant) => { exact[id] = (exact[id] || 0) + montant; };
  const lots = {};
  let resultatTotal = 0;

  for (const lot of entree.lots) {
    const mvts = entree.mouvements.filter(m => m.lot_id === lot.id && m.etat !== 'annule');
    const somme = (types, champ) => mvts.filter(m => types.includes(m.type)).reduce((s, m) => s + Number(m[champ]), 0);

    const entrees = somme(ENTREES, 'quantite');
    const coutTotal = somme(['achat', 'report'], 'montant_total');
    const vendu = somme(['vente'], 'quantite');
    const ventes = somme(['vente'], 'montant_total');
    const perdu = somme(['perte'], 'quantite');
    const stock = entrees - vendu - perdu;
    if (stock < -1e-9) throw new Error('Stock insuffisant dans ce lot : on ne peut pas vendre ou perdre plus que ce qui reste.');

    const coutMoyen = entrees > 0 ? coutTotal / entrees : 0;
    const pertesPartagees = lot.regle_pertes !== 'acheteur';
    const quantiteRemboursee = vendu + (pertesPartagees ? perdu : 0);
    const resultat = ventes - coutMoyen * quantiteRemboursee;

    // Remboursement des acheteurs, au prorata de ce qu'ils ont payé.
    const reportParAcheteur = {};
    for (const m of mvts.filter(m => m.type === 'achat' || m.type === 'report')) {
      const partDuCout = coutTotal > 0 ? Number(m.montant_total) / coutTotal : 0;
      ajouter(m.membre_id, partDuCout * coutMoyen * quantiteRemboursee);
      if (stock > 1e-9) {
        reportParAcheteur[m.membre_id] = (reportParAcheteur[m.membre_id] || 0) + partDuCout * coutMoyen * stock;
      }
    }

    // Encaissements.
    for (const m of mvts.filter(m => m.type === 'vente')) ajouter(m.membre_id, -Number(m.montant_total));

    // Partage du résultat entre les concernés actifs.
    const actifs = lot.concernes.filter(c => c.actif !== false && Number(c.parts) > 0);
    const totalParts = actifs.reduce((s, c) => s + Number(c.parts), 0);
    if (Math.abs(resultat) > 1e-9 && totalParts === 0) {
      throw new Error('Il faut au moins une personne concernée par chaque lot qui a un résultat.');
    }
    for (const c of actifs) {
      ajouter(c.membre_id, resultat * Number(c.parts) / totalParts);
      parts[c.membre_id] = (parts[c.membre_id] || 0) + Number(c.parts);
    }

    resultatTotal += resultat;
    lots[lot.id] = { cout_moyen: coutMoyen, stock, resultat, report_par_acheteur: reportParAcheteur };
  }

  return { soldes: arrondir(exact, parts, entree.ordre || []), resultat: Math.round(resultatTotal), lots };
}

// Arrondit à l'aUEC entier. Le reste va à celui qui a le plus de parts (premier inscrit si égalité).
function arrondir(exact, parts, ordre) {
  const soldes = {};
  for (const id of Object.keys(exact)) soldes[id] = Math.round(exact[id]);
  const reste = -Object.values(soldes).reduce((s, v) => s + v, 0);
  if (reste !== 0) {
    const rang = id => { const i = ordre.indexOf(id); return i < 0 ? Infinity : i; };
    const candidats = Object.keys(soldes).sort((a, b) => (parts[b] || 0) - (parts[a] || 0) || rang(a) - rang(b));
    soldes[candidats[0]] += reste;
  }
  for (const id of Object.keys(soldes)) if (soldes[id] === 0 && !(id in parts) && exact[id] === 0) delete soldes[id];
  return soldes;
}

// Propose peu de virements : le plus gros débiteur paie le plus gros créancier, et ainsi de suite.
function virementsMinimaux(soldes) {
  const crediteurs = Object.entries(soldes).filter(([, v]) => v > 0).map(([id, v]) => ({ id, v }));
  const debiteurs = Object.entries(soldes).filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v }));
  const virements = [];
  while (crediteurs.length && debiteurs.length) {
    crediteurs.sort((x, y) => y.v - x.v);
    debiteurs.sort((x, y) => y.v - x.v);
    const c = crediteurs[0], d = debiteurs[0];
    const montant = Math.min(c.v, d.v);
    virements.push({ de: d.id, a: c.id, montant });
    c.v -= montant; d.v -= montant;
    if (c.v === 0) crediteurs.shift();
    if (d.v === 0) debiteurs.shift();
  }
  return virements;
}

// Additionne les soldes de plusieurs soirées, puis retire les virements déjà réglés.
function cumulerSoldes(listeSoldes, virementsRegles) {
  const total = {};
  const ajouter = (id, v) => { total[id] = (total[id] || 0) + v; };
  for (const soldes of listeSoldes) for (const [id, v] of Object.entries(soldes)) ajouter(id, v);
  for (const v of virementsRegles) { ajouter(v.de, v.montant); ajouter(v.a, -v.montant); }
  return total;
}

// Lit "1.7M", "250k", "1 761 000", "12,5". Renvoie null si le texte n'est pas un montant positif.
function lireMontant(texte) {
  const t = String(texte).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.').toLowerCase();
  const m = t.match(/^(\d+(?:\.\d+)?)([km]?)$/);
  if (!m) return null;
  const facteur = { '': 1, k: 1e3, m: 1e6 }[m[2]];
  return Math.round(Number(m[1]) * facteur * 100) / 100;
}

if (typeof module !== 'undefined') module.exports = { calculerSoiree, virementsMinimaux, cumulerSoldes, lireMontant };
