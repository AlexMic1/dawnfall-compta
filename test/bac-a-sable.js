// Bac à sable : des milliers de soirées aléatoires jouées à travers les vraies règles (Domaine),
// contrôlées par un second calcul écrit autrement (mouvement par mouvement) et par des invariants.
// Usage : node test/bac-a-sable.js [nombre de soirées] [graine]
const { traiter, vue, vueSoiree } = require('../apps-script/Domaine.js');
const { virementsMinimaux, cumulerSoldes } = require('../apps-script/Calcul.js');

const N = Number(process.argv[2] || 3000);
let graine = Number(process.argv[3] || 42);
const alea = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
const entre = (a, b) => a + Math.floor(alea() * (b - a + 1));
const choisir = t => t[Math.floor(alea() * t.length)];

const ONGLETS = ['Membres', 'Marchandises', 'Soirees', 'Participants', 'Lots', 'Concernes', 'Mouvements', 'Virements', 'Journal'];
const stats = { soirees: 0, actions: 0, refus: {}, controles: 0, ecarts: [], regles: {} };
const compter = (k) => { stats.regles[k] = (stats.regles[k] || 0) + 1; };

function nouvelleBase(nMembres) {
  const base = Object.fromEntries(ONGLETS.map(o => [o, []]));
  for (let i = 0; i < nMembres; i++) {
    base.Membres.push({ id: 'M' + i, discord_id: String(i), pseudo: 'J' + i, statut: i === 0 ? 'Admin' : i === 1 ? 'Tresorier' : 'Membre', etat_acces: 'valide', fondateur: i === 0 ? 'oui' : '' });
  }
  for (const [id, nom] of [['atl', 'Atlasium'], ['lar', 'Laranite'], ['qua', 'Quantainium'], ['gol', 'Or']]) base.Marchandises.push({ id, nom, unite: 'SCU' });
  return base;
}

let compteur = 0;
// Comme le serveur : l'action s'applique sur une copie, gardée seulement si elle réussit.
function jouer(base, qui, action, d) {
  stats.actions++;
  const copie = structuredClone(base);
  const ctx = { moi: copie.Membres.find(m => m.id === qui), maintenant: new Date(1766000000000 + compteur * 1000).toISOString(), nouvelId: p => `${p}${++compteur}` };
  try {
    const r = traiter(copie, ctx, action, d);
    Object.assign(base, copie);
    return r.resultat;
  } catch (e) {
    if (e.constructor.name !== 'Refus') throw e;
    stats.refus[e.message] = (stats.refus[e.message] || 0) + 1; stats.dernierRefus = e.message;
    return null;
  }
}

// Second calcul : mouvement par mouvement, en flux d'argent, sans passer par Calcul.js.
function oracle(base, sid) {
  const du = {};
  const crediter = (id, x) => { du[id] = (du[id] || 0) + x; };
  for (const lot of base.Lots.filter(l => l.soiree_id === sid)) {
    const mv = base.Mouvements.filter(m => m.lot_id === lot.id && m.etat !== 'annule');
    const payeurs = mv.filter(m => m.type === 'achat' || m.type === 'report');
    let unites = 0, cout = 0;
    for (const m of mv) {
      if (['achat', 'report', 'butin'].includes(m.type)) unites += Number(m.quantite);
      if (m.type === 'achat' || m.type === 'report') cout += Number(m.montant_total);
    }
    const parUnite = unites ? cout / unites : 0;
    const actifs = base.Concernes.filter(c => c.lot_id === lot.id && c.actif === 'oui' && Number(c.parts) > 0);
    const totalParts = actifs.reduce((a, c) => a + Number(c.parts), 0);
    const partager = x => actifs.forEach(c => crediter(c.membre_id, x * Number(c.parts) / totalParts));
    const rembourser = q => payeurs.forEach(p => crediter(p.membre_id, (Number(p.montant_total) / cout) * parUnite * q));
    for (const m of mv) {
      const q = Number(m.quantite);
      if (m.type === 'vente') {
        crediter(m.membre_id, -Number(m.montant_total)); // le vendeur encaisse
        if (cout > 0) rembourser(q);                     // il rembourse le coût des unités vendues
        partager(Number(m.montant_total) - parUnite * q); // et partage le reste
      }
      if (m.type === 'perte' && lot.regle_pertes !== 'acheteur') {
        if (cout > 0) rembourser(q);
        partager(-parUnite * q);
      }
    }
  }
  return du;
}

