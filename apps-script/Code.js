// Point d'entrée Apps Script : connexion Discord, sessions, lecture et écriture du Sheet.
// Propriétés du script à renseigner (Paramètres du projet > Propriétés du script) :
//   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_GUILD_ID, REDIRECT_URI

/* global traiter, vue, neutraliser, Refus */

const SCHEMA = {
  Membres: ['id', 'discord_id', 'pseudo', 'statut', 'etat_acces', 'fondateur', 'demande_le', 'valide_par', 'valide_le'],
  Marchandises: ['id', 'nom', 'unite', 'cree_par', 'cree_le'],
  Soirees: ['id', 'nom', 'ouverte_par', 'ouverte_le', 'etat', 'cloturee_par', 'cloturee_le'],
  Participants: ['soiree_id', 'membre_id', 'etat', 'redistribuer_part', 'ajoute_le', 'retire_par', 'retire_le'],
  Lots: ['id', 'soiree_id', 'marchandise_id', 'lot_origine_id', 'regle_benefice', 'regle_pertes', 'etat', 'garde_par', 'cree_par', 'cree_le'],
  Concernes: ['lot_id', 'membre_id', 'actif', 'parts', 'modifie_par', 'modifie_le'],
  Mouvements: ['id', 'client_id', 'version_de', 'soiree_id', 'lot_id', 'type', 'quantite', 'montant_total', 'membre_id', 'lieu', 'cause', 'etat', 'saisi_par', 'saisi_le'],
  Virements: ['id', 'soiree_id', 'de_membre', 'a_membre', 'montant', 'type', 'origine_mouvement_id', 'etat', 'regle_par', 'regle_le'],
  Journal: ['horodatage', 'membre_id', 'action', 'cible', 'detail'],
};
const DUREE_SESSION_MS = 7 * 24 * 3600 * 1000;

// À lancer une fois depuis l'éditeur : en-têtes et format texte (évite que Google transforme les identifiants en nombres).
function installer() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  for (const [nom, colonnes] of Object.entries(SCHEMA)) {
    const f = ss.getSheetByName(nom) || ss.insertSheet(nom);
    f.getRange(1, 1, 1, colonnes.length).setValues([colonnes]).setFontWeight('bold');
    f.setFrozenRows(1);
    f.getRange(1, 1, f.getMaxRows(), Math.max(colonnes.length, f.getMaxColumns())).setNumberFormat('@');
  }
}

function doPost(e) {
  let reponse;
  try {
    const req = JSON.parse(e.postData.contents);
    reponse = { ok: true, data: router(req) };
  } catch (err) {
    if (err instanceof Refus) reponse = { ok: false, erreur: err.message };
    else { console.error(err && err.stack || err); reponse = { ok: false, erreur: 'Erreur du serveur, réessaie.' }; }
  }
  return ContentService.createTextOutput(JSON.stringify(reponse)).setMimeType(ContentService.MimeType.JSON);
}

function router(req) {
  if (req.action === 'connexion') return connexion(req.donnees || {});
  const membreId = lireSession(req.session);
  if (!membreId) throw new Refus('Session expirée, reconnecte-toi.');

  if (req.action === 'etat') {
    const base = chargerBase();
    return vue(base, base.Membres.find(m => m.id === membreId));
  }
  if (req.action === 'deconnexion') { PropertiesService.getScriptProperties().deleteProperty('sess:' + req.session); return {}; }

  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(15000)) throw new Refus('Trop de saisies en même temps, réessaie.');
  try {
    const base = chargerBase();
    const tailles = Object.fromEntries(Object.keys(SCHEMA).map(o => [o, base[o].length]));
    const moi = base.Membres.find(m => m.id === membreId);
    const ctx = { moi, maintenant: new Date().toISOString(), nouvelId: p => p + Utilities.getUuid().slice(0, 8) };
    const r = traiter(base, ctx, req.action, req.donnees || {});
    enregistrer(base, r.modifies, tailles);
    return { resultat: r.resultat, etat: vue(base, moi) };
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
      enregistrer(base, ['Membres', 'Journal'], tailles);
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

// ---- Sheet ----

function chargerBase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const base = {};
  for (const [nom, colonnes] of Object.entries(SCHEMA)) {
    const f = ss.getSheetByName(nom);
    const n = f.getLastRow() - 1;
    const lignes = n > 0 ? f.getRange(2, 1, n, colonnes.length).getValues() : [];
    base[nom] = lignes.map(l => Object.fromEntries(colonnes.map((c, i) => [c, String(l[i])])));
  }
  return base;
}

// Réécrit les onglets modifiés. Le journal ne fait qu'ajouter des lignes.
function enregistrer(base, modifies, tailles) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  for (const nom of modifies) {
    const colonnes = SCHEMA[nom];
    const f = ss.getSheetByName(nom);
    const depart = nom === 'Journal' ? tailles.Journal : 0;
    const lignes = base[nom].slice(depart).map(o => colonnes.map(c => (o[c] === undefined ? '' : neutraliser(o[c]))));
    if (lignes.length) f.getRange(2 + depart, 1, lignes.length, colonnes.length).setValues(lignes);
  }
}
