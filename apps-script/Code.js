// Point d'entrée Apps Script : connexion Discord, sessions, lecture et écriture du Sheet.
// Propriétés du script à renseigner (Paramètres du projet > Propriétés du script) :
//   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_GUILD_ID, REDIRECT_URI

/* global traiter, vue, neutraliser, Refus, CacheService, figerPartages */

const SCHEMA = {
  Membres: ['id', 'discord_id', 'pseudo', 'statut', 'etat_acces', 'fondateur', 'demande_le', 'valide_par', 'valide_le'],
  Marchandises: ['id', 'nom', 'unite', 'cree_par', 'cree_le', 'alias'],
  Soirees: ['id', 'nom', 'ouverte_par', 'ouverte_le', 'etat', 'cloturee_par', 'cloturee_le', 'calcul'],
  Participants: ['soiree_id', 'membre_id', 'etat', 'redistribuer_part', 'ajoute_le', 'retire_par', 'retire_le'],
  Lots: ['id', 'soiree_id', 'marchandise_id', 'lot_origine_id', 'regle_benefice', 'regle_pertes', 'etat', 'garde_par', 'cree_par', 'cree_le', 'butin'],
  Concernes: ['lot_id', 'membre_id', 'actif', 'parts', 'modifie_par', 'modifie_le'],
  Mouvements: ['id', 'client_id', 'version_de', 'soiree_id', 'lot_id', 'type', 'quantite', 'montant_total', 'membre_id', 'lieu', 'cause', 'etat', 'saisi_par', 'saisi_le', 'stock_de', 'beneficiaires', 'partage'],
  Virements: ['id', 'soiree_id', 'de_membre', 'a_membre', 'montant', 'type', 'origine_mouvement_id', 'etat', 'regle_par', 'regle_le'],
  Journal: ['horodatage', 'membre_id', 'action', 'cible', 'detail'],
  Notes: ['id', 'soiree_id', 'membre_id', 'texte', 'le'],
};
const DUREE_SESSION_MS = 7 * 24 * 3600 * 1000;

// Colonnes du Sheet : celles des données, plus une colonne lisible à côté de chaque id
// (pseudo du membre, nom de la marchandise). Le script les remplit et les ignore à la lecture.
const estIdMembre = c => c === 'membre_id' || c === 'de_membre' || c === 'a_membre' || c.endsWith('_par');
function colonnesFeuille(nom) {
  const cols = [];
  for (const c of SCHEMA[nom]) {
    cols.push(c);
    if (estIdMembre(c)) cols.push(c + '_pseudo');
    if (c === 'marchandise_id' || (nom === 'Mouvements' && c === 'lot_id')) cols.push('marchandise_nom');
  }
  return cols;
}

// À lancer depuis l'éditeur à l'installation et après chaque mise à jour du script :
// crée les onglets, passe tout en texte, et réécrit chaque onglet dans la disposition actuelle.
function installer() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  for (const nom of Object.keys(SCHEMA)) {
    const f = ss.getSheetByName(nom) || ss.insertSheet(nom);
    f.setFrozenRows(1);
    f.getRange(1, 1, f.getMaxRows(), f.getMaxColumns()).setNumberFormat('@');
  }
  const base = lireSheet();
  const figees = figerPartages(base); // 1.4 : chaque vente garde son partage. Aucun solde ne change.
  enregistrer(base, Object.keys(SCHEMA), {}, true);
  nouvelleGeneration();
  console.log(`Terminé. Ventes et pertes au partage figé : ${figees}.`);
}

function doPost(e) {
  let reponse;
  const t0 = Date.now();
  try {
    const req = JSON.parse(e.postData.contents);
    reponse = { ok: true, data: router(req) };
  } catch (err) {
    if (err instanceof Refus) reponse = { ok: false, erreur: err.message };
    else { console.error(err && err.stack || err); reponse = { ok: false, erreur: 'Erreur du serveur, réessaie.' }; }
  }
  reponse.temps = Date.now() - t0; // temps passé dans le script, lu par la mesure des temps de la page
  return ContentService.createTextOutput(JSON.stringify(reponse)).setMimeType(ContentService.MimeType.JSON);
}

