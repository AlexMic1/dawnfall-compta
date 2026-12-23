// DAWNFALL Compta : la page. Elle affiche ce que le serveur calcule et envoie les saisies.
'use strict';
const C = window.CONFIG;
const $app = document.getElementById('app');
const $fen = document.getElementById('fenetre');
const S = { etat: null, soireeId: null, vus: new Set(), dialogue: null, file: Promise.resolve(), enVol: new Set(), nEnvois: 0, attente: [], nbSaisies: 10 };

// ---------- Outils ----------

// Gabarit HTML qui échappe tout ce qu'on y insère (pseudos et textes viennent des membres).
class Brut { constructor(s) { this.s = s; } }
const val = v => v instanceof Brut ? v.s : Array.isArray(v) ? v.map(val).join('') : v === false || v == null ? '' : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const html = (txt, ...vals) => new Brut(txt.reduce((a, s, i) => a + s + (i < vals.length ? val(vals[i]) : ''), ''));

const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nq = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });
const aUEC = (n, signe) => html`<span class="montant ${signe ? (n > 0 ? 'plus' : n < 0 ? 'moins' : '') : ''}">${signe && n > 0 ? '+' : ''}${nf.format(Math.round(n))} aUEC</span>`;
const dateCourte = iso => iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const RANG = { Membre: 1, Tresorier: 2, Admin: 3 };
const LIBELLE_STATUT = { Membre: 'Membre', Tresorier: 'Trésorier', Admin: 'Admin' };
const DROITS = {
  Membre: ['Ouvrir une soirée et y participer', 'Saisir achats, ventes, pertes, butins', 'Annuler ses saisies tant que la soirée est ouverte', 'Voir son solde et le journal'],
  Tresorier: ['Tout ce que fait un Membre', 'Valider les demandes d’accès', 'Corriger ou annuler toute saisie', 'Saisir dans une soirée clôturée', 'Voir le solde de tous'],
  Admin: ['Tout ce que fait un Trésorier', 'Retirer l’accès à un membre', 'Nommer ou retirer Trésoriers et Admins'],
};
const TYPES = {
  achat: { nom: 'Achat', aide: 'J’ai payé des marchandises' },
  vente: { nom: 'Vente', aide: 'J’ai encaissé une vente' },
  perte: { nom: 'Perte', aide: 'Détruit, volé, perdu' },
  butin: { nom: 'Butin', aide: 'Récupéré gratuitement' },
};

// Même règle que le serveur (apps-script/Calcul.js, lireMontant). Le test "montants" vérifie qu'elles restent identiques.
function lireMontant(texte) {
  const t = String(texte).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.').toLowerCase();
  const m = t.match(/^(\d+(?:\.\d+)?)([km]?)$/);
  if (!m) return null;
  const facteur = { '': 1, k: 1e3, m: 1e6 }[m[2]];
  return Math.round(Number(m[1]) * facteur * 100) / 100;
}
const normaliser = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// ---------- Données ----------

// Catalogue du jeu : l'onglet "Catalogue" du Sheet (base de la corpo) fait foi. La liste du code ne sert que s'il est vide.
const SECOURS = window.MARCHANDISES || [];
const catalogue = () => (E() && E().catalogue || []).length ? E().catalogue.map(([nom, alias]) => ({ nom, alias })) : SECOURS;
const noms = m => [m.nom, ...String(m.alias || '').split(',').map(a => a.trim()).filter(Boolean)];
// Même règle que le serveur : un nom ou un de ses autres noms (anglais, français), sans tenir compte des accents ni des majuscules.
const trouverMarchandise = nom => { const n = normaliser(nom); return n ? E().marchandises.find(m => noms(m).some(x => normaliser(x) === n)) : null; };
const trouverCatalogue = nom => { const n = normaliser(nom); return n ? catalogue().find(c => noms(c).some(x => normaliser(x) === n)) : null; };
const listeMarchandises = () => [...new Set([...E().marchandises.flatMap(noms), ...catalogue().flatMap(noms)])].sort((a, b) => a.localeCompare(b, 'fr'));

const E = () => S.etat;
const moi = () => E().moi;
const rang = () => RANG[moi().statut] || 1;
const pseudo = id => (E().membres.find(m => m.id === id) || {}).pseudo || 'Ancien membre';
const marchandise = id => E().marchandises.find(m => m.id === id) || { nom: '?', unite: '' };
const soiree = id => E().soirees.find(s => s.id === id);
const presents = sid => E().participants.filter(p => p.soiree_id === sid && p.etat === 'present');
const jeParticipe = sid => presents(sid).some(p => p.membre_id === moi().id);
const lotsDe = sid => E().lots.filter(l => l.soiree_id === sid);
const concernes = lid => E().concernes.filter(c => c.lot_id === lid);
const mouvementsDe = sid => E().mouvements.filter(m => m.soiree_id === sid);
const peutModifier = s => s.etat === 'ouverte' || rang() >= 2;
const peutCorriger = (m, s) => m.etat === 'actif' && TYPES[m.type] && (rang() >= 2 || (m.saisi_par === moi().id && s.etat === 'ouverte'));
// Soirées ouvertes depuis la 1.3 : chaque acheteur garde son stock (règle « par acheteur »).
// Un lot repris d'un stock reporté d'avant la 1.3 garde l'ancienne règle (lot commun).
const parAcheteur = s => !!s && s.calcul === 'acheteur';
const lotParAcheteur = l => !!l && parAcheteur(soiree(l.soiree_id)) && !l.lot_origine_id;
// Même règle que le serveur : un acheteur reste concerné par son lot (stock reporté : seulement si le bénéfice reste à la soirée d'achat).
function acheteurs(lotId) {
  const lot = E().lots.find(l => l.id === lotId) || {};
  const origine = E().lots.find(l => l.id === lot.lot_origine_id);
  const herites = origine && origine.regle_benefice === 'achat' ? acheteurs(origine.id) : new Set();
  const nouveau = lotParAcheteur(lot);
  return new Set(E().mouvements.filter(m => m.lot_id === lotId && m.etat === 'actif' && (m.type === 'achat' || (m.type === 'report' && (nouveau || herites.has(m.membre_id))))).map(m => m.membre_id));
}
// Stock restant de chacun dans un lot (règle par acheteur), lu dans le décompte de sa soirée.
const stockParMembre = l => ((soiree(l.soiree_id) || {}).decompte.lots[l.id] || {}).stock_par_membre || {};
const nomType = m => m.type === 'report' ? 'Report' : m.type === 'transfert' ? 'Sortie de stock' : TYPES[m.type].nom;
// Nom d'un lot : la marchandise, et « butin » quand le lot ne contient que du butin (1.4).
const libelleLot = l => marchandise(l.marchandise_id).nom + (l.butin === 'oui' ? ' (butin)' : '');
// Partage figé d'une vente ou d'une perte partagée (1.4) : "id:parts,id:parts". Sans ":", ancienne saisie.
const lireBenef = t => String(t || '').split(',').map(x => x.trim()).filter(Boolean).map(x => { const [id, p] = x.split(':'); return { id, parts: p === undefined ? null : Number(p) }; });
const partsLot = (lotId, id) => { const c = concernes(lotId).find(x => x.membre_id === id); return c && Number(c.parts) > 0 ? Number(c.parts) : 1; };
// Partage proposé pour une nouvelle vente : celui de la dernière vente du lot, plus les arrivés depuis (« nouveau »).
// Première vente : les participants présents, une part chacun. Un participant retiré n'est plus proposé.
function partageParDefaut(lot, s) {
  const avant = E().mouvements.filter(m => m.lot_id === lot.id && m.etat === 'actif' && (m.type === 'vente' || m.partage === 'oui') && m.beneficiaires).slice().sort((a, b) => String(a.saisi_le).localeCompare(String(b.saisi_le))).pop();
  const pres = presents(s.id);
  if (!avant) return pres.map(p => ({ id: p.membre_id, parts: 1, coche: true }));
  const liste = lireBenef(avant.beneficiaires).filter(b => pres.some(p => p.membre_id === b.id)).map(b => ({ id: b.id, parts: b.parts === null ? partsLot(lot.id, b.id) : b.parts, coche: true }));
  for (const p of pres) {
    if (liste.some(b => b.id === p.membre_id)) continue;
    const nouveau = String(p.ajoute_le) > String(avant.saisi_le);
    liste.push({ id: p.membre_id, parts: 1, coche: nouveau, nouveau });
  }
  return liste;
}
// Médiane du prix unitaire des 5 dernières saisies actives de même marchandise et même type, toutes soirées (alerte 1.4).
function prixReference(marchandiseId, type, sauf) {
  const prix = E().mouvements.filter(m => m.etat === 'actif' && m.type === type && m.id !== sauf && Number(m.quantite) > 0 && Number(m.montant_total) > 0 && (E().lots.find(l => l.id === m.lot_id) || {}).marchandise_id === marchandiseId)
    .sort((a, b) => String(a.saisi_le).localeCompare(String(b.saisi_le))).slice(-5).map(m => Number(m.montant_total) / Number(m.quantite)).sort((a, b) => a - b);
  if (!prix.length) return null;
  const k = Math.floor(prix.length / 2);
  return prix.length % 2 ? prix[k] : (prix[k - 1] + prix[k]) / 2;
}
// Prix suggéré (1.4) : dernier prix unitaire de la soirée pour cette marchandise et ce type, celui du même lieu d'abord.
function prixSuggere(s, marchandiseId, type, lieu) {
  const mv = E().mouvements.filter(m => m.soiree_id === s.id && m.etat === 'actif' && m.type === type && Number(m.quantite) > 0 && Number(m.montant_total) > 0 && (E().lots.find(l => l.id === m.lot_id) || {}).marchandise_id === marchandiseId)
    .sort((a, b) => String(a.saisi_le).localeCompare(String(b.saisi_le)));
  const m = (lieu && mv.filter(x => normaliser(x.lieu || '') === normaliser(lieu)).pop()) || mv.pop();
  return m ? Math.round(Number(m.montant_total) / Number(m.quantite)) : null;
}
// D'où vient le solde de chacun sur une soirée (1.4) : ce qu'il a payé, encaissé, ce qui lui revient.
function origineSoldes(s) {
  const dec = s.decompte;
  const ids = new Set(Object.keys(dec.soldes));
  const l = {};
  const ligne = id => (l[id] = l[id] || { paye: 0, encaisse: 0, rembourse: 0, part: 0 });
  for (const m of mouvementsDe(s.id).filter(x => x.etat === 'actif')) {
    if (m.type === 'achat') ligne(m.membre_id).paye += Number(m.montant_total);
    if (m.type === 'vente') ligne(m.membre_id).encaisse += Number(m.montant_total);
  }
  for (const c of Object.values(dec.lots || {})) {
    for (const [id, d] of Object.entries(c.detail || {})) ligne(id).rembourse += d.rembourse || 0;
    for (const [id, v] of Object.entries(c.benefice || {})) ligne(id).part += v;
  }
  Object.keys(l).forEach(id => ids.add(id));
  return [...ids].map(id => ({ id, ...ligne(id), solde: dec.soldes[id] || 0, net: ligne(id).encaisse - ligne(id).paye + (dec.soldes[id] || 0) }));
}
// Ma part du bénéfice d'une soirée : calculée par le serveur (1.3), sinon le résultat de chaque lot au prorata de mes parts.
function maPart(s) {
  if (s.decompte.benefice) return s.decompte.benefice[moi().id] || 0;
  let total = 0;
  for (const l of lotsDe(s.id)) {
    const r = (s.decompte.lots[l.id] || {}).resultat || 0;
    const actifs = concernes(l.id).filter(c => c.actif === 'oui' && Number(c.parts) > 0);
    const tot = actifs.reduce((a, c) => a + Number(c.parts), 0);
    const mien = actifs.find(c => c.membre_id === moi().id);
    if (mien && tot) total += r * Number(mien.parts) / tot;
  }
  return total;
}
const purgeable = s => s.etat === 'cloturee' && !s.decompte.virements.length && !lotsDe(s.id).some(l => l.etat === 'reporte');
// Stock reporté encore disponible : par lot (ancienne règle) ou par propriétaire (règle par acheteur).
function stocksReportes() {
  const l = [];
  for (const lot of E().lots.filter(x => x.etat === 'reporte')) {
    const origine = soiree(lot.soiree_id);
    if (!origine) continue;
    if (lotParAcheteur(lot)) {
      for (const [mid, r] of Object.entries(stockParMembre(lot))) l.push({ lot, origine, proprio: mid, quantite: r.quantite, cout: r.cout });
    } else {
      const c = origine.decompte.lots[lot.id] || { stock: 0, cout_moyen: 0 };
      l.push({ lot, origine, proprio: null, quantite: c.stock, cout: c.stock * c.cout_moyen });
    }
  }
  return l;
}
// Bulle d'aide « ? » : un texte court, ouvert au clic ou au toucher.
let nBulle = 0;
const bulle = (titre, texte) => { const id = 'bulle-' + (++nBulle); return html`<button type="button" class="info" popovertarget="${id}" aria-label="Aide : ${titre}">?</button><div popover id="${id}" class="bulle"><b>${titre}</b>${texte}</div>`; };

// ---------- Serveur ----------

const session = () => localStorage.getItem('session');

// Mesure des temps (point 44) : chaque appel note sa durée totale et le poids de la réponse.
// Les 200 dernières mesures restent dans ce navigateur ; l'écran Gestion les résume.
const MESURES_MAX = 200;
function lireMesures() { try { return JSON.parse(localStorage.getItem('mesures') || '[]'); } catch (e) { return []; } }
function noterMesure(m) {
  try { const l = lireMesures(); l.push(m); localStorage.setItem('mesures', JSON.stringify(l.slice(-MESURES_MAX))); } catch (e) { /* stockage plein : on ne mesure pas */ }
}

// Point 52 : le réseau peut marcher alors que l'appareil ne joint pas le serveur Google (VPN, bloqueur, relais privé…).
const ERREUR_RESEAU = 'Ton appareil n’arrive pas à joindre le serveur de l’app. Vérifie ta connexion, puis réessaie.';
const aideReseau = () => html`<div class="aide-reseau"><p>Pistes, dans l’ordre :</p><ol>
  <li>Change de réseau : Wi-Fi ou 4G/5G.</li>
  <li>Coupe un VPN, un bloqueur de pubs ou un DNS filtrant.</li>
  <li>Sur iPhone : coupe le Relais privé iCloud et « Limiter le suivi de l’adresse IP » (Réglages, Wi-Fi), les bloqueurs de Safari et le mode Isolement.</li>
  <li>Si tu as ouvert le lien depuis Discord, ouvre-le dans Safari ou Chrome.</li></ol></div>`;

async function api(action, donnees = {}, relance = action === 'etat') {
  let r, texte;
  const t0 = performance.now();
  const mesure = { action, le: new Date().toISOString(), ok: false };
  try {
    // Réponse légère (point 48) : pas de catalogue s'il n'a pas changé, journal seulement sur l'écran Journal.
    const leger = { leger: true, catalogue_hash: (S.etat && S.etat.catalogue_hash) || '', journal: location.hash.startsWith('#/journal') };
    r = await fetch(C.SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action, donnees, session: session(), ...leger }) });
    texte = await r.text();
  } catch (e) {
    noterMesure({ ...mesure, ms: Math.round(performance.now() - t0), erreur: 'reseau' });
    if (relance) { await new Promise(ok => setTimeout(ok, 1500)); return api(action, donnees, false); }
    const err = new Error(ERREUR_RESEAU); err.reseau = true; throw err;
  }
  mesure.ms = Math.round(performance.now() - t0);
  mesure.ko = Math.round(texte.length / 1024);
  let j;
  try { j = JSON.parse(texte); } catch (e) { j = { ok: false, erreur: 'Réponse illisible du serveur. Réessaie.' }; }
  if (j.temps) mesure.serveur = j.temps; // rempli par le script à partir de la 1.3
  mesure.ok = !!j.ok;
  noterMesure(mesure);
  if (!j.ok) {
    if (/Session expirée/.test(j.erreur)) { localStorage.removeItem('session'); S.etat = null; rendre(); }
    throw new Error(j.erreur);
  }
  return j.data;
}
// Garde le catalogue et le journal déjà reçus quand la réponse légère ne les renvoie pas.
function fusionner(e) {
  if (!e || !e.soirees || !S.etat) return e;
  if (e.catalogue === undefined) { e.catalogue = S.etat.catalogue; e.catalogue_hash = S.etat.catalogue_hash; }
  if (e.journal === undefined) e.journal = S.etat.journal;
  return e;
}

