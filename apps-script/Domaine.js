// Règles métier : droits, saisies, clôture. Travaille sur une base en mémoire.
// base = { Membres: [...], Marchandises: [...], ... } : une liste d'objets par onglet du Sheet.
// Aucune dépendance à Google : testable sous Node.

/* global calculerSoiree, virementsMinimaux, cumulerSoldes */
if (typeof module !== 'undefined') {
  ({ calculerSoiree, virementsMinimaux, cumulerSoldes } = require('./Calcul.js')); // eslint-disable-line no-global-assign
}

const RANG = { Membre: 1, Tresorier: 2, Admin: 3 };
const TYPES = ['achat', 'vente', 'perte', 'butin'];

class Refus extends Error {}
const exiger = (condition, message) => { if (!condition) throw new Refus(message); };

/**
 * Applique une action. Renvoie { resultat, modifies: [noms d'onglets changés] }.
 * ctx = { moi (ligne Membres), maintenant (ISO), nouvelId(prefixe) }
 */
function traiter(base, ctx, action, d) {
  const moi = ctx.moi;
  const modifies = new Set();
  const ajouter = (onglet, ligne) => { base[onglet].push(ligne); modifies.add(onglet); return ligne; };
  const journal = (act, cible, detail) => ajouter('Journal', { horodatage: ctx.maintenant, membre_id: moi.id, action: act, cible, detail: detail ? JSON.stringify(detail) : '' });
  const marquer = (onglet) => modifies.add(onglet);

  exiger(moi && moi.etat_acces === 'valide', 'Ton accès n’est pas encore validé.');
  const rang = RANG[moi.statut] || 1;
  const soiree = id => { const s = base.Soirees.find(x => x.id === id); exiger(s, 'Soirée introuvable.'); return s; };
  const ouverte = s => exiger(s.etat === 'ouverte' || rang >= 2, 'Cette soirée est clôturée.');
  const lotDe = id => { const l = base.Lots.find(x => x.id === id); exiger(l, 'Lot introuvable.'); return l; };
  const membre = id => { const m = base.Membres.find(x => x.id === id); exiger(m, 'Membre introuvable.'); return m; };
  const presents = sid => base.Participants.filter(p => p.soiree_id === sid && p.etat === 'present');
  const estParticipant = (sid, mid) => presents(sid).some(p => p.membre_id === mid);
  const verifierStock = sid => {
    try { calculerSoiree(entreeCalcul(base, sid)); } catch (e) { throw new Refus(e.message); }
  };

  const actions = {
    ouvrirSoiree() {
      const nom = texte(d.nom) || `Soirée du ${ctx.maintenant.slice(0, 10)}`;
      const s = ajouter('Soirees', { id: ctx.nouvelId('S'), nom, ouverte_par: moi.id, ouverte_le: ctx.maintenant, etat: 'ouverte', cloturee_par: '', cloturee_le: '' });
      ajouter('Participants', { soiree_id: s.id, membre_id: moi.id, etat: 'present', redistribuer_part: '', ajoute_le: ctx.maintenant, retire_par: '', retire_le: '' });
      journal('ouvrir_soiree', s.id, { nom });
      return { soiree_id: s.id };
    },

    participer() {
      const s = soiree(d.soiree_id); ouverte(s);
      if (estParticipant(s.id, moi.id)) return {};
      ajouter('Participants', { soiree_id: s.id, membre_id: moi.id, etat: 'present', redistribuer_part: '', ajoute_le: ctx.maintenant, retire_par: '', retire_le: '' });
      // Arrivée tardive : ON sur les nouveaux lots seulement, donc OFF sur les lots existants.
      for (const l of base.Lots.filter(x => x.soiree_id === s.id)) {
        ajouter('Concernes', { lot_id: l.id, membre_id: moi.id, actif: 'non', parts: '1', modifie_par: moi.id, modifie_le: ctx.maintenant });
      }
      journal('participer', s.id);
      return {};
    },

    retirerParticipant() {
      const s = soiree(d.soiree_id); ouverte(s);
      const p = presents(s.id).find(x => x.membre_id === d.membre_id);
      exiger(p, 'Ce membre ne participe pas.');
      Object.assign(p, { etat: 'retire', redistribuer_part: d.redistribuer ? 'oui' : 'non', retire_par: moi.id, retire_le: ctx.maintenant });
      marquer('Participants');
      if (d.redistribuer) {
        for (const c of base.Concernes.filter(c => c.membre_id === d.membre_id && base.Lots.some(l => l.id === c.lot_id && l.soiree_id === s.id))) {
          c.actif = 'non'; c.modifie_par = moi.id; c.modifie_le = ctx.maintenant;
        }
        marquer('Concernes');
      }
      journal('retirer_participant', s.id, { membre_id: d.membre_id, redistribuer: !!d.redistribuer });
      return {};
    },

    ajouterMarchandise() {
      const nom = texte(d.nom);
      exiger(nom, 'Donne un nom à la marchandise.');
      exiger(['SCU', 'unités', 'boîtes'].includes(d.unite), 'Choisis une unité.');
      const existe = base.Marchandises.find(m => normaliser(m.nom) === normaliser(nom));
      if (existe) return { marchandise_id: existe.id };
      const m = ajouter('Marchandises', { id: ctx.nouvelId('M'), nom, unite: d.unite, cree_par: moi.id, cree_le: ctx.maintenant });
      journal('ajouter_marchandise', m.id, { nom, unite: d.unite });
      return { marchandise_id: m.id };
    },

    saisir() {
      exiger(TYPES.includes(d.type), 'Type de saisie inconnu.');
      exiger(d.client_id, 'Saisie sans identifiant.');
      const doublon = base.Mouvements.find(m => m.client_id === d.client_id);
      if (doublon) return { mouvement_id: doublon.id, deja: true };
      const s = soiree(d.soiree_id); ouverte(s);
      const quantite = Number(d.quantite);
      exiger(quantite > 0, 'La quantité doit être positive.');
      const montant = ['achat', 'vente'].includes(d.type) ? Number(d.montant_total) : 0;
      exiger(montant >= 0 && isFinite(montant), 'Montant invalide.');
      const auteur = d.membre_id || moi.id;
      membre(auteur);

      let lot;
      if (d.lot_id) {
        lot = lotDe(d.lot_id);
        exiger(lot.soiree_id === s.id, 'Ce lot n’est pas dans cette soirée.');
      } else {
        exiger(d.type === 'achat' || d.type === 'butin', 'Choisis le lot.');
        exiger(base.Marchandises.some(m => m.id === d.marchandise_id), 'Marchandise introuvable.');
        lot = base.Lots.find(l => l.soiree_id === s.id && l.marchandise_id === d.marchandise_id && !l.lot_origine_id && l.etat === 'ouvert')
          || creerLot(s.id, d.marchandise_id, '');
      }
      const m = ajouter('Mouvements', {
        id: ctx.nouvelId('V'), client_id: d.client_id, version_de: d.version_de || '', soiree_id: s.id, lot_id: lot.id,
        type: d.type, quantite: String(quantite), montant_total: String(montant), membre_id: auteur,
        lieu: texte(d.lieu), cause: texte(d.cause), etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant,
      });
      verifierStock(s.id);
      journal('saisir', m.id, { type: d.type, lot: lot.id, quantite, montant });
      return { mouvement_id: m.id, lot_id: lot.id };
    },

    annuler() {
      const m = base.Mouvements.find(x => x.id === d.mouvement_id);
      exiger(m && m.etat === 'actif', 'Saisie introuvable ou déjà annulée.');
      const s = soiree(m.soiree_id);
      exiger(rang >= 2 || (m.saisi_par === moi.id && s.etat === 'ouverte'), 'Tu peux annuler tes propres saisies tant que la soirée est ouverte.');
      m.etat = 'annule'; marquer('Mouvements');
      verifierStock(s.id); // une vente annulée ne casse rien ; un achat annulé peut rendre le stock négatif
      journal('annuler', m.id);
      return {};
    },

    corriger() {
      const ancien = base.Mouvements.find(x => x.id === d.mouvement_id);
      exiger(ancien && ancien.etat === 'actif', 'Saisie introuvable ou déjà annulée.');
      const s = soiree(ancien.soiree_id);
      exiger(rang >= 2 || (ancien.saisi_par === moi.id && s.etat === 'ouverte'), 'Tu ne peux pas corriger cette saisie.');
      ancien.etat = 'annule'; marquer('Mouvements');
      const r = traiterSous('saisir', { ...d, soiree_id: s.id, lot_id: ancien.lot_id, type: ancien.type, version_de: ancien.id });
      journal('corriger', ancien.id, { nouvelle: r.mouvement_id });
      return r;
    },

    basculerConcerne() {
      const lot = lotDe(d.lot_id); const s = soiree(lot.soiree_id); ouverte(s);
      exiger(d.membre_id === moi.id || d.confirme, 'Confirme pour modifier un autre membre.');
      let c = base.Concernes.find(x => x.lot_id === lot.id && x.membre_id === d.membre_id);
      if (!c) c = ajouter('Concernes', { lot_id: lot.id, membre_id: d.membre_id, actif: 'non', parts: '1', modifie_par: '', modifie_le: '' });
      Object.assign(c, { actif: d.actif ? 'oui' : 'non', modifie_par: moi.id, modifie_le: ctx.maintenant });
      marquer('Concernes');
      journal('concerne', lot.id, { membre_id: d.membre_id, actif: !!d.actif });
      return {};
    },

    regleLot() {
      const lot = lotDe(d.lot_id); const s = soiree(lot.soiree_id); ouverte(s);
      if (d.regle_pertes) {
        exiger(['partage', 'acheteur'].includes(d.regle_pertes), 'Règle de pertes inconnue.');
        lot.regle_pertes = d.regle_pertes; marquer('Lots');
      }
      for (const [mid, n] of Object.entries(d.parts || {})) {
        exiger(Number(n) >= 0 && Number(n) <= 100, 'Nombre de parts invalide.');
        const c = base.Concernes.find(x => x.lot_id === lot.id && x.membre_id === mid);
        exiger(c, 'Ce membre n’est pas dans la liste du lot.');
        c.parts = String(Number(n)); c.modifie_par = moi.id; c.modifie_le = ctx.maintenant;
        marquer('Concernes');
      }
      journal('regle_lot', lot.id, { regle_pertes: d.regle_pertes, parts: d.parts });
      return {};
    },

    cloturer() {
      const s = soiree(d.soiree_id);
      exiger(s.etat === 'ouverte', 'Soirée déjà clôturée.');
      exiger(estParticipant(s.id, moi.id) || rang >= 2, 'Seul un participant peut clôturer.');
      const calc = calculerSoiree(entreeCalcul(base, s.id));
      const choix = d.stock || {};
      for (const lot of base.Lots.filter(l => l.soiree_id === s.id)) {
        const restant = calc.lots[lot.id] ? calc.lots[lot.id].stock : 0;
        if (restant <= 1e-9) { lot.etat = 'termine'; continue; }
        const c = choix[lot.id];
        exiger(c && (c.choix === 'perte' || c.choix === 'report'), 'Dis ce que devient le stock restant de chaque lot.');
        if (c.choix === 'perte') {
          ajouter('Mouvements', {
            id: ctx.nouvelId('V'), client_id: ctx.nouvelId('C'), version_de: '', soiree_id: s.id, lot_id: lot.id, type: 'perte',
            quantite: String(restant), montant_total: '0', membre_id: moi.id, lieu: '', cause: 'Stock invendu à la clôture',
            etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant,
          });
          lot.etat = 'termine';
        } else {
          exiger(c.garde_par, 'Dis qui garde le stock en soute.');
          exiger(['achat', 'vente'].includes(c.benefice), 'Dis qui touchera le bénéfice.');
          Object.assign(lot, { etat: 'reporte', garde_par: c.garde_par, regle_benefice: c.benefice });
        }
      }
      marquer('Lots');
      Object.assign(s, { etat: 'cloturee', cloturee_par: moi.id, cloturee_le: ctx.maintenant });
      marquer('Soirees');
      journal('cloturer', s.id, { stock: choix });
      return {};
    },

    // Vendre un stock reporté : le lot d'origine passe dans la nouvelle soirée sous forme d'un lot lié.
    reprendreLot() {
      const origine = lotDe(d.lot_id);
      exiger(origine.etat === 'reporte', 'Ce lot n’est pas en report.');
      const s = soiree(d.soiree_id); ouverte(s);
      const calc = calculerSoiree(entreeCalcul(base, origine.soiree_id));
      const restant = calc.lots[origine.id].stock;
      const lot = creerLot(s.id, origine.marchandise_id, origine.id, origine.regle_benefice === 'achat' ? origine.id : null);
      const parAcheteur = calc.lots[origine.id].report_par_acheteur;
      const total = Object.values(parAcheteur).reduce((a, b) => a + b, 0);
      // Stock venu uniquement d'un butin : rien à rembourser, il repart à coût zéro.
      const entrees = total > 0 ? Object.entries(parAcheteur).map(([mid, montant]) => [mid, montant, restant * montant / total]) : [[origine.garde_par || moi.id, 0, restant]];
      for (const [mid, montant, quantite] of entrees) {
        ajouter('Mouvements', {
          id: ctx.nouvelId('V'), client_id: ctx.nouvelId('C'), version_de: '', soiree_id: s.id, lot_id: lot.id, type: total > 0 ? 'report' : 'butin',
          quantite: String(quantite), montant_total: String(montant), membre_id: mid, lieu: '', cause: `Report du lot ${origine.id}`,
          etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant,
        });
      }
      origine.etat = 'repris'; marquer('Lots');
      journal('reprendre_lot', lot.id, { origine: origine.id });
      return { lot_id: lot.id };
    },

    marquerRegle() {
      const s = soiree(d.soiree_id);
      exiger(d.de === moi.id || rang >= 2, 'Seul celui qui paie marque le virement réglé.');
      const montant = Math.round(Number(d.montant));
      exiger(montant > 0, 'Montant invalide.');
      const dus = vueSoiree(base, s.id).virements;
      exiger(dus.some(v => v.de === d.de && v.a === d.a && v.montant >= montant), 'Ce virement n’est pas dû.');
      const v = ajouter('Virements', { id: ctx.nouvelId('R'), soiree_id: s.id, de_membre: d.de, a_membre: d.a, montant: String(montant), type: 'regle', origine_mouvement_id: '', etat: 'regle', regle_par: moi.id, regle_le: ctx.maintenant });
      journal('regle', v.id, { de: d.de, a: d.a, montant });
      return {};
    },

    changerPseudo() {
      const cible = membre(d.membre_id || moi.id);
      exiger(cible.id === moi.id || rang >= 2, 'Tu ne peux changer que ton pseudo.');
      const pseudo = texte(d.pseudo);
      exiger(pseudo && pseudo.length <= 40, 'Pseudo vide ou trop long.');
      cible.pseudo = pseudo; marquer('Membres');
      journal('pseudo', cible.id, { pseudo });
      return {};
    },

    validerAcces() {
      exiger(rang >= 2, 'Réservé aux Trésoriers et Admins.');
      const cible = membre(d.membre_id);
      exiger(cible.etat_acces === 'en_attente', 'Pas de demande en attente.');
      Object.assign(cible, { etat_acces: d.accepter ? 'valide' : 'refuse', valide_par: moi.id, valide_le: ctx.maintenant });
      marquer('Membres');
      journal(d.accepter ? 'valider_acces' : 'refuser_acces', cible.id);
      return {};
    },

    retirerAcces() {
      exiger(rang >= 3, 'Réservé aux Admins.');
      const cible = membre(d.membre_id);
      exiger(cible.fondateur !== 'oui', 'L’Admin fondateur ne peut pas perdre son accès.');
      cible.etat_acces = d.retablir ? 'valide' : 'retire'; marquer('Membres');
      journal(d.retablir ? 'retablir_acces' : 'retirer_acces', cible.id);
      return {};
    },

    changerStatut() {
      exiger(rang >= 3, 'Réservé aux Admins.');
      exiger(RANG[d.statut], 'Statut inconnu.');
      const cible = membre(d.membre_id);
      exiger(cible.fondateur !== 'oui', 'Le statut de l’Admin fondateur ne change pas.');
      cible.statut = d.statut; marquer('Membres');
      journal('statut', cible.id, { statut: d.statut });
      return {};
    },
  };

  function creerLot(sid, marchandiseId, origineId, concernesDuLot) {
    const lot = ajouter('Lots', { id: ctx.nouvelId('L'), soiree_id: sid, marchandise_id: marchandiseId, lot_origine_id: origineId || '', regle_benefice: '', regle_pertes: 'partage', etat: 'ouvert', garde_par: '', cree_par: moi.id, cree_le: ctx.maintenant });
    // Bénéfice aux participants de la soirée d'achat : on recopie la liste du lot d'origine.
    const source = concernesDuLot
      ? base.Concernes.filter(c => c.lot_id === concernesDuLot).map(c => ({ membre_id: c.membre_id, actif: c.actif, parts: c.parts }))
      : presents(sid).map(p => ({ membre_id: p.membre_id, actif: 'oui', parts: '1' }));
    for (const c of source) ajouter('Concernes', { lot_id: lot.id, ...c, modifie_par: moi.id, modifie_le: ctx.maintenant });
    return lot;
  }

  function traiterSous(nom, donnees) { const avant = d; d = donnees; try { return actions[nom](); } finally { d = avant; } }

  exiger(actions[action], 'Action inconnue.');
  const resultat = actions[action]();
  // Aucune action ne doit laisser une soirée incalculable (stock négatif, lot sans personne concernée).
  for (const s of base.Soirees) verifierStock(s.id);
  return { resultat, modifies: [...modifies] };
}

