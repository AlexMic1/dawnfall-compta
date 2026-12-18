// DAWNFALL Compta : la page. Elle affiche ce que le serveur calcule et envoie les saisies.
'use strict';
const C = window.CONFIG;
const $app = document.getElementById('app');
const $fen = document.getElementById('fenetre');
const S = { etat: null, soireeId: null, envoi: false, vus: new Set(), dialogue: null };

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

// ---------- Serveur ----------

const session = () => localStorage.getItem('session');
async function api(action, donnees = {}) {
  let r;
  try {
    r = await fetch(C.SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action, donnees, session: session() }) });
  } catch (e) { throw new Error('Pas de réseau. Vérifie ta connexion, puis réessaie.'); }
  const j = await r.json().catch(() => ({ ok: false, erreur: 'Réponse illisible du serveur. Réessaie.' }));
  if (!j.ok) {
    if (/Session expirée/.test(j.erreur)) { localStorage.removeItem('session'); S.etat = null; rendre(); }
    throw new Error(j.erreur);
  }
  return j.data;
}

// Envoie une action, montre l'état de l'envoi, puis affiche les données à jour.
async function agir(action, donnees, okTexte = 'Enregistré') {
  if (S.envoi) return null;
  S.envoi = true;
  const t = toast('Envoi en cours…');
  try {
    const d = await api(action, donnees);
    S.etat = d.etat;
    rendre();
    toast(okTexte, 'ok', null, t);
    return d.resultat;
  } catch (e) {
    toast(e.message, 'echec', () => agir(action, donnees, okTexte), t);
    throw e;
  } finally {
    S.envoi = false;
  }
}

async function rafraichir() {
  if (!session() || S.envoi || document.visibilityState !== 'visible') return;
  try { S.etat = (await api('etat')); rendre(); } catch (e) { /* le prochain rafraîchissement réessaiera */ }
}

// ---------- Connexion Discord ----------

function seConnecter() {
  const etatOauth = crypto.randomUUID();
  sessionStorage.setItem('oauth', etatOauth);
  const p = new URLSearchParams({ client_id: C.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: C.REDIRECT_URI, scope: 'identify guilds', state: etatOauth, prompt: 'none' });
  location.href = 'https://discord.com/oauth2/authorize?' + p;
}

async function retourDiscord() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', location.pathname + location.hash);
  if (q.has('error') || q.get('state') !== sessionStorage.getItem('oauth')) { rendreConnexion('La connexion Discord a été annulée. Réessaie.'); return true; }
  rendreConnexion(null, true);
  try {
    const d = await api('connexion', { code: q.get('code') });
    localStorage.setItem('session', d.session);
    S.etat = d.etat;
    rendre();
  } catch (e) { rendreConnexion(e.message); }
  return true;
}

