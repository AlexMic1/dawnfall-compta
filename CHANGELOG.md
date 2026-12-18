# Historique des versions

Une version = une PR fusionnée sur `main`. Le détail ligne à ligne est dans les commits de la PR.
La spec à jour est dans [SPEC.md](SPEC.md).

Numérotation : 1.0, 1.1, 1.2… tant que l'app garde la même échelle et le même périmètre. On passe à 2.0 quand on change d'échelle ou qu'on ajoute des fonctionnalités d'un autre type.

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