// Envoie une action, montre l'état de l'envoi, puis affiche les données à jour.
// Les écritures partent une par une, dans l'ordre (file d'envoi). La même action, avec les mêmes
// données, n'est pas renvoyée tant que la première est en route (double clic).
async function agir(action, donnees, okTexte = 'Enregistré', { silencieux = false } = {}) {
  const cle = action + JSON.stringify(donnees);
  if (S.enVol.has(cle)) return null;
  S.enVol.add(cle); S.nEnvois++;
  const t = silencieux ? null : toast('Envoi en cours…');
  const tour = S.file.then(() => api(action, donnees));
  S.file = tour.catch(() => {});
  try {
    const d = await tour;
    S.etat = fusionner(d.etat);
    rendre();
    if (!silencieux) toast(okTexte, 'ok', null, t);
    return d.resultat;
  } catch (e) {
    if (!silencieux) toast(e.message, 'echec', [{ texte: 'Réessayer', f: () => agir(action, donnees, okTexte).catch(() => {}) }], t);
    throw e;
  } finally {
    S.enVol.delete(cle); S.nEnvois--;
  }
}

// Point 56 : si l'action dure plus de 300 ms, le bouton cliqué montre une roue et ne réagit plus.
function occuper(b, p) {
  if (!b || !p || typeof p.then !== 'function') return p;
  const t = setTimeout(() => { b.classList.add('occupe'); b.disabled = true; b.setAttribute('aria-busy', 'true'); }, 300);
  const fin = () => { clearTimeout(t); b.classList.remove('occupe'); b.disabled = false; b.removeAttribute('aria-busy'); };
  p.then(fin, fin);
  return p;
}

async function rafraichir() {
  if (!session() || S.nEnvois || document.visibilityState !== 'visible') return;
  try {
    S.etat = fusionner(await api('etat'));
    const note = document.getElementById('f-note');
    if (document.activeElement && document.activeElement.id === 'recherche') majSaisies();
    else if (note && note.value) return; // une note en cours d'écriture : on ne redessine pas
    else if (!S.visite) rendre();
  } catch (e) { /* le prochain rafraîchissement réessaiera */ }
}

// ---------- Connexion Discord ----------

function seConnecter() {
  const etatOauth = crypto.randomUUID();
  localStorage.setItem('oauth', etatOauth);
  const p = new URLSearchParams({ client_id: C.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: C.REDIRECT_URI, scope: 'identify guilds', state: etatOauth, prompt: 'none' });
  location.href = 'https://discord.com/oauth2/authorize?' + p;
}

async function retourDiscord() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', location.pathname + location.hash);
  const attendu = localStorage.getItem('oauth'); localStorage.removeItem('oauth');
  if (q.has('error') || !attendu || q.get('state') !== attendu) { rendreConnexion('La connexion Discord a été annulée. Réessaie.'); return true; }
  rendreConnexion(null, true);
  try {
    const d = await api('connexion', { code: q.get('code') });
    localStorage.setItem('session', d.session);
    S.etat = d.etat;
    rendre();
  } catch (e) { rendreConnexion(e.message, false, e.reseau); }
  return true;
}

function rendreConnexion(erreur, enCours, reseau) {
  document.getElementById('nav').hidden = true;
  $app.innerHTML = html`<section class="accueil">
    <h1>Compta des soirées</h1>
    <p>Qui a avancé quoi, qui a vendu, et qui doit virer combien à qui. Connecte-toi avec ton compte Discord : les membres du serveur DAWNFALL entrent directement.</p>
    ${erreur ? html`<div role="alert"><p class="moins">${erreur}</p>${reseau ? aideReseau() : ''}</div>` : ''}
    <button class="discord" data-act="connexion" ${enCours ? 'disabled' : ''}>${enCours ? 'Connexion en cours…' : 'Se connecter avec Discord'}</button>
  </section>`.s;
}

// ---------- Rendu ----------

function rendre() {
  if (!session() || !S.etat) return rendreConnexion();
  const nav = document.getElementById('nav');
  if (moi().etat_acces !== 'valide') {
    nav.hidden = true;
    $app.innerHTML = html`<section class="accueil">
      <h1>${moi().etat_acces === 'refuse' || moi().etat_acces === 'retire' ? 'Accès refusé' : 'Demande envoyée'}</h1>
      <p>${moi().etat_acces === 'en_attente' ? `Bonjour ${moi().pseudo}. Tu n’es pas sur le serveur Discord DAWNFALL, donc un Trésorier ou un Admin doit valider ton accès. Reviens un peu plus tard.` : 'Ton accès à l’app n’est pas actif. Contacte un Admin de la corpo.'}</p>
      <div class="actions"><button class="principal" data-act="recharger">Vérifier à nouveau</button><button class="discret" data-act="deconnexion">Se déconnecter</button></div>
    </section>`.s;
    return;
  }
  nav.hidden = false;
  document.getElementById('aide').hidden = false;
  nav.querySelectorAll('[data-rang]').forEach(a => { a.hidden = rang() < Number(a.dataset.rang); });
  const route = location.hash.replace(/^#\/?/, '').split('/');
  nav.querySelectorAll('a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#/' + (route[0] === 'soiree' ? '' : route[0])));
  if (route[0] === 'solde') { a11yPage(vueSolde()); return; }
  if (route[0] === 'historique') { a11yPage(vueHistorique()); return; }
  if (route[0] === 'journal') { a11yPage(vueJournal()); return; }
  if (route[0] === 'gestion' && rang() >= 2) { a11yPage(vueGestion()); return; }
  if (route[0] === 'soiree' && soiree(route[1])) { a11yPage(vueSoiree(route[1])); demarrerVisiteSiPremiereFois(); return; }
  a11yPage(vueSoirees());
}

// Point 55 : les encadrés de la soirée se replient d'un clic sur leur bande de titre. État gardé par encadré.
const PLIABLES = ['participants', 'lots', 'reportes', 'virements', 'saisies', 'notes'];
const lirePlies = () => { try { return new Set(JSON.parse(localStorage.getItem('plies') || '[]')); } catch (e) { return new Set(); } };
function pliables() {
  const plies = lirePlies();
  for (const id of PLIABLES) {
    const sec = $app.querySelector(`.bloc#${id}`); const h2 = sec && sec.querySelector(':scope > h2');
    if (!h2) continue;
    const plie = plies.has(id);
    sec.classList.add('pliable'); sec.classList.toggle('plie', plie);
    const nom = (h2.firstElementChild && h2.firstElementChild.tagName === 'SPAN' ? h2.firstElementChild : h2).childNodes[0].textContent.trim();
    h2.insertAdjacentHTML('afterbegin', html`<button class="pli" data-act="plier" data-bloc="${id}" aria-expanded="${String(!plie)}" aria-controls="${id}" aria-label="${plie ? 'Déplier' : 'Replier'} ${nom}"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></button>`.s);
  }
}
function plier(id) {
  const plies = lirePlies();
  plies.has(id) ? plies.delete(id) : plies.add(id);
  localStorage.setItem('plies', JSON.stringify([...plies]));
  const sec = $app.querySelector(`.bloc#${id}`); const b = sec && sec.querySelector('.pli');
  if (!b) return;
  const plie = plies.has(id);
  sec.classList.toggle('plie', plie);
  b.setAttribute('aria-expanded', String(!plie));
  b.setAttribute('aria-label', b.getAttribute('aria-label').replace(/^\S+/, plie ? 'Déplier' : 'Replier'));
}

function a11yPage(contenu) {
  const y = window.scrollY;
  $app.innerHTML = contenu.s;
  pliables();
  window.scrollTo(0, y);
  // Repère les lignes apparues depuis le dernier affichage pour les animer.
  const premier = !S.vus.size;
  $app.querySelectorAll('[data-id]').forEach(el => { if (!S.vus.has(el.dataset.id)) { if (!premier) el.classList.add('nouveau'); S.vus.add(el.dataset.id); } });
}

// Bandeau des dettes : ce que je dois encore, toutes soirées confondues.
function vueBandeauDettes() {
  const dus = E().soirees.flatMap(s => s.decompte.virements.filter(v => v.de === moi().id).map(v => ({ ...v, s })));
  if (!dus.length) return '';
  const total = dus.reduce((a, v) => a + v.montant, 0);
  return html`<div class="bandeau" role="status"><div><b>Tu dois encore ${aUEC(total)}</b>
    <ul>${dus.slice(0, 4).map(v => html`<li>${aUEC(v.montant)} à <b>${pseudo(v.a)}</b> <span class="meta">(${v.s.nom})</span></li>`)}${dus.length > 4 ? html`<li class="meta">et ${dus.length - 4} autres</li>` : ''}</ul></div>
    <a class="bouton" href="#/solde">Voir mes virements</a></div>`;
}

// Menu « Soirées » : les soirées en cours, la mienne en premier.
function vueSoirees() {
  const ouvertes = E().soirees.filter(x => x.etat === 'ouverte').slice().sort((a, b) => jeParticipe(b.id) - jeParticipe(a.id) || (b.ouverte_le > a.ouverte_le ? 1 : -1));
  return html`<div class="entete"><div><h1>Soirées en cours</h1><p>${ouvertes.length ? 'Choisis une soirée pour saisir, ou ouvre-en une nouvelle.' : 'Aucune soirée en cours. Ouvre une soirée pour commencer à saisir.'}</p></div>
      <div class="actions"><button class="principal" data-act="ouvrir">Ouvrir une soirée</button></div></div>
    ${vueBandeauDettes()}
    ${ouvertes.length ? html`<div class="soirees">${ouvertes.map(x => {
      const p = jeParticipe(x.id);
      return html`<a class="bloc carte-soiree" href="#/soiree/${x.id}" data-id="${x.id}">
        <h3>${x.nom}</h3><p class="meta">Ouverte par ${pseudo(x.ouverte_par)}, ${dateCourte(x.ouverte_le)}</p>
        <p class="meta">${presents(x.id).length} participant${presents(x.id).length > 1 ? 's' : ''} · ${lotsDe(x.id).length} lot${lotsDe(x.id).length > 1 ? 's' : ''}</p>
        <div class="pied-carte">${aUEC(x.decompte.resultat, true)}${p ? html`<span class="badge alerte">Tu participes</span>` : html`<span class="badge">Pas encore inscrit</span>`}</div>
      </a>`;
    })}</div>` : html`<section class="bloc"><p class="vide"><strong>Rien en cours.</strong>Le bouton « Ouvrir une soirée » en crée une. Les autres membres pourront la rejoindre.</p></section>`}`;
}

const AIDE = {
  touches: 'Une touche par saisie. Achat : tu as payé des marchandises. Vente : tu as encaissé l’argent d’une vente. Perte : marchandise détruite, volée ou perdue. Butin : marchandise récupérée gratuitement.',
  benefice: 'Bénéfice de toute la soirée, pas le tien : ventes, moins le prix d’achat des unités vendues, moins les pertes. Le stock pas encore vendu ne compte pas. « Ma part » est ce qui te revient de ce bénéfice, selon tes parts dans chaque lot.',
  lots: 'Un lot = une marchandise dans cette soirée. Tous les achats d’Atlasium de la soirée vont dans le même lot. Les acheteurs sont remboursés en premier, au prorata de ce qu’ils ont payé, puis le bénéfice du lot se partage.',
  net: 'Ce que tu gardes une fois tous les virements de la soirée faits : ventes encaissées, moins achats payés, plus ton solde. L’écart avec ta part est le coût de ton stock pas encore vendu. Un solde négatif veut dire que tu dois de l’argent aux autres, pas que tu perds.',
  pastilles: 'Les pastilles orange touchent une part du bénéfice de ce lot. Barrée : pas de part. Un acheteur reste toujours coché. « Règle de partage » change le nombre de parts de chacun.',
  virements: 'Le plus petit nombre de virements pour que chacun récupère son dû. Fais le virement dans le jeu, puis clique « Réglé ».',
  reporte: 'Stock invendu d’une soirée précédente, gardé en soute. « Ramener dans cette soirée » en fait un lot ici, pour pouvoir le vendre. Ses acheteurs sont remboursés en premier.',
  saisies: 'Toutes les saisies de la soirée, la plus récente en haut. Une saisie annulée reste visible, barrée.',
};
// Soirées ouvertes depuis la 1.3 : chacun garde son stock.
const AIDE_ACHETEUR = {
  benefice: 'Bénéfice de toute la soirée, pas le tien : ventes, moins le prix d’achat des unités vendues, moins les pertes partagées. Le stock pas encore vendu ne compte pas : il reste à son acheteur. « Ma part » est ce qui te revient.',
  lots: 'Un lot = une marchandise dans cette soirée, et un lot à part pour le butin. Chaque acheteur y garde son stock et son prix. À chaque vente, on dit de quel stock elle vient : le coût de ces unités rembourse leur acheteur, et le reste est le bénéfice. Chaque vente garde son propre partage : qui touche, et combien de parts. Pour le changer, corrige la vente.',
  reporte: 'Stock invendu d’une soirée précédente. Il reste à son acheteur. « Ramener » le fait entrer dans cette soirée, en entier ou en partie, au prix d’achat d’origine. « Retirer » le sort de la liste s’il a été vendu ou gardé hors soirée.',
};
const aide = (s, cle) => (parAcheteur(s) && AIDE_ACHETEUR[cle]) || AIDE[cle];

function vueSoiree(idDemande) {
  const s = soiree(idDemande);
  if (S.soireeId !== s.id) S.nbSaisies = 10;
  S.soireeId = s.id;
  const dec = s.decompte;
  const participe = jeParticipe(s.id);
  const modifiable = peutModifier(s);
  const gestion = participe || rang() >= 2;
  return html`
    <p class="meta"><a href="#/">← Soirées en cours</a></p>
    <div class="entete">
      <div>
        <h1>${s.nom}</h1>
        <p>${s.etat === 'ouverte' ? `Ouverte par ${pseudo(s.ouverte_par)}, ${dateCourte(s.ouverte_le)}` : `Clôturée par ${pseudo(s.cloturee_par)}, ${dateCourte(s.cloturee_le)}`}</p>
      </div>
      <div class="actions">
        ${s.etat === 'ouverte' && !participe ? html`<button class="principal" data-act="participer" data-soiree="${s.id}">Je participe</button>` : ''}
        ${gestion ? html`<button class="discret" data-act="renommerSoiree">Renommer</button>` : ''}
        ${s.etat === 'ouverte' && gestion ? html`<button class="discret" data-act="cloturer">Clôturer</button>` : ''}
        ${s.etat === 'cloturee' && rang() >= 2 ? html`<button class="discret" data-act="rouvrir">Rouvrir</button>` : ''}
      </div>
    </div>
    ${modifiable && gestion ? html`<div class="touches" role="group" aria-label="Nouvelle saisie" id="touches">${Object.entries(TYPES).map(([t, x]) => html`<button class="touche" data-type="${t}" data-act="saisie">${x.nom}<small>${x.aide}</small></button>`)}</div>` : ''}
    <div class="resultat-ligne" id="benefice"><span>Bénéfice de la soirée${s.etat === 'ouverte' ? ' (provisoire)' : ''}${bulle('Bénéfice de la soirée', aide(s, 'benefice'))}</span><span class="resultat">${aUEC(dec.resultat, true)}</span>
      ${lotsDe(s.id).some(l => concernes(l.id).some(c => c.membre_id === moi().id)) ? html`<span class="meta">Ma part : ${aUEC(maPart(s), true)}${parAcheteur(s) ? html` · Net en poche : ${aUEC((origineSoldes(s).find(x => x.id === moi().id) || { net: 0 }).net, true)}${bulle('Net en poche', AIDE.net)}` : ''}</span>` : ''}</div>
    <div class="grille">
      <div>
        <section class="bloc" id="participants"><h2>Participants <small>${presents(s.id).length}</small></h2>
          <div class="puces">${presents(s.id).map(p => html`<span class="puce">${pseudo(p.membre_id)}${modifiable && s.etat === 'ouverte' ? html`<button data-act="retirer" data-membre="${p.membre_id}" aria-label="Retirer ${pseudo(p.membre_id)}">×</button>` : ''}</span>`)}
          ${s.etat === 'ouverte' && gestion ? html`<button class="discret" data-act="ajouterParticipant">+ Ajouter un membre</button>` : ''}</div>
        </section>
        <section class="bloc" id="lots"><h2><span>Lots${bulle('Lots', aide(s, 'lots'))}</span> <small>${lotsDe(s.id).length}</small></h2>${vueLots(s, modifiable)}</section>
        ${vueReportes(s, gestion)}
      </div>
      <div>
        <section class="bloc" id="virements"><h2><span>Qui vire combien à qui <small>${dec.virements.length}</small>${bulle('Qui vire combien à qui', AIDE.virements)}</span> ${dec.virements.length ? html`<button class="discret" data-act="recap" aria-label="Copier le récap pour Discord">Copier<span class="long"> le récap</span></button>` : ''}</h2>${vueDecompte(s)}</section>
        <section class="bloc" id="saisies"><h2><span>Saisies <small>${mouvementsDe(s.id).filter(m => m.etat === 'actif').length}</small>${bulle('Saisies', AIDE.saisies)}</span></h2>
          ${vueSaisies(s)}
        </section>
        ${vueNotes(s, gestion)}
      </div>
    </div>`;
}