function rendreConnexion(erreur, enCours) {
  document.getElementById('nav').hidden = true;
  $app.innerHTML = html`<section class="accueil">
    <h1>Compta des soirées</h1>
    <p>Qui a avancé quoi, qui a vendu, et qui doit virer combien à qui. Connecte-toi avec ton compte Discord : les membres du serveur DAWNFALL entrent directement.</p>
    ${erreur ? html`<p class="moins" role="alert">${erreur}</p>` : ''}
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
  nav.querySelectorAll('[data-rang]').forEach(a => { a.hidden = rang() < Number(a.dataset.rang); });
  const route = location.hash.replace(/^#\/?/, '').split('/');
  nav.querySelectorAll('a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#/' + (route[0] === 'soiree' ? '' : route[0])));
  if (route[0] === 'solde') { a11yPage(vueSolde()); return; }
  if (route[0] === 'historique') { a11yPage(vueHistorique()); return; }
  if (route[0] === 'journal') { a11yPage(vueJournal()); return; }
  if (route[0] === 'membres' && rang() >= 2) { a11yPage(vueMembres()); return; }
  a11yPage(vueSoiree(route[0] === 'soiree' ? route[1] : null));
}

function a11yPage(contenu) {
  const y = window.scrollY;
  $app.innerHTML = contenu.s;
  window.scrollTo(0, y);
  // Repère les lignes apparues depuis le dernier affichage pour les animer.
  $app.querySelectorAll('[data-id]').forEach(el => { if (!S.vus.has(el.dataset.id)) { if (S.vus.size) el.classList.add('nouveau'); S.vus.add(el.dataset.id); } });
}

function choisirSoiree(idDemande) {
  const ouvertes = E().soirees.filter(s => s.etat === 'ouverte');
  const miennes = ouvertes.filter(s => jeParticipe(s.id));
  if (idDemande && soiree(idDemande)) return soiree(idDemande);
  if (S.soireeId && miennes.some(s => s.id === S.soireeId)) return soiree(S.soireeId);
  return miennes[miennes.length - 1] || null;
}

function vueSoiree(idDemande) {
  const s = choisirSoiree(idDemande);
  const ouvertes = E().soirees.filter(x => x.etat === 'ouverte');
  const autres = ouvertes.filter(x => !jeParticipe(x.id) && (!s || x.id !== s.id));
  const miennes = ouvertes.filter(x => jeParticipe(x.id));
  if (!s) {
    return html`<div class="entete"><div><h1>Aucune soirée en cours</h1><p>Ouvre une soirée pour commencer à saisir, ou rejoins une soirée déjà ouverte.</p></div>
      <div class="actions"><button class="principal" data-act="ouvrir">Ouvrir une soirée</button></div></div>
      ${autres.length ? html`<section class="bloc"><h2>Soirées ouvertes</h2><ul class="liste">${autres.map(x => html`<li><span>${x.nom}<br><span class="meta">Ouverte par ${pseudo(x.ouverte_par)}, ${dateCourte(x.ouverte_le)}</span></span><button data-act="participer" data-soiree="${x.id}">Je participe</button></li>`)}</ul></section>` : ''}`;
  }
  S.soireeId = s.id;
  const dec = s.decompte;
  const participe = jeParticipe(s.id);
  const modifiable = peutModifier(s);
  const mvts = mouvementsDe(s.id).slice().reverse();
  return html`
    <div class="entete">
      <div>
        <h1>${s.nom}</h1>
        <p>${s.etat === 'ouverte' ? `Ouverte par ${pseudo(s.ouverte_par)}, ${dateCourte(s.ouverte_le)}` : `Clôturée par ${pseudo(s.cloturee_par)}, ${dateCourte(s.cloturee_le)}`}</p>
      </div>
      <div class="actions">
        ${miennes.length > 1 ? html`<select id="choix-soiree" data-change="soiree" aria-label="Soirée affichée">${miennes.map(x => html`<option value="${x.id}" ${x.id === s.id ? 'selected' : ''}>${x.nom}</option>`)}</select>` : ''}
        ${s.etat === 'ouverte' && !participe ? html`<button class="principal" data-act="participer" data-soiree="${s.id}">Je participe</button>` : ''}
        <button data-act="ouvrir">Ouvrir une soirée</button>
        ${s.etat === 'ouverte' && (participe || rang() >= 2) ? html`<button class="discret" data-act="cloturer">Clôturer</button>` : ''}
      </div>
    </div>
    ${modifiable && (participe || rang() >= 2) ? html`<div class="touches" role="group" aria-label="Nouvelle saisie">${Object.entries(TYPES).map(([t, x]) => html`<button class="touche" data-type="${t}" data-act="saisie">${x.nom}<small>${x.aide}</small></button>`)}</div>` : ''}
    <div class="resultat-ligne"><span>Résultat ${s.etat === 'ouverte' ? 'provisoire' : 'final'}</span><span class="resultat">${aUEC(dec.resultat, true)}</span></div>
    <div class="grille">
      <div>
        <section class="bloc"><h2>Participants <small>${presents(s.id).length}</small></h2>
          <div class="puces">${presents(s.id).map(p => html`<span class="puce">${pseudo(p.membre_id)}${modifiable && s.etat === 'ouverte' ? html`<button data-act="retirer" data-membre="${p.membre_id}" aria-label="Retirer ${pseudo(p.membre_id)}">×</button>` : ''}</span>`)}</div>
        </section>
        <section class="bloc"><h2>Lots</h2>${vueLots(s, modifiable)}</section>
        ${vueReportes(s)}
      </div>
      <div>
        <section class="bloc"><h2>Qui vire combien à qui ${dec.virements.length ? html`<button class="discret" data-act="recap">Copier le récap</button>` : ''}</h2>${vueDecompte(s)}</section>
        <section class="bloc"><h2>Saisies <small>${mvts.filter(m => m.etat === 'actif').length}</small></h2>
          ${mvts.length ? html`<ul class="liste">${mvts.map(m => vueMouvement(m, s))}</ul>` : html`<p class="vide"><strong>Aucune saisie pour l’instant.</strong>Utilise les boutons Achat, Vente, Perte ou Butin en haut.</p>`}
        </section>
      </div>
    </div>`;
}

function vueLots(s, modifiable) {
  const lots = lotsDe(s.id);
  if (!lots.length) return html`<p class="vide"><strong>Pas encore de lot.</strong>Un lot se crée au premier achat ou butin d’une marchandise.</p>`;
  return lots.map(l => {
    const calc = s.decompte.lots[l.id] || { stock: 0, cout_moyen: 0, resultat: 0 };
    const m = marchandise(l.marchandise_id);
    const liste = concernes(l.id).filter(c => presents(s.id).some(p => p.membre_id === c.membre_id) || c.actif === 'oui');
    const etat = { reporte: `Reporté, gardé par ${pseudo(l.garde_par)}`, repris: 'Repris dans une autre soirée', termine: '' }[l.etat] || '';
    return html`<div class="lot" data-id="${l.id}">
      <div class="lot-tete"><h3>${m.nom}${l.lot_origine_id ? ' (stock reporté)' : ''}</h3>${aUEC(calc.resultat, true)}</div>
      <p class="lot-chiffres">Stock ${nq.format(calc.stock)} ${m.unite} · coût moyen ${nf.format(calc.cout_moyen)} aUEC/${m.unite}${l.regle_pertes === 'acheteur' ? ' · pertes à la charge des acheteurs' : ''}${etat ? ` · ${etat}` : ''}</p>
      <div class="puces" role="group" aria-label="Personnes concernées par ce lot" style="margin-top:8px">
        ${liste.map(c => html`<button class="pastille" aria-pressed="${c.actif === 'oui'}" ${modifiable && l.etat === 'ouvert' ? '' : 'disabled'} data-act="concerne" data-lot="${l.id}" data-membre="${c.membre_id}" title="${c.actif === 'oui' ? 'Concerné' : 'Pas concerné'} par ce lot">${pseudo(c.membre_id)}${Number(c.parts) !== 1 && c.actif === 'oui' ? ` ×${c.parts}` : ''}</button>`)}
        ${modifiable && l.etat === 'ouvert' ? html`<button class="discret" data-act="regle" data-lot="${l.id}">Règle de partage</button>` : ''}
      </div>
    </div>`;
  });
}

function vueReportes(s) {
  const rep = E().lots.filter(l => l.etat === 'reporte');
  if (!rep.length || s.etat !== 'ouverte') return '';
  return html`<section class="bloc"><h2>Stock reporté <small>vendable dans cette soirée</small></h2><ul class="liste">${rep.map(l => html`<li><span>${marchandise(l.marchandise_id).nom}<br><span class="meta">Gardé par ${pseudo(l.garde_par)}, depuis ${soiree(l.soiree_id).nom}</span></span></li>`)}</ul></section>`;
}

function vueDecompte(s) {
  const dec = s.decompte;
  const ids = Object.keys(dec.soldes);
  if (!ids.length) return html`<p class="vide">Rien à partager pour l’instant.</p>`;
  return html`
    ${dec.virements.length ? html`<ul class="liste">${dec.virements.map(v => html`<li data-id="v-${s.id}-${v.de}-${v.a}-${v.montant}"><span><b>${pseudo(v.de)}</b> vire ${aUEC(v.montant)} à <b>${pseudo(v.a)}</b></span>${v.de === moi().id || rang() >= 2 ? html`<button data-act="regler" data-de="${v.de}" data-a="${v.a}" data-montant="${v.montant}">Réglé</button>` : ''}</li>`)}</ul>`
      : html`<p class="vide"><strong>Tout est réglé.</strong>Personne ne doit rien sur cette soirée.</p>`}
    <details style="margin-top:12px"><summary>Détail des soldes</summary>
      <table><thead><tr><th>Membre</th><th class="n">Solde de la soirée</th></tr></thead>
      <tbody>${ids.map(id => html`<tr><td>${pseudo(id)}</td><td class="n">${aUEC(dec.soldes[id], true)}</td></tr>`)}</tbody></table>
      ${dec.regles.length ? html`<p class="meta" style="margin-top:8px">Déjà réglé : ${dec.regles.map(r => `${pseudo(r.de)} → ${pseudo(r.a)} ${nf.format(r.montant)}`).join(', ')}</p>` : ''}
      <p class="meta" style="margin-top:8px">Solde positif : on lui doit. Négatif : il doit.</p>
    </details>`;
}

function vueMouvement(m, s) {
  const lot = E().lots.find(l => l.id === m.lot_id) || {};
  const ma = marchandise(lot.marchandise_id);
  const peutAnnuler = m.etat === 'actif' && (rang() >= 2 || (m.saisi_par === moi().id && s.etat === 'ouverte'));
  const nomType = m.type === 'report' ? 'Report' : TYPES[m.type].nom;
  return html`<li data-id="${m.id}"><span class="${m.etat === 'annule' ? 'annule' : ''}">
      <b>${nomType}</b> ${nq.format(Number(m.quantite))} ${ma.unite} ${ma.nom}${Number(m.montant_total) ? html` · ${aUEC(Number(m.montant_total))}` : ''}
      <br><span class="meta">${pseudo(m.membre_id)}${m.lieu ? `, ${m.lieu}` : ''}${m.cause ? `, ${m.cause}` : ''} · ${dateCourte(m.saisi_le)}${m.etat === 'annule' ? ' · annulée' : ''}</span>
    </span>${peutAnnuler ? html`<button class="discret" data-act="annuler" data-mvt="${m.id}">Annuler</button>` : ''}</li>`;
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
      ${rang() >= 2 ? html`<section class="bloc"><h2>Soldes de tous</h2><table><thead><tr><th>Membre</th><th class="n">Solde</th></tr></thead><tbody>
        ${Object.entries(E().soldes).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([id, v]) => html`<tr><td>${pseudo(id)}</td><td class="n">${aUEC(v, true)}</td></tr>`)}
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
  return html`<div class="entete"><div><h1>Historique</h1><p>Les soirées clôturées. Clique sur une soirée pour revoir son décompte.</p></div></div>
    <section class="bloc">${closes.length ? html`<div class="defile"><table><thead><tr><th>Soirée</th><th>Clôturée le</th><th class="n">Résultat</th><th class="n">Reste à virer</th></tr></thead><tbody>
      ${closes.map(s => html`<tr><td><a href="#/soiree/${s.id}">${s.nom}</a></td><td>${dateCourte(s.cloturee_le)}</td><td class="n">${aUEC(s.decompte.resultat, true)}</td><td class="n">${s.decompte.virements.length ? aUEC(s.decompte.virements.reduce((a, v) => a + v.montant, 0)) : 'Réglé'}</td></tr>`)}
    </tbody></table></div>` : html`<p class="vide"><strong>Aucune soirée clôturée.</strong>Une soirée apparaît ici une fois clôturée.</p>`}</section>`;
}