// Prépare l'entrée du moteur de calcul pour une soirée.
function entreeCalcul(base, sid) {
  const lots = base.Lots.filter(l => l.soiree_id === sid).map(l => ({
    id: l.id, regle_pertes: l.regle_pertes,
    concernes: base.Concernes.filter(c => c.lot_id === l.id).map(c => ({ membre_id: c.membre_id, parts: Number(c.parts), actif: c.actif === 'oui' })),
  }));
  const mouvements = base.Mouvements.filter(m => m.soiree_id === sid).map(m => ({ ...m, quantite: Number(m.quantite), montant_total: Number(m.montant_total) }));
  const ordre = base.Membres.map(m => m.id);
  return { lots, mouvements, ordre };
}

// Décompte d'une soirée : soldes, stocks, virements restant dus (après ceux déjà réglés).
function vueSoiree(base, sid) {
  const calc = calculerSoiree(entreeCalcul(base, sid));
  const regles = base.Virements.filter(v => v.soiree_id === sid && v.etat === 'regle').map(v => ({ de: v.de_membre, a: v.a_membre, montant: Number(v.montant) }));
  const restant = cumulerSoldes([calc.soldes], regles);
  return { soldes: calc.soldes, resultat: calc.resultat, lots: calc.lots, regles, virements: virementsMinimaux(restant) };
}