// Notes partagées de la soirée (1.4) : chacun ajoute une ligne, signée et datée. Pas un chat.
function vueNotes(s, gestion) {
  const notes = (E().notes || []).filter(n => n.soiree_id === s.id).slice().reverse();
  if (!notes.length && !gestion) return '';
  return html`<section class="bloc" id="notes"><h2><span>Notes <small>${notes.length}</small></span></h2>
    ${gestion ? html`<form data-form="note" class="note-form"><label for="f-note" class="sr">Nouvelle note</label><textarea id="f-note" name="texte" maxlength="500" rows="2" placeholder="Un prix, un lieu, qui garde quoi…" required></textarea><button class="principal">Ajouter la note</button><p class="erreur" id="e-note" role="alert"></p></form>` : ''}
    ${notes.length ? html`<ul class="liste notes">${notes.map(n => html`<li><span class="corps"><span>${n.texte}</span><span class="meta">${pseudo(n.membre_id)} · ${dateCourte(n.le)}</span></span></li>`)}</ul>` : html`<p class="vide">Pas encore de note.</p>`}
  </section>`;
}

// Filtre « Mes saisies / Toutes » et recherche. La liste se redessine seule, sans perdre la saisie en cours.
function filtrerSaisies(s) {
  const q = normaliser(S.recherche || '');
  return mouvementsDe(s.id).slice().reverse().filter(m => {
    if (S.filtre === 'miennes' && m.saisi_par !== moi().id && m.membre_id !== moi().id) return false;
    if (!q) return true;
    const lot = E().lots.find(l => l.id === m.lot_id) || {};
    const texte = [nomType(m), marchandise(lot.marchandise_id).nom, marchandise(lot.marchandise_id).alias, pseudo(m.membre_id), pseudo(m.saisi_par), m.lieu, m.cause, m.quantite, m.montant_total, nf.format(Number(m.montant_total))].join(' ');
    return normaliser(texte).includes(q);
  });
}
// Saisie en cours d'envoi (affichage immédiat) ou en échec.
function vueAttente(a) {
  const d = a.d;
  return html`<li data-id="att-${d.client_id}" class="attente ${a.etat}"><span class="corps">
      <span class="l1"><span><b>${TYPES[d.type].nom}</b> ${nq.format(Number(d.quantite))} ${a.march.unite} ${a.march.nom}</span>${Number(d.montant_total) ? aUEC(Number(d.montant_total)) : ''}</span>
      <span class="meta">${a.etat === 'echec' ? `Non enregistrée : ${a.erreur}` : 'Envoi en cours…'}</span>
    </span>${a.etat === 'echec' ? html`<span class="actions"><button class="discret" data-act="renvoyer" data-client="${d.client_id}">Réessayer</button></span>` : ''}</li>`;
}
function listeSaisies(s) {
  const mvts = filtrerSaisies(s);
  const attente = S.attente.filter(a => a.d.soiree_id === s.id).slice().reverse();
  if (!mouvementsDe(s.id).length && !attente.length) return html`<p class="vide"><strong>Aucune saisie pour l’instant.</strong>Utilise les touches Achat, Vente, Perte ou Butin en haut.</p>`;
  if (!mvts.length && !attente.length) return html`<p class="vide"><strong>Aucune saisie ne correspond.</strong>Change le filtre ou efface la recherche.</p>`;
  const reste = mvts.length - S.nbSaisies;
  return html`<ul class="liste">${attente.map(vueAttente)}${mvts.slice(0, S.nbSaisies).map(m => vueMouvement(m, s))}</ul>
    ${reste > 0 ? html`<button class="discret plus" data-act="plusSaisies">Voir plus (${reste} de plus)</button>` : ''}`;
}
function vueSaisies(s) {
  return html`<div class="filtres">
      <span class="bascule" role="group" aria-label="Saisies affichées"><button type="button" data-act="filtre" data-filtre="toutes" aria-pressed="${S.filtre !== 'miennes'}">Toutes</button><button type="button" data-act="filtre" data-filtre="miennes" aria-pressed="${S.filtre === 'miennes'}">Mes saisies</button></span>
      <label class="recherche"><span class="sr">Chercher une saisie</span><input type="search" id="recherche" data-input="recherche" placeholder="Chercher une saisie" value="${S.recherche || ''}" autocomplete="off"></label>
    </div><div id="liste-saisies">${listeSaisies(s)}</div>`;
}

function vueLots(s, modifiable) {
  const lots = lotsDe(s.id);
  if (!lots.length) return html`<p class="vide"><strong>Pas encore de lot.</strong>Un lot se crée au premier achat ou butin d’une marchandise.</p>`;
  return lots.map((l, i) => {
    const calc = s.decompte.lots[l.id] || { stock: 0, cout_moyen: 0, resultat: 0 };
    const m = marchandise(l.marchandise_id);
    const ach = acheteurs(l.id);
    const liste = concernes(l.id).filter(c => presents(s.id).some(p => p.membre_id === c.membre_id) || c.actif === 'oui');
    const nouveau = lotParAcheteur(l);
    const etat = { reporte: nouveau ? 'Reporté, chacun garde son stock' : `Reporté, gardé par ${pseudo(l.garde_par)}`, repris: nouveau ? 'Stock ramené ou retiré' : 'Repris dans une autre soirée', termine: '' }[l.etat] || '';
    const ouvert = modifiable && l.etat === 'ouvert';
    return html`<div class="lot" data-id="${l.id}">
      <div class="lot-tete"><h3>${libelleLot(l)}${l.lot_origine_id ? ' (stock reporté)' : ''}</h3>${aUEC(calc.resultat, true)}</div>
      <p class="lot-chiffres">Stock ${nq.format(calc.stock)} ${m.unite} · coût moyen ${nf.format(calc.cout_moyen)} aUEC/${m.unite}${!nouveau && l.regle_pertes === 'acheteur' ? ' · pertes à la charge des acheteurs' : ''}${etat ? ` · ${etat}` : ''}</p>
      ${nouveau && calc.detail && Object.keys(calc.detail).length ? vueParAcheteur(calc, m) : ''}
      ${nouveau ? vueVentesLot(calc, m) : html`<div class="puces-tete"><span class="puces-titre">Partagent le bénéfice :${i === 0 ? bulle('Pastilles', aide(s, 'pastilles')) : ''}</span>${ouvert ? html`<button class="discret" data-act="regle" data-lot="${l.id}">Règle de partage</button>` : ''}</div>
      <div class="puces" role="group" aria-label="Qui partage le bénéfice de ce lot">
        ${liste.map(c => {
          const verrou = ach.has(c.membre_id) && c.actif === 'oui';
          return html`<button class="pastille ${verrou ? 'verrou' : ''}" aria-pressed="${c.actif === 'oui'}" ${verrou ? html`aria-disabled="true"` : ouvert ? '' : 'disabled'} data-act="${verrou ? '' : 'concerne'}" data-lot="${l.id}" data-membre="${c.membre_id}" title="${verrou ? 'Acheteur : partage toujours le bénéfice de son lot' : c.actif === 'oui' ? 'Touche une part du bénéfice' : 'Pas de part'}">${pseudo(c.membre_id)}${Number(c.parts) !== 1 && c.actif === 'oui' ? ` ×${c.parts}` : ''}${verrou ? ' (acheteur)' : ''}</button>`;
        })}
      </div>`}
    </div>`;
  });
}

// Règle par acheteur (1.4) : chaque vente garde son partage. On liste les ventes faites et qui a touché quoi.
function vueVentesLot(calc, m) {
  const ventes = calc.ventes || [];
  if (!ventes.length) return html`<p class="meta">Pas encore de vente. Le partage se choisit dans chaque vente.</p>`;
  return html`<details class="par-acheteur"><summary>Ventes de ce lot <small class="meta">${ventes.length}</small></summary><ul class="liste ventes-lot">
    ${ventes.map(v => { const mv = E().mouvements.find(x => x.id === v.id) || {}; const rb = Object.entries(v.rembourse || {}).filter(([, x]) => x);
      return html`<li><span class="corps"><span class="l1"><span><b>${v.type === 'vente' ? 'Vente' : 'Perte partagée'}</b> ${nq.format(Number(mv.quantite))} ${m.unite}${v.type === 'vente' ? html` · ${pseudo(mv.membre_id)} encaisse ${aUEC(Number(mv.montant_total))}` : ''}</span>${aUEC(v.gain, true)}</span>
        <span class="meta">${rb.length ? html`Remboursé : ${rb.map(([id, x], i) => html`${i ? ', ' : ''}${pseudo(id)} ${aUEC(x)}`)} · ` : ''}${v.type === 'vente' ? 'Bénéfice' : 'Perte'} : ${Object.entries(v.repartition).map(([id, x], i) => html`${i ? ', ' : ''}${pseudo(id)}${v.parts[id] !== 1 ? ` (×${v.parts[id]})` : ''} ${aUEC(x, true)}`)}</span></span></li>`; })}
  </ul></details>`;
}

// Lot de la règle par acheteur : ce que chaque acheteur a mis, ce qui est sorti de son stock, ce qui lui reste.
function vueParAcheteur(calc, m) {
  const ids = Object.keys(calc.detail);
  const parts = Object.entries(calc.benefice || {}).filter(([, v]) => v);
  return html`<details class="par-acheteur"><summary>Détail par acheteur</summary>
    <table class="empile"><thead><tr><th>Acheteur</th><th class="n">Acheté</th><th class="n">Sorti</th><th class="n">En soute</th><th class="n">Remboursé</th></tr></thead><tbody>
    ${ids.map(id => { const d = calc.detail[id]; return html`<tr><td class="titre-carte">${pseudo(id)}</td><td class="n" data-label="Acheté">${nq.format(d.achete)} ${m.unite} · ${aUEC(d.achete_cout)}</td><td class="n" data-label="Sorti">${nq.format(d.sorti)} ${m.unite}</td><td class="n" data-label="En soute">${nq.format(d.reste)} ${m.unite}</td><td class="n" data-label="Remboursé">${aUEC(d.rembourse)}</td></tr>`; })}
    </tbody></table>
    ${parts.length ? html`<p class="meta">Bénéfice de ce lot : ${parts.map(([id, v], i) => html`${i ? ', ' : ''}${pseudo(id)} ${aUEC(v, true)}`)}</p>` : ''}
  </details>`;
}

function vueReportes(s, gestion) {
  const rep = stocksReportes();
  if (!rep.length || s.etat !== 'ouverte') return '';
  return html`<section class="bloc" id="reportes"><h2><span>Stock reporté${bulle('Stock reporté', aide(s, 'reporte'))}</span> <small>${rep.length}</small></h2><ul class="liste">${rep.map(r => {
    const m = marchandise(r.lot.marchandise_id);
    const qui = r.proprio ? pseudo(r.proprio) : pseudo(r.lot.garde_par);
    const unit = r.quantite ? r.cout / r.quantite : 0;
    const peutRamener = r.proprio ? (r.proprio === moi().id || gestion) : gestion;
    const peutRetirer = r.proprio && (r.proprio === moi().id || rang() >= 2);
    return html`<li data-id="r-${r.lot.id}-${r.proprio || ''}"><span>${libelleLot(r.lot)} · <b>${nq.format(r.quantite)} ${m.unite}</b>${r.proprio ? html` à <b>${qui}</b>` : ''}<br><span class="meta">Coût ${nf.format(unit)} aUEC/${m.unite}, soit ${nf.format(r.cout)} aUEC · ${r.proprio ? '' : `gardé par ${qui}, `}depuis ${r.origine.nom}</span></span>
      ${peutRamener || peutRetirer ? html`<span class="actions">${peutRamener ? html`<button data-act="ramener" data-lot="${r.lot.id}" data-membre="${r.proprio || ''}" aria-label="Ramener ${m.nom}${r.proprio ? ' de ' + qui : ''} dans cette soirée">Ramener</button>` : ''}${peutRetirer ? html`<button class="discret" data-act="retirerStock" data-lot="${r.lot.id}" data-membre="${r.proprio}" aria-label="Retirer le stock de ${m.nom} de ${qui}">Retirer</button>` : ''}</span>` : ''}</li>`;
  })}</ul></section>`;
}

function vueDecompte(s) {
  const dec = s.decompte;
  const ids = Object.keys(dec.soldes);
  if (!ids.length) return html`<p class="vide">Rien à partager pour l’instant.</p>`;
  const peutAnnulerRegle = r => r.regle_par === moi().id || r.de === moi().id || rang() >= 2;
  return html`
    ${dec.virements.length ? html`<ul class="liste">${dec.virements.map(v => html`<li data-id="v-${s.id}-${v.de}-${v.a}-${v.montant}"><span><b>${pseudo(v.de)}</b> vire ${aUEC(v.montant)} à <b>${pseudo(v.a)}</b></span>${v.de === moi().id || rang() >= 2 ? html`<button data-act="regler" data-de="${v.de}" data-a="${v.a}" data-montant="${v.montant}">Réglé</button>` : ''}</li>`)}</ul>`
      : html`<p class="vide"><strong>Tout est réglé.</strong>Personne ne doit rien sur cette soirée.</p>`}
    ${dec.regles.length ? html`<details style="margin-top:12px"><summary>Virements déjà réglés <small class="meta">${dec.regles.length}</small></summary><ul class="liste">
      ${dec.regles.map(r => html`<li><span>${pseudo(r.de)} a viré ${aUEC(r.montant)} à ${pseudo(r.a)}<br><span class="meta">Marqué réglé par ${pseudo(r.regle_par)}</span></span>${peutAnnulerRegle(r) ? html`<button class="discret" data-act="annulerRegle" data-virement="${r.id}">Pas réglé en fait</button>` : ''}</li>`)}
    </ul></details>` : ''}
    ${parAcheteur(s) ? vueOrigineSoldes(s) : html`<details style="margin-top:12px"><summary>Détail des soldes</summary>
      <table><thead><tr><th>Membre</th><th class="n">Solde de la soirée</th></tr></thead>
      <tbody>${ids.map(id => html`<tr><td>${pseudo(id)}</td><td class="n">${aUEC(dec.soldes[id], true)}</td></tr>`)}</tbody></table>
      <p class="meta" style="margin-top:8px">Solde positif : on lui doit. Négatif : il doit. Le solde compte le remboursement de ce qu’il a avancé, plus sa part du bénéfice.</p>
    </details>`}`;
}

// Règle par acheteur (1.4) : d'où vient le solde de chacun, et ce qu'il garde en poche une fois tout réglé.
function vueOrigineSoldes(s) {
  const lignes = origineSoldes(s).filter(x => x.solde || x.paye || x.encaisse);
  return html`<details style="margin-top:12px"><summary>D’où viennent ces montants</summary>
    <table class="empile"><thead><tr><th>Membre</th><th class="n">Remboursé</th><th class="n">Part du bénéfice</th><th class="n">Encaissé</th><th class="n">Solde</th><th class="n">Net en poche</th></tr></thead>
    <tbody>${lignes.map(x => html`<tr><td class="titre-carte">${pseudo(x.id)}</td><td class="n" data-label="Remboursé">${aUEC(x.rembourse)}</td><td class="n" data-label="Part du bénéfice">${aUEC(x.part, true)}</td><td class="n" data-label="Encaissé">${aUEC(x.encaisse)}</td><td class="n" data-label="Solde">${aUEC(x.solde, true)}</td><td class="n" data-label="Net en poche">${aUEC(x.net, true)}</td></tr>`)}</tbody></table>
    <p class="meta" style="margin-top:8px">Solde = remboursé + part du bénéfice − encaissé. Positif : on lui doit. Négatif : il doit aux autres, ce n’est pas une perte.</p>
    <p class="meta">Net en poche = encaissé − achats payés + solde : ce qu’il garde une fois tous les virements faits. L’écart avec sa part est le coût de son stock pas encore vendu.</p>
  </details>`;
}

function vueMouvement(m, s) {
  const lot = E().lots.find(l => l.id === m.lot_id) || {};
  const ma = marchandise(lot.marchandise_id);
  const peutAnnuler = m.etat === 'actif' && (m.type === 'transfert' ? !m.version_de && (rang() >= 2 || m.saisi_par === moi().id) : (rang() >= 2 || (m.saisi_par === moi().id && s.etat === 'ouverte')));
  const corrigee = m.version_de && m.type !== 'transfert' ? ' · corrigée' : '';
  const benef = lireBenef(m.beneficiaires).map(b => pseudo(b.id) + (b.parts !== null && b.parts !== 1 ? ` ×${b.parts}` : '')).join(', ');
  const precisions = [m.stock_de && m.stock_de !== m.membre_id ? `stock de ${pseudo(m.stock_de)}` : '', m.partage === 'oui' ? 'perte partagée' : '', benef ? `${m.type === 'perte' ? 'entre' : 'bénéfice'} : ${benef}` : ''].filter(Boolean).join(', ');
  return html`<li data-id="${m.id}"><span class="corps ${m.etat === 'annule' ? 'annule' : ''}">
      <span class="l1"><span><b>${nomType(m)}</b> ${nq.format(Number(m.quantite))} ${ma.unite} ${ma.nom}</span>${Number(m.montant_total) ? aUEC(Number(m.montant_total)) : ''}</span>
      <span class="meta">${pseudo(m.membre_id)}${m.lieu ? `, ${m.lieu}` : ''}${m.cause ? `, ${m.cause}` : ''}${precisions ? ` · ${precisions}` : ''} · ${dateCourte(m.saisi_le)}${corrigee}${m.etat === 'annule' ? ' · annulée' : ''}</span>
    </span>${peutAnnuler ? html`<span class="actions">${peutCorriger(m, s) ? html`<button class="discret" data-act="corriger" data-mvt="${m.id}">Corriger</button>` : ''}<button class="discret" data-act="annuler" data-mvt="${m.id}">Annuler</button></span>` : ''}</li>`;
}