const ACTIONS_JOURNAL = { connexion: 'Connexion', ouvrir_soiree: 'Soirée ouverte', participer: 'Participe', retirer_participant: 'Participant retiré', ajouter_marchandise: 'Marchandise ajoutée', saisir: 'Saisie', annuler: 'Saisie annulée', corriger: 'Saisie corrigée', concerne: 'Concernés modifiés', regle_lot: 'Règle de partage', cloturer: 'Soirée clôturée', reprendre_lot: 'Stock reporté repris', regle: 'Virement réglé', pseudo: 'Pseudo changé', valider_acces: 'Accès validé', refuser_acces: 'Accès refusé', retirer_acces: 'Accès retiré', retablir_acces: 'Accès rétabli', statut: 'Statut changé' };
function vueJournal() {
  const lignes = E().journal.slice().reverse();
  return html`<div class="entete"><div><h1>Journal</h1><p>${rang() >= 2 ? 'Toutes les actions, les plus récentes en premier.' : 'Tes actions, les plus récentes en premier.'}</p></div></div>
    <section class="bloc">${lignes.length ? html`<div class="defile"><table><thead><tr><th>Quand</th><th>Qui</th><th>Action</th><th>Détail</th></tr></thead><tbody>
      ${lignes.map(j => html`<tr><td>${dateCourte(j.horodatage)}</td><td>${pseudo(j.membre_id)}</td><td>${ACTIONS_JOURNAL[j.action] || j.action}</td><td class="meta">${resumeDetail(j.detail)}</td></tr>`)}
    </tbody></table></div>` : html`<p class="vide">Aucune action enregistrée.</p>`}</section>`;
}
function resumeDetail(detail) {
  try {
    const d = JSON.parse(detail || '{}');
    return Object.entries(d).map(([k, v]) => `${k} : ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ');
  } catch (e) { return detail; }
}

function vueMembres() {
  const attente = E().membres.filter(m => m.etat_acces === 'en_attente');
  const autres = E().membres.filter(m => m.etat_acces !== 'en_attente');
  const admin = rang() >= 3;
  return html`<div class="entete"><div><h1>Membres</h1><p>Les membres du serveur Discord DAWNFALL entrent sans validation. Les autres demandes arrivent ici.</p></div></div>
    <section class="bloc"><h2>Demandes d’accès <small>${attente.length}</small></h2>
      ${attente.length ? html`<ul class="liste">${attente.map(m => html`<li data-id="${m.id}"><span>${m.pseudo}<br><span class="meta">Hors serveur Discord</span></span><span class="actions"><button class="principal" data-act="valider" data-membre="${m.id}">Valider</button><button data-act="refuser" data-membre="${m.id}">Refuser</button></span></li>`)}</ul>` : html`<p class="vide">Aucune demande en attente.</p>`}
    </section>
    <section class="bloc"><h2>Tous les membres <small>${autres.length}</small></h2><div class="defile"><table><thead><tr><th>Pseudo</th><th>Statut</th><th>Accès</th>${admin ? html`<th class="n">Actions</th>` : ''}</tr></thead><tbody>
      ${autres.map(m => html`<tr><td>${m.pseudo}</td><td>${admin && !m.fondateur ? html`<select data-change="statut" data-membre="${m.id}" aria-label="Statut de ${m.pseudo}">${Object.keys(RANG).map(st => html`<option value="${st}" ${st === m.statut ? 'selected' : ''}>${LIBELLE_STATUT[st]}</option>`)}</select>` : statutBouton(m)}</td>
        <td>${{ valide: 'Actif', refuse: 'Refusé', retire: 'Retiré' }[m.etat_acces]}</td>
        ${admin ? html`<td class="n">${m.fondateur ? '' : m.etat_acces === 'valide' ? html`<button class="discret danger" data-act="retirerAcces" data-membre="${m.id}">Retirer l’accès</button>` : html`<button data-act="retablir" data-membre="${m.id}">Rétablir</button>`}</td>` : ''}</tr>`)}
    </tbody></table></div></section>`;
}

// ---------- Fenêtres ----------

function ouvrirFenetre(contenu, init) {
  $fen.innerHTML = contenu.s;
  $fen.showModal();
  init && init($fen);
  const premier = $fen.querySelector('input:not([type=hidden]), select, textarea, button.principal');
  premier && premier.focus();
}
const fermer = () => $fen.close();
$fen.addEventListener('click', e => { if (e.target === $fen) fermer(); }); // clic sur le fond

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

function fenetreSaisie(type) {
  const s = soiree(S.soireeId);
  const avecPrix = type === 'achat' || type === 'vente';
  const surLot = type === 'vente' || type === 'perte';
  const lots = lotsDe(s.id).filter(l => (s.decompte.lots[l.id] || {}).stock > 1e-9 && l.etat === 'ouvert');
  const reportes = type === 'vente' ? E().lots.filter(l => l.etat === 'reporte') : [];
  const qui = presents(s.id).map(p => p.membre_id);
  const libelleQui = { achat: 'Qui a payé', vente: 'Qui a encaissé', perte: 'Qui l’avait', butin: 'Qui l’a récupéré' }[type];
  if (surLot && !lots.length && !reportes.length) {
    return confirmer({ titre: `${TYPES[type].nom} impossible`, texte: 'Aucun lot n’a de stock dans cette soirée. Saisis d’abord un achat ou un butin.', bouton: 'Compris' }, () => {});
  }
  ouvrirFenetre(html`<form data-form="saisie" data-type="${type}" data-client="${crypto.randomUUID()}" novalidate>
    <h2>${TYPES[type].nom}</h2>
    ${surLot ? html`<div class="champ"><label for="f-lot">Lot</label><select id="f-lot" name="lot_id" required>
        ${lots.map(l => html`<option value="${l.id}">${marchandise(l.marchandise_id).nom} · stock ${nq.format(s.decompte.lots[l.id].stock)} ${marchandise(l.marchandise_id).unite}</option>`)}
        ${reportes.map(l => html`<option value="reporte:${l.id}">${marchandise(l.marchandise_id).nom} · stock reporté, gardé par ${pseudo(l.garde_par)}</option>`)}
      </select></div>`
    : html`<div class="champ"><label for="f-marc">Marchandise</label><input id="f-marc" name="marchandise" list="l-marc" autocomplete="off" required>
        <datalist id="l-marc">${E().marchandises.map(m => html`<option value="${m.nom}"></option>`)}</datalist>
        <p class="aide" id="a-marc" aria-live="polite"></p>
        <div id="z-unite" hidden style="margin-top:8px"><label for="f-unite">Unité de cette nouvelle marchandise (ne changera plus)</label><select id="f-unite" name="unite"><option>SCU</option><option>unités</option><option>boîtes</option></select></div>
      </div>`}
    <div class="${avecPrix ? 'ligne-2' : ''}">
      <div class="champ"><label for="f-qte">Quantité</label><input id="f-qte" name="quantite" inputmode="decimal" required placeholder="ex. 120"></div>
      ${avecPrix ? html`<div class="champ"><label for="f-prix">Prix <span class="bascule" role="group" aria-label="Type de prix"><button type="button" aria-pressed="true" data-prix="total">total</button><button type="button" aria-pressed="false" data-prix="unitaire">par unité</button></span></label>
        <input id="f-prix" name="prix" inputmode="decimal" required placeholder="ex. 1.7M ou 250k"><p class="aide" id="a-prix" aria-live="polite"></p></div>` : ''}
    </div>
    <div class="champ"><label for="f-qui">${libelleQui}</label><select id="f-qui" name="membre_id">${qui.map(id => html`<option value="${id}" ${id === moi().id ? 'selected' : ''}>${pseudo(id)}</option>`)}</select></div>
    <div class="ligne-2">
      <div class="champ"><label for="f-lieu">Lieu (facultatif)</label><input id="f-lieu" name="lieu" list="l-lieu" maxlength="80" autocomplete="off" value="${lieuParDefaut(type, s, lots[0] && lots[0].id)}"><datalist id="l-lieu">${derniersLieux().map(l => html`<option value="${l}"></option>`)}</datalist></div>
      ${type === 'perte' || type === 'butin' ? html`<div class="champ"><label for="f-cause">Cause (facultatif)</label><input id="f-cause" name="cause" maxlength="120" placeholder="${type === 'perte' ? 'ex. vaisseau détruit' : 'ex. épave'}"></div>` : ''}
    </div>
    <p class="erreur" id="e-saisie" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne rien saisir</button><button class="principal">Enregistrer ${TYPES[type].nom.toLowerCase()}</button></div>
  </form>`, f => brancherSaisie(f, type, s));
}

function brancherSaisie(f, type, s) {
  const form = f.querySelector('form');
  form.dataset.prix = 'total';
  const majPrix = () => {
    const a = f.querySelector('#a-prix'); if (!a) return;
    const p = lireMontant(form.prix.value); const q = lireMontant(form.quantite.value);
    if (!form.prix.value) { a.textContent = ''; return; }
    if (p === null) { a.textContent = 'Montant non reconnu. Exemples : 1.7M, 250k, 1 761 000.'; return; }
    const total = form.dataset.prix === 'total' ? p : (q ? p * q : null);
    const unit = form.dataset.prix === 'total' ? (q ? p / q : null) : p;
    a.textContent = `Total ${total === null ? '?' : nf.format(total)} aUEC${unit === null ? '' : `, soit ${nf.format(unit)} par unité`}`;
  };
  form.addEventListener('input', e => {
    if (e.target.name === 'prix' || e.target.name === 'quantite') majPrix();
    if (e.target.name === 'marchandise') {
      const nom = form.marchandise.value.trim();
      const existe = E().marchandises.find(m => normaliser(m.nom) === normaliser(nom));
      const proche = !existe && nom.length > 2 && E().marchandises.find(m => distance(normaliser(m.nom), normaliser(nom)) <= 2);
      f.querySelector('#z-unite').hidden = !nom || !!existe;
      f.querySelector('#a-marc').textContent = existe ? `Unité : ${existe.unite}` : proche ? `Ça ressemble à « ${proche.nom} ». Vérifie avant d’en créer une nouvelle.` : nom ? 'Nouvelle marchandise : elle sera ajoutée à la liste.' : '';
    }
  });
  form.addEventListener('change', e => { if (e.target.name === 'lot_id' && type === 'vente') form.lieu.value = lieuParDefaut('vente', s, e.target.value.replace('reporte:', '')); });
  f.querySelectorAll('button[data-prix]').forEach(b => b.addEventListener('click', () => {
    form.dataset.prix = b.dataset.prix;
    f.querySelectorAll('button[data-prix]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    majPrix();
  }));
}

async function envoyerSaisie(form) {
  const type = form.dataset.type;
  const s = soiree(S.soireeId);
  const err = form.querySelector('#e-saisie');
  const q = lireMontant(form.quantite.value);
  form.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
  const refuser = (champ, msg) => { champ.setAttribute('aria-invalid', 'true'); champ.focus(); err.textContent = msg; };
  if (!q) return refuser(form.quantite, 'Indique une quantité supérieure à zéro.');
  let montant = 0;
  if (form.prix) {
    const p = lireMontant(form.prix.value);
    if (p === null) return refuser(form.prix, 'Indique un prix, par exemple 1.7M ou 250k.');
    montant = Math.round(form.dataset.prix === 'total' ? p : p * q);
  }
  const d = { client_id: form.dataset.client, soiree_id: s.id, type, quantite: q, montant_total: montant, membre_id: form.membre_id.value, lieu: form.lieu.value, cause: form.cause ? form.cause.value : '' };
  const bouton = form.querySelector('button.principal');
  bouton.disabled = true;
  try {
    if (form.lot_id) {
      if (form.lot_id.value.startsWith('reporte:')) {
        const r = await agir('reprendreLot', { lot_id: form.lot_id.value.slice(8), soiree_id: s.id }, 'Stock reporté ajouté à la soirée');
        d.lot_id = r.lot_id;
      } else d.lot_id = form.lot_id.value;
    } else {
      const nom = form.marchandise.value.trim();
      if (!nom) { bouton.disabled = false; return refuser(form.marchandise, 'Choisis ou tape une marchandise.'); }
      const existe = E().marchandises.find(m => normaliser(m.nom) === normaliser(nom));
      d.marchandise_id = existe ? existe.id : (await agir('ajouterMarchandise', { nom, unite: form.unite.value }, 'Marchandise ajoutée')).marchandise_id;
    }
    await agir('saisir', d, `${TYPES[type].nom} enregistré${type === 'vente' || type === 'perte' ? 'e' : ''}`);
    fermer();
  } catch (e) {
    err.textContent = e.message;
    bouton.disabled = false;
  }
}

function fenetreCloture() {
  const s = soiree(S.soireeId);
  const restants = lotsDe(s.id).filter(l => (s.decompte.lots[l.id] || {}).stock > 1e-9 && l.etat === 'ouvert');
  const qui = presents(s.id).map(p => p.membre_id);
  ouvrirFenetre(html`<form data-form="cloture"><h2>Clôturer « ${s.nom} »</h2>
    <p>Après la clôture, seuls les Trésoriers et Admins peuvent encore saisir. Les virements restent à régler.</p>
    ${restants.map(l => html`<fieldset class="bloc" style="margin-top:16px"><legend>${marchandise(l.marchandise_id).nom} : ${nq.format(s.decompte.lots[l.id].stock)} ${marchandise(l.marchandise_id).unite} invendus</legend>
      <label class="case"><input type="radio" name="choix-${l.id}" value="report" required checked> Reporter à une prochaine soirée</label>
      <div class="ligne-2" style="margin-top:8px">
        <div class="champ"><label for="g-${l.id}">Gardé en soute par</label><select id="g-${l.id}" name="garde-${l.id}">${qui.map(id => html`<option value="${id}">${pseudo(id)}</option>`)}</select></div>
        <div class="champ"><label for="b-${l.id}">Le bénéfice de sa vente ira à</label><select id="b-${l.id}" name="benef-${l.id}"><option value="achat">Les participants de cette soirée</option><option value="vente">Les participants de la soirée de vente</option></select></div>
      </div>
      <label class="case"><input type="radio" name="choix-${l.id}" value="perte"> Compter le stock comme perdu</label>
    </fieldset>`)}
    <p class="meta" style="margin-top:12px">Dans tous les cas, ceux qui ont avancé l’argent sont remboursés en premier.</p>
    <p class="erreur" id="e-cloture" role="alert"></p>
    <div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas clôturer</button><button class="principal">Clôturer la soirée</button></div>
  </form>`);
  $fen.querySelector('form').dataset.lots = restants.map(l => l.id).join(',');
}

function fenetreRegle(lotId) {
  const s = soiree(S.soireeId);
  const l = E().lots.find(x => x.id === lotId);
  const actifs = concernes(lotId).filter(c => c.actif === 'oui');
  const resultat = (s.decompte.lots[lotId] || {}).resultat || 0;
  ouvrirFenetre(html`<form data-form="regle" data-lot="${lotId}"><h2>Règle de partage : ${marchandise(l.marchandise_id).nom}</h2>
    <p class="meta">Le résultat du lot se partage selon les parts. Par défaut, une part chacun.</p>
    <div class="barres" id="barres"></div>
    ${actifs.map(c => html`<div class="champ"><label for="p-${c.membre_id}">Parts de ${pseudo(c.membre_id)}</label><input id="p-${c.membre_id}" name="${c.membre_id}" type="number" min="0" max="100" step="0.5" value="${Number(c.parts)}" inputmode="decimal"></div>`)}
    <div class="champ"><label>Pertes de ce lot</label>
      <label class="case"><input type="radio" name="regle_pertes" value="partage" ${l.regle_pertes !== 'acheteur' ? 'checked' : ''}> Partagées entre les concernés</label>
      <label class="case"><input type="radio" name="regle_pertes" value="acheteur" ${l.regle_pertes === 'acheteur' ? 'checked' : ''}> À la charge de ceux qui ont acheté</label></div>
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

// ---------- Notifications ----------

function toast(texte, genre = '', reessayer = null, remplace = null) {
  const zone = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = 'toast ' + genre;
  const span = document.createElement('span'); span.textContent = texte; t.append(span);
  if (reessayer) { const b = document.createElement('button'); b.textContent = 'Réessayer'; b.onclick = () => { t.remove(); reessayer(); }; t.append(b); }
  if (remplace && remplace.isConnected) remplace.replaceWith(t); else zone.append(t);
  if (genre) setTimeout(() => t.remove(), genre === 'echec' ? 8000 : 2500);
  return t;
}

// ---------- Événements ----------

const actions = {
  connexion: seConnecter,
  recharger: () => rafraichir(),
  deconnexion: async () => { try { await api('deconnexion'); } catch (e) { /* on se déconnecte quand même */ } localStorage.removeItem('session'); S.etat = null; rendre(); },
  fermer,
  ouvrir: () => ouvrirFenetre(html`<form data-form="ouvrir"><h2>Ouvrir une soirée</h2><div class="champ"><label for="f-nom">Nom de la soirée</label><input id="f-nom" name="nom" maxlength="80" placeholder="ex. Route Atlasium Pyro"><p class="aide">Facultatif. Sans nom, la soirée prend la date du jour.</p></div><div class="pied"><button type="button" class="discret" data-act="fermer">Ne pas ouvrir</button><button class="principal">Ouvrir la soirée</button></div></form>`),
  participer: b => agir('participer', { soiree_id: b.dataset.soiree }, 'Tu participes à la soirée').then(() => { S.soireeId = b.dataset.soiree; rendre(); }),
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
  retablir: b => agir('retirerAcces', { membre_id: b.dataset.membre, retablir: true }, 'Accès rétabli'),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  e.preventDefault();
  const f = actions[b.dataset.act];
  if (f) Promise.resolve(f(b)).catch(() => { /* déjà signalé par une notification */ });
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.change === 'soiree') { location.hash = '#/soiree/' + t.value; }
  if (t.dataset.change === 'statut') agir('changerStatut', { membre_id: t.dataset.membre, statut: t.value }, 'Statut changé').catch(() => rendre());
});

document.addEventListener('submit', e => {
  const form = e.target;
  const nom = form.dataset.form;
  if (!nom) return;
  e.preventDefault();
  const valeur = e.submitter && e.submitter.value;
  const suite = {
    confirmer: () => { const a = S.dialogue; S.dialogue = null; fermer(); a && Promise.resolve(a()).catch(() => {}); },
    saisie: () => envoyerSaisie(form),
    ouvrir: () => agir('ouvrirSoiree', { nom: form.nom.value }, 'Soirée ouverte').then(r => { fermer(); location.hash = '#/soiree/' + r.soiree_id; }).catch(() => {}),
    pseudo: () => agir('changerPseudo', { pseudo: form.pseudo.value }, 'Pseudo enregistré').catch(() => {}),
    retrait: () => { fermer(); agir('retirerParticipant', { soiree_id: S.soireeId, membre_id: e.submitter.dataset.membre, redistribuer: valeur === 'redistribue' }, 'Participant retiré').catch(() => {}); },
    regle: () => {
      const parts = {};
      form.querySelectorAll('input[type=number]').forEach(i => { parts[i.name] = Number(i.value) || 0; });
      agir('regleLot', { lot_id: form.dataset.lot, regle_pertes: form.regle_pertes.value, parts }, 'Règle enregistrée').then(fermer).catch(() => {});
    },
    cloture: () => {
      const stock = {};
      for (const id of form.dataset.lots.split(',').filter(Boolean)) {
        stock[id] = { choix: form['choix-' + id].value, garde_par: form['garde-' + id].value, benefice: form['benef-' + id].value };
      }
      agir('cloturer', { soiree_id: S.soireeId, stock }, 'Soirée clôturée').then(fermer).catch(err => { form.querySelector('#e-cloture').textContent = err.message; });
    },
  }[nom];
  suite && suite();
});

window.addEventListener('hashchange', () => { rendre(); $app.focus({ preventScroll: true }); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', rafraichir);
setInterval(rafraichir, C.RAFRAICHIR_MS);

// ---------- Démarrage ----------

(async function demarrer() {
  if (await retourDiscord()) return;
  if (!session()) return rendreConnexion();
  $app.innerHTML = html`<div class="squelette" style="width:40%;height:30px"></div><div class="squelette"></div><div class="squelette" style="width:70%"></div>`.s;
  try { S.etat = await api('etat'); } catch (e) { if (session()) { $app.innerHTML = html`<p class="moins" role="alert">${e.message}</p><button data-act="recharger">Réessayer</button>`.s; return; } }
  rendre();
}());
