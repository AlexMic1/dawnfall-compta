# Historique des versions

Une version = une PR fusionnée sur `main`. Le détail ligne à ligne est dans les commits de la PR.
La spec à jour est dans [SPEC.md](SPEC.md).

Numérotation : 1.0, 1.1, 1.2… tant que l'app garde la même échelle et le même périmètre. On passe à 2.0 quand on change d'échelle ou qu'on ajoute des fonctionnalités d'un autre type.

## 1.4 (23/12/2026)

Mise à jour du script nécessaire : coller les 3 fichiers (Calcul, Domaine, Code), lancer `installer()`, puis nouvelle version du déploiement (voir DEPLOIEMENT.md). `installer()` crée l'onglet Notes, la colonne `butin` (Lots), et écrit sur chaque vente déjà saisie (règle par acheteur) le partage qui s'appliquait : aucun solde ne change. Vérifié le 23/12 sur « 22 12 » et « 2212part 2 » : soldes identiques à l'aUEC près.

**Calculs**, règle par acheteur seulement. Les soirées de l'ancienne règle ne changent pas.
1. Chaque vente et chaque perte partagée garde son partage : qui touche, et combien de parts (point 57). Un joueur qui arrive, ou des parts changées, ne touchent plus les ventes faites.
2. Le butin va dans un lot à part ; la vente propose d'abord le stock acheté (point 59).
3. Clôture : un stock compté perdu peut se partager entre les présents.

**Page**
- Vente : partage avec les parts, pré-rempli depuis la dernière vente, « nouveau » pour un arrivant ; aperçu ; « Tout vendre » ; fenêtre courte avec « Modifier » ; « Stock de » caché s'il n'y a qu'un propriétaire (points 57, 66 à 69).
- Lot : liste des ventes et de qui a touché quoi ; plus de pastilles ni de « Règle de partage » (points 57, 58).
- « D'où viennent ces montants » sous les virements, et « Net en poche » à côté de ma part (points 58, 63).
- Prix suggéré et alerte sur un prix inhabituel (points 60, 65).
- Rappel « chargé en soute » en haut de l'achat (point 64).
- Notes partagées de la soirée (point 62).

Choix de Claude, pas encore validés par Alex, réversibles : anciennes soirées inchangées ; l'acheteur garde toujours sa part (case non décochable) ; retrait d'un participant : ne touche que les ventes suivantes ; perte de clôture partagée à une part chacun ; seuils de l'alerte prix (5 saisies, 30 %).

## 1.3 (21/12/2026)

Mise à jour du script nécessaire : coller les 3 fichiers (Calcul, Domaine, Code), lancer `installer()`, puis nouvelle version du déploiement (voir DEPLOIEMENT.md). La page seule marche avec l'ancien script, mais sans la nouvelle règle ni la réactivité.

**Calculs (points 53 et 54)**, pour les soirées ouvertes à partir de la 1.3. Les soirées déjà ouvertes ou clôturées gardent l'ancienne règle et leurs chiffres.
1. Chaque acheteur garde son stock dans le lot. Une vente ou une perte dit de quel stock elle vient ("Stock de", pré-rempli avec le vendeur), ou "Commun" au prorata.
2. Le coût des unités vendues rembourse leur propriétaire. Le stock pas vendu reste à son acheteur et sort des calculs.
3. À chaque vente, on peut choisir qui profite du bénéfice. Le propriétaire du stock garde sa part.
4. Une perte reste au propriétaire, sauf "Partager cette perte".
5. Clôture : chacun garde son stock (ou perdu). "Ramener" une quantité choisie dans une autre soirée, au coût d'origine ; "Retirer" un stock vendu hors soirée.
6. Détail par acheteur dans chaque lot.

**Réactivité (points 46 à 48)**
- Lecture du Sheet en un appel par onglet, cache de 2 minutes vidé à chaque écriture.
- Seules les lignes modifiées sont écrites.
- Catalogue renvoyé seulement s'il change, journal seulement sur l'écran Journal. Temps du script visible dans les mesures.

**Affichage**
- Écran de chargement DAWNFALL au lancement (point 51).
- Erreur de connexion précise, avec pistes (VPN, iPhone, navigateur de Discord) et une relance automatique (point 52).
- Encadrés de la soirée pliables, état gardé sur l'appareil (point 55).
- Roue dans le bouton cliqué après 300 ms ; les confirmations restent ouvertes jusqu'à la réponse (point 56).