function vueSolde() {
  const total = E().soldes[moi().id] || 0;
  const dus = E().soirees.flatMap(s => s.decompte.virements.filter(v => v.de === moi().id || v.a === moi().id).map(v => ({ ...v, s })));
  return html`<div class="entete"><div><h1>Mon solde</h1><p>Toutes soirées confondues, après les virements réglés.</p></div></div>
    <div class="resultat-ligne"><span>${total > 0 ? 'On te doit' : total < 0 ? 'Tu dois' : 'Tu es à jour'}</span><span class="resultat">${aUEC(Math.abs(total) * Math.sign(total), true)}</span></div>
    <div class="grille"><div>
      <section class="bloc"><h2>Mes virements en attente</h2>
        ${dus.length ? html`<ul class="liste">${dus.map(v => html`<li><span>${v.de === moi().id ? html`Tu vires ${aUEC(v.montant)} à <b>${pseudo(v.a)}</b>` : html`<b>${pseudo(v.de)}</b> te vire ${aUEC(v.montant)}`}<br><span class="meta">${v.s.nom}</span></span>${v.de === moi().id ? html`<button data-act="regler" data-soiree="${v.s.id}" data-de="${v.de}" data-a="${v.a}" data-montant="${v.montant}">Réglé</button>` : ''}</li>`)}</ul>` : html`<p class="vide">Aucun virement en attente.</p>`}
      </section>
      <section class="bloc"><h2>Mon pseudo</h2>
        <form data-form="pseudo"><div class="champ"><label for="pseudo">Pseudo affiché (ton pseudo en jeu)</label><input id="pseudo" name="pseudo" maxlength="40" required value="${moi().pseudo}"></div><button class="principal">Enregistrer le pseudo</button></form>
        <p class="meta" style="margin-top:12px">Ton statut : ${statutBouton(moi())}</p>
        <button class="discret" data-act="deconnexion" style="margin-top:8px">Se déconnecter</button>
      </section>
    </div><div>
      ${rang() >= 2 ? html`<section class="bloc"><h2>Soldes de tous</h2><table class="empile"><thead><tr><th>Membre</th><th class="n">Solde</th></tr></thead><tbody>
        ${Object.entries(E().soldes).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([id, v]) => html`<tr><td data-label="Membre">${pseudo(id)}</td><td class="n" data-label="Solde">${aUEC(v, true)}</td></tr>`)}
      </tbody></table></section>` : ''}
    </div></div>`;
}

function statutBouton(m) {
  const id = 'droits-' + m.id;
  return html`<button class="statut" popovertarget="${id}" aria-label="${LIBELLE_STATUT[m.statut]} : voir ses droits">${LIBELLE_STATUT[m.statut]}${m.fondateur ? ' fondateur' : ''}</button>
    <div popover id="${id}"><b>${LIBELLE_STATUT[m.statut]}</b><ul>${DROITS[m.statut].map(d => html`<li>${d}</li>`)}</ul></div>`;
}

function vueHistorique() {
  const closes = E().soirees.filter(s => s.etat === 'cloturee').slice().reverse();
  const admin = rang() >= 3;
  return html`<div class="entete"><div><h1>Historique</h1><p>Les soirées clôturées. Clique sur une soirée pour revoir son décompte.${admin ? ' Une soirée entièrement réglée peut être purgée pour alléger l’app.' : ''}</p></div></div>
    <section class="bloc">${closes.length ? html`<div class="defile"><table class="empile"><thead><tr><th>Soirée</th><th>Clôturée le</th><th class="n">Bénéfice</th><th class="n">Reste à virer</th>${admin ? html`<th class="n"><span class="sr">Actions</span></th>` : ''}</tr></thead><tbody>
      ${closes.map(s => {
        const reste = s.decompte.virements.reduce((a, v) => a + v.montant, 0);
        return html`<tr data-id="h-${s.id}"><td class="titre-carte"><a href="#/soiree/${s.id}">${s.nom}</a></td><td data-label="Clôturée le">${dateCourte(s.cloturee_le)}</td><td class="n" data-label="Bénéfice">${aUEC(s.decompte.resultat, true)}</td>
          <td class="n" data-label="Reste à virer">${reste ? html`<span class="badge alerte">Reste à régler : ${nf.format(reste)} aUEC</span>` : html`<span class="badge">Réglé</span>`}</td>
          ${admin ? html`<td class="n fin-carte">${purgeable(s) ? html`<button class="discret danger" data-act="purger" data-soiree="${s.id}">Purger</button>` : ''}</td>` : ''}</tr>`;
      })}
    </tbody></table></div>` : html`<p class="vide"><strong>Aucune soirée clôturée.</strong>Une soirée apparaît ici une fois clôturée.</p>`}</section>`;
}

// ---------- Journal lisible ----------

const ACTIONS_JOURNAL = { connexion: 'Connexion', ouvrir_soiree: 'Soirée ouverte', participer: 'Participe', ajouter_participant: 'Participant ajouté', retirer_participant: 'Participant retiré', ajouter_marchandise: 'Marchandise ajoutée', renommer_marchandise: 'Marchandise renommée', fusionner_marchandises: 'Marchandises fusionnées', saisir: 'Saisie', annuler: 'Saisie annulée', corriger: 'Saisie corrigée', concerne: 'Partage du lot modifié', regle_lot: 'Règle de partage', cloturer: 'Soirée clôturée', rouvrir_soiree: 'Soirée rouverte', renommer_soiree: 'Soirée renommée', purger_soiree: 'Soirée purgée', reprendre_lot: 'Stock reporté ramené', ramener_stock: 'Stock reporté ramené', retirer_stock: 'Stock reporté retiré', regle: 'Virement réglé', annuler_regle: 'Réglé annulé', pseudo: 'Pseudo changé', valider_acces: 'Accès validé', refuser_acces: 'Accès refusé', retirer_acces: 'Accès retiré', retablir_acces: 'Accès rétabli', statut: 'Statut changé' };
const TYPE_LIBELLE = { achat: 'achat', vente: 'vente', perte: 'perte', butin: 'butin', report: 'report', transfert: 'sortie de stock' };
const nomLot = id => { const l = E().lots.find(x => x.id === id); return l ? marchandise(l.marchandise_id).nom : 'un lot supprimé'; };
const nomSoiree = id => (soiree(id) || {}).nom || 'une soirée purgée';
const nomMouvement = id => { const m = E().mouvements.find(x => x.id === id); return m ? `${TYPE_LIBELLE[m.type]} de ${nq.format(Number(m.quantite))} ${marchandise((E().lots.find(l => l.id === m.lot_id) || {}).marchandise_id).nom}` : 'une saisie'; };
function phraseJournal(j) {
  let d = {};
  try { d = JSON.parse(j.detail || '{}'); } catch (e) { return j.detail; }
  const mt = n => `${nf.format(Number(n) || 0)} aUEC`;
  switch (j.action) {
    case 'saisir': return `${TYPE_LIBELLE[d.type] || d.type} : ${nq.format(Number(d.quantite) || 0)} ${nomLot(d.lot)}${Number(d.montant) ? ` pour ${mt(d.montant)}` : ''}`;
    case 'annuler': return nomMouvement(j.cible);
    case 'corriger': return `${nomMouvement(j.cible)}, remplacée par ${nomMouvement(d.nouvelle)}`;
    case 'concerne': return `${pseudo(d.membre_id)} ${d.actif ? 'partage' : 'ne partage plus'} le bénéfice de ${nomLot(j.cible)}`;
    case 'regle_lot': return `${nomLot(j.cible)} : pertes ${d.regle_pertes === 'acheteur' ? 'à la charge des acheteurs' : 'partagées'}${d.parts && Object.keys(d.parts).length ? ', parts : ' + Object.entries(d.parts).map(([id, n]) => `${pseudo(id)} ${n}`).join(', ') : ''}`;
    case 'cloturer': { const st = Object.entries(d.stock || {}); return `${nomSoiree(j.cible)}${st.length ? ' : ' + st.map(([id, c]) => `${nomLot(id)} ${c.choix === 'perte' ? 'compté perdu' : c.garde_par ? `reporté, gardé par ${pseudo(c.garde_par)}` : 'reporté'}`).join(', ') : ''}`; }
    case 'ouvrir_soiree': case 'rouvrir_soiree': case 'participer': return nomSoiree(j.cible);
    case 'renommer_soiree': case 'renommer_marchandise': return `« ${d.ancien} » devient « ${d.nom} »`;
    case 'purger_soiree': return d.nom || '';
    case 'fusionner_marchandises': return `« ${d.source} » fusionnée dans « ${d.cible} »`;
    case 'ajouter_participant': return `${pseudo(d.membre_id)} dans ${nomSoiree(j.cible)}${d.sur_lots_existants ? ', aussi sur les lots déjà créés' : ''}`;
    case 'retirer_participant': return `${pseudo(d.membre_id)} de ${nomSoiree(j.cible)}${d.redistribuer ? ', sa part est redistribuée' : ', il garde sa part'}`;
    case 'ajouter_marchandise': return `${d.nom} (${d.unite})`;
    case 'reprendre_lot': return `${nomLot(j.cible)}, venu d’une soirée précédente`;
    case 'ramener_stock': return `${nq.format(Number(d.quantite) || 0)} ${nomLot(j.cible)} de ${pseudo(d.membre_id)}, venu d’une soirée précédente`;
    case 'retirer_stock': return `${nq.format(Number(d.quantite) || 0)} ${nomLot(j.cible)} de ${pseudo(d.membre_id)}`;
    case 'regle': case 'annuler_regle': return `${pseudo(d.de)} → ${pseudo(d.a)} : ${mt(d.montant)}`;
    case 'pseudo': return d.pseudo || '';
    case 'statut': return `${pseudo(j.cible)} devient ${LIBELLE_STATUT[d.statut] || d.statut}`;
    case 'valider_acces': case 'refuser_acces': case 'retirer_acces': case 'retablir_acces': return pseudo(j.cible);
    case 'note': return `Note ajoutée dans ${nomSoiree(j.cible)}`;
    default: return '';
  }
}
const jourLong = t => new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const heure = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
function vueJournal() {
  if (!E().journal) { if (!S.chargeJournal) { S.chargeJournal = true; rafraichir().finally(() => { S.chargeJournal = false; }); } return html`<div class="entete"><div><h1>Journal</h1><p>Chargement du journal…</p></div></div>`; }
  const lignes = E().journal.slice().reverse();
  return html`<div class="entete"><div><h1>Journal</h1><p>${rang() >= 2 ? 'Toutes les actions, les plus récentes en premier.' : 'Tes actions, les plus récentes en premier.'}</p></div></div>
    <section class="bloc">${lignes.length ? html`<div class="defile"><table class="empile journal"><thead><tr><th>Heure</th><th>Qui</th><th>Action</th><th>Détail</th></tr></thead><tbody>
      ${lignes.map((j, i) => {
        const jour = jourLong(j.horodatage);
        const nouveauJour = i === 0 || jourLong(lignes[i - 1].horodatage) !== jour;
        return html`${nouveauJour ? html`<tr class="jour"><th colspan="4" scope="colgroup">${jour}</th></tr>` : ''}<tr><td class="heure">${heure(j.horodatage)}</td><td class="qui">${pseudo(j.membre_id)}</td><td class="quoi">${ACTIONS_JOURNAL[j.action] || j.action}</td><td class="meta detail">${phraseJournal(j)}</td></tr>`;
      })}
    </tbody></table></div>` : html`<p class="vide">Aucune action enregistrée.</p>`}</section>`;
}

// ---------- Gestion : membres et marchandises ----------

function vueGestion() {
  const attente = E().membres.filter(m => m.etat_acces === 'en_attente');
  const autres = E().membres.filter(m => m.etat_acces !== 'en_attente');
  const admin = rang() >= 3;
  const lotsParMarch = id => E().lots.filter(l => l.marchandise_id === id).length;
  return html`<div class="entete"><div><h1>Gestion</h1><p>Les accès des membres et la liste des marchandises.</p></div></div>
    <section class="bloc"><h2>Demandes d’accès <small>${attente.length}</small></h2>
      <p class="meta" style="margin-bottom:8px">Les membres du serveur Discord DAWNFALL entrent sans validation. Les autres demandes arrivent ici.</p>
      ${attente.length ? html`<ul class="liste">${attente.map(m => html`<li data-id="${m.id}"><span>${m.pseudo}<br><span class="meta">Hors serveur Discord</span></span><span class="actions"><button class="principal" data-act="valider" data-membre="${m.id}">Valider</button><button data-act="refuser" data-membre="${m.id}">Refuser</button></span></li>`)}</ul>` : html`<p class="vide">Aucune demande en attente.</p>`}
    </section>
    <section class="bloc"><h2>Tous les membres <small>${autres.length}</small></h2><div class="defile"><table class="empile"><thead><tr><th>Pseudo</th><th>Statut</th><th>Accès</th>${admin ? html`<th class="n">Actions</th>` : ''}</tr></thead><tbody>
      ${autres.map(m => html`<tr><td class="titre-carte">${m.pseudo}</td><td data-label="Statut">${admin && !m.fondateur ? html`<select data-change="statut" data-membre="${m.id}" aria-label="Statut de ${m.pseudo}">${Object.keys(RANG).map(st => html`<option value="${st}" ${st === m.statut ? 'selected' : ''}>${LIBELLE_STATUT[st]}</option>`)}</select>` : statutBouton(m)}</td>
        <td data-label="Accès">${{ valide: 'Actif', refuse: 'Refusé', retire: 'Retiré' }[m.etat_acces]}</td>
        ${admin ? html`<td class="n fin-carte">${m.fondateur ? '' : m.etat_acces === 'valide' ? html`<button class="discret danger" data-act="retirerAcces" data-membre="${m.id}">Retirer l’accès</button>` : html`<button data-act="retablir" data-membre="${m.id}">Rétablir</button>`}</td>` : ''}</tr>`)}
    </tbody></table></div></section>
    <section class="bloc" id="marchandises"><h2>Marchandises <small>${E().marchandises.length}</small></h2>
      <p class="meta" style="margin-bottom:8px">Renomme une marchandise mal écrite, ou fusionne deux doublons. Les autres noms (anglais, fautes courantes) sont reconnus à la saisie.</p>
      ${E().marchandises.length ? html`<div class="defile"><table class="empile"><thead><tr><th>Nom</th><th>Autres noms</th><th>Unité</th><th class="n">Lots</th><th class="n">Actions</th></tr></thead><tbody>
        ${E().marchandises.slice().sort((a, b) => a.nom.localeCompare(b.nom, 'fr')).map(m => html`<tr><td class="titre-carte">${m.nom}</td><td class="meta" data-label="Autres noms">${m.alias || '—'}</td><td data-label="Unité">${m.unite}</td><td class="n" data-label="Lots">${lotsParMarch(m.id)}</td>
          <td class="n fin-carte"><span class="actions" style="justify-content:flex-end"><button class="discret" data-act="renommerMarch" data-march="${m.id}">Renommer</button><button class="discret" data-act="fusionnerMarch" data-march="${m.id}">Fusionner</button></span></td></tr>`)}
      </tbody></table></div>` : html`<p class="vide">Aucune marchandise. Elles s’ajoutent à la première saisie.</p>`}
    </section>
    ${vueMesures()}`;
}

// ---------- Fenêtres ----------

function ouvrirFenetre(contenu, init) {
  if (S.visite) finirVisite();
  $fen.className = '';
  $fen.innerHTML = contenu.s + '<button type="button" class="fermer-x" data-act="fermer" aria-label="Fermer la fenêtre">×</button>';
  if (!$fen.open) $fen.showModal();
  init && init($fen);
  const premier = $fen.querySelector('input:not([type=hidden]), select, textarea, button.principal');
  premier && premier.focus();
}
const fermer = () => $fen.close();
$fen.addEventListener('click', e => { if (e.target === $fen) (S.visite ? finirVisite() : fermer()); }); // clic sur le fond
$fen.addEventListener('close', () => { if (S.visite) { document.querySelectorAll('.repere').forEach(x => x.classList.remove('repere')); S.visite = null; $fen.className = ''; } });

