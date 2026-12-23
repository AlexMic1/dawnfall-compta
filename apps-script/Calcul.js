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
  // Chaque lot suit la règle de sa soirée, sauf un lot repris d'une soirée d'avant la 1.3 (lot.calcul = '').
  const regle = l => (l.calcul !== undefined ? l.calcul : entree.calcul) === 'acheteur';
  const parties = [
    calculerCommun({ ...entree, lots: entree.lots.filter(l => !regle(l)) }),
    calculerParAcheteur({ ...entree, lots: entree.lots.filter(regle) }),
  ];
  const exact = {}, parts = {}, benefice = {}, lots = {};
  let resultat = 0;
  for (const p of parties) {
    for (const [k, v] of Object.entries(p.exact)) exact[k] = (exact[k] || 0) + v;
    for (const [k, v] of Object.entries(p.parts)) parts[k] = (parts[k] || 0) + v;
    for (const [k, v] of Object.entries(p.benefice)) benefice[k] = (benefice[k] || 0) + v;
    Object.assign(lots, p.lots);
    resultat += p.resultat;
  }
  return { soldes: arrondir(exact, parts, entree.ordre || []), resultat: Math.round(resultat), lots, benefice: arrondirTout(benefice) };
}

// Règle d'avant la 1.3 : un lot commun par marchandise, coût moyen, acheteurs remboursés au prorata.
function calculerCommun(entree) {
  const exact = {};
  const parts = {};
  const ajouter = (id, montant) => { exact[id] = (exact[id] || 0) + montant; };
  const lots = {};
  const benefice = {};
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
      benefice[c.membre_id] = (benefice[c.membre_id] || 0) + resultat * Number(c.parts) / totalParts;
    }

    resultatTotal += resultat;
    lots[lot.id] = { cout_moyen: coutMoyen, stock, resultat, report_par_acheteur: reportParAcheteur };
  }

  return { exact, parts, benefice, lots, resultat: resultatTotal };
}

const arrondirTout = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
const SORTIES = ['vente', 'perte', 'transfert'];

// Partage figé d'une vente ou d'une perte partagée (1.4) : "id:parts,id:parts". Sans ":", les parts du lot.
function lireBeneficiaires(texte) {
  return String(texte || '').split(',').map(x => x.trim()).filter(Boolean).map(x => {
    const [id, p] = x.split(':');
    return { id: id.trim(), parts: p === undefined || p.trim() === '' ? null : Number(p) };
  });
}
const ecrireBeneficiaires = liste => liste.map(b => `${b.id}:${b.parts}`).join(',');

/**
 * Règle des soirées ouvertes depuis la 1.3 : chaque acheteur garde son stock et son coût.
 * Un stock non vendu reste à son acheteur : personne ne lui doit rien tant qu'il n'est pas vendu.
 * Les saisies sont lues dans l'ordre. Une vente ou une perte dit de quel stock elle vient (stock_de,
 * vide = commun, au prorata de ce qui reste à chacun). Le coût des unités sorties rembourse leur
 * propriétaire. Le bénéfice d'une vente va à ses bénéficiaires, le propriétaire du stock vendu toujours
 * compris. Depuis la 1.4, chaque vente garde ses bénéficiaires et leurs parts ("id:parts") : changer le lot
 * ne change plus les ventes faites. Sans liste (saisie d'avant), les concernés du lot. Une perte reste au
 * propriétaire, sauf si elle est partagée (partage = 'oui'), avec la même règle de liste.
 * Un transfert (stock ramené ailleurs, ou retiré) sort sans argent.
 */