// Ce que la page reçoit. Un membre non validé ne voit que lui-même.
function vue(base, moi) {
  const publicMembre = m => ({ id: m.id, pseudo: m.pseudo, statut: m.statut, etat_acces: m.etat_acces, fondateur: m.fondateur === 'oui' });
  if (!moi || moi.etat_acces !== 'valide') return { moi: moi && publicMembre(moi) };
  const rang = RANG[moi.statut] || 1;
  const soirees = base.Soirees.map(s => ({ ...s, decompte: vueSoiree(base, s.id) }));
  const tousRegles = base.Virements.filter(v => v.etat === 'regle').map(v => ({ de: v.de_membre, a: v.a_membre, montant: Number(v.montant) }));
  const cumul = cumulerSoldes(soirees.map(s => s.decompte.soldes), tousRegles);
  return {
    moi: publicMembre(moi),
    membres: base.Membres.filter(m => rang >= 2 || m.etat_acces === 'valide').map(publicMembre),
    marchandises: base.Marchandises,
    soirees,
    participants: base.Participants,
    lots: base.Lots,
    concernes: base.Concernes,
    mouvements: base.Mouvements,
    soldes: rang >= 2 ? cumul : { [moi.id]: cumul[moi.id] || 0 },
    journal: rang >= 2 ? base.Journal.slice(-500) : base.Journal.filter(j => j.membre_id === moi.id).slice(-100),
  };
}

// Nettoie un texte saisi : espaces, longueur.
function texte(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim().slice(0, 200);
}

// Empêche Google Sheets de lire une valeur comme une formule. Appliqué à chaque écriture.
function neutraliser(v) {
  const t = String(v);
  return /^[=+\-@]/.test(t) ? `'${t}` : t;
}
const normaliser = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

if (typeof module !== 'undefined') module.exports = { traiter, vue, vueSoiree, texte, neutraliser, Refus };