function router(req) {
  if (req.action === 'connexion') return connexion(req.donnees || {});
  const membreId = lireSession(req.session);
  if (!membreId) throw new Refus('Session expirée, reconnecte-toi.');

  if (req.action === 'etat') {
    const base = chargerBase();
    return alleger(vue(base, base.Membres.find(m => m.id === membreId)), req);
  }
  if (req.action === 'deconnexion') { PropertiesService.getScriptProperties().deleteProperty('sess:' + req.session); return {}; }

  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(15000)) throw new Refus('Trop de saisies en même temps, réessaie.');
  try {
    const base = chargerBase();
    const tailles = Object.fromEntries(Object.keys(SCHEMA).map(o => [o, base[o].length]));
    const avant = lignesFeuilles(base);
    const moi = base.Membres.find(m => m.id === membreId);
    const ctx = { moi, maintenant: new Date().toISOString(), nouvelId: p => p + Utilities.getUuid().slice(0, 8) };
    const r = traiter(base, ctx, req.action, req.donnees || {});
    try { enregistrer(base, r.modifies, tailles, false, avant); } finally { nouvelleGeneration(); }
    return { resultat: r.resultat, etat: alleger(vue(base, moi), req) };
  } finally {
    verrou.releaseLock();
  }
}

// ---- Connexion Discord ----

function connexion(d) {
  const p = PropertiesService.getScriptProperties().getProperties();
  const jeton = fetchJson('https://discord.com/api/v10/oauth2/token', {
    method: 'post',
    payload: { client_id: p.DISCORD_CLIENT_ID, client_secret: p.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code: String(d.code || ''), redirect_uri: p.REDIRECT_URI },
  });
  if (!jeton.access_token) throw new Refus('Connexion Discord refusée, réessaie.');
  const auth = { headers: { Authorization: 'Bearer ' + jeton.access_token } };
  const user = fetchJson('https://discord.com/api/v10/users/@me', auth);
  const serveurs = fetchJson('https://discord.com/api/v10/users/@me/guilds', auth);
  const surLeServeur = Array.isArray(serveurs) && serveurs.some(g => g.id === p.DISCORD_GUILD_ID);

  const verrou = LockService.getScriptLock();
  verrou.waitLock(15000);
  try {
    const base = chargerBase();
    const tailles = Object.fromEntries(Object.keys(SCHEMA).map(o => [o, base[o].length]));
    const avant = lignesFeuilles(base);
    const maintenant = new Date().toISOString();
    let moi = base.Membres.find(m => m.discord_id === String(user.id));
    let modifie = false;
    if (!moi) {
      const premier = base.Membres.length === 0; // le tout premier connecté devient Admin fondateur
      moi = {
        id: 'M' + Utilities.getUuid().slice(0, 8), discord_id: String(user.id), pseudo: (user.global_name || user.username || 'Inconnu').slice(0, 40),
        statut: premier ? 'Admin' : 'Membre', etat_acces: premier || surLeServeur ? 'valide' : 'en_attente', fondateur: premier ? 'oui' : '',
        demande_le: maintenant, valide_par: premier || surLeServeur ? 'discord' : '', valide_le: premier || surLeServeur ? maintenant : '',
      };
      base.Membres.push(moi);
      modifie = true;
    } else if (surLeServeur && (moi.etat_acces === 'en_attente' || moi.etat_acces === 'refuse')) {
      Object.assign(moi, { etat_acces: 'valide', valide_par: 'discord', valide_le: maintenant });
      modifie = true;
    }
    if (modifie) {
      base.Journal.push({ horodatage: maintenant, membre_id: moi.id, action: 'connexion', cible: moi.id, detail: JSON.stringify({ etat_acces: moi.etat_acces }) });
      try { enregistrer(base, ['Membres', 'Journal'], tailles, false, avant); } finally { nouvelleGeneration(); }
    }
    const session = Utilities.getUuid() + Utilities.getUuid();
    nettoyerSessions();
    PropertiesService.getScriptProperties().setProperty('sess:' + session, JSON.stringify({ m: moi.id, exp: Date.now() + DUREE_SESSION_MS }));
    return { session, etat: vue(base, moi) };
  } finally {
    verrou.releaseLock();
  }
}

function fetchJson(url, options) {
  const r = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options));
  if (r.getResponseCode() === 429) throw new Refus('Discord est saturé, réessaie dans une minute.');
  try { return JSON.parse(r.getContentText()); } catch (e) { return {}; }
}