function confirmer({ titre, texte, bouton, danger }, action) {
  ouvrirFenetre(html`<form method="dialog" data-form="confirmer"><h2>${titre}</h2><p>${texte}</p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne rien faire</button><button class="principal ${danger ? 'danger' : ''}" value="ok">${bouton}</button></div></form>`);
  S.dialogue = action;
}

const derniersLieux = () => [...new Set(E().mouvements.map(m => m.lieu).filter(Boolean))];
function lieuParDefaut(type, s, lotId) {
  const mv = E().mouvements.filter(m => m.etat === 'actif' && m.lieu).slice().reverse();
  if (type === 'achat') return (mv.find(m => m.soiree_id === s.id && m.type === 'achat') || {}).lieu || '';
  if (type === 'vente' && lotId) {
    const marc = (E().lots.find(l => l.id === lotId) || {}).marchandise_id;
    return (mv.find(m => m.type === 'vente' && (E().lots.find(l => l.id === m.lot_id) || {}).marchandise_id === marc) || {}).lieu || '';
  }
  return '';
}

// Fenêtre de saisie. Avec « mvt », elle corrige une saisie existante (on peut alors changer son type, son lot, sa marchandise).
function fenetreSaisie(type, mvt, valeurs) {
  const s = soiree(S.soireeId);
  const v = valeurs || (mvt ? { quantite: mvt.quantite, prix: mvt.montant_total, membre_id: mvt.membre_id, lieu: mvt.lieu, cause: mvt.cause, lot_id: mvt.lot_id, stock_de: mvt.stock_de || 'commun', beneficiaires: mvt.beneficiaires, partage: mvt.partage === 'oui' } : {});
  const lotMvt = mvt && E().lots.find(l => l.id === mvt.lot_id);
  if (mvt && !v.marchandise && lotMvt) v.marchandise = marchandise(lotMvt.marchandise_id).nom;
  const avecPrix = type === 'achat' || type === 'vente';
  const surLot = type === 'vente' || type === 'perte';
  // Stock disponible, en comptant celui que la saisie corrigée consomme déjà.
  const stockDispo = l => ((s.decompte.lots[l.id] || {}).stock || 0) + (mvt && mvt.lot_id === l.id && surLot && TYPES[mvt.type] && (mvt.type === 'vente' || mvt.type === 'perte') ? Number(mvt.quantite) : 0);
  // Le stock acheté d'abord, le butin ensuite : une vente propose par défaut de vendre l'achat (1.4).
  const lots = lotsDe(s.id).filter(l => (l.etat === 'ouvert' || (mvt && l.id === mvt.lot_id)) && stockDispo(l) > 1e-9).sort((a, b) => (a.butin === 'oui') - (b.butin === 'oui'));
  // Stock reporté vendable directement : seulement l'ancienne règle. Avec la règle par acheteur, on le ramène d'abord.
  const reportes = type === 'vente' && !mvt ? E().lots.filter(l => l.etat === 'reporte' && !lotParAcheteur(l)) : [];
  const qui = presents(s.id).map(p => p.membre_id);
  if (v.membre_id && !qui.includes(v.membre_id)) qui.push(v.membre_id);
  const libelleQui = { achat: 'Qui a payé', vente: 'Qui a encaissé', perte: 'Qui l’avait', butin: 'Qui l’a récupéré' }[type];
  if (surLot && !lots.length && !reportes.length) {
    return confirmer({ titre: `${TYPES[type].nom} impossible`, texte: 'Aucun lot n’a de stock dans cette soirée. Saisis d’abord un achat ou un butin.', bouton: 'Compris' }, () => {});
  }
  const lotChoisi = v.lot_id && lots.some(l => l.id === v.lot_id) ? v.lot_id : (lots[0] || {}).id;
  S.corrige = mvt || null;
  ouvrirFenetre(html`<form data-form="saisie" data-type="${type}" data-mvt="${mvt ? mvt.id : ''}" data-client="${crypto.randomUUID()}" novalidate>
    <h2>${mvt ? 'Corriger la saisie' : TYPES[type].nom}</h2>
    ${type === 'achat' ? html`<p class="rappel-soute"><span aria-hidden="true">▲</span> Déclare seulement ce qui est chargé en soute.</p>` : ''}
    ${mvt ? html`<div class="champ"><label for="f-type">Type de saisie</label><select id="f-type" name="type" data-change="typeSaisie">${Object.entries(TYPES).map(([t, x]) => html`<option value="${t}" ${t === type ? 'selected' : ''}>${x.nom}</option>`)}</select></div>` : ''}
    ${surLot ? html`<div class="champ"><label for="f-lot">Lot</label><select id="f-lot" name="lot_id" required>
        ${lots.map(l => html`<option value="${l.id}" ${l.id === lotChoisi ? 'selected' : ''}>${libelleLot(l)} · stock ${nq.format(stockDispo(l))} ${marchandise(l.marchandise_id).unite}</option>`)}
        ${reportes.map(l => html`<option value="reporte:${l.id}">${marchandise(l.marchandise_id).nom} · stock reporté, gardé par ${pseudo(l.garde_par)}</option>`)}
      </select></div>`
    : html`<div class="champ"><label for="f-marc">Marchandise</label><input id="f-marc" name="marchandise" list="l-marc" autocomplete="off" required value="${v.marchandise || ''}" placeholder="Choisis dans la liste ou tape un nom">
        <datalist id="l-marc">${listeMarchandises().map(n => html`<option value="${n}"></option>`)}</datalist>
        <p class="aide" id="a-marc" aria-live="polite"></p>
        <div id="z-unite" hidden style="margin-top:8px"><label for="f-unite">Unité de cette nouvelle marchandise (ne changera plus)</label><select id="f-unite" name="unite"><option>SCU</option><option>unités</option><option>boîtes</option></select></div>
      </div>`}
    <div class="champ"><div class="prix-tete"><label for="f-qte" id="l-qte">Quantité</label>${surLot ? html`<button type="button" class="discret petit" data-tout>${type === 'vente' ? 'Tout vendre' : 'Tout le stock'}</button>` : ''}</div><input id="f-qte" name="quantite" inputmode="decimal" required placeholder="ex. 120" value="${v.quantite || ''}"></div>
    ${avecPrix ? html`<div class="champ"><div class="prix-tete"><label for="f-prix" id="l-prix">Prix total</label><span class="bascule" role="group" aria-label="Le prix saisi est"><button type="button" aria-pressed="true" data-prix="total">Total</button><button type="button" aria-pressed="false" data-prix="unitaire">Par unité</button></span></div>
        <div class="suffixe-wrap"><input id="f-prix" name="prix" inputmode="decimal" required placeholder="ex. 1.7M ou 250k" value="${Number(v.prix) ? v.prix : ''}" aria-describedby="s-prix a-prix"><span class="suffixe" id="s-prix">aUEC au total</span></div>
        <p class="aide" id="a-prix" aria-live="polite"></p></div>` : ''}
    ${surLot ? html`<p class="apercu" id="apercu" aria-live="polite"></p>` : ''}
    ${type === 'vente' ? html`<details class="plus-options" id="z-plus"><summary><span id="r-plus"></span> <span class="modifier">Modifier</span></summary>` : ''}
    <div class="champ"><label for="f-qui">${libelleQui}</label><select id="f-qui" name="membre_id">${qui.map(id => html`<option value="${id}" ${id === (v.membre_id || moi().id) ? 'selected' : ''}>${pseudo(id)}</option>`)}</select></div>
    <div id="z-stock"></div><div id="z-benef"></div>
    <div class="ligne-2">
      <div class="champ"><label for="f-lieu">Lieu (facultatif)</label><input id="f-lieu" name="lieu" list="l-lieu" maxlength="80" autocomplete="off" value="${v.lieu !== undefined ? v.lieu : lieuParDefaut(type, s, lotChoisi)}"><datalist id="l-lieu">${derniersLieux().map(l => html`<option value="${l}"></option>`)}</datalist></div>
      ${type === 'perte' || type === 'butin' ? html`<div class="champ"><label for="f-cause">Cause (facultatif)</label><input id="f-cause" name="cause" maxlength="120" placeholder="${type === 'perte' ? 'ex. vaisseau détruit' : 'ex. épave'}" value="${v.cause || ''}"></div>` : ''}
    </div>
    ${type === 'vente' ? html`</details>` : ''}
    <p class="erreur" id="e-saisie" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">${mvt ? 'Ne rien changer' : 'Ne rien saisir'}</button><button class="principal">${mvt ? 'Enregistrer la correction' : `Enregistrer ${TYPES[type].nom.toLowerCase()}`}</button></div>
  </form>`, f => brancherSaisie(f, type, s, v));
}

// Valeurs du formulaire, pour le redessiner quand on change le type d'une saisie corrigée.
const valeursSaisie = form => ({ quantite: form.quantite.value, prix: form.prix ? form.prix.value : '', membre_id: form.membre_id.value, lieu: form.lieu.value, cause: form.cause ? form.cause.value : '', lot_id: form.lot_id ? form.lot_id.value : (S.corrige || {}).lot_id, marchandise: form.marchandise ? form.marchandise.value : undefined, stock_de: form.stock_de ? form.stock_de.value : undefined, partage: form.partage ? form.partage.checked : undefined, beneficiaires: lirePartageForm(form).map(b => `${b.id}:${b.parts}`).join(',') });
// Partage coché dans la fenêtre : [{ id, parts }]. Le propriétaire du stock, verrouillé, compte toujours.
const lirePartageForm = form => [...form.querySelectorAll('input[name="beneficiaire"]')].filter(x => x.checked).map(x => ({ id: x.value, parts: Math.max(0, Number((form.querySelector(`[name="parts-${x.value}"]`) || {}).value) || 0) })).filter(b => b.parts > 0);

// Règle par acheteur : « Stock de » (vente, perte), partage avec les parts (vente, perte partagée).
// 1.4 : le partage est celui de la vente, repris de la dernière vente du lot ; « Stock de » caché s'il n'y a qu'un propriétaire.
function vueChampsAcheteur(f, type, v, lot) {
  const zs = f.querySelector('#z-stock'), zb = f.querySelector('#z-benef');
  if (!zs) return;
  const form = f.querySelector('form');
  form._dispo = null;
  if (!lotParAcheteur(lot)) { zs.innerHTML = ''; zb.innerHTML = ''; return; }
  const s = soiree(lot.soiree_id);
  const m = marchandise(lot.marchandise_id);
  const dispo = { ...stockParMembre(lot) };
  // Une correction rend d'abord ce que la saisie corrigée avait pris à son propriétaire.
  const c = S.corrige;
  if (c && c.lot_id === lot.id && c.stock_de && (c.type === 'vente' || c.type === 'perte')) {
    const d0 = dispo[c.stock_de] || { quantite: 0, cout: 0 };
    const det = ((s.decompte.lots[lot.id] || {}).detail || {})[c.stock_de];
    const unit = d0.quantite ? d0.cout / d0.quantite : det && det.achete ? det.achete_cout / det.achete : 0;
    dispo[c.stock_de] = { quantite: d0.quantite + Number(c.quantite), cout: d0.cout + unit * Number(c.quantite) };
  }
  form._dispo = dispo;
  const ids = Object.keys(dispo).filter(id => dispo[id].quantite > 1e-9);
  const vendeur = form.membre_id.value;
  const actuel = form.stock_de && form.dataset.stockTouche ? form.stock_de.value : v.stock_de;
  const choix = actuel && (actuel === 'commun' || ids.includes(actuel)) ? actuel : ids.includes(vendeur) ? vendeur : ids.length === 1 ? ids[0] : '';
  zs.innerHTML = ids.length === 1 ? html`<input type="hidden" name="stock_de" value="${ids[0]}">`.s
    : html`<div class="champ"><label for="f-stock">Stock de</label><select id="f-stock" name="stock_de" required>
      <option value="" ${choix ? '' : 'selected'} disabled>Choisis de quel stock</option>
      ${ids.map(id => html`<option value="${id}" ${id === choix ? 'selected' : ''}>${pseudo(id)} : ${nq.format(dispo[id].quantite)} ${m.unite}</option>`)}
      <option value="commun" ${choix === 'commun' ? 'selected' : ''}>Commun (au prorata de chacun)</option>
    </select><p class="aide">Le prix d’achat de ces unités rembourse leur acheteur.</p></div>`.s;
  const partageVisible = type === 'vente' || (type === 'perte' && form.partage ? form.partage.checked : type === 'perte' && v.partage);
  // État actuel des cases, gardé quand on change de stock.
  const avant = Object.fromEntries([...form.querySelectorAll('input[name="beneficiaire"]')].map(x => [x.value, { coche: x.checked, parts: (form.querySelector(`[name="parts-${x.value}"]`) || {}).value }]));
  const lus = lireBenef(v.beneficiaires);
  let lignes = lus.length ? lus.map(b => ({ id: b.id, parts: b.parts === null ? partsLot(lot.id, b.id) : b.parts, coche: true })) : partageParDefaut(lot, s);
  for (const p of presents(s.id)) if (!lignes.some(b => b.id === p.membre_id)) lignes.push({ id: p.membre_id, parts: 1, coche: false });
  const proprios = choix === 'commun' ? ids : choix ? [choix] : [];
  for (const id of proprios) if (!lignes.some(b => b.id === id)) lignes.push({ id, parts: partsLot(lot.id, id), coche: true });
  const titre = type === 'vente' ? 'Ce bénéfice va à' : 'Cette perte se partage entre';
  const caseHtml = b => {
    const a = avant[b.id];
    const verrou = proprios.includes(b.id);
    const coche = verrou || (a ? a.coche : b.coche);
    return html`<div class="ligne-part"><label class="case"><input type="checkbox" name="beneficiaire" value="${b.id}" ${coche ? 'checked' : ''} ${verrou ? 'disabled' : ''}> ${pseudo(b.id)}${b.nouveau ? html` <span class="nouveau">nouveau</span>` : ''}${verrou ? html` <span class="meta">(son stock)</span>` : ''}</label>
      <label class="parts"><input type="number" name="parts-${b.id}" min="0" max="100" step="0.5" inputmode="decimal" value="${a && a.parts !== undefined ? a.parts : b.parts}" aria-label="Parts de ${pseudo(b.id)}"> part</label></div>`;
  };
  const liste = html`<fieldset class="champ partage"><legend>${titre}</legend>${lignes.map(caseHtml)}
    <p class="aide">${type === 'vente' ? 'Repris de la dernière vente du lot. Change les cases ou les parts : seule cette vente change. ' : ''}Le propriétaire du stock garde toujours sa part.</p></fieldset>`;
  if (type === 'vente') zb.innerHTML = liste.s;
  else if (type === 'perte') zb.innerHTML = html`<label class="case"><input type="checkbox" name="partage" ${partageVisible ? 'checked' : ''}> Partager cette perte</label>
      <p class="aide">Sinon, la perte reste à celui à qui appartenait le stock.</p>${partageVisible ? liste : ''}`.s;
  else zb.innerHTML = '';
}

// Aperçu d'une vente ou d'une perte (1.4) : qui est remboursé, et qui touche combien. Règle par acheteur seulement.
function majApercu(form, type, lot) {
  const el = form.querySelector('#apercu');
  if (!el) return;
  const dispo = form._dispo;
  const q = lireMontant(form.quantite.value);
  const sd = form.stock_de && form.stock_de.value;
  if (!dispo || !q || !sd) { el.textContent = ''; return; }
  const ids = sd === 'commun' ? Object.keys(dispo).filter(id => dispo[id].quantite > 1e-9) : [sd];
  const totQ = ids.reduce((a, id) => a + dispo[id].quantite, 0);
  if (!totQ || q > totQ + 1e-9) { el.textContent = `Il ne reste que ${nq.format(totQ)} ${marchandise(lot.marchandise_id).unite} dans ce stock.`; return; }
  const rb = Object.fromEntries(ids.map(id => { const qi = sd === 'commun' ? q * dispo[id].quantite / totQ : q; return [id, qi * dispo[id].cout / dispo[id].quantite]; }));
  const cout = Object.values(rb).reduce((a, b) => a + b, 0);
  const p = form.prix ? lireMontant(form.prix.value) : 0;
  if (type === 'vente' && p === null) { el.textContent = ''; return; }
  const total = type === 'vente' ? Math.round(form.dataset.prix === 'total' ? p : p * q) : 0;
  const gain = total - cout;
  const partagee = type === 'vente' || (form.partage && form.partage.checked);
  const parts = partagee ? lirePartageForm(form) : ids.map(id => ({ id, parts: 1 }));
  for (const id of ids) if (!parts.some(b => b.id === id)) parts.push({ id, parts: partsLot(lot.id, id) });
  const tot = parts.reduce((a, b) => a + b.parts, 0) || 1;
  const rembourse = type === 'vente' ? `${ids.map(id => `${pseudo(id)} remboursé de ${nf.format(rb[id])}`).join(', ')}. ` : '';
  el.textContent = `Aperçu : ${rembourse}${gain >= 0 ? 'Bénéfice' : 'Perte'} ${nf.format(Math.abs(gain))} : ${parts.map(b => `${pseudo(b.id)} ${nf.format(gain * b.parts / tot)}`).join(', ')}.`;
}

