# Mise en service

Compte à utiliser pour le Sheet et le script : dawnfallcorp.

## 1. Application Discord (5 min)

1. Ouvre https://discord.com/developers/applications, connecté avec ton compte Discord.
2. "New Application", nom : DAWNFALL Compta.
3. Menu OAuth2 : note le **Client ID**, puis "Reset Secret" et note le **Client Secret** (ne le colle nulle part ailleurs que dans le script).
4. Toujours dans OAuth2, "Add Redirect" : `https://alexmic1.github.io/dawnfall-compta/`, puis "Save Changes".
5. Identifiant du serveur DAWNFALL : dans Discord, Paramètres > Avancés > Mode développeur ON. Clic droit sur l'icône du serveur > "Copier l'identifiant du serveur".

## 2. Script Google (10 min)

1. Ouvre le Sheet "DAWNFALL - Compta soirées (base)", menu Extensions > Apps Script.
2. Supprime le contenu du fichier de test. Crée 3 fichiers et colle dedans : `Calcul.gs`, `Domaine.gs`, `Code.gs` (contenu des fichiers `apps-script/*.js` du dépôt).
3. Paramètres du projet (roue dentée) : coche "Afficher le fichier manifeste appsscript.json". Remplace son contenu par `apps-script/appsscript.json`.
4. Toujours dans Paramètres du projet, "Propriétés du script", ajoute :
   - `DISCORD_CLIENT_ID` : le Client ID
   - `DISCORD_CLIENT_SECRET` : le Client Secret
   - `DISCORD_GUILD_ID` : l'identifiant du serveur
   - `REDIRECT_URI` : `https://alexmic1.github.io/dawnfall-compta/`
5. Dans l'éditeur, choisis la fonction `installer`, clique Exécuter, autorise.
6. Déployer > Nouveau déploiement > type "Application Web". Exécuter en tant que : moi. Accès : tout le monde. Déployer, puis copie l'**URL** (elle finit par `/exec`).

## 3. Page web (2 min)

1. Mets l'URL du script et le Client ID dans `docs/config.js`.
2. Rends le dépôt public (Settings > General > Danger Zone > Change visibility). Il ne contient aucun secret.
3. Settings > Pages : Source "Deploy from a branch", branche `main`, dossier `/docs`.
4. L'app est en ligne à `https://alexmic1.github.io/dawnfall-compta/`.

## 4. Premier lancement

Connecte-toi en premier : le tout premier compte connecté devient Admin fondateur.

## Mettre à jour le script plus tard

1. Ouvre le Sheet, puis Extensions > Apps Script.
2. Remplace le contenu de `Calcul.gs`, `Domaine.gs` et `Code.gs` par les fichiers du dossier `apps-script/` (Calcul.js, Domaine.js, Code.js).
3. En haut, choisis la fonction `installer`, puis clique Exécuter. Elle range chaque onglet dans la nouvelle disposition (colonnes lisibles, nouvelles colonnes). Elle ne perd aucune donnée et peut être relancée sans risque.
4. Déployer > Gérer les déploiements > crayon > Version : nouvelle version > Déployer. L'URL ne change pas.

Pour la 1.1 : faire ces 4 étapes juste après la fusion de la PR. Entre la fusion et l'étape 4, la page 1.1 parle à l'ancien script : les nouveaux boutons (corriger, rouvrir, purger…) renvoient une erreur « Action inconnue ». Le reste marche.

Pour la 1.3 : mêmes 4 étapes, après la fusion de la PR, de préférence quand aucune soirée n'est ouverte. `installer()` ajoute les colonnes `calcul` (Soirees) et `stock_de`, `beneficiaires`, `partage` (Mouvements). Entre la fusion et l'étape 4 : la page 1.3 parle à l'ancien script, donc les nouvelles soirées restent à l'ancienne règle et « Ramener une partie » ou « Retirer » renvoient une erreur. Après l'étape 4, seules les soirées ouvertes ensuite suivent la règle par acheteur. La doc Google du cache ne cite aucune autorisation ; si Google en demandait une, le script marche quand même, sans cache. Une modification faite à la main dans le Sheet apparaît dans l'app au plus 2 minutes après.

Pour la 1.4 : mêmes 4 étapes, après la fusion de la PR. `installer()` crée l'onglet Notes et la colonne `butin` (Lots), et fige le partage de chaque vente déjà saisie dans une soirée par acheteur. La console affiche « Ventes et pertes au partage figé : N ». Aucun solde ne change. Entre la fusion et l'étape 4 : la page 1.4 parle à l'ancien script ; les ventes passent, mais leurs parts choisies dans la fenêtre ne sont pas gardées, le butin reste dans le lot acheté, et « Ajouter la note » renvoie une erreur. Fais donc les 4 étapes juste après la fusion.
