// Règles métier : droits, saisies, clôture. Travaille sur une base en mémoire.
// base = { Membres: [...], Marchandises: [...], ... } : une liste d'objets par onglet du Sheet.
// Aucune dépendance à Google : testable sous Node.

/* global calculerSoiree, virementsMinimaux, cumulerSoldes, lireBeneficiaires, ecrireBeneficiaires */
if (typeof module !== 'undefined') {
  ({ calculerSoiree, virementsMinimaux, cumulerSoldes, lireBeneficiaires, ecrireBeneficiaires } = require('./Calcul.js')); // eslint-disable-line no-global-assign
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
  const ajouter = (onglet, ligne) => { (base[onglet] = base[onglet] || []).push(ligne); modifies.add(onglet); return ligne; };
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
  // Acheteurs d'un lot. Pour un stock reporté, ce sont les acheteurs du lot d'origine, si le bénéfice reste à la soirée d'achat.
  const acheteurs = lotId => {
    const lot = base.Lots.find(l => l.id === lotId) || {};
    const origine = base.Lots.find(l => l.id === lot.lot_origine_id);
    const herites = origine && origine.regle_benefice === 'achat' ? acheteurs(origine.id) : new Set();
    const parAcheteur = parAcheteurDe(lot.soiree_id) && !lot.lot_origine_id;
    return new Set(base.Mouvements.filter(m => m.lot_id === lotId && m.etat === 'actif' && (m.type === 'achat' || (m.type === 'report' && (parAcheteur || herites.has(m.membre_id))))).map(m => m.membre_id));
  };
  const parAcheteurDe = sid => (base.Soirees.find(x => x.id === sid) || {}).calcul === 'acheteur';
  const participantOuGestion = s => exiger(estParticipant(s.id, moi.id) || rang >= 2, 'Réservé aux participants de la soirée.');
  const supprimer = (onglet, garder) => { const avant = base[onglet].length; base[onglet] = base[onglet].filter(garder); if (base[onglet].length !== avant) marquer(onglet); };
  const verifierStock = sid => {
    try { calculerSoiree(entreeCalcul(base, sid)); } catch (e) { throw new Refus(e.message); }
  };

  const actions = {
    ouvrirSoiree() {
      const nom = texte(d.nom) || `Soirée du ${ctx.maintenant.slice(0, 10)}`;
      // Depuis la 1.3, les nouvelles soirées suivent la règle « stock par acheteur ». Les anciennes gardent la leur.
      const s = ajouter('Soirees', { id: ctx.nouvelId('S'), nom, ouverte_par: moi.id, ouverte_le: ctx.maintenant, etat: 'ouverte', cloturee_par: '', cloturee_le: '', calcul: 'acheteur' });
      ajouter('Participants', { soiree_id: s.id, membre_id: moi.id, etat: 'present', redistribuer_part: '', ajoute_le: ctx.maintenant, retire_par: '', retire_le: '' });
      journal('ouvrir_soiree', s.id, { nom });
      return { soiree_id: s.id };
    },

    participer() {
      const s = soiree(d.soiree_id); ouverte(s);
      if (estParticipant(s.id, moi.id)) return {};
      ajouterPresent(s, moi.id, false);
      journal('participer', s.id);
      return {};
    },

    // Un participant inscrit un autre membre (absent de l'app ce soir-là, par exemple).
    ajouterParticipant() {
      const s = soiree(d.soiree_id); ouverte(s); participantOuGestion(s);
      const cible = membre(d.membre_id);
      exiger(cible.etat_acces === 'valide', 'Ce membre n’a pas accès à l’app.');
      exiger(!estParticipant(s.id, cible.id), 'Ce membre participe déjà.');
      ajouterPresent(s, cible.id, !!d.sur_lots_existants);
      journal('ajouter_participant', s.id, { membre_id: cible.id, sur_lots_existants: !!d.sur_lots_existants });
      return {};
    },

    retirerParticipant() {
      const s = soiree(d.soiree_id); ouverte(s);
      const p = presents(s.id).find(x => x.membre_id === d.membre_id);
      exiger(p, 'Ce membre ne participe pas.');
      Object.assign(p, { etat: 'retire', redistribuer_part: d.redistribuer ? 'oui' : 'non', retire_par: moi.id, retire_le: ctx.maintenant });
      marquer('Participants');
      if (d.redistribuer) {
        // Un acheteur reste toujours concerné par les lots où il a acheté.
        for (const c of base.Concernes.filter(c => c.membre_id === d.membre_id && base.Lots.some(l => l.id === c.lot_id && l.soiree_id === s.id) && !acheteurs(c.lot_id).has(d.membre_id))) {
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
      const existe = trouverMarchandise(nom);
      if (existe) return { marchandise_id: existe.id };
      const alias = texte(d.alias);
      const m = ajouter('Marchandises', { id: ctx.nouvelId('M'), nom, unite: d.unite, cree_par: moi.id, cree_le: ctx.maintenant, alias });
      journal('ajouter_marchandise', m.id, { nom, unite: d.unite });
      return { marchandise_id: m.id };
    },

    renommerMarchandise() {
      exiger(rang >= 2, 'Réservé aux Trésoriers et Admins.');
      const m = base.Marchandises.find(x => x.id === d.marchandise_id);
      exiger(m, 'Marchandise introuvable.');
      const nom = texte(d.nom);
      exiger(nom, 'Donne un nom à la marchandise.');
      const autre = trouverMarchandise(nom);
      exiger(!autre || autre.id === m.id, `« ${autre && autre.nom} » existe déjà. Fusionne les deux plutôt.`);
      const ancien = m.nom;
      m.nom = nom;
      if (d.alias !== undefined) m.alias = texte(d.alias);
      marquer('Marchandises');
      journal('renommer_marchandise', m.id, { ancien, nom });
      return {};
    },

    // La marchandise "source" disparaît : ses lots passent sous la marchandise "cible".
    fusionnerMarchandises() {
      exiger(rang >= 2, 'Réservé aux Trésoriers et Admins.');
      const source = base.Marchandises.find(x => x.id === d.source_id);
      const cible = base.Marchandises.find(x => x.id === d.cible_id);
      exiger(source && cible && source.id !== cible.id, 'Choisis deux marchandises différentes.');
      exiger(source.unite === cible.unite, `Unités différentes (${source.unite} et ${cible.unite}) : fusion impossible.`);
      for (const l of base.Lots.filter(l => l.marchandise_id === source.id)) l.marchandise_id = cible.id;
      marquer('Lots');
      const alias = [cible.alias, source.nom, source.alias].map(texte).filter(Boolean).join(', ');
      cible.alias = [...new Set(alias.split(',').map(a => a.trim()).filter(Boolean))].join(', ').slice(0, 200);
      supprimer('Marchandises', x => x.id !== source.id);
      marquer('Marchandises');
      journal('fusionner_marchandises', cible.id, { source: source.nom, cible: cible.nom });
      return {};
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
        // Règle par acheteur : un butin va dans son propre lot, séparé du stock acheté (1.4).
        const butin = s.calcul === 'acheteur' && d.type === 'butin';
        lot = base.Lots.find(l => l.soiree_id === s.id && l.marchandise_id === d.marchandise_id && !l.lot_origine_id && l.etat === 'ouvert' && (s.calcul !== 'acheteur' || (l.butin === 'oui') === butin))
          || creerLot(s.id, d.marchandise_id, '', null, butin);
      }
      // Règle par acheteur : de quel stock sort la vente ou la perte, à qui va le bénéfice, perte partagée ou non.
      const parAcheteur = s.calcul === 'acheteur';
      const sortie = d.type === 'vente' || d.type === 'perte';
      const stockDe = parAcheteur && sortie && d.stock_de ? membre(d.stock_de).id : '';
      const partage = parAcheteur && d.type === 'perte' && !!d.partage;
      const beneficiaires = parAcheteur && (d.type === 'vente' || partage) ? partageFige(lot, d.beneficiaires) : '';
      const m = ajouter('Mouvements', {
        id: ctx.nouvelId('V'), client_id: d.client_id, version_de: d.version_de || '', soiree_id: s.id, lot_id: lot.id,
        type: d.type, quantite: String(quantite), montant_total: String(montant), membre_id: auteur,
        lieu: texte(d.lieu), cause: texte(d.cause), etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant,
        stock_de: stockDe, beneficiaires, partage: partage ? 'oui' : '',
      });
      if (d.type === 'achat') {
        // Un acheteur est toujours concerné par le lot où il achète.
        let c = base.Concernes.find(x => x.lot_id === lot.id && x.membre_id === auteur);
        if (!c) c = ajouter('Concernes', { lot_id: lot.id, membre_id: auteur, actif: 'oui', parts: '1', modifie_par: moi.id, modifie_le: ctx.maintenant });
        if (c.actif !== 'oui') { c.actif = 'oui'; c.modifie_par = moi.id; c.modifie_le = ctx.maintenant; marquer('Concernes'); }
      }
      verifierStock(s.id);
      journal('saisir', m.id, { type: d.type, lot: lot.id, quantite, montant });
      return { mouvement_id: m.id, lot_id: lot.id };
    },

    annuler() {
      const m = base.Mouvements.find(x => x.id === d.mouvement_id);
      exiger(m && m.etat === 'actif', 'Saisie introuvable ou déjà annulée.');
      const s = soiree(m.soiree_id);
      const lie = base.Mouvements.find(x => x.type === 'transfert' && x.etat === 'actif' && x.version_de === m.id);
      if (m.type === 'transfert') {
        exiger(!m.version_de || !base.Mouvements.some(x => x.id === m.version_de && x.etat === 'actif'), 'Ce stock a été ramené dans une autre soirée : annule le report là-bas.');
        exiger(rang >= 2 || m.saisi_par === moi.id, 'Seul celui qui a retiré ce stock, ou un Trésorier, peut annuler.');
      } else {
        exiger(rang >= 2 || (m.saisi_par === moi.id && s.etat === 'ouverte'), 'Tu peux annuler tes propres saisies tant que la soirée est ouverte.');
      }
      m.etat = 'annule'; marquer('Mouvements');
      // Un stock ramené s'annule avec sa sortie : il retourne dans le stock reporté de sa soirée d'origine.
      const t = m.type === 'transfert' ? m : lie;
      if (t) {
        t.etat = 'annule';
        const l = base.Lots.find(y => y.id === t.lot_id);
        if (l && l.etat === 'repris') { l.etat = 'reporte'; marquer('Lots'); }
      }
      verifierStock(s.id); // une vente annulée ne casse rien ; un achat annulé peut rendre le stock négatif
      journal('annuler', m.id);
      return {};
    },

    corriger() {
      const ancien = base.Mouvements.find(x => x.id === d.mouvement_id);
      exiger(ancien && ancien.etat === 'actif', 'Saisie introuvable ou déjà annulée.');
      const s = soiree(ancien.soiree_id);
      exiger(rang >= 2 || (ancien.saisi_par === moi.id && s.etat === 'ouverte'), 'Tu ne peux pas corriger cette saisie.');
      exiger(TYPES.includes(ancien.type), 'Un report de stock ne se corrige pas : annule-le plutôt.');
      ancien.etat = 'annule'; marquer('Mouvements');
      const type = d.type || ancien.type;
      // Sans lot ni marchandise précisés, la saisie reste dans son lot.
      const lot_id = d.lot_id || (d.marchandise_id ? '' : ancien.lot_id);
      const r = traiterSous('saisir', { ...d, soiree_id: s.id, lot_id, type, version_de: ancien.id });
      journal('corriger', ancien.id, { nouvelle: r.mouvement_id });
      return r;
    },

    basculerConcerne() {
      const lot = lotDe(d.lot_id); const s = soiree(lot.soiree_id); ouverte(s);
      exiger(d.membre_id === moi.id || d.confirme, 'Confirme pour modifier un autre membre.');
      exiger(d.actif || !acheteurs(lot.id).has(d.membre_id), 'Un acheteur reste toujours concerné par son lot.');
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
        exiger(Number(n) > 0 || !acheteurs(lot.id).has(mid), 'Un acheteur garde au moins une part de son lot.');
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
        if (s.calcul === 'acheteur') {
          // Chacun garde son stock. « Perdu » : la perte reste à chaque propriétaire.
          if ((choix[lot.id] || {}).choix === 'perte') {
            // Perte partagée entre les participants présents (1.4), sinon elle reste à chaque propriétaire.
            const partagee = !!choix[lot.id].partage;
            const benef = partagee ? ecrireBeneficiaires(presents(s.id).map(p => ({ id: p.membre_id, parts: 1 }))) : '';
            for (const [mid, r] of Object.entries(calc.lots[lot.id].stock_par_membre)) {
              ajouter('Mouvements', {
                id: ctx.nouvelId('V'), client_id: ctx.nouvelId('C'), version_de: '', soiree_id: s.id, lot_id: lot.id, type: 'perte',
                quantite: String(r.quantite), montant_total: '0', membre_id: mid, lieu: '', cause: 'Stock invendu à la clôture',
                etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant, stock_de: mid, beneficiaires: benef, partage: partagee ? 'oui' : '',
              });
            }
            lot.etat = 'termine';
          } else lot.etat = 'reporte';
          continue;
        }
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

    // Rouvre une soirée clôturée : on peut alors corriger, puis clôturer à nouveau avec d'autres choix de stock.
    rouvrirSoiree() {
      exiger(rang >= 2, 'Réservé aux Trésoriers et Admins.');
      const s = soiree(d.soiree_id);
      exiger(s.etat === 'cloturee', 'Cette soirée est déjà ouverte.');
      const lots = base.Lots.filter(l => l.soiree_id === s.id);
      exiger(!lots.some(l => l.etat === 'repris') && !base.Mouvements.some(m => m.type === 'transfert' && m.etat === 'actif' && m.soiree_id === s.id),
        'Le stock reporté de cette soirée a déjà été repris ailleurs : réouverture impossible.');
      for (const m of base.Mouvements.filter(m => m.soiree_id === s.id && m.etat === 'actif' && m.cause === 'Stock invendu à la clôture' && m.saisi_le === s.cloturee_le)) m.etat = 'annule';
      for (const l of lots) Object.assign(l, { etat: 'ouvert', garde_par: '', regle_benefice: '' });
      Object.assign(s, { etat: 'ouverte', cloturee_par: '', cloturee_le: '' });
      marquer('Mouvements'); marquer('Lots'); marquer('Soirees');
      journal('rouvrir_soiree', s.id);
      return {};
    },

    renommerSoiree() {
      const s = soiree(d.soiree_id); participantOuGestion(s);
      const nom = texte(d.nom).slice(0, 80);
      exiger(nom, 'Donne un nom à la soirée.');
      const ancien = s.nom;
      s.nom = nom; marquer('Soirees');
      journal('renommer_soiree', s.id, { ancien, nom });
      return {};
    },

    annulerRegle() {
      const v = base.Virements.find(x => x.id === d.virement_id);
      exiger(v && v.etat === 'regle', 'Virement introuvable ou déjà annulé.');
      exiger(v.regle_par === moi.id || v.de_membre === moi.id || rang >= 2, 'Seul celui qui l’a marqué réglé, ou un Trésorier, peut l’annuler.');
      v.etat = 'annule'; marquer('Virements');
      journal('annuler_regle', v.id, { de: v.de_membre, a: v.a_membre, montant: Number(v.montant) });
      return {};
    },

    // Efface une vieille soirée. Seulement si elle ne change plus aucun solde.
    purgerSoiree() {
      exiger(rang >= 3, 'Réservé aux Admins.');
      const s = soiree(d.soiree_id);
      exiger(s.etat === 'cloturee', 'Clôture la soirée avant de la purger.');
      exiger(!vueSoiree(base, s.id).virements.length, 'Il reste des virements à régler sur cette soirée.');
      const lots = base.Lots.filter(l => l.soiree_id === s.id).map(l => l.id);
      exiger(!base.Lots.some(l => l.soiree_id === s.id && l.etat === 'reporte'), 'Cette soirée a du stock reporté pas encore repris.');
      supprimer('Soirees', x => x.id !== s.id);
      supprimer('Participants', x => x.soiree_id !== s.id);
      supprimer('Lots', x => x.soiree_id !== s.id);
      supprimer('Concernes', x => !lots.includes(x.lot_id));
      supprimer('Mouvements', x => x.soiree_id !== s.id);
      supprimer('Virements', x => x.soiree_id !== s.id);
      journal('purger_soiree', s.id, { nom: s.nom });
      return {};
    },

    // Vendre un stock reporté : le lot d'origine passe dans la nouvelle soirée sous forme d'un lot lié.
    reprendreLot() {
      const origine = lotDe(d.lot_id);
      exiger(origine.etat === 'reporte', 'Ce lot n’est pas en report.');
      exiger(!parAcheteurDe(origine.soiree_id), 'Ce stock se ramène par propriétaire : utilise « Ramener ».');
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

    // Règle par acheteur : le propriétaire ramène tout ou partie de son stock reporté dans une soirée ouverte.
    // Le stock entre comme un achat à son nom, au coût d'origine. La soirée d'origine note la sortie, sans argent.
    ramenerStock() {
      const { origine, reste, q } = stockReporte();
      const s = soiree(d.soiree_id); ouverte(s);
      exiger(d.membre_id === moi.id || rang >= 2 || estParticipant(s.id, moi.id), 'Réservé au propriétaire du stock et aux participants de la soirée.');
      const cout = reste.cout * q / reste.quantite;
      const butin = origine.butin === 'oui';
      const lot = base.Lots.find(l => l.soiree_id === s.id && l.marchandise_id === origine.marchandise_id && !l.lot_origine_id && l.etat === 'ouvert' && (l.butin === 'oui') === butin)
        || creerLot(s.id, origine.marchandise_id, '', null, butin);
      const r = ajouter('Mouvements', {
        id: ctx.nouvelId('V'), client_id: ctx.nouvelId('C'), version_de: '', soiree_id: s.id, lot_id: lot.id, type: 'report',
        quantite: String(q), montant_total: String(Math.round(cout * 100) / 100), membre_id: d.membre_id, lieu: '', cause: `Stock ramené de « ${soiree(origine.soiree_id).nom} »`,
        etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant, stock_de: '', beneficiaires: '', partage: '',
      });
      sortir(origine, q, `Ramené dans « ${s.nom} »`, r.id);
      let c = base.Concernes.find(x => x.lot_id === lot.id && x.membre_id === d.membre_id);
      if (!c) c = ajouter('Concernes', { lot_id: lot.id, membre_id: d.membre_id, actif: 'oui', parts: '1', modifie_par: moi.id, modifie_le: ctx.maintenant });
      if (c.actif !== 'oui') { c.actif = 'oui'; marquer('Concernes'); }
      journal('ramener_stock', lot.id, { origine: origine.id, membre_id: d.membre_id, quantite: q });
      return { lot_id: lot.id };
    },

    // Le propriétaire a vendu ou gardé son stock hors soirée : il sort de la liste, sans argent.
    retirerStock() {
      const { origine, q } = stockReporte();
      exiger(d.membre_id === moi.id || rang >= 2, 'Seul le propriétaire du stock, ou un Trésorier, peut le retirer.');
      sortir(origine, q, 'Retiré du stock (vendu ou gardé hors soirée)', '');
      journal('retirer_stock', origine.id, { membre_id: d.membre_id, quantite: q });
      return {};
    },

    // Notes partagées d'une soirée (1.4) : chacun ajoute une ligne, signée et datée.
    ajouterNote() {
      const s = soiree(d.soiree_id); participantOuGestion(s);
      const t = String(d.texte === undefined || d.texte === null ? '' : d.texte).trim().slice(0, 500);
      exiger(t, 'Écris une note.');
      const n = ajouter('Notes', { id: ctx.nouvelId('N'), soiree_id: s.id, membre_id: moi.id, texte: t, le: ctx.maintenant });
      journal('note', s.id, { note: n.id });
      return { note_id: n.id };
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

  function ajouterPresent(s, membreId, surLotsExistants) {
    ajouter('Participants', { soiree_id: s.id, membre_id: membreId, etat: 'present', redistribuer_part: '', ajoute_le: ctx.maintenant, retire_par: '', retire_le: '' });
    // Arrivée tardive : ON sur les nouveaux lots ; sur les lots existants, seulement si on le demande.
    for (const l of base.Lots.filter(x => x.soiree_id === s.id)) {
      const c = base.Concernes.find(x => x.lot_id === l.id && x.membre_id === membreId);
      const actif = surLotsExistants || (c && c.actif === 'oui') ? 'oui' : 'non';
      if (c) { c.actif = actif; marquer('Concernes'); } else ajouter('Concernes', { lot_id: l.id, membre_id: membreId, actif, parts: '1', modifie_par: moi.id, modifie_le: ctx.maintenant });
    }
  }

  function trouverMarchandise(nom) {
    const n = normaliser(nom);
    return base.Marchandises.find(m => normaliser(m.nom) === n || String(m.alias || '').split(',').some(a => a.trim() && normaliser(a) === n));
  }

  function creerLot(sid, marchandiseId, origineId, concernesDuLot, butin) {
    const lot = ajouter('Lots', { id: ctx.nouvelId('L'), soiree_id: sid, marchandise_id: marchandiseId, lot_origine_id: origineId || '', regle_benefice: '', regle_pertes: 'partage', etat: 'ouvert', garde_par: '', cree_par: moi.id, cree_le: ctx.maintenant, butin: butin ? 'oui' : '' });
    // Bénéfice aux participants de la soirée d'achat : on recopie la liste du lot d'origine.
    const source = concernesDuLot
      ? base.Concernes.filter(c => c.lot_id === concernesDuLot).map(c => ({ membre_id: c.membre_id, actif: c.actif, parts: c.parts }))
      : presents(sid).map(p => ({ membre_id: p.membre_id, actif: 'oui', parts: '1' }));
    for (const c of source) ajouter('Concernes', { lot_id: lot.id, ...c, modifie_par: moi.id, modifie_le: ctx.maintenant });
    return lot;
  }

  // Partage d'une vente ou d'une perte partagée, figé à la saisie : "id:parts,...".
  // La page envoie [{ membre_id, parts }] (ou "id:parts,..."). Sans liste, les concernés actifs du lot, avec leurs parts.
  function partageFige(lot, demande) {
    const lus = Array.isArray(demande)
      ? demande.map(x => typeof x === 'string' ? lireBeneficiaires(x)[0] : { id: texte(x.membre_id), parts: x.parts === undefined || x.parts === '' ? null : Number(x.parts) }).filter(Boolean)
      : lireBeneficiaires(demande);
    const vus = new Set();
    const liste = [];
    for (const b of lus) {
      if (!b.id || vus.has(b.id)) continue;
      membre(b.id); vus.add(b.id);
      const p = b.parts === null ? partsConcerne(base, lot.id, b.id) : b.parts;
      exiger(isFinite(p) && p >= 0 && p <= 100, 'Nombre de parts invalide.');
      if (p > 0) liste.push({ id: b.id, parts: p });
    }
    return ecrireBeneficiaires(liste.length ? liste : partageDuLot(base, lot.id));
  }

  // Stock reporté d'un propriétaire dans un lot (règle par acheteur), et quantité demandée (tout par défaut).
  function stockReporte() {
    const origine = lotDe(d.lot_id);
    exiger(origine.etat === 'reporte' && parAcheteurDe(origine.soiree_id), 'Ce lot n’a pas de stock reporté à ramener.');
    const calc = calculerSoiree(entreeCalcul(base, origine.soiree_id)).lots[origine.id];
    const reste = calc.stock_par_membre[d.membre_id];
    exiger(reste, 'Ce membre n’a pas de stock dans ce lot.');
    const q = d.quantite === undefined || d.quantite === '' ? reste.quantite : Number(d.quantite);
    exiger(q > 0 && q <= reste.quantite + 1e-9, `Quantité entre 0 et ${Math.round(reste.quantite * 1000) / 1000}.`);
    return { origine, reste, q: Math.min(q, reste.quantite) };
  }

  // Sortie sans argent d'un stock reporté. Le lot d'origine passe « repris » quand il est vide.
  function sortir(origine, q, cause, reportId) {
    ajouter('Mouvements', {
      id: ctx.nouvelId('V'), client_id: ctx.nouvelId('C'), version_de: reportId, soiree_id: origine.soiree_id, lot_id: origine.id, type: 'transfert',
      quantite: String(q), montant_total: '0', membre_id: d.membre_id, lieu: '', cause, etat: 'actif', saisi_par: moi.id, saisi_le: ctx.maintenant,
      stock_de: d.membre_id, beneficiaires: '', partage: '',
    });
    const apres = calculerSoiree(entreeCalcul(base, origine.soiree_id)).lots[origine.id];
    if (apres.stock <= 1e-9) { origine.etat = 'repris'; marquer('Lots'); }
  }

  function traiterSous(nom, donnees) { const avant = d; d = donnees; try { return actions[nom](); } finally { d = avant; } }

  exiger(actions[action], 'Action inconnue.');
  const resultat = actions[action]();
  // Aucune action ne doit laisser une soirée incalculable (stock négatif, lot sans personne concernée).
  for (const s of base.Soirees) verifierStock(s.id);
  return { resultat, modifies: [...modifies] };
}

// Parts d'un membre dans un lot, comme le moteur de calcul les lit (1 par défaut).
function partsConcerne(base, lotId, mid) {
  const c = base.Concernes.find(x => x.lot_id === lotId && x.membre_id === mid);
  return c && Number(c.parts) > 0 ? Number(c.parts) : 1;
}
// Concernés actifs d'un lot, avec leurs parts : le partage par défaut d'avant la 1.4.
function partageDuLot(base, lotId) {
  return base.Concernes.filter(c => c.lot_id === lotId && c.actif === 'oui' && Number(c.parts) > 0).map(c => ({ id: c.membre_id, parts: Number(c.parts) }));
}

// Migration 1.4 (lancée par installer) : chaque vente et perte partagée de la règle par acheteur
// reçoit sa liste figée, telle que le calcul la lit aujourd'hui. Aucun solde ne bouge.
function figerPartages(base) {
  let n = 0;
  const parAcheteur = new Set(base.Soirees.filter(s => s.calcul === 'acheteur').map(s => s.id));
  for (const m of base.Mouvements) {
    if (!parAcheteur.has(m.soiree_id) || m.etat !== 'actif') continue;
    if (!(m.type === 'vente' || (m.type === 'perte' && m.partage === 'oui'))) continue;
    const lot = base.Lots.find(l => l.id === m.lot_id);
    if (!lot || lot.lot_origine_id) continue;
    const lus = lireBeneficiaires(m.beneficiaires);
    if (lus.length && lus.every(b => b.parts !== null)) continue;
    const liste = (lus.length ? lus.map(b => ({ id: b.id, parts: partsConcerne(base, lot.id, b.id) })) : partageDuLot(base, lot.id));
    m.beneficiaires = ecrireBeneficiaires(liste);
    n++;
  }
  return n;
}

// Prépare l'entrée du moteur de calcul pour une soirée.
function entreeCalcul(base, sid) {
  // Un lot repris d'un stock reporté d'avant la 1.3 garde l'ancienne règle (lot commun).
  const lots = base.Lots.filter(l => l.soiree_id === sid).map(l => ({
    id: l.id, regle_pertes: l.regle_pertes, ...(l.lot_origine_id ? { calcul: '' } : {}),
    concernes: base.Concernes.filter(c => c.lot_id === l.id).map(c => ({ membre_id: c.membre_id, parts: Number(c.parts), actif: c.actif === 'oui' })),
  }));
  const mouvements = base.Mouvements.filter(m => m.soiree_id === sid).map(m => ({ ...m, quantite: Number(m.quantite), montant_total: Number(m.montant_total) }));
  const ordre = base.Membres.map(m => m.id);
  return { lots, mouvements, ordre, calcul: (base.Soirees.find(s => s.id === sid) || {}).calcul || '' };
}

// Décompte d'une soirée : soldes, stocks, virements restant dus (après ceux déjà réglés).
function vueSoiree(base, sid) {
  const calc = calculerSoiree(entreeCalcul(base, sid));
  const regles = base.Virements.filter(v => v.soiree_id === sid && v.etat === 'regle').map(v => ({ id: v.id, de: v.de_membre, a: v.a_membre, montant: Number(v.montant), regle_par: v.regle_par }));
  const restant = cumulerSoldes([calc.soldes], regles);
  return { soldes: calc.soldes, resultat: calc.resultat, lots: calc.lots, benefice: calc.benefice, regles, virements: virementsMinimaux(restant) };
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
    catalogue: base.Catalogue || [],
    soirees,
    participants: base.Participants,
    lots: base.Lots,
    concernes: base.Concernes,
    mouvements: base.Mouvements,
    notes: base.Notes || [],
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

if (typeof module !== 'undefined') module.exports = { traiter, vue, vueSoiree, texte, neutraliser, Refus, figerPartages };