function lireSession(session) {
  if (!session) return null;
  const brut = PropertiesService.getScriptProperties().getProperty('sess:' + session);
  if (!brut) return null;
  const s = JSON.parse(brut);
  return s.exp > Date.now() ? s.m : null;
}

function nettoyerSessions() {
  const props = PropertiesService.getScriptProperties();
  for (const [cle, val] of Object.entries(props.getProperties())) {
    if (cle.startsWith('sess:') && JSON.parse(val).exp < Date.now()) props.deleteProperty(cle);
  }
}

// ---- Réponse plus légère (point 48) ----
// La page envoie « leger », l'empreinte du catalogue qu'elle a déjà, et « journal » quand elle affiche le journal.
// Sans « leger » (ancienne page), la réponse reste complète.
function alleger(etat, req) {
  if (!req.leger || !etat || !etat.soirees) return etat;
  const h = empreinte(JSON.stringify(etat.catalogue || []));
  etat.catalogue_hash = h;
  if (req.catalogue_hash === h) delete etat.catalogue;
  if (!req.journal) delete etat.journal;
  return etat;
}
function empreinte(t) {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
  return h.toString(36) + ':' + t.length;
}

// ---- Sheet ----

// Cache de la base (point 46) : 2 minutes. Chaque écriture change la « génération » : l'ancien cache n'est plus lu.
// Une lecture lancée avant une écriture range son résultat sous l'ancienne génération : jamais relu, donc jamais périmé.
// Une modification faite à la main dans le Sheet apparaît dans l'app au plus 2 minutes après.
const CACHE_S = 120;
const MORCEAU = 30000; // caractères par entrée du cache (limite Google : 100 Ko par entrée)
const leCache = () => { try { return CacheService.getScriptCache(); } catch (e) { return null; } };
function generation(cache) {
  let g = cache.get('gen');
  if (!g) { g = Utilities.getUuid().slice(0, 8); cache.put('gen', g, 21600); }
  return g;
}
function nouvelleGeneration() {
  const cache = leCache();
  if (cache) cache.put('gen', Utilities.getUuid().slice(0, 8), 21600);
}

function chargerBase() {
  const cache = leCache();
  const gen = cache && generation(cache);
  if (cache) {
    const n = Number(cache.get(`base:${gen}:n`));
    if (n) {
      const cles = Array.from({ length: n }, (_, i) => `base:${gen}:${i}`);
      const m = cache.getAll(cles);
      if (cles.every(k => typeof m[k] === 'string')) {
        try { return JSON.parse(cles.map(k => m[k]).join('')); } catch (e) { /* cache abîmé : on relit le Sheet */ }
      }
    }
  }
  const base = lireSheet();
  if (cache) {
    try {
      const t = JSON.stringify(base);
      const n = Math.ceil(t.length / MORCEAU);
      if (n <= 500) {
        const valeurs = { [`base:${gen}:n`]: String(n) };
        for (let i = 0; i < n; i++) valeurs[`base:${gen}:${i}`] = t.slice(i * MORCEAU, (i + 1) * MORCEAU);
        cache.putAll(valeurs, CACHE_S);
      }
    } catch (e) { console.warn('Cache non écrit : ' + e); }
  }
  return base;
}

// Lecture du Sheet : un seul appel par onglet (en-tête et données ensemble).
function lireSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const base = { Entetes: {} };
  for (const [nom, colonnes] of Object.entries(SCHEMA)) {
    const f = ss.getSheetByName(nom);
    const v = f && f.getLastRow() ? f.getDataRange().getValues() : []; // onglet absent (avant installer) : vide
    // Lecture par nom de colonne : marche avant comme après une migration.
    const entete = (v[0] || []).map(String);
    base.Entetes[nom] = entete;
    const pos = colonnes.map(c => entete.indexOf(c));
    base[nom] = v.slice(1).map(l => Object.fromEntries(colonnes.map((c, i) => [c, pos[i] < 0 || l[pos[i]] === undefined ? '' : String(l[pos[i]])])));
  }
  base.Catalogue = lireCatalogue(ss);
  return base;
}