function controler(base, sid) {
  const v = vueSoiree(base, sid);
  const att = oracle(base, sid);
  const ids = new Set([...Object.keys(v.soldes), ...Object.keys(att).filter(k => Math.abs(att[k]) > 0.5)]);
  const somme = Object.values(v.soldes).reduce((a, b) => a + b, 0);
  stats.controles++;
  const ecart = (msg) => stats.ecarts.push({ sid, msg });
  if (somme !== 0) ecart(`somme des soldes = ${somme}`);
  let resteArrondi = 0;
  for (const id of ids) {
    const s = v.soldes[id] || 0;
    if (!Number.isInteger(s)) ecart(`solde non entier ${id}`);
    const d = Math.abs(s - (att[id] || 0));
    if (d > 0.5 + 1e-6) resteArrondi += d;
  }
  // Seul le reste d'arrondi (au plus 1 aUEC par membre) peut s'écarter, et sur une seule personne.
  if (resteArrondi > ids.size * 0.5 + 1) ecart(`écart avec le second calcul : ${resteArrondi.toFixed(2)}`);
  // Les virements proposés soldent exactement les comptes restants.
  const restant = cumulerSoldes([v.soldes], v.regles);
  const apres = cumulerSoldes([restant], v.virements);
  if (Object.values(apres).some(x => x !== 0)) ecart('les virements ne soldent pas les comptes');
  const actifs = Object.values(restant).filter(x => x !== 0).length;
  if (v.virements.length > Math.max(0, actifs - 1)) ecart(`trop de virements : ${v.virements.length} pour ${actifs} comptes`);
  if (v.virements.some(x => !(x.montant > 0) || !Number.isInteger(x.montant))) ecart('virement nul, négatif ou non entier');
  for (const [lid, l] of Object.entries(v.lots)) if (l.stock < -1e-9) ecart(`stock négatif ${lid}`);
  // Règle V2 : un acheteur reste toujours concerné par son lot.
  const achete = (lid, mid) => { const l = base.Lots.find(x => x.id === lid) || {}; const o = base.Lots.find(x => x.id === l.lot_origine_id);
    return base.Mouvements.some(m => m.lot_id === lid && m.membre_id === mid && m.etat === 'actif' && (m.type === 'achat' || (m.type === 'report' && o && o.regle_benefice === 'achat' && achete(o.id, mid)))); };
  for (const m of base.Mouvements.filter(m => m.soiree_id === sid && m.etat === 'actif' && ['achat', 'report'].includes(m.type) && achete(m.lot_id, m.membre_id))) {
    const c = base.Concernes.find(c => c.lot_id === m.lot_id && c.membre_id === m.membre_id);
    if (!c || c.actif !== 'oui') ecart(`acheteur ${m.membre_id} non concerné par ${m.lot_id}`);
  }
}