// Résumé de la fenêtre de vente courte (1.4) : encaissé par qui, quel stock, partagé à combien.
function majResume(form) {
  const r = form.querySelector('#r-plus');
  if (!r) return;
  const qui = form.membre_id.value;
  const sd = form.stock_de ? form.stock_de.value : '';
  const n = lirePartageForm(form).length;
  r.textContent = [qui === moi().id ? 'Encaissé par toi' : `Encaissé par ${pseudo(qui)}`, sd ? (sd === 'commun' ? 'stock commun' : sd === moi().id ? 'ton stock' : `stock de ${pseudo(sd)}`) : '', n ? `partagé à ${n}` : ''].filter(Boolean).join(', ');
}

function brancherSaisie(f, type, s, v = {}) {
  const form = f.querySelector('form');
  form.dataset.prix = 'total';
  const lotChoisi = () => form.lot_id && E().lots.find(l => l.id === form.lot_id.value);
  const majFin = () => { majApercu(form, type, lotChoisi()); majResume(form); };
  const majAcheteur = () => { vueChampsAcheteur(f, type, v, lotChoisi()); majFin(); };
  // Prix suggéré (1.4) : le dernier prix unitaire de la soirée, tant que personne n'a touché au prix.
  const marchandiseId = () => { const l = lotChoisi(); if (l) return l.marchandise_id; const m = form.marchandise && trouverMarchandise(form.marchandise.value); return m ? m.id : null; };
  const suggerer = () => {
    if (!form.prix || S.corrige || form.dataset.prixTouche || (form.prix.value && !form.dataset.suggere)) return;
    const id = marchandiseId();
    const p = id && prixSuggere(s, id, type, form.lieu.value);
    if (p) {
      form.prix.value = String(p); form.dataset.suggere = '1'; form.dataset.prix = 'unitaire';
      f.querySelectorAll('button[data-prix]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.prix === 'unitaire')));
    } else if (form.dataset.suggere) { form.prix.value = ''; delete form.dataset.suggere; }
  };
  // Stock disponible du choix actuel, pour « Tout vendre ».
  const stockChoisi = () => {
    const l = lotChoisi(); if (!l) return 0;
    const sd = form.stock_de && form.stock_de.value;
    if (form._dispo && sd) return sd === 'commun' ? Object.values(form._dispo).reduce((a, d) => a + d.quantite, 0) : (form._dispo[sd] || {}).quantite || 0;
    const c = S.corrige;
    return ((s.decompte.lots[l.id] || {}).stock || 0) + (c && c.lot_id === l.id && (c.type === 'vente' || c.type === 'perte') ? Number(c.quantite) : 0);
  };
  const unite = () => {
    if (form.lot_id) return marchandise((E().lots.find(l => l.id === form.lot_id.value.replace('reporte:', '')) || {}).marchandise_id).unite || 'unité';
    const m = trouverMarchandise(form.marchandise.value);
    return m ? m.unite : (form.unite ? form.unite.value : 'unité');
  };
  const majPrix = () => {
    f.querySelector('#l-qte').textContent = `Quantité (${unite()})`;
    const a = f.querySelector('#a-prix'); if (!a) return;
    const total = form.dataset.prix === 'total';
    f.querySelector('#l-prix').textContent = total ? 'Prix total' : `Prix par ${unite()}`;
    f.querySelector('#s-prix').textContent = total ? 'aUEC au total' : `aUEC par ${unite()}`;
    const p = lireMontant(form.prix.value); const q = lireMontant(form.quantite.value);
    if (!form.prix.value) { a.textContent = ''; return; }
    if (p === null) { a.textContent = 'Montant non reconnu. Exemples : 1.7M, 250k, 1 761 000.'; return; }
    const tot = total ? p : (q ? p * q : null);
    const unit = total ? (q ? p / q : null) : p;
    a.textContent = `Total ${tot === null ? '?' : nf.format(tot)} aUEC${unit === null ? '' : `, soit ${nf.format(unit)} par ${unite()}`}${form.dataset.suggere ? '. Prix suggéré : le dernier de la soirée, à vérifier.' : ''}`;
  };
  const majMarchandise = () => {
    if (!form.marchandise) return;
    const nom = form.marchandise.value.trim();
    const existe = trouverMarchandise(nom);
    const catalogue = !existe && trouverCatalogue(nom);
    const proche = !existe && !catalogue && nom.length > 2 && E().marchandises.find(m => distance(normaliser(m.nom), normaliser(nom)) <= 2);
    f.querySelector('#z-unite').hidden = !nom || !!existe;
    f.querySelector('#a-marc').textContent = existe ? `${existe.nom} · unité : ${existe.unite}` : catalogue ? `${catalogue.nom} : marchandise du jeu, elle sera ajoutée à la liste.` : proche ? `Ça ressemble à « ${proche.nom} ». Vérifie avant d’en créer une nouvelle.` : nom ? 'Nouvelle marchandise : elle sera ajoutée à la liste.' : '';
  };
  form.addEventListener('input', e => {
    if (e.target.name === 'prix') { form.dataset.prixTouche = '1'; delete form.dataset.suggere; }
    if (e.target.name === 'prix' || e.target.name === 'quantite') { delete form.dataset.prixOk; majPrix(); }
    if (e.target.name === 'marchandise') { majMarchandise(); suggerer(); majPrix(); }
    if (e.target.name === 'lieu') { suggerer(); majPrix(); }
    majFin();
  });
  const tout = f.querySelector('[data-tout]');
  if (tout) tout.addEventListener('click', () => { const q = stockChoisi(); if (q) { form.quantite.value = String(Math.round(q * 1000) / 1000); majPrix(); majFin(); } });
  form.addEventListener('change', e => {
    if (e.target.name === 'lot_id') { if (type === 'vente' && !S.corrige) form.lieu.value = lieuParDefaut('vente', s, e.target.value.replace('reporte:', '')); delete form.dataset.stockTouche; majAcheteur(); suggerer(); majPrix(); }
    if (e.target.name === 'unite') majPrix();
    if (e.target.name === 'stock_de') { form.dataset.stockTouche = '1'; majAcheteur(); }
    if (e.target.name === 'membre_id' && !form.dataset.stockTouche) majAcheteur();
    if (e.target.name === 'partage') majAcheteur();
    majFin();
  });
  f.querySelectorAll('button[data-prix]').forEach(b => b.addEventListener('click', () => {
    form.dataset.prix = b.dataset.prix;
    f.querySelectorAll('button[data-prix]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    majPrix(); majFin();
  }));
  majMarchandise(); suggerer(); majPrix(); majAcheteur();
}

async function envoyerSaisie(form) {
  const type = form.dataset.type;
  const s = soiree(S.soireeId);
  const err = form.querySelector('#e-saisie');
  const q = lireMontant(form.quantite.value);
  form.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
  const refuser = (champ, msg) => { const det = champ.closest('details'); if (det) det.open = true; champ.setAttribute('aria-invalid', 'true'); champ.focus(); err.textContent = msg; };
  if (!q) return refuser(form.quantite, 'Indique une quantité supérieure à zéro.');
  let montant = 0;
  if (form.prix) {
    const p = lireMontant(form.prix.value);
    if (p === null) return refuser(form.prix, 'Indique un prix, par exemple 1.7M ou 250k.');
    montant = Math.round(form.dataset.prix === 'total' ? p : p * q);
    // Alerte prix (1.4) : plus de 30 % d'écart avec la médiane des 5 dernières saisies. Une confirmation, pas un blocage.
    const l = form.lot_id && E().lots.find(x => x.id === form.lot_id.value.replace('reporte:', ''));
    const mid = l ? l.marchandise_id : (trouverMarchandise(form.marchandise.value) || {}).id;
    const ref = mid && prixReference(mid, type, form.dataset.mvt);
    const unit = montant / q;
    if (ref && Math.abs(unit / ref - 1) > 0.3 && !form.dataset.prixOk) {
      form.dataset.prixOk = '1';
      form.querySelector('button.principal').textContent = 'Enregistrer quand même';
      return refuser(form.prix, `Prix inhabituel : ${nf.format(unit)} aUEC par unité. D’habitude, environ ${nf.format(ref)}. Vérifie le prix, ou appuie encore pour enregistrer.`);
    }
  }
  const d = { client_id: form.dataset.client, soiree_id: s.id, type, quantite: q, montant_total: montant, membre_id: form.membre_id.value, lieu: form.lieu.value, cause: form.cause ? form.cause.value : '' };
  if (form.stock_de) {
    if (!form.stock_de.value) return refuser(form.stock_de, 'Choisis de quel stock viennent ces unités.');
    d.stock_de = form.stock_de.value === 'commun' ? '' : form.stock_de.value;
  }
  const cases = [...form.querySelectorAll('input[name="beneficiaire"]')];
  if (cases.length) {
    // 1.4 : la liste est toujours envoyée, avec les parts. Elle est figée sur cette vente.
    const liste = lirePartageForm(form);
    if (!liste.length) return refuser(cases[0], 'Coche au moins une personne, avec au moins une part.');
    d.beneficiaires = liste.map(b => `${b.id}:${b.parts}`).join(',');
  }
  if (form.partage) d.partage = form.partage.checked;
  if (!form.dataset.mvt) {
    // Nouvelle saisie : elle s'affiche tout de suite, marquée « envoi », et part en arrière-plan.
    const a = { d, etat: 'envoi', tentatives: 0, valeurs: { quantite: q, prix: montant, membre_id: d.membre_id, lieu: d.lieu, cause: d.cause, stock_de: form.stock_de ? form.stock_de.value : undefined, beneficiaires: d.beneficiaires, partage: d.partage } };
    if (form.lot_id) {
      const v = form.lot_id.value;
      a.valeurs.lot_id = v;
      if (v.startsWith('reporte:')) a.reporte = v.slice(8); else d.lot_id = v;
      const l = E().lots.find(x => x.id === v.replace('reporte:', ''));
      a.march = l ? marchandise(l.marchandise_id) : { nom: '?', unite: '' };
    } else {
      const nom = form.marchandise.value.trim();
      if (!nom) return refuser(form.marchandise, 'Choisis ou tape une marchandise.');
      a.valeurs.marchandise = nom;
      const existe = trouverMarchandise(nom);
      const cat = !existe && trouverCatalogue(nom);
      if (existe) d.marchandise_id = existe.id;
      else a.nouvelle = cat ? { nom: cat.nom, alias: cat.alias, unite: form.unite.value } : { nom, unite: form.unite.value };
      a.march = existe || { nom: a.nouvelle.nom, unite: a.nouvelle.unite };
    }
    S.attente.push(a);
    fermer();
    rendre();
    envoyerAttente(a);
    return;
  }
  const bouton = form.querySelector('button.principal');
  bouton.disabled = true;
  try {
    if (form.lot_id) {
      if (form.lot_id.value.startsWith('reporte:')) {
        const r = await agir('reprendreLot', { lot_id: form.lot_id.value.slice(8), soiree_id: s.id }, 'Stock reporté ramené dans la soirée');
        d.lot_id = r.lot_id;
      } else d.lot_id = form.lot_id.value;
    } else {
      const nom = form.marchandise.value.trim();
      if (!nom) { bouton.disabled = false; return refuser(form.marchandise, 'Choisis ou tape une marchandise.'); }
      const existe = trouverMarchandise(nom);
      const cat = !existe && trouverCatalogue(nom);
      d.marchandise_id = existe ? existe.id : (await agir('ajouterMarchandise', cat ? { nom: cat.nom, alias: cat.alias, unite: form.unite.value } : { nom, unite: form.unite.value }, 'Marchandise ajoutée')).marchandise_id;
    }
    if (form.dataset.mvt) await agir('corriger', { ...d, mouvement_id: form.dataset.mvt }, 'Saisie corrigée');
    else await agir('saisir', d, `${TYPES[type].nom} enregistré${type === 'vente' || type === 'perte' ? 'e' : ''}`);
    fermer();
  } catch (e) {
    err.textContent = e.message;
    bouton.disabled = false;
  }
}

const messageOk = type => `${TYPES[type].nom} enregistré${type === 'vente' || type === 'perte' ? 'e' : ''}`;
async function envoyerAttente(a) {
  if (a.etat === 'envoi' && a.tentatives > 0) return; // déjà en route
  a.etat = 'envoi'; a.tentatives++;
  rendre();
  try {
    // Après un échec réseau, la réponse a pu se perdre alors que le serveur a bien enregistré : on relit l'état d'abord.
    if (a.tentatives > 1) { S.etat = fusionner(await api('etat')); }
    const d = { ...a.d };
    if (a.reporte) {
      const deja = E().lots.find(l => l.lot_origine_id === a.reporte && l.soiree_id === d.soiree_id);
      d.lot_id = deja ? deja.id : (await agir('reprendreLot', { lot_id: a.reporte, soiree_id: d.soiree_id }, '', { silencieux: true })).lot_id;
    }
    if (a.nouvelle) {
      const m = trouverMarchandise(a.nouvelle.nom);
      d.marchandise_id = m ? m.id : (await agir('ajouterMarchandise', a.nouvelle, '', { silencieux: true })).marchandise_id;
    }
    await agir('saisir', d, '', { silencieux: true });
    S.attente = S.attente.filter(x => x !== a);
    rendre();
    toast(messageOk(d.type), 'ok');
  } catch (e) {
    a.etat = 'echec'; a.erreur = e.message;
    rendre();
    const boutons = [{ texte: 'Réessayer', f: () => envoyerAttente(a) }];
    // « Modifier » rouvre la fenêtre. Pas après une coupure réseau : la saisie a peut-être été enregistrée.
    if (!e.reseau) boutons.push({ texte: 'Modifier', f: () => { S.attente = S.attente.filter(x => x !== a); rendre(); fenetreSaisie(a.d.type, null, a.valeurs); } });
    boutons.push({ texte: 'Abandonner', f: () => { S.attente = S.attente.filter(x => x !== a); rendre(); } });
    toast(`${TYPES[a.d.type].nom} non enregistrée : ${e.message}`, 'echec', boutons);
  }
}
window.addEventListener('beforeunload', e => { if (S.attente.length) e.preventDefault(); });

function fenetreCloture() {
  const s = soiree(S.soireeId);
  const restants = lotsDe(s.id).filter(l => (s.decompte.lots[l.id] || {}).stock > 1e-9 && l.etat === 'ouvert');
  if (parAcheteur(s)) return fenetreClotureAcheteur(s, restants);
  const qui = presents(s.id).map(p => p.membre_id);
  ouvrirFenetre(html`<form data-form="cloture"><h2>Clôturer « ${s.nom} »</h2>
    <p>Après la clôture, seuls les Trésoriers et Admins peuvent encore saisir ou rouvrir la soirée. Les virements restent à régler.</p>
    ${restants.length > 1 ? html`<fieldset class="bloc tous" style="margin-top:16px"><legend>Même choix pour tous les lots</legend>
      <div class="actions"><button type="button" data-tous="report">Tout reporter</button><button type="button" data-tous="perte">Tout compter perdu</button></div>
      <div class="ligne-2" style="margin-top:8px"><div class="champ"><label for="g-tous">Gardé en soute par</label><select id="g-tous" data-tous-garde>${qui.map(id => html`<option value="${id}">${pseudo(id)}</option>`)}</select></div>
      <div class="champ"><label for="b-tous">Le bénéfice ira à</label><select id="b-tous" data-tous-benef><option value="achat">Ceux de cette soirée</option><option value="vente">Ceux de la soirée de vente</option></select></div></div>
      <p class="aide">Change tous les lots d’un coup. Tu peux ensuite ajuster un lot à la main.</p></fieldset>` : ''}
    ${restants.map(l => html`<fieldset class="bloc" style="margin-top:16px"><legend>${marchandise(l.marchandise_id).nom} : ${nq.format(s.decompte.lots[l.id].stock)} ${marchandise(l.marchandise_id).unite} invendus</legend>
      <label class="case"><input type="radio" name="choix-${l.id}" value="report" required checked> Reporter à une prochaine soirée</label>
      <div class="cloture-lot" style="margin:8px 0 0 30px">
        <div class="champ"><label for="g-${l.id}">Gardé en soute par</label><select id="g-${l.id}" name="garde-${l.id}">${qui.map(id => html`<option value="${id}">${pseudo(id)}</option>`)}</select></div>
        <div class="champ"><label for="b-${l.id}">Le bénéfice de sa vente ira à</label><select id="b-${l.id}" name="benef-${l.id}"><option value="achat">Ceux de cette soirée</option><option value="vente">Ceux de la soirée où il sera vendu</option></select>
          <p class="aide">« Ceux de cette soirée » : les absents de la prochaine soirée gardent leur part.</p></div>
      </div>
      <label class="case"><input type="radio" name="choix-${l.id}" value="perte"> Compter le stock comme perdu</label>
    </fieldset>`)}
    <p class="meta" style="margin-top:12px">Dans tous les cas, ceux qui ont avancé l’argent sont remboursés en premier.</p>
    <p class="erreur" id="e-cloture" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas clôturer</button><button class="principal">Clôturer la soirée</button></div>
  </form>`);
  const form = $fen.querySelector('form');
  form.dataset.lots = restants.map(l => l.id).join(',');
  const tous = (nom, valeur) => restants.forEach(l => { const c = form[nom + l.id]; if (c instanceof RadioNodeList) c.value = valeur; else if (c) c.value = valeur; });
  form.querySelectorAll('[data-tous]').forEach(b => b.addEventListener('click', () => tous('choix-', b.dataset.tous)));
  form.querySelector('[data-tous-garde]')?.addEventListener('change', e => { tous('garde-', e.target.value); tous('choix-', 'report'); });
  form.querySelector('[data-tous-benef]')?.addEventListener('change', e => { tous('benef-', e.target.value); tous('choix-', 'report'); });
}

// Règle par acheteur : chacun garde son stock. On peut seulement compter un lot comme perdu.
function fenetreClotureAcheteur(s, restants) {
  ouvrirFenetre(html`<form data-form="cloture"><h2>Clôturer « ${s.nom} »</h2>
    <p>Après la clôture, seuls les Trésoriers et Admins peuvent encore saisir ou rouvrir la soirée. Les virements restent à régler.</p>
    ${restants.length ? html`<p style="margin-top:12px">Le stock invendu reste à son acheteur. Il pourra le ramener dans une prochaine soirée, au prix d’achat.</p>` : ''}
    ${restants.map(l => { const m = marchandise(l.marchandise_id); return html`<fieldset class="bloc" style="margin-top:16px"><legend>${m.nom} : ${nq.format(s.decompte.lots[l.id].stock)} ${m.unite} invendus</legend>
      <p class="meta">${Object.entries(stockParMembre(l)).map(([id, r]) => `${pseudo(id)} garde ${nq.format(r.quantite)} ${m.unite}`).join(' · ')}</p>
      <label class="case"><input type="radio" name="choix-${l.id}" value="report" checked> Chacun garde son stock</label>
      <label class="case"><input type="radio" name="choix-${l.id}" value="perte"> Compter le stock comme perdu</label>
      <label class="case" style="margin-left:30px"><input type="checkbox" name="partage-${l.id}"> Partager cette perte entre les présents (sinon elle reste à chacun)</label>
    </fieldset>`; })}
    <p class="erreur" id="e-cloture" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas clôturer</button><button class="principal">Clôturer la soirée</button></div>
  </form>`);
  const form = $fen.querySelector('form');
  form.dataset.lots = restants.map(l => l.id).join(',');
  form.addEventListener('change', e => { if (e.target.name.startsWith('partage-') && e.target.checked) form['choix-' + e.target.name.slice(8)].value = 'perte'; });
}

// Règle par acheteur : ramener tout ou partie de son stock reporté dans cette soirée.
function fenetreRamener(lotId, membreId) {
  const r = stocksReportes().find(x => x.lot.id === lotId && x.proprio === membreId);
  if (!r) return;
  const m = marchandise(r.lot.marchandise_id);
  const unit = r.cout / r.quantite;
  ouvrirFenetre(html`<form data-form="ramener" data-lot="${lotId}" data-membre="${membreId}"><h2>Ramener ${m.nom} de ${pseudo(membreId)}</h2>
    <p class="meta" style="margin-bottom:12px">Il entre dans cette soirée comme un achat de ${pseudo(membreId)}, au prix d’achat d’origine : ${nf.format(unit)} aUEC/${m.unite}. Le reste attend une autre soirée.</p>
    <div class="champ"><label for="f-qte-r">Quantité à ramener (${m.unite}, ${nq.format(r.quantite)} au plus)</label><input id="f-qte-r" name="quantite" inputmode="decimal" required value="${nq.format(r.quantite).replace(/\s/g, '')}"><p class="aide" id="a-qte-r" aria-live="polite"></p></div>
    <p class="erreur" id="e-texte" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne rien ramener</button><button class="principal">Ramener dans la soirée</button></div></form>`, f => {
    const form = f.querySelector('form');
    const maj = () => { const q = lireMontant(form.quantite.value); f.querySelector('#a-qte-r').textContent = q ? `Coût : ${nf.format(q * unit)} aUEC` : ''; };
    form.addEventListener('input', maj); maj();
  });
}

function fenetreRegle(lotId) {
  const s = soiree(S.soireeId);
  const l = E().lots.find(x => x.id === lotId);
  const actifs = concernes(lotId).filter(c => c.actif === 'oui');
  const resultat = (s.decompte.lots[lotId] || {}).resultat || 0;
  ouvrirFenetre(html`<form data-form="regle" data-lot="${lotId}"><h2>Règle de partage : ${marchandise(l.marchandise_id).nom}</h2>
    <p class="meta">${lotParAcheteur(l) ? 'Le bénéfice de chaque vente se partage selon les parts. Par défaut, une part chacun.' : 'Le résultat du lot se partage selon les parts. Par défaut, une part chacun.'}</p>
    <div class="barres" id="barres"></div>
    ${actifs.map(c => html`<div class="champ"><label for="p-${c.membre_id}">Parts de ${pseudo(c.membre_id)}</label><input id="p-${c.membre_id}" name="${c.membre_id}" type="number" min="0" max="100" step="0.5" value="${Number(c.parts)}" inputmode="decimal"></div>`)}
    ${lotParAcheteur(l) ? html`<p class="meta">Une perte reste à celui à qui appartenait le stock, sauf si on choisit de la partager en la saisissant.</p>` : html`<div class="champ"><label>Pertes de ce lot</label>
      <label class="case"><input type="radio" name="regle_pertes" value="partage" ${l.regle_pertes !== 'acheteur' ? 'checked' : ''}> Partagées entre les concernés</label>
      <label class="case"><input type="radio" name="regle_pertes" value="acheteur" ${l.regle_pertes === 'acheteur' ? 'checked' : ''}> À la charge de ceux qui ont acheté</label></div>`}
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne rien changer</button><button class="principal">Enregistrer la règle</button></div>
  </form>`, f => {
    const form = f.querySelector('form');
    const maj = () => {
      const parts = actifs.map(c => ({ id: c.membre_id, n: Math.max(0, Number(form[c.membre_id].value) || 0) }));
      const tot = parts.reduce((a, p) => a + p.n, 0) || 1;
      f.querySelector('#barres').innerHTML = parts.map(p => html`<div class="barre-part"><span>${pseudo(p.id)}</span><span class="piste"><span class="remplie" style="transform:scaleX(${p.n / tot})"></span></span><span>${p.n} part${p.n > 1 ? 's' : ''} · ${Math.round(100 * p.n / tot)} % · ${nf.format(resultat * p.n / tot)}</span></div>`.s).join('');
    };
    form.addEventListener('input', maj); maj();
  });
}

function fenetreAjouterParticipant() {
  const s = soiree(S.soireeId);
  const dispo = E().membres.filter(m => m.etat_acces === 'valide' && !presents(s.id).some(p => p.membre_id === m.id));
  if (!dispo.length) return confirmer({ titre: 'Personne à ajouter', texte: 'Tous les membres actifs participent déjà à cette soirée.', bouton: 'Compris' }, () => {});
  ouvrirFenetre(html`<form data-form="ajoutParticipant"><h2>Ajouter un membre à la soirée</h2>
    <p class="meta" style="margin-bottom:12px">Pour quelqu’un qui joue ce soir mais n’a pas ouvert l’app.</p>
    <div class="champ"><label for="f-membre">Membre</label><select id="f-membre" name="membre_id">${dispo.map(m => html`<option value="${m.id}">${m.pseudo}</option>`)}</select></div>
    ${lotsDe(s.id).length ? html`<label class="case"><input type="checkbox" name="sur_lots" checked> Lui donner aussi une part sur les lots déjà créés</label>` : ''}
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas ajouter</button><button class="principal">Ajouter à la soirée</button></div></form>`);
}

function fenetreTexte({ form, titre, label, valeur, max, bouton, aide, extra }) {
  ouvrirFenetre(html`<form data-form="${form}"><h2>${titre}</h2>
    <div class="champ"><label for="f-texte">${label}</label><input id="f-texte" name="texte" maxlength="${max}" required value="${valeur}">${aide ? html`<p class="aide">${aide}</p>` : ''}</div>
    ${extra || ''}
    <p class="erreur" id="e-texte" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne rien changer</button><button class="principal">${bouton}</button></div></form>`);
}

function fenetreFusion(id) {
  const m = E().marchandises.find(x => x.id === id);
  const cibles = E().marchandises.filter(x => x.id !== id && x.unite === m.unite);
  if (!cibles.length) return confirmer({ titre: 'Fusion impossible', texte: `Aucune autre marchandise en ${m.unite}. On ne fusionne que deux marchandises de même unité.`, bouton: 'Compris' }, () => {});
  ouvrirFenetre(html`<form data-form="fusion" data-march="${id}"><h2>Fusionner « ${m.nom} »</h2>
    <p class="meta" style="margin-bottom:12px">Ses lots passent sous l’autre marchandise, et « ${m.nom} » devient un autre nom de celle-ci. Les chiffres ne changent pas.</p>
    <div class="champ"><label for="f-cible">Fusionner dans</label><select id="f-cible" name="cible">${cibles.map(c => html`<option value="${c.id}">${c.nom}</option>`)}</select></div>
    <p class="erreur" id="e-texte" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas fusionner</button><button class="principal">Fusionner</button></div></form>`);
}

// Après « Je participe » : si je garde du stock reporté, je propose de le ramener dans la soirée.
function proposerRamener(sid) {
  const miens = stocksReportes().filter(r => r.proprio ? r.proprio === moi().id : r.lot.garde_par === moi().id);
  if (!miens.length) return;
  confirmer({ titre: 'Tu gardes du stock reporté', texte: `Tu as en soute : ${miens.map(r => `${nq.format(r.quantite)} ${marchandise(r.lot.marchandise_id).unite} ${marchandise(r.lot.marchandise_id).nom}`).join(', ')}. Tout ramener dans cette soirée pour pouvoir le vendre ? Pour n’en ramener qu’une partie, utilise « Ramener » dans le bloc Stock reporté.`, bouton: 'Tout ramener' },
    async () => { for (const r of miens) await agir(r.proprio ? 'ramenerStock' : 'reprendreLot', { lot_id: r.lot.id, soiree_id: sid, membre_id: r.proprio || undefined }, 'Stock reporté ramené dans la soirée'); });
}

// ---------- Visite guidée ----------

const ETAPES_VISITE = [
  { cible: '#nav a[href="#/"]', titre: 'Les soirées', texte: 'Ici, la liste des soirées en cours. Ouvre une soirée ou rejoins celle d’un autre membre.' },
  { cible: '#touches', titre: 'Les 4 touches', texte: AIDE.touches },
  { cible: '#benefice', titre: 'Le bénéfice', texte: AIDE.benefice },
  { cible: '#lots', titre: 'Les lots', texte: AIDE_ACHETEUR.lots },
  { cible: '#reportes', titre: 'Le stock reporté', texte: AIDE.reporte },
  { cible: '#virements', titre: 'Qui vire combien à qui', texte: AIDE.virements },
  { cible: '#saisies', titre: 'Les saisies', texte: 'Filtre tes saisies, cherche-en une, corrige-la ou annule-la.' },
  { cible: '#nav a[href="#/solde"]', titre: 'Mon solde', texte: 'Ce qu’on te doit ou ce que tu dois, toutes soirées confondues, et tes virements en attente.' },
  { cible: '#aide', titre: 'Revoir la visite', texte: 'Ce bouton relance cette visite quand tu veux. Les « ? » à côté des titres expliquent chaque bloc.' },
];
function lancerVisite() {
  const etapes = ETAPES_VISITE.filter(e => { const el = document.querySelector(e.cible); return el && el.offsetParent !== null; });
  if (!etapes.length) return;
  if ($fen.open) fermer();
  S.visite = { etapes, i: 0 };
  localStorage.setItem('visite-vue', '1');
  afficherEtape();
}
function afficherEtape() {
  const { etapes, i } = S.visite;
  const e = etapes[i];
  document.querySelectorAll('.repere').forEach(x => x.classList.remove('repere'));
  const el = document.querySelector(e.cible);
  if (el) { el.classList.add('repere'); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  $fen.className = 'visite';
  $fen.innerHTML = html`<form data-form="visite"><p class="etape">Étape ${i + 1} sur ${etapes.length}</p><h2>${e.titre}</h2><p>${e.texte}</p>
    <div class="pied"><button type="button" class="discret" data-act="finVisite">Passer la visite</button>${i > 0 ? html`<button type="button" data-act="etapePrecedente">Précédent</button>` : ''}<button class="principal">${i === etapes.length - 1 ? 'Terminer' : 'Suivant'}</button></div></form>
    <button type="button" class="fermer-x" data-act="finVisite" aria-label="Fermer la visite">×</button>`.s;
  if (!$fen.open) $fen.showModal();
  $fen.querySelector('button.principal').focus();
}
function finirVisite() {
  document.querySelectorAll('.repere').forEach(x => x.classList.remove('repere'));
  S.visite = null;
  $fen.className = '';
  if ($fen.open) $fen.close();
}
function demarrerVisiteSiPremiereFois() {
  if (localStorage.getItem('visite-vue') || S.visite || $fen.open) return;
  setTimeout(lancerVisite, 400);
}

// ---------- Récap Discord ----------

function recap() {
  const s = soiree(S.soireeId);
  const lignes = [`**${s.nom}** : résultat ${nf.format(s.decompte.resultat)} aUEC`];
  for (const l of lotsDe(s.id)) {
    const c = s.decompte.lots[l.id];
    if (c) lignes.push(`- ${marchandise(l.marchandise_id).nom} : ${nf.format(c.resultat)} aUEC (${concernes(l.id).filter(x => x.actif === 'oui').map(x => pseudo(x.membre_id) + (Number(x.parts) !== 1 ? ` ×${x.parts}` : '')).join(', ')})`);
  }
  lignes.push('', 'Virements :', ...s.decompte.virements.map(v => `- ${pseudo(v.de)} vire ${nf.format(v.montant)} aUEC à ${pseudo(v.a)}`));
  navigator.clipboard.writeText(lignes.join('\n')).then(() => toast('Récap copié, colle-le dans Discord', 'ok'), () => toast('Copie impossible sur cet appareil', 'echec'));
}

const copierTexte = (texte, ok) => navigator.clipboard.writeText(texte).then(() => toast(ok, 'ok'), () => toast('Copie impossible sur cet appareil', 'echec'));

// ---------- Temps de réponse (point 44) ----------

const NOM_APPEL = { etat: 'Rafraîchir', saisir: 'Saisie', corriger: 'Correction', annuler: 'Annulation', marquerRegle: 'Virement réglé' };
function statsMesures() {
  const parAction = {};
  for (const m of lireMesures().filter(x => x.ms != null)) (parAction[m.action] = parAction[m.action] || []).push(m);
  const rang = (l, p) => l[Math.min(l.length - 1, Math.floor(p * l.length))];
  return Object.entries(parAction).map(([action, l]) => {
    const ms = l.map(x => x.ms).sort((a, b) => a - b);
    const serveur = l.map(x => x.serveur && x.serveur.total).filter(x => x != null).sort((a, b) => a - b);
    return { action, n: l.length, mediane: rang(ms, 0.5), p90: rang(ms, 0.9), max: ms[ms.length - 1], ko: Math.round(l.reduce((a, x) => a + (x.ko || 0), 0) / l.length), echecs: l.filter(x => !x.ok).length, serveur: serveur.length ? rang(serveur, 0.5) : null };
  }).sort((a, b) => b.n - a.n);
}
const sec = ms => `${(ms / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`;
function texteMesures() {
  const l = statsMesures();
  return ['Temps de réponse DAWNFALL Compta (' + lireMesures().length + ' appels, ' + (navigator.userAgent.includes('Mobile') ? 'téléphone' : 'PC') + ')',
    ...l.map(x => `${x.action} : ${x.n} appels, médiane ${x.mediane} ms, 90 % sous ${x.p90} ms, max ${x.max} ms, ${x.ko} Ko${x.serveur != null ? `, script ${x.serveur} ms` : ''}${x.echecs ? `, ${x.echecs} échecs` : ''}`)].join('\n');
}
function vueMesures() {
  const l = statsMesures();
  return html`<section class="bloc" id="mesures"><h2><span>Temps de réponse</span> <small>${lireMesures().length}</small></h2>
    <p class="meta" style="margin-bottom:8px">Mesuré sur cet appareil, à chaque échange avec le serveur (les 200 derniers). Utilise l’app une soirée, puis copie les mesures pour Claude : elles diront quoi accélérer.</p>
    ${l.length ? html`<div class="defile"><table class="empile"><thead><tr><th>Action</th><th class="n">Appels</th><th class="n">Temps habituel</th><th class="n">9 fois sur 10 sous</th><th class="n">Pire</th><th class="n">Poids</th></tr></thead><tbody>
      ${l.map(x => html`<tr><td data-label="Action">${NOM_APPEL[x.action] || x.action}</td><td class="n" data-label="Appels">${x.n}${x.echecs ? ` (${x.echecs} échecs)` : ''}</td><td class="n" data-label="Temps habituel">${sec(x.mediane)}</td><td class="n" data-label="9 fois sur 10 sous">${sec(x.p90)}</td><td class="n" data-label="Pire">${sec(x.max)}</td><td class="n" data-label="Poids">${x.ko} Ko</td></tr>`)}
    </tbody></table></div>
    <div class="actions" style="margin-top:12px"><button data-act="copierMesures">Copier les mesures</button><button class="discret" data-act="effacerMesures">Effacer les mesures</button></div>`
    : html`<p class="vide">Pas encore de mesure sur cet appareil.</p>`}
  </section>`;
}

// ---------- Notifications ----------

// boutons : liste de { texte, f }. Un message avec boutons reste plus longtemps.
function toast(texte, genre = '', boutons = null, remplace = null) {
  const zone = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = 'toast ' + genre;
  const span = document.createElement('span'); span.textContent = texte; t.append(span);
  if (boutons && boutons.length) {
    const z = document.createElement('span'); z.className = 'toast-actions';
    for (const x of boutons) { const b = document.createElement('button'); b.textContent = x.texte; b.onclick = () => { t.remove(); x.f(); }; z.append(b); }
    t.append(z);
  }
  zone.replaceChildren(t); // un seul message à la fois
  if (genre) setTimeout(() => t.remove(), boutons && boutons.length ? 15000 : genre === 'echec' ? 8000 : 2500);
  return t;
}

// ---------- Événements ----------

const actions = {
  connexion: seConnecter,
  recharger: () => rafraichir(),
  deconnexion: async () => { try { await api('deconnexion'); } catch (e) { /* on se déconnecte quand même */ } localStorage.removeItem('session'); S.etat = null; rendre(); },
  fermer: () => (S.visite ? finirVisite() : fermer()),
  ouvrir: () => ouvrirFenetre(html`<form data-form="ouvrir"><h2>Ouvrir une soirée</h2><div class="champ"><label for="f-nom">Nom de la soirée</label><input id="f-nom" name="nom" maxlength="80" placeholder="ex. Route Atlasium Pyro"><p class="aide">Facultatif. Sans nom, la soirée prend la date du jour.</p></div><div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas ouvrir</button><button class="principal">Ouvrir la soirée</button></div></form>`),
  participer: b => agir('participer', { soiree_id: b.dataset.soiree }, 'Tu participes à la soirée').then(() => { S.soireeId = b.dataset.soiree; rendre(); proposerRamener(b.dataset.soiree); }),
  corriger: b => { const m = E().mouvements.find(x => x.id === b.dataset.mvt); fenetreSaisie(m.type, m); },
  annulerRegle: b => confirmer({ titre: 'Ce virement n’a pas été fait ?', texte: 'Il redevient « à régler » et les soldes reviennent comme avant. L’annulation reste au journal.', bouton: 'Remettre à régler' },
    () => agir('annulerRegle', { virement_id: b.dataset.virement }, 'Virement remis à régler')),
  rouvrir: () => confirmer({ titre: 'Rouvrir la soirée ?', texte: 'Les stocks comptés perdus ou reportés à la clôture redeviennent du stock de la soirée. Tu pourras corriger, puis clôturer à nouveau avec d’autres choix.', bouton: 'Rouvrir la soirée' },
    () => agir('rouvrirSoiree', { soiree_id: S.soireeId }, 'Soirée rouverte')),
  renommerSoiree: () => fenetreTexte({ form: 'renommerSoiree', titre: 'Renommer la soirée', label: 'Nom de la soirée', valeur: soiree(S.soireeId).nom, max: 80, bouton: 'Renommer' }),
  ajouterParticipant: fenetreAjouterParticipant,
  ramener: b => b.dataset.membre ? fenetreRamener(b.dataset.lot, b.dataset.membre) : agir('reprendreLot', { lot_id: b.dataset.lot, soiree_id: S.soireeId }, 'Stock reporté ramené dans la soirée'),
  retirerStock: b => { const r = stocksReportes().find(x => x.lot.id === b.dataset.lot && x.proprio === b.dataset.membre); if (!r) return; const m = marchandise(r.lot.marchandise_id);
    confirmer({ titre: `Retirer ${nq.format(r.quantite)} ${m.unite} ${m.nom} de ${pseudo(r.proprio)} ?`, texte: 'À faire s’il a vendu ou gardé ce stock hors soirée. Le stock sort de la liste. Aucun solde ne change. On peut annuler depuis les saisies de sa soirée d’origine.', bouton: 'Retirer le stock' },
      () => agir('retirerStock', { lot_id: r.lot.id, membre_id: r.proprio }, 'Stock retiré')); },
  purger: b => { const s = soiree(b.dataset.soiree); confirmer({ titre: `Purger « ${s.nom} » ?`, texte: 'La soirée et ses saisies sont effacées de l’app. Les soldes ne changent pas, car tout est réglé. Le journal garde une trace. L’historique des versions du Sheet permet de revenir en arrière.', bouton: 'Purger la soirée', danger: true }, () => agir('purgerSoiree', { soiree_id: s.id }, 'Soirée purgée')); },
  filtre: b => { S.filtre = b.dataset.filtre; majSaisies(); },
  plusSaisies: () => { S.nbSaisies += 20; majSaisies(); },
  renvoyer: b => { const a = S.attente.find(x => x.d.client_id === b.dataset.client); if (a) envoyerAttente(a); },
  copierMesures: () => copierTexte(texteMesures(), 'Mesures copiées. Colle-les dans la conversation avec Claude.'),
  effacerMesures: () => { localStorage.removeItem('mesures'); rendre(); toast('Mesures effacées', 'ok'); },
  renommerMarch: b => { const m = E().marchandises.find(x => x.id === b.dataset.march); fenetreTexte({ form: 'renommerMarch', titre: `Renommer « ${m.nom} »`, label: 'Nom', valeur: m.nom, max: 60, bouton: 'Renommer', extra: html`<div class="champ"><label for="f-alias">Autres noms, séparés par des virgules (facultatif)</label><input id="f-alias" name="alias" maxlength="200" value="${m.alias || ''}"><p class="aide">Exemple : Fer, Iron. Ils sont reconnus à la saisie.</p></div>` }); S.marchId = m.id; },
  fusionnerMarch: b => fenetreFusion(b.dataset.march),
  visite: lancerVisite,
  finVisite: finirVisite,
  etapePrecedente: () => { S.visite.i--; afficherEtape(); },
  saisie: b => fenetreSaisie(b.dataset.type),
  cloturer: fenetreCloture,
  regle: b => fenetreRegle(b.dataset.lot),
  recap,
  retirer: b => {
    const id = b.dataset.membre;
    ouvrirFenetre(html`<form method="dialog" data-form="retrait"><h2>Retirer ${pseudo(id)} de la soirée ?</h2><p>Ses achats et ventes restent dans les chiffres, et il reste remboursé de ce qu’il a avancé. Que devient sa part du résultat ?</p>
      <div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas retirer</button><button value="garde" data-membre="${id}">Il garde sa part</button><button class="principal" value="redistribue" data-membre="${id}">Redistribuer sa part</button></div></form>`);
  },
  concerne: b => {
    const actif = b.getAttribute('aria-pressed') !== 'true';
    const d = { lot_id: b.dataset.lot, membre_id: b.dataset.membre, actif };
    if (b.dataset.membre === moi().id) return agir('basculerConcerne', d, actif ? 'Tu es concerné par ce lot' : 'Tu n’es plus concerné par ce lot');
    confirmer({ titre: `${actif ? 'Ajouter' : 'Retirer'} ${pseudo(b.dataset.membre)} ${actif ? 'à' : 'de'} ce lot ?`, texte: actif ? 'Il touchera une part du résultat de ce lot.' : 'Il ne touchera plus de part du résultat de ce lot. Ce qu’il a avancé lui reste remboursé.', bouton: actif ? 'Ajouter au lot' : 'Retirer du lot' },
      () => agir('basculerConcerne', { ...d, confirme: true }, 'Lot mis à jour'));
  },
  annuler: b => confirmer({ titre: 'Annuler cette saisie ?', texte: 'Elle ne comptera plus dans les calculs. Elle reste visible, barrée, dans la liste et au journal.', bouton: 'Annuler la saisie', danger: true },
    () => agir('annuler', { mouvement_id: b.dataset.mvt }, 'Saisie annulée')),
  regler: b => confirmer({ titre: 'Virement fait ?', texte: `Tu confirmes que ${pseudo(b.dataset.de)} a viré ${nf.format(b.dataset.montant)} aUEC à ${pseudo(b.dataset.a)} dans le jeu.`, bouton: 'Marquer réglé' },
    () => agir('marquerRegle', { soiree_id: b.dataset.soiree || S.soireeId, de: b.dataset.de, a: b.dataset.a, montant: Number(b.dataset.montant) }, 'Virement marqué réglé')),
  valider: b => agir('validerAcces', { membre_id: b.dataset.membre, accepter: true }, 'Accès validé'),
  refuser: b => confirmer({ titre: 'Refuser cette demande ?', texte: 'La personne ne pourra rien voir. Elle entrera quand même si elle rejoint le serveur Discord DAWNFALL.', bouton: 'Refuser l’accès', danger: true }, () => agir('validerAcces', { membre_id: b.dataset.membre, accepter: false }, 'Demande refusée')),
  retirerAcces: b => confirmer({ titre: `Retirer l’accès de ${pseudo(b.dataset.membre)} ?`, texte: 'Il ne pourra plus se connecter. Ses saisies et son solde restent.', bouton: 'Retirer l’accès', danger: true }, () => agir('retirerAcces', { membre_id: b.dataset.membre }, 'Accès retiré')),
  plier: b => plier(b.dataset.bloc),
  retablir: b => agir('retirerAcces', { membre_id: b.dataset.membre, retablir: true }, 'Accès rétabli'),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) {
    // Clic sur la bande de titre d'un encadré pliable (hors boutons et liens).
    const h2 = e.target.closest('.bloc.pliable > h2');
    if (h2 && !e.target.closest('button, a, input, summary')) plier(h2.parentElement.id);
    return;
  }
  e.preventDefault();
  const f = actions[b.dataset.act];
  if (f) { const r = f(b); occuper(b, r); Promise.resolve(r).catch(() => { /* déjà signalé par une notification */ }); }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.change === 'typeSaisie') { const form = t.form; fenetreSaisie(t.value, S.corrige, valeursSaisie(form)); }
  if (t.dataset.change === 'statut') agir('changerStatut', { membre_id: t.dataset.membre, statut: t.value }, 'Statut changé').catch(() => rendre());
});