**Tests**
- 63 tests automatiques (dont 13 pour la nouvelle règle et 5 pour la réactivité).
- Test rapide : 15 vérifications (6 nouvelles : Stock de, ramener une partie, roue, encadrés pliables, réponse légère, écran de chargement et erreur réseau).
- Simulation de soirées aléatoires : ancienne règle inchangée, et nouvelle règle contrôlée par son propre second calcul.

## 1.2 (18/12/2026, page seulement, rien à recoller dans le script)

Réactivité
- Mesure du temps de chaque appel, visible dans Gestion > Temps de réponse (point 44).
- Affichage immédiat des saisies, file d'envoi dans l'ordre, Réessayer / Modifier / Abandonner en cas d'échec (point 45).
- Anti double clic sur toutes les actions.

Affichage
- Bandeau d'en-tête sur les encadrés, titres plus marqués, compteurs (point 50).
- PC : Lots, Saisies et Stock reporté défilent dans leur encadré. Téléphone : 10 saisies puis "Voir plus" (points 38 et 50).
- Téléphone : tableaux en cartes, plus rien de coupé (point 35).
- Boutons de fin de ligne alignés, "Ramener" et "Réglé" (points 34 et 36).
- Pastilles d'acheteur bien annoncées aux lecteurs d'écran (point 37).
- "Règle de partage" toujours en haut à droite du lot (point 39).
- Clôture : "Même choix pour tous les lots" (point 40).
- Saisie : champ Lieu aligné, unité dans le libellé de la quantité (point 41).
- En-tête "Stock reporté" sur une ligne (point 42). Journal groupé par jour (point 43).

Tests
- Nouveau test rapide (`npm run rapide`, environ 10 secondes) : affichage immédiat, file d'envoi, coupure réseau, refus du serveur, double clic, mesures, accessibilité, débordement et alignements sur PC et téléphone (boutons sur une ligne, bords droits, bandeaux, fenêtres, Échap).

## 1.1 (18/12/2026, [PR 4](https://github.com/AlexMic1/dawnfall-compta/pull/4))

Mise à jour du script nécessaire : coller les 3 fichiers, lancer `installer()`, puis nouvelle version du déploiement (voir DEPLOIEMENT.md).

**Calculs et règles**
1. Un acheteur reste toujours dans le partage de son lot.
2. Correction d'une saisie, y compris son type, sa marchandise ou son lot.
3. Rouvrir une soirée clôturée (Trésorier, Admin), puis reclôturer.
4. Annuler un "Réglé" posé par erreur.
5. Renommer et fusionner des marchandises ; renommer une soirée.
6. Purge des vieilles soirées sans effet sur les soldes (Admin).
7. Ajouter un membre à une soirée, avec option de le cocher sur les lots existants.
8. Correctif : décocher la dernière personne d'un lot qui a un résultat bloquait l'app pour tout le monde. C'est maintenant refusé.

**Écrans**
1. Accueil "Soirées" : liste des soirées ouvertes, bandeau des virements à faire.
2. Soirée : "Bénéfice de la soirée" et "Ma part", stock reporté avec quantité, coût et bouton "Ramener dans cette soirée".
3. Saisies : filtre Toutes / Mes saisies, recherche, bouton Corriger.
4. Historique : badge "Reste à régler". Journal en phrases lisibles. Écran Gestion (ex-Membres) avec les marchandises.
5. Choix Total / Par unité bien visible (corrige un bug de surlignage).
6. Croix de fermeture sur les fenêtres, clôture lisible, messages qui ne masquent plus l'écran, annulation lisible.
7. Barre d'onglets en bas sur téléphone.
8. Bulles d'aide et visite guidée.
9. Relief des touches et des encadrés, animations au survol et à l'appui, logo DAWNFALL en fond et comme icône.

**Données**
1. Catalogue des marchandises FR/EN, lu depuis la base de la corpo (onglet Catalogue du Sheet).
2. Sheet lisible : pseudo et nom de marchandise à côté des identifiants.
3. Connexion PC et téléphone en même temps : correctif probable, à confirmer en réel.

## 1.0 (18/12/2026, [PR 1](https://github.com/AlexMic1/dawnfall-compta/pull/1))

Première mise en ligne : https://alexmic1.github.io/dawnfall-compta/

1. Connexion Discord, validation automatique des membres du serveur DAWNFALL, statuts Membre / Trésorier / Admin.
2. Soirées, participants, saisies Achat / Vente / Perte / Butin, lots au coût moyen.
3. Partage par lot (pastilles, parts), clôture avec report ou perte du stock.
4. Décompte par soirée, virements minimaux, "Réglé", solde cumulé.
5. Journal, historique, gestion des membres.
6. Calculs côté serveur, verrou d'écriture, anti-doublon, rafraîchissement toutes les 30 secondes.