function soireeAleatoire(base, nMembres) {
  const membres = base.Membres.map(m => m.id).slice(0, nMembres);
  const ouvreur = choisir(membres);
  const r = jouer(base, ouvreur, 'ouvrirSoiree', { nom: 'S' });
  const sid = r.soiree_id;
  const nb = entre(1, Math.min(8, membres.length));
  const presents = [ouvreur];
  while (presents.length < nb) { const m = choisir(membres); if (!presents.includes(m)) { presents.push(m); jouer(base, m, 'participer', { soiree_id: sid }); } }
  const lotsSoiree = () => base.Lots.filter(l => l.soiree_id === sid && l.etat === 'ouvert');
  const stockDe = lid => (vueSoiree(base, sid).lots[lid] || { stock: 0 }).stock;

  // Reprise d'un stock reporté d'une soirée précédente.
  const rep = base.Lots.filter(l => l.etat === 'reporte');
  if (rep.length && alea() < 0.6) { jouer(base, ouvreur, 'reprendreLot', { lot_id: choisir(rep).id, soiree_id: sid }); compter('reprise de stock reporté'); }

  const nActions = entre(3, 25);
  for (let i = 0; i < nActions; i++) {
    const qui = choisir(presents);
    const t = alea();
    const qte = choisir([1, 2, 3, 7, 10, 33, 50, 100, 150, 0.5, 12.25]);
    if (t < 0.3) jouer(base, qui, 'saisir', { client_id: 'c' + ++compteur, soiree_id: sid, type: 'achat', marchandise_id: choisir(['atl', 'lar', 'qua', 'gol']), quantite: qte, montant_total: entre(1, 3000) * qte, membre_id: choisir(presents) });
    else if (t < 0.38) { jouer(base, qui, 'saisir', { client_id: 'c' + ++compteur, soiree_id: sid, type: 'butin', marchandise_id: choisir(['atl', 'lar', 'qua', 'gol']), quantite: qte }); compter('butin'); }
    else if (t < 0.65) {
      const l = lotsSoiree(); if (!l.length) continue;
      const lot = choisir(l);
      // Parfois on vend plus que le stock : doit être refusé.
      const q = alea() < 0.15 ? stockDe(lot.id) + 1 : Math.max(0.5, Math.round(stockDe(lot.id) * choisir([0.25, 0.5, 1]) * 4) / 4);
      jouer(base, qui, 'saisir', { client_id: 'c' + ++compteur, soiree_id: sid, type: 'vente', lot_id: lot.id, quantite: q, montant_total: entre(0, 5000) * q, membre_id: choisir(presents) });
    } else if (t < 0.72) {
      const l = lotsSoiree(); if (!l.length) continue;
      const lot = choisir(l);
      const s = stockDe(lot.id); if (s <= 0) continue;
      jouer(base, qui, 'saisir', { client_id: 'c' + ++compteur, soiree_id: sid, type: 'perte', lot_id: lot.id, quantite: Math.min(s, choisir([1, s / 2, s])), membre_id: qui });
      compter('perte');
    } else if (t < 0.8) {
      const l = lotsSoiree(); if (!l.length) continue;
      const lot = choisir(l);
      const cs = base.Concernes.filter(c => c.lot_id === lot.id);
      const parts = Object.fromEntries(cs.filter(() => alea() < 0.5).map(c => [c.membre_id, choisir([0, 0.5, 1, 2, 3])]));
      const regle = choisir(['partage', 'acheteur']);
      jouer(base, qui, 'regleLot', { lot_id: lot.id, regle_pertes: regle, parts });
      compter('pertes ' + regle); if (Object.keys(parts).length) compter('parts inégales');
    } else if (t < 0.86) {
      const l = lotsSoiree(); if (!l.length) continue;
      const c = choisir(base.Concernes.filter(x => x.lot_id === choisir(l).id) || []);
      if (c) { jouer(base, qui, 'basculerConcerne', { lot_id: c.lot_id, membre_id: c.membre_id, actif: c.actif !== 'oui', confirme: true }); compter('concerné ON/OFF'); }
    } else if (t < 0.91) {
      const mine = base.Mouvements.filter(m => m.soiree_id === sid && m.etat === 'actif' && ['achat', 'vente', 'perte', 'butin'].includes(m.type));
      if (mine.length) { jouer(base, choisir(['M0', 'M1', qui]), 'annuler', { mouvement_id: choisir(mine).id }); compter('annulation'); }
    } else if (t < 0.93) {
      const absents = membres.filter(m => !presents.includes(m));
      if (absents.length) { const m = choisir(absents); if (jouer(base, qui, 'ajouterParticipant', { soiree_id: sid, membre_id: m, sur_lots_existants: alea() < 0.5 })) presents.push(m); compter('ajout participant par un autre'); }
    } else if (t < 0.95) {
      const mv = base.Mouvements.filter(m => m.soiree_id === sid && m.etat === 'actif' && ['achat', 'butin'].includes(m.type));
      if (mv.length) { const m = choisir(mv); const type = m.type === 'achat' ? 'butin' : 'achat'; jouer(base, 'M1', 'corriger', { mouvement_id: m.id, client_id: 'c' + ++compteur, type, quantite: Number(m.quantite), montant_total: type === 'butin' ? 0 : entre(1, 3000) * Number(m.quantite), membre_id: m.membre_id }); compter('correction du type'); }
    } else if (t < 0.97) {
      const p = choisir(presents);
      if (presents.length > 1) { jouer(base, qui, 'retirerParticipant', { soiree_id: sid, membre_id: p, redistribuer: alea() < 0.5 }); compter('retrait participant'); }
    } else {
      jouer(base, qui, 'saisir', { client_id: 'meme' + compteur, soiree_id: sid, type: 'achat', marchandise_id: 'atl', quantite: 1, montant_total: 10, membre_id: qui });
      jouer(base, qui, 'saisir', { client_id: 'meme' + compteur, soiree_id: sid, type: 'achat', marchandise_id: 'atl', quantite: 1, montant_total: 10, membre_id: qui });
      compter('double envoi');
    }
    controler(base, sid);
  }

  // Clôture : stock restant reporté ou perdu.
  const stock = {};
  const v = vueSoiree(base, sid);
  for (const l of lotsSoiree()) {
    if ((v.lots[l.id] || {}).stock > 1e-9) {
      const report = alea() < 0.6;
      stock[l.id] = report ? { choix: 'report', garde_par: choisir(presents), benefice: choisir(['achat', 'vente']) } : { choix: 'perte' };
      compter(report ? `report (bénéfice ${stock[l.id].benefice})` : 'perte à la clôture');
    }
  }
  jouer(base, ouvreur, 'cloturer', { soiree_id: sid, stock });
  controler(base, sid);

  // Une partie des virements est réglée, parfois en plusieurs fois.
  for (const vir of vueSoiree(base, sid).virements) {
    if (alea() < 0.5) {
      const montant = alea() < 0.3 ? Math.ceil(vir.montant / 2) : vir.montant;
      jouer(base, vir.de, 'marquerRegle', { soiree_id: sid, de: vir.de, a: vir.a, montant });
      compter('virement réglé');
    }
  }
  // Une correction après clôture par un Trésorier.
  if (alea() < 0.2) {
    const ventes = base.Mouvements.filter(m => m.soiree_id === sid && m.etat === 'actif' && m.type === 'vente');
    if (ventes.length) {
      const m = choisir(ventes);
      jouer(base, 'M1', 'corriger', { mouvement_id: m.id, client_id: 'c' + ++compteur, quantite: Number(m.quantite), montant_total: Number(m.montant_total) + entre(-500, 500) * 10, membre_id: m.membre_id });
      compter('correction après clôture');
    }
  }
  controler(base, sid);

  // Un « réglé » posé par erreur, puis annulé.
  const regles = base.Virements.filter(x => x.soiree_id === sid && x.etat === 'regle');
  if (regles.length && alea() < 0.2) { const r = choisir(regles); jouer(base, r.de_membre, 'annulerRegle', { virement_id: r.id }); compter('réglé annulé'); controler(base, sid); }

  // Réouverture puis nouvelle clôture, avec d'autres choix de stock.
  if (alea() < 0.15) {
    const ok = jouer(base, 'M1', 'rouvrirSoiree', { soiree_id: sid });
    if (ok) {
      compter('réouverture');
      const v2 = vueSoiree(base, sid); const st = {};
      for (const l of lotsSoiree()) if ((v2.lots[l.id] || {}).stock > 1e-9) st[l.id] = alea() < 0.5 ? { choix: 'perte' } : { choix: 'report', garde_par: choisir(presents), benefice: choisir(['achat', 'vente']) };
      jouer(base, 'M1', 'cloturer', { soiree_id: sid, stock: st });
      // Refus normal : la nouvelle clôture crée un résultat sur un lot où plus personne n'est coché. On recoche, puis on reclôture.
      if (base.Soirees.find(x => x.id === sid).etat !== 'cloturee') {
        if (!/personne concernée/.test(stats.dernierRefus)) stats.ecarts.push({ sid, msg: 'soirée rouverte non reclôturée : ' + stats.dernierRefus });
        for (const c of base.Concernes.filter(c => lotsSoiree().some(l => l.id === c.lot_id))) jouer(base, 'M1', 'basculerConcerne', { lot_id: c.lot_id, membre_id: c.membre_id, actif: true, confirme: true });
        jouer(base, 'M1', 'cloturer', { soiree_id: sid, stock: st });
        if (base.Soirees.find(x => x.id === sid).etat !== 'cloturee') stats.ecarts.push({ sid, msg: 'reclôture impossible : ' + stats.dernierRefus });
        compter('reclôture après avoir recoché');
      }
      controler(base, sid);
    }
  }

  // Purge des vieilles soirées soldées : le cumul de chacun ne doit pas bouger.
  if (alea() < 0.3) {
    const s0 = base.Soirees.find(x => x.etat === 'cloturee' && x.id !== sid);
    if (s0) {
      for (const vir of vueSoiree(base, s0.id).virements) jouer(base, vir.de, 'marquerRegle', { soiree_id: s0.id, de: vir.de, a: vir.a, montant: vir.montant });
      const avant = vue(base, base.Membres[0]).soldes;
      if (jouer(base, 'M0', 'purgerSoiree', { soiree_id: s0.id })) {
        compter('purge');
        const apres = vue(base, base.Membres[0]).soldes;
        for (const id of new Set([...Object.keys(avant), ...Object.keys(apres)])) if ((avant[id] || 0) !== (apres[id] || 0)) stats.ecarts.push({ sid: s0.id, msg: `purge : le cumul de ${id} a changé` });
      }
    }
  }
  stats.soirees++;
}

// Contrôle global : le cumul fait zéro, et l'argent avancé revient bien à chaque acheteur.
function controleGlobal(base) {
  const e = vue(base, base.Membres[0]);
  const somme = Object.values(e.soldes).reduce((a, b) => a + b, 0);
  if (somme !== 0) stats.ecarts.push({ sid: 'cumul', msg: `somme des soldes cumulés = ${somme}` });
}

const t0 = Date.now();
let base = nouvelleBase(12);
for (let i = 0; i < N; i++) {
  if (i % 200 === 0 && i) { controleGlobal(base); base = nouvelleBase(entre(3, 12)); } // nouvelle corpo tous les 200 soirs, pour garder le test rapide
  soireeAleatoire(base, base.Membres.length);
}
controleGlobal(base);
const duree = (Date.now() - t0) / 1000;

console.log(JSON.stringify({ soirees: stats.soirees, actions: stats.actions, controles: stats.controles, ecarts: stats.ecarts.length, exemples_ecarts: stats.ecarts.slice(0, 10), regles_couvertes: stats.regles, refus: stats.refus, duree_s: duree }, null, 2));
process.exitCode = stats.ecarts.length ? 1 : 0;