function calculerParAcheteur(entree) {
  const exact = {};
  const parts = {};
  const benefice = {};
  const ajouter = (id, montant) => { exact[id] = (exact[id] || 0) + montant; };
  const lots = {};
  let resultatTotal = 0;

  for (const lot of entree.lots) {
    const mvts = entree.mouvements.filter(m => m.lot_id === lot.id && m.etat !== 'annule');
    const actifs = lot.concernes.filter(c => c.actif !== false && Number(c.parts) > 0);
    const partsDe = id => { const c = lot.concernes.find(x => x.membre_id === id); return c && Number(c.parts) > 0 ? Number(c.parts) : 1; };
    const stock = {}; // membre -> { q, cout }
    const detail = {}; // membre -> chiffres pour l'affichage
    const ligne = id => (detail[id] = detail[id] || { achete: 0, achete_cout: 0, sorti: 0, rembourse: 0 });
    let resultat = 0;
    let entrees = 0, coutEntrees = 0;
    const beneficeLot = {};
    const ventes = []; // chaque vente ou perte partagée, pour l'affichage : qui touche combien

    // Partage un montant (bénéfice ou perte) entre des membres, au prorata de leurs parts.
    const partager = (montant, liste) => {
      const tot = liste.reduce((a, b) => a + b.parts, 0);
      if (Math.abs(montant) > 1e-9 && !tot) throw new Error('Il faut au moins une personne concernée par chaque lot qui a un résultat.');
      const repartition = {};
      for (const b of liste) {
        const part = tot ? montant * b.parts / tot : 0;
        ajouter(b.id, part);
        benefice[b.id] = (benefice[b.id] || 0) + part;
        beneficeLot[b.id] = (beneficeLot[b.id] || 0) + part;
        parts[b.id] = (parts[b.id] || 0) + b.parts;
        repartition[b.id] = part;
      }
      return repartition;
    };
    // Liste figée de la saisie, sinon les concernés du lot. Le propriétaire du stock sorti est toujours dedans.
    const liste = (m, proprietaires) => {
      const lus = lireBeneficiaires(m.beneficiaires);
      const l = (lus.length ? lus : actifs.map(c => ({ id: c.membre_id, parts: null })))
        .map(b => ({ id: b.id, parts: b.parts === null || !(b.parts >= 0) ? partsDe(b.id) : b.parts }));
      for (const [id] of proprietaires) if (!l.some(b => b.id === id)) l.push({ id, parts: partsDe(id) });
      return l.filter(b => b.parts > 0);
    };

    for (const m of mvts) {
      const q = Number(m.quantite);
      if (ENTREES.includes(m.type)) {
        const cout = m.type === 'butin' ? 0 : Number(m.montant_total);
        const s = stock[m.membre_id] = stock[m.membre_id] || { q: 0, cout: 0 };
        s.q += q; s.cout += cout;
        ligne(m.membre_id).achete += q; ligne(m.membre_id).achete_cout += cout;
        entrees += q; coutEntrees += cout;
        continue;
      }
      if (!SORTIES.includes(m.type)) continue;
      // Qui fournit les unités sorties, et à quel coût.
      const dispo = Object.entries(stock).filter(([, s]) => s.q > 1e-9);
      const total = dispo.reduce((a, [, s]) => a + s.q, 0);
      let prises;
      if (m.stock_de) {
        const s = stock[m.stock_de];
        if (!s || s.q < q - 1e-9) throw new Error('Stock insuffisant chez ce propriétaire : on ne peut pas sortir plus que ce qui lui reste.');
        prises = [[m.stock_de, q]];
      } else {
        if (total < q - 1e-9) throw new Error('Stock insuffisant dans ce lot : on ne peut pas vendre ou perdre plus que ce qui reste.');
        prises = dispo.map(([id, s]) => [id, q * s.q / total]);
      }
      let cout = 0;
      const proprietaires = [];
      for (const [id, n] of prises) {
        const s = stock[id];
        const c = s.q > 1e-9 ? s.cout * n / s.q : 0;
        s.q -= n; s.cout -= c;
        if (s.q < 1e-9) { s.q = 0; s.cout = 0; }
        ligne(id).sorti += n;
        cout += c;
        proprietaires.push([id, c]);
      }
      if (m.type === 'transfert') continue;
      if (m.type === 'vente') {
        for (const [id, c] of proprietaires) { ajouter(id, c); ligne(id).rembourse += c; }
        ajouter(m.membre_id, -Number(m.montant_total));
        const gain = Number(m.montant_total) - cout;
        const l = liste(m, proprietaires);
        const repartition = partager(gain, l);
        ventes.push({ id: m.id, type: 'vente', gain, cout, parts: Object.fromEntries(l.map(b => [b.id, b.parts])), repartition, rembourse: Object.fromEntries(proprietaires) });
        resultat += gain;
      } else if (m.partage === 'oui') {
        // Perte partagée : le propriétaire est remboursé, la perte se répartit entre les bénéficiaires.
        for (const [id, c] of proprietaires) { ajouter(id, c); ligne(id).rembourse += c; }
        const l = liste(m, proprietaires);
        const repartition = partager(-cout, l);
        ventes.push({ id: m.id, type: 'perte', gain: -cout, cout, parts: Object.fromEntries(l.map(b => [b.id, b.parts])), repartition, rembourse: Object.fromEntries(proprietaires) });
        resultat -= cout;
      }
    }

    const reste = {};
    for (const [id, s] of Object.entries(stock)) if (s.q > 1e-9) reste[id] = { quantite: s.q, cout: s.cout };
    for (const [id, l] of Object.entries(detail)) { l.reste = reste[id] ? reste[id].quantite : 0; l.reste_cout = reste[id] ? reste[id].cout : 0; }
    resultatTotal += resultat;
    lots[lot.id] = {
      cout_moyen: entrees > 0 ? coutEntrees / entrees : 0,
      stock: Object.values(reste).reduce((a, s) => a + s.quantite, 0),
      resultat, stock_par_membre: reste, detail, benefice: arrondirTout(beneficeLot),
      ventes: ventes.map(v => ({ ...v, gain: Math.round(v.gain), cout: Math.round(v.cout), repartition: arrondirTout(v.repartition), rembourse: arrondirTout(v.rembourse) })),
    };
  }

  return { exact, parts, benefice, lots, resultat: resultatTotal };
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

if (typeof module !== 'undefined') module.exports = { calculerSoiree, virementsMinimaux, cumulerSoldes, lireMontant, lireBeneficiaires, ecrireBeneficiaires };