// Recherche dans les saisies : seule la liste se redessine, le champ garde le focus.
function majSaisies() {
  const s = soiree(S.soireeId); if (!s) return;
  const zone = document.getElementById('liste-saisies'); if (!zone) return;
  zone.innerHTML = listeSaisies(s).s;
  document.querySelectorAll('[data-act="filtre"]').forEach(b => b.setAttribute('aria-pressed', String((S.filtre || 'toutes') === b.dataset.filtre)));
}
document.addEventListener('input', e => { if (e.target.dataset.input === 'recherche') { S.recherche = e.target.value; majSaisies(); } });

document.addEventListener('submit', e => {
  const form = e.target;
  const nom = form.dataset.form;
  if (!nom) return;
  e.preventDefault();
  const valeur = e.submitter && e.submitter.value;
  const suite = {
    // La fenêtre reste ouverte, roue sur le bouton, jusqu'à la fin de l'action.
    confirmer: () => { const a = S.dialogue; S.dialogue = null; if (!a) return; return Promise.resolve(a()).catch(() => {}).finally(() => { if ($fen.open && $fen.contains(form)) fermer(); }); },
    saisie: () => envoyerSaisie(form),
    ouvrir: () => agir('ouvrirSoiree', { nom: form.nom.value }, 'Soirée ouverte').then(r => { fermer(); location.hash = '#/soiree/' + r.soiree_id; }).catch(() => {}),
    pseudo: () => agir('changerPseudo', { pseudo: form.pseudo.value }, 'Pseudo enregistré').catch(() => {}),
    ajoutParticipant: () => agir('ajouterParticipant', { soiree_id: S.soireeId, membre_id: form.membre_id.value, sur_lots_existants: !!(form.sur_lots && form.sur_lots.checked) }, 'Membre ajouté à la soirée').then(fermer).catch(() => {}),
    renommerSoiree: () => agir('renommerSoiree', { soiree_id: S.soireeId, nom: form.texte.value }, 'Soirée renommée').then(fermer).catch(err => { form.querySelector('#e-texte').textContent = err.message; }),
    renommerMarch: () => agir('renommerMarchandise', { marchandise_id: S.marchId, nom: form.texte.value, alias: form.alias.value }, 'Marchandise renommée').then(fermer).catch(err => { form.querySelector('#e-texte').textContent = err.message; }),
    fusion: () => agir('fusionnerMarchandises', { source_id: form.dataset.march, cible_id: form.cible.value }, 'Marchandises fusionnées').then(fermer).catch(err => { form.querySelector('#e-texte').textContent = err.message; }),
    visite: () => { if (S.visite.i < S.visite.etapes.length - 1) { S.visite.i++; afficherEtape(); } else finirVisite(); },
    ramener: () => {
      const q = lireMontant(form.quantite.value);
      if (!q) { form.querySelector('#e-texte').textContent = 'Indique une quantité supérieure à zéro.'; return; }
      return agir('ramenerStock', { lot_id: form.dataset.lot, membre_id: form.dataset.membre, soiree_id: S.soireeId, quantite: q }, 'Stock ramené dans la soirée').then(fermer).catch(err => { form.querySelector('#e-texte').textContent = err.message; });
    },
    retrait: () => { fermer(); return agir('retirerParticipant', { soiree_id: S.soireeId, membre_id: e.submitter.dataset.membre, redistribuer: valeur === 'redistribue' }, 'Participant retiré').catch(() => {}); },
    regle: () => {
      const parts = {};
      form.querySelectorAll('input[type=number]').forEach(i => { parts[i.name] = Number(i.value) || 0; });
      return agir('regleLot', { lot_id: form.dataset.lot, regle_pertes: form.regle_pertes ? form.regle_pertes.value : undefined, parts }, 'Règle enregistrée').then(fermer).catch(() => {});
    },
    note: () => agir('ajouterNote', { soiree_id: S.soireeId, texte: form.texte.value }, 'Note ajoutée').catch(err => { form.querySelector('#e-note').textContent = err.message; }),
    cloture: () => {
      const stock = {};
      for (const id of form.dataset.lots.split(',').filter(Boolean)) {
        stock[id] = { choix: form['choix-' + id].value, ...(form['garde-' + id] ? { garde_par: form['garde-' + id].value, benefice: form['benef-' + id].value } : {}), ...(form['partage-' + id] && form['partage-' + id].checked ? { partage: true } : {}) };
      }
      return agir('cloturer', { soiree_id: S.soireeId, stock }, 'Soirée clôturée').then(fermer).catch(err => { form.querySelector('#e-cloture').textContent = err.message; });
    },
  }[nom];
  if (suite) occuper(e.submitter, suite());
});

window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/journal') && S.etat) S.etat.journal = undefined; rendre(); $app.focus({ preventScroll: true }); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', rafraichir);
setInterval(rafraichir, C.RAFRAICHIR_MS);

// ---------- Démarrage ----------

(async function demarrer() {
  if (await retourDiscord()) return;
  if (!session()) return rendreConnexion();
  $app.innerHTML = html`<div class="chargement" role="status"><img src="img/logo-dawnfall.png" alt="" width="200" height="140"><p class="titre">Compta</p><span class="barre" aria-hidden="true"></span><span class="sr">Chargement…</span></div>`.s;
  try { S.etat = await api('etat'); } catch (e) {
    if (session()) { $app.innerHTML = html`<section class="accueil" role="alert"><p class="moins">${e.message}</p>${e.reseau ? aideReseau() : ''}<button class="principal" data-act="recharger">Réessayer</button></section>`.s; return; }
  }
  const ecran = $app.querySelector('.chargement');
  if (ecran) { ecran.classList.add('fin'); await new Promise(ok => setTimeout(ok, 150)); }
  rendre();
}());