// Onglet facultatif "Catalogue" : colonne A = nom anglais, colonne B = nom français.
// Il est rempli par une formule IMPORTRANGE depuis la base de la corpo. Le script ne fait que le lire.
function lireCatalogue(ss) {
  const f = ss.getSheetByName('Catalogue');
  if (!f || !f.getLastRow()) return [];
  return f.getRange(1, 1, f.getLastRow(), 2).getValues()
    .map(([en, fr]) => [String(en).trim(), String(fr).trim()])
    .filter(([en]) => en && en !== 'EN' && en !== 'Marchandise' && !en.startsWith('#'));
}

// Lignes du Sheet telles qu'on les écrirait (colonnes lisibles comprises).
function lignesDe(base) {
  const pseudo = Object.fromEntries(base.Membres.map(m => [m.id, m.pseudo]));
  const nomMarch = Object.fromEntries(base.Marchandises.map(m => [m.id, m.nom]));
  const marchDuLot = Object.fromEntries(base.Lots.map(l => [l.id, l.marchandise_id]));
  const lisible = (nom, o, c) => {
    if (c.endsWith('_pseudo')) return pseudo[o[c.slice(0, -7)]] || '';
    if (c === 'marchandise_nom') return nomMarch[nom === 'Mouvements' ? marchDuLot[o.lot_id] : o.marchandise_id] || '';
    return o[c] === undefined || o[c] === null ? '' : o[c];
  };
  return (nom, objets) => { const colonnes = colonnesFeuille(nom); return objets.map(o => colonnes.map(c => neutraliser(lisible(nom, o, c)))); };
}
// Photo des lignes au chargement, pour n'écrire ensuite que celles qui ont changé (point 47).
function lignesFeuilles(base) {
  const lignes = lignesDe(base);
  return Object.fromEntries(Object.keys(SCHEMA).filter(o => o !== 'Journal').map(o => [o, lignes(o, base[o]).map(l => JSON.stringify(l))]));
}

// Écrit les onglets modifiés. Le journal ne fait qu'ajouter des lignes.
// Avec la photo « avant » et un en-tête à jour : seules les lignes changées sont écrites.
// Sinon (installation, migration) : l'onglet est réécrit en entier, en-tête compris.
// Un pseudo ou un nom de marchandise change : tous les onglets sont repassés, pour garder les colonnes lisibles à jour.
function enregistrer(base, modifies, tailles, toutReecrire, avant) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lignesDeBase = lignesDe(base);
  const tous = toutReecrire || modifies.includes('Membres') || modifies.includes('Marchandises');
  const onglets = tous ? Object.keys(SCHEMA).filter(o => o !== 'Journal' || modifies.includes('Journal') || toutReecrire) : modifies;
  for (const nom of onglets) {
    const colonnes = colonnesFeuille(nom);
    const f = ss.getSheetByName(nom) || ss.insertSheet(nom);
    if (nom === 'Journal' && !toutReecrire) {
      const lignes = lignesDeBase(nom, base.Journal.slice(tailles.Journal));
      if (lignes.length) f.getRange(2 + tailles.Journal, 1, lignes.length, colonnes.length).setValues(lignes);
      continue;
    }
    const lignes = lignesDeBase(nom, base[nom]);
    const enteteOk = avant && avant[nom] && base.Entetes && (base.Entetes[nom] || []).join('|') === colonnes.join('|');
    if (enteteOk) {
      const anciennes = avant[nom];
      const changees = [];
      lignes.forEach((l, i) => { if (JSON.stringify(l) !== anciennes[i]) changees.push(i); });
      let blocs = [];
      for (const i of changees) { const b = blocs[blocs.length - 1]; if (b && i === b[1] + 1) b[1] = i; else blocs.push([i, i]); }
      if (blocs.length > 8) blocs = [[changees[0], lignes.length - 1]]; // beaucoup d'éparpillement : un seul bloc
      for (const [a, b] of blocs) f.getRange(2 + a, 1, b - a + 1, colonnes.length).setValues(lignes.slice(a, b + 1));
    } else {
      f.getRange(1, 1, 1, colonnes.length).setValues([colonnes]).setFontWeight('bold');
      if (lignes.length) f.getRange(2, 1, lignes.length, colonnes.length).setValues(lignes);
      if (base.Entetes) base.Entetes[nom] = colonnes.slice();
    }
    // Onglet raccourci (purge, fusion) : on vide les lignes en trop.
    const fin = f.getLastRow();
    if (fin > lignes.length + 1) f.getRange(lignes.length + 2, 1, fin - lignes.length - 1, f.getMaxColumns()).clearContent();
  }
}
