# Backlog

Modifs demandées par Alex, à faire par lot. Les plus récentes en bas.

Rangé le 23/12 : les points 1 à 48, 50 à 60 et 62 à 69 sont livrés (1.1 à 1.4 : section Fait). Ouvert = ce qui reste.

## Ouvert

**À vérifier en réel** (pas de code) : connexion PC et téléphone en même temps (point 7, correctif livré en 1.1, jamais testé en vrai).

**Prochaine version :**

70. **Vendre depuis plusieurs stocks en une fois** (demandé par Alex le 23/12). Aujourd'hui, « Stock de » prend un seul propriétaire, ou « Commun au prorata ». Si un lot a plusieurs stocks et qu'on vend tout d'un coup, il faut deux saisies.
    - Dans la vente, une ligne par stock du lot : le nom, la quantité disponible, une barre qui glisse et un bouton « Max ».
    - La quantité vendue se répartit toute seule : on vide un stock, puis le suivant. Chaque ligne reste modifiable. Le total des lignes doit égaler la quantité vendue.
    - Le calcul enregistre une part de vente par stock, pour rembourser chaque acheteur de son coût. Le partage du bénéfice (point 57) reste celui de la vente.
    - **Ordre validé par Alex le 23/12** : d'abord le stock du vendeur, puis les autres, du plus ancien achat au plus récent. C'est l'ordre par défaut. On peut le changer à chaque vente avec les barres.
    - **Validé par Alex le 23/12** : on retire « Commun au prorata » de la fenêtre de vente. Les ventes déjà faites avec cette option ne changent pas : le calcul doit toujours les lire.

**Plus tard, si besoin seulement :**

49. **Plus tard, seulement si 44 à 48 ne suffisent pas** : changer de socle (Firebase ou Supabase). Refonte du serveur.
    - Comparatif du 18/12 (tarifs vérifiés ce jour-là, à revérifier avant de choisir) :
      - **Firebase** : gratuit (1 Go, 50 000 lectures et 20 000 écritures par jour), pas de mise en pause. Mais les fonctions serveur, nécessaires pour le secret Discord, exigent le plan Blaze avec carte bancaire (facture à l'usage, sans doute nulle pour nous). Préférence de Claude si on change.
      - **Supabase** : gratuit (500 Mo), mais projet mis en pause après 1 semaine sans activité. Pro = 25 $/mois sans pause.
    - **Condition si on choisit Supabase gratuit** : un déclencheur Apps Script (compte dawnfallcorp) fait une vraie lecture sur la base **chaque jour** à heure fixe. Pas tous les 20 jours ni au hasard : la pause tombe après 7 jours. Supabase précise que ce n'est pas garanti : prévoir de réveiller le projet à la main si besoin.

71. **Onglet Blueprints : qui possède quoi** (demandé par Alex le 23/12, **plus tard**). Un onglet dans l'app de compta, avec la même connexion Discord et la même liste de membres. Un blueprint appris reste acquis : pas de quantité ni de lieu à suivre.
    - **Usage** : chaque membre coche ses blueprints. La corpo cherche un objet et voit qui peut le fabriquer. Une liste montre les blueprints que personne n'a.
    - **Liste des blueprints** : dans le Sheet DATA BASE, onglet à part, importé comme le catalogue des marchandises. Alex le met à jour après un patch, sans toucher au code. Source à choisir au développement (wiki ou outil communautaire à jour), avec la version du jeu affichée.
    - **Stockage** : un onglet « Blueprints_membres » avec une ligne par membre et par blueprint possédé (membre, blueprint, date). On n'écrit que les lignes cochées ou décochées. L'onglet n'est chargé qu'à l'ouverture de la page Blueprints, pour ne pas ralentir la soirée.
    - **Saisie** : étape 1, cases à cocher avec recherche et filtre par type. Étape 2, si besoin : le membre dépose son `Game.log` dans la page, le navigateur le lit sur place et propose les blueprints trouvés à cocher. Le fichier n'est jamais envoyé au serveur.
    - **Risque** : les conditions de CIG interdisent les logiciels non autorisés qui collectent des infos du jeu. Aucun accord écrit trouvé pour `Game.log`. L'étape 2 se décide à part, après relecture des conditions.
    - **NexusApp** (github.com/T3SoD/NexusApp) lit déjà `Game.log`. Son code peut montrer le format des lignes. Licence pas encore vérifiée : la lire avant d'en reprendre quoi que ce soit.
    - **Recommandation de Claude** : faire d'abord l'étape 1 seule. C'est la plus simple et elle ne pose aucun risque CIG. L'étape 2 vient ensuite, si cocher à la main s'avère trop long.

61. **Tableau des capacités de transport** (demandé par Alex le 23/12, **plus tard, dans une autre version** : pas dans la prochaine). Un tableau des SCU transportables par les principaux vaisseaux de transport. Les capacités changent avec les patchs : les prendre dans une source à jour au moment du développement (pas de mémoire), et afficher la version du jeu et la date du relevé. Idéalement dans le Sheet DATA BASE de la corpo, comme le catalogue, pour pouvoir le mettre à jour sans toucher au code.

## Fait

### Détail des points 57 à 60 et 62 à 69 (livrés dans la 1.4, 23/12)

57. **Bénéficiaires figés à chaque vente** (signalé par Alex le 22/12). Cas : 100 SCU achetés, vendus avec 3 bénéficiaires. Rachat de 100, un 4e joueur rejoint le lot. Toutes les ventes du lot passent alors à 4, y compris la première. Cause : quand toutes les cases de « Ce bénéfice va à » sont cochées, la page envoie une liste vide, et le calcul prend alors les concernés *actuels* du lot. Les parts sont aussi lues sur le lot au moment du calcul. Une perte partagée a le même défaut.
    Proposition (à valider) : pas de sous-lot créé par la vente. Chaque vente et chaque perte partagée enregistre toujours sa liste de bénéficiaires avec leurs parts, telle qu'elle est à la saisie. Les pastilles du lot ne servent plus qu'à pré-cocher les ventes suivantes. Chaque vente affiche ses bénéficiaires dans le détail du lot. Ventes déjà saisies avec une liste vide : on les fige avec la liste du moment de la mise à jour (aucun chiffre ne bouge ce jour-là).
    Validé par Alex le 23/12 (piste sans sous-lot), avec un ajout : le détail du lot liste les ventes déjà faites. Pour chaque vente : date, quantité, prix, vendeur, « Stock de », et la répartition du bénéfice (qui touche combien, avec ses parts).
    Revu et validé par Alex le 23/12 : **la règle de partage quitte le lot.** (1) Le partage se règle dans la fenêtre de vente : qui touche et combien de parts (aujourd'hui seules les personnes se choisissent, pas les parts). (2) La vente est pré-remplie avec le partage de la dernière vente du lot ; pour la première, les participants de la soirée à parts égales. (3) Un joueur qui rejoint la soirée en cours de route est coché d'office sur les ventes suivantes, avec la mention « nouveau ». (4) Le lot n'affiche plus que le stock, les ventes faites et qui a touché quoi ; pour changer un partage, on corrige la vente. (5) Même chose pour une perte partagée. Conséquence acceptée : plus de changement global sur toutes les ventes d'un lot.
    Points à trancher avant de coder (relevés par Claude) : (a) soirées de l'ancienne règle : elles gardent les pastilles du lot, sinon leurs chiffres changent ; (b) règle actuelle « l'acheteur touche toujours sa part du bénéfice de son lot » : la garder (acheteur coché et non décochable) ou la laisser au choix du vendeur ; (c) retrait d'un participant avec « redistribuer sa part » : ne touche plus que les ventes suivantes ; (d) stock déclaré perdu à la clôture : le partage de cette perte se choisit dans la fenêtre de clôture.
    Choix de Claude, réversibles, pas encore validés par Alex (23/12) : (a) oui, anciennes soirées inchangées ; (b) on garde, acheteur coché et non décochable ; (c) et (d) comme décrit.

58. **Détail derrière les virements** (lié au 57, demandé par Alex le 23/12). Les virements proposés sont calculés sur le solde net de chaque membre pour la soirée (le plus gros débiteur paie le plus gros créancier). Un virement mélange donc plusieurs ventes et ne se rattache pas toujours à une seule. Proposition : le virement reste simple, et un appui sur un membre ouvre le détail de son solde : avances remboursées, part de bénéfice vente par vente (avec les parts), argent encaissé à reverser.

59. **Butin dans un lot à part** (validé par Alex le 23/12). Aujourd'hui, un achat et un butin de la même marchandise dans la même soirée finissent dans le même lot : le butin à 0 aUEC fait baisser le coût moyen, ce qui ralentit le remboursement de l'acheteur et peut partager le butin avec la mauvaise équipe. Faire : la touche Butin crée son propre lot (« Butin Elespo »), séparé du lot acheté. À la vente, l'app propose par défaut le lot acheté, pas le butin.
60. **Prix unitaire suggéré** (idée d'Alex, 23/12). Si une marchandise a déjà un prix unitaire saisi dans la soirée, l'app le propose pour chaque nouvel achat ou vente de cette marchandise. Précisions proposées par Claude, à valider : prix d'achat et prix de vente gardés séparés ; prix du même lieu en priorité ; champ mis en mode « Par unité » ; valeur modifiable et marquée « suggéré ».

62. **Notes partagées par soirée** (demandé par Alex le 23/12, tranché le 23/12 : notes, pas de chat). Chaque soirée a une zone de notes. Chacun ajoute une ligne, affichée avec son pseudo et l'heure.

63. **« Net en poche » à côté du solde** (validé par Alex le 23/12). Un solde négatif se lit comme une perte, alors qu'il veut dire « je dois de l'argent aux autres ». Afficher pour chaque membre, à côté de son solde de soirée : Net en poche = ventes encaissées − achats payés − virements à verser (réglés et restants) + virements à recevoir (réglés et restants). Une ligne explique l'écart avec la part de bénéfice : c'est le coût du stock pas encore vendu.

64. **Rappel « en soute » dans l'achat** (idée d'Alex, validée le 23/12 : doit être bien visible). En haut de la fenêtre Achat, au-dessus des champs : un encadré avec filet orange et icône, texte « Déclare seulement ce qui est chargé en soute. » Pas de fenêtre de confirmation ni de case à cocher. Vérifier la visibilité sur PC et téléphone au développement.

65. **Alerte sur un prix inhabituel** (validée par Alex le 23/12, à condition qu'elle ne ralentisse pas l'app ; lié au 60). Cas réel : une vente saisie à 734 au lieu de 734 000 le 21/12. Aucun stockage en plus : le calcul se fait dans la page, sur les mouvements déjà chargés, sans appel au serveur. Référence : prix unitaire médian des 5 dernières saisies actives de la même marchandise et du même type (achat ou vente), toutes soirées confondues. Alerte au-delà de 30 % d'écart (5 et 30 % : propositions, à ajuster à l'usage). Pas d'alerte sans historique. Une demande de confirmation, jamais un blocage.
66. **Aperçu avant d'enregistrer une vente** (validé par Alex le 23/12, lié au 57). En bas de la fenêtre, avant de valider : qui est remboursé de combien, le bénéfice total et la part de chacun (exemple : « Tu es remboursé de 324 000. Bénéfice 537 840 : 153 669 chacun, 76 834 pour Chris. »). Mis à jour à chaque changement de champ.
67. **Bouton « Tout vendre »** (validé par Alex le 23/12). Il remplit la quantité avec le stock restant (du « Stock de » choisi).
68. **Fenêtre de vente plus courte** (validé par Alex le 23/12, à faire avec le 57). Lot, quantité et prix visibles. Le reste (vendeur, Stock de, partage) tient sur une ligne de résumé, par exemple « Encaissé par toi, ton stock, partagé à 4 », avec un bouton Modifier qui déplie les champs.
69. **« Stock de » caché s'il n'y a qu'un propriétaire** (validé par Alex le 23/12). Le champ ne s'affiche que s'il y a un vrai choix.


### Détail des points 46 à 48 et 51 à 56 (livrés dans la 1.3, 21/12)

46. **Lecture du Sheet en un seul passage, avec un cache** de 1 à 2 minutes vidé à chaque écriture (script à recoller).
47. **N'écrire que les lignes qui changent**, au lieu de réécrire des onglets entiers (script à recoller).
48. **Réponse plus légère** : catalogue gardé dans le navigateur, journal envoyé seulement sur l'écran Journal (script à recoller).

51. **Écran de chargement DAWNFALL au lancement** (demandé par Alex le 18/12) : à la place des encadrés vides qui s'affichent pendant le premier chargement, un écran plein avec le logo DAWNFALL, "Compta" et un indicateur discret. Il disparaît en fondu dès que les données arrivent. Si le chargement échoue, il laisse la place au message d'erreur avec "Réessayer". Pas d'animation si l'appareil demande à les réduire. Côté page seulement. Les rechargements suivants (toutes les 30 s, après une action) gardent l'affichage actuel, sans écran plein.

52. **Messages d'erreur précis à la connexion** (demandé par Alex le 19/12, après l'échec d'un membre sur iPhone) : quand l'appel à Google échoue au retour de Discord, ne plus afficher "Pas de réseau" (trompeur : le réseau marche) mais "Ton appareil n'arrive pas à joindre le serveur de l'app", avec les pistes : changer de réseau (Wi-Fi / 4G), couper VPN, bloqueur ou DNS filtrant ; sur iPhone, Relais privé iCloud, "Limiter le suivi de l'adresse IP", bloqueurs Safari, mode Isolement. Réessayer une fois tout seul avant d'afficher l'erreur. Si la page est ouverte dans le navigateur intégré de Discord, conseiller de l'ouvrir dans le vrai navigateur. Côté page seulement. Cause exacte du cas iPhone du 19/12 non confirmée : le script répondait bien ce soir-là (testé par Claude).

53. **Stock par acheteur dans un lot** (DÉCIDÉ par Alex le 21/12, pour la 1.3, script à recoller). Cas réel : soirée 21/12, lot Elespo, GhostHunter vend ses 46 SCU et doit virer ~468 000 car le lot commun attribue 59 % du coût vendu à Vapographe. **Principe (validé le 21/12 au soir) : un stock non vendu reste à son acheteur, avec son argent dedans. Il sort des calculs tant qu'il n'est pas vendu.**
    - À chaque vente, champ obligatoire "Stock de" : liste des acheteurs du lot avec ce qui leur reste ("Vapographe : 66 SCU"), plus "Commun (au prorata)". Pré-rempli avec le vendeur s'il lui reste du stock, sinon vide. Une vente = un seul stock (deux stocks = deux saisies).
    - Le coût des SCU vendus rembourse l'acheteur choisi. Le reste est le bénéfice, partagé entre concernés comme aujourd'hui.
    - Stock invendu à la clôture : plus de report au prorata ni de choix de bénéficiaires. L'app note ce que chacun garde ("Vapographe : 66 SCU, coût 396 000"). Son bénéfice va aux personnes de la soirée où il est vendu (validé par Alex).
    - Bouton "Ramener dans cette soirée" (existe depuis la 1.2, à simplifier) : le propriétaire **choisit la quantité ramenée** (validé par Alex le 21/12). L'app crée un achat à son nom au coût unitaire d'origine, et le reste attend une autre soirée. On peut ramener plusieurs fois le même stock. S'il vend hors soirée, il garde tout ; un bouton "Retirer du stock" lui permet de solder ce qui reste.
    - Pertes (détruit, volé) : l'acheteur seul perd, sauf si on choisit de partager la perte au moment de la saisir (validé par Alex).
    - Clic sur le lot : chaque acheteur avec acheté, vendu, reste en soute, remboursé, part.
    - **Tranché le 21/12** (proposition de Claude, appliquée sans réponse d'Alex, réversible) : seulement les soirées ouvertes après la mise à jour du script. Les soirées déjà ouvertes ou clôturées gardent l'ancienne règle et leurs chiffres.

54. **Partage du bénéfice par vente** (demandé par Alex le 21/12, pour la 1.3, script à recoller) : dans la fenêtre de vente, un bloc "Ce bénéfice va à", pré-coché avec les personnes du lot et modifiable pour cette vente seulement. Les autres ventes gardent la règle du lot. Cas d'usage : un membre arrivé en cours de soirée touche sa part sur les ventes faites en sa présence seulement. À coder avec le point 53 (stock par acheteur). L'acheteur dont le stock est vendu reste toujours dans le partage (règle actuelle des lots).

55. **Plier / déplier les encadrés** (demandé par Alex le 21/12, page seulement). Clic sur la bande de titre d'un encadré (Participants, Lots, Stock reporté, Qui doit régler quoi à qui, Saisies…) pour le replier ou le rouvrir. Flèche dans la bande qui montre l'état. Replié, la bande garde un résumé ("Lots : 3", "Stock reporté : 2 lots"). L'état est gardé dans le navigateur, par encadré. Par défaut tout est ouvert. Accessible au clavier (bouton avec aria-expanded).

56. **Roue de chargement sur le bouton cliqué** (demandé par Alex le 21/12, page seulement). Aujourd'hui, seules les saisies montrent une roue ; les autres actions (participer, clôturer, régler, règle de partage, ramener…) n'affichent qu'un message "Envoi en cours…" en bas. Nouveau : si l'action dure plus de 300 ms, une petite roue animée apparaît dans le bouton cliqué, à la place de son icône ou à côté du texte. Le bouton est grisé et ne réagit plus jusqu'à la réponse (aria-busy). Rien sous 300 ms, pour éviter le clignotement. Sans animation si le système demande moins de mouvement (la roue devient un point qui pulse lentement ou un texte "…").


- **Version 1.2 (18/12)** : points 34 à 45 et 50, côté page. Détail ci-dessous.

### Détail des points 34 à 45 et 50 (livrés dans la 1.2)

34. **Pour la 1.2 : boutons "Ramener dans cette soirée" pas alignés** dans l'encadré du stock reporté (signalé par Alex le 18/12, en réel). Faire aussi la relecture design et accessibilité complète de la 1.1 (étape de relecture de la chaîne design, pas encore faite).

### Relecture design et accessibilité de la 1.1 (18/12, démo à 6 membres, 4 lots reportés, 22 saisies, PC 1280 px et téléphone 375 px)

À corriger en priorité
35. **Tableaux coupés sur téléphone** : Journal (la colonne "Quoi" est invisible), Gestion (statut et actions coupés), Historique (badge et bouton Purger coupés), Soldes de tous. Sur téléphone, afficher chaque ligne en carte empilée au lieu d'un tableau.
36. **Boutons de fin de ligne pas alignés** (inclut le point 34) : "Ramener dans cette soirée" n'a pas la même largeur d'une ligne à l'autre sur PC ; sur téléphone, "Réglé" passe sous le texte quand un pseudo est long. Mettre tous les boutons de ligne dans une colonne de largeur fixe, à droite, sans retour à la ligne.
37. **Pastilles d'acheteur verrouillées mal annoncées** aux lecteurs d'écran (attribut aria-disabled mal écrit, 15 occurrences). Corriger la valeur.

À corriger ensuite
38. **Liste des saisies trop longue** : 22 saisies = une colonne de 2 500 px. Montrer les 10 dernières puis "Voir plus". Mettre le montant sur sa propre ligne, aligné à droite, pour qu'il ne se coupe pas au milieu.
39. **"Règle de partage" change de place** d'un lot à l'autre (au bout des pastilles ou sur sa ligne). La placer toujours au même endroit, en haut à droite du lot.
40. **Clôture longue sur téléphone** avec plusieurs lots : ajouter en haut "Même choix pour tous les lots".
41. **Fenêtre de saisie** : le champ Lieu est plus étroit que les autres ; écrire l'unité dans le libellé ("Quantité (SCU)").
42. **En-tête "Stock reporté" sur téléphone** : le "?" et "vendable dans cette soirée" passent sous le titre. Les garder sur une ligne ou retirer la mention.

Pour plus tard
43. **Journal sur téléphone** : la date prend deux lignes à chaque action. Grouper par jour.

Vérifié sans défaut : contrastes des textes (scan automatique WCAG AA), focus clavier visible, focus placé dans les fenêtres et fermeture par Échap, aucun débordement de page sur PC.

50. **Titres des encadrés peu distincts du contenu** (Participants, Lots, Stock reporté…). **Retenu le 18/12 : variante A** (POC `poc/titres-commun.css` + `poc/titres-a.css`, captures dans les fichiers du projet `dawnfall-compta/poc-titres/`) : bandeau d'en-tête un peu plus clair, filet orange à gauche, titre 20 px gras, compteur à droite ; noms de lots un cran en dessous (15 px). (1.2)
    - **Défilement** : sur PC, Lots, Saisies et Stock reporté ont une hauteur limitée et défilent à l'intérieur, titre collé en haut. Sur téléphone, pas de défilement interne : listes coupées à 10 lignes + "Voir plus" (avec le point 38).

44. **(1.2) Mesurer d'abord** : relevé discret du temps de chaque appel (réseau, script, lecture du Sheet, écriture). Alex l'utilise une soirée, puis on choisit.
45. **(1.2) Affichage immédiat** : la saisie apparaît tout de suite, marquée "envoi…", puis se confirme ou s'annule avec un message. Côté page seulement.

- **Catalogue des marchandises hors du code** (18/12) : l'onglet "Catalogue" du Sheet de compta lit la base de la corpo (Sheet "DATA BASE", onglet Marchandise, colonnes A = EN, B = FR) par IMPORTRANGE. Le script l'envoie à la page. La liste du code (docs/marchandises.js) ne sert que si l'onglet est vide.

- **Version 1.1 (PR 4, fusionnée le 18/12)** : les 33 points ci-dessus, plus le correctif de la simulation. Détail des choix :
  - 12 : liste de 159 marchandises tirée du wiki communautaire starcitizen.tools. Nom anglais affiché, nom français reconnu à la saisie. Les traductions françaises sont des propositions de Claude, à valider par Alex (fichier `docs/marchandises.js`).
  - 7 : la connexion garde son jeton de sécurité dans le stockage durable du navigateur. Cause probable du problème vu par Alex sur téléphone (Discord qui rouvre un autre onglet). Non vérifié en réel : à retester sur PC et téléphone en même temps.
  - 8 : l'acheteur d'un stock reporté « bénéfice à la soirée de vente » n'est pas forcé dans le partage, comme décidé à la clôture.
  - Navigation : « Membres » devient « Gestion » (membres + marchandises).

### Détail des points 1 à 33 (livrés dans la 1.1)

1. **Croix de fermeture** en haut à droite de chaque fenêtre (saisie, règle, clôture, confirmations), sur PC. Aujourd'hui on ferme par le bouton du bas, Échap ou un clic à côté. (18/12)
2. **Ajouter d'autres membres à une soirée**, pour qu'ils touchent une part même s'ils ne se sont pas inscrits eux-mêmes ce jour-là. Pas possible aujourd'hui : seul "Je participe" existe, chacun pour soi. (18/12)
3. **Retirer "Ouvrir une soirée" de l'écran d'une soirée.** Il y est aujourd'hui (la spec le voulait "toujours disponible"). Le déplacer vers le menu des soirées (point 4). (18/12)
4. **"Soirée" dans la barre du haut = menu des soirées en cours.** Aujourd'hui il ouvre directement la soirée où je participe ; la liste n'apparaît que si je ne participe à aucune. (18/12)
5. **"Résultat provisoire" pas clair.** C'est aujourd'hui le bénéfice de toute la soirée : ventes moins le coût d'achat des unités vendues, moins les pertes. Le stock pas encore vendu n'y compte pas. Renommer et expliquer, et peut-être afficher aussi "ma part". (18/12)
6. **Purge des vieilles soirées** : bouton qui ne propose que les soirées clôturées, entièrement réglées, sans stock reporté. À faire quand le besoin arrive. (18/12)
7. **Connexion PC et téléphone en même temps** : prévue par le code (une session par appareil, 7 jours), mais Alex a cru voir l'inverse. À vérifier en premier, en vrai, au lancement du backlog. (18/12)
8. **Un acheteur ne peut pas être décoché du partage de son lot.** Décidé le 18/12 : on garde 1 lot = 1 marchandise par soirée. (18/12)
9. **Sheet lisible** : à côté de chaque `marchandise_id`, une colonne avec le nom de la marchandise ; à côté de chaque identifiant de membre, son pseudo. Colonnes remplies par le script, en lecture seule. (18/12)
10. **Annulations illisibles** : orange sur orange. Changer la couleur des saisies annulées. (18/12)
11. **Choix Total / Unité** : bug corrigé dans la 1.1 (après un clic, aucun choix n'était surligné). Style retenu le 18/12 : unité écrite dans le champ ("aUEC au total" / "aUEC par SCU"), titre qui change, bascule remplie en orange avec coche. POC : poc/prix-1.css et poc/prix-3.css. (18/12)
12. **Liste des marchandises du jeu, en FR et EN.** Champ marchandise = liste déroulante où l'on choisit ou tape. Taper "Fer" ou "Iron" pointe vers la même marchandise (un seul id). Il faut une liste de référence des marchandises du jeu avec les deux noms : source à trouver (fournie par Alex ou une base communautaire). (18/12)
13. **Vignettes explicatives (claires !)** sur les principaux éléments : boutons Achat/Vente/Perte/Butin, règle de partage, lots, virements, statuts. (18/12)
14. **Visite guidée** au premier lancement, relançable depuis un menu. (18/12)
23. **Filtre et recherche dans Saisies** : bascule "Mes saisies" / "Toutes les saisies", et une loupe pour chercher une saisie (marchandise, membre, lieu, montant). (18/12)
24. **Annuler un "Réglé"** posé par erreur sur un virement (celui qui l'a marqué, ou Trésorier et plus). (18/12)
25. **Renommer et fusionner des marchandises** : corriger une faute de frappe, fusionner deux doublons en une seule marchandise. (18/12)
26. **Déplacer une saisie** vers un autre lot, ou changer son type (achat, vente…), via le bouton Corriger. (18/12)
27. **Revenir sur la clôture** : rouvrir une soirée clôturée, ou changer les choix de stock (reporté ou perdu, qui le garde en soute). Réservé Trésorier et plus. (18/12)
28. **Renommer une soirée.** (18/12)
29. **Rappel des dettes restantes** : bandeau à l'ouverture de l'app ("Tu dois encore 75 333 aUEC à Kestrel"), et badge "reste à régler" sur les soirées clôturées concernées, dans l'Historique. Idée d'un testeur, validée par Alex. (18/12)
30. **Ramener du stock reporté dans la soirée** : un bouton "Ramener dans cette soirée" sur chaque lot de l'encadré Stock reporté. Quand celui qui le garde en soute s'inscrit à une soirée, l'app lui propose de le ramener (sans le faire d'office). Aujourd'hui, le lot ne revient que si on choisit "Vente" puis ce lot. Idée d'un testeur. (18/12)
31. **Quantité du stock reporté** : afficher la quantité restante (et le coût moyen) dans l'encadré Stock reporté et dans la liste de choix de la vente. Idée d'un testeur. (18/12)
32. **Donner du volume aux vignettes** : aujourd'hui elles sont plates. Lecture retenue : les 4 grosses touches Achat/Vente/Perte/Butin et les encadrés (Lots, Saisies…). Ombre portée en couches, liseré clair en haut comme un panneau de cockpit éclairé, léger dégradé, et une touche qui "s'enfonce" quand on clique. Garder la lisibilité et le style DAWNFALL. Retenu le 18/12 : style C (rétroéclairé) pour les 4 touches, style A (cockpit) pour les encadrés, voir poc/. Animations : survol (monte, s'éclaire), appui (s'enfonce), relâche, 100 à 150 ms, réduites si l'appareil le demande. (18/12)
33. **Logo DAWNFALL en fond** : style C retenu le 18/12 (halo en couleur en haut de page, derrière le titre et les touches, qui s'efface vers le bas). Atténuer sur téléphone pour garder "Ouverte par…" et "Clôturer" lisibles. Les encadrés restent opaques. POC : poc/fond-c.css, logo copié dans docs/img/logo-dawnfall.png. (18/12)

Propositions de Claude (revue des écrans du 18/12, validées par Alex)
15. **Bug d'affichage confirmé** : le bouton "Annuler la saisie" a un texte rouge sur fond orange, illisible. Lié au point 10.
16. **Menu sur téléphone** : "Journal" est coupé et "Membres" est caché hors de l'écran. Mettre une barre d'onglets en bas de l'écran.
17. **Fenêtre de clôture** : le choix "Le bénéfice de sa vente ira à…" est tronqué ("Les participants de ce…"). Mettre un texte court ou les options l'une sous l'autre.
18. **Pastilles des lots** : rien ne dit que les pastilles orange désignent ceux qui partagent le bénéfice. Ajouter un libellé "Partagent le bénéfice :". Lié au point 13.
19. **Journal lisible** : remplacer "type : vente, lot : L00000012, montant : 55000" par "Vente de 10 SCU d'Atlasium pour 55 000 aUEC". Préciser aussi quelle saisie a été annulée.
20. **Bouton Corriger** (validé par Alex le 18/12) : il n'existe que "Annuler". Pour corriger un prix, il faut annuler puis ressaisir. Ajouter "Corriger", qui préremplit le formulaire.
21. **Logo** : il est chargé depuis le site dawnfall-sc.fr. Si le site change d'adresse, le logo disparaît. Le copier dans l'app (fait dans la 1.1 : docs/img/logo-dawnfall.png, il reste à brancher l'en-tête dessus). Utiliser aussi le vrai logo DAWNFALL comme icône de l'app installée sur téléphone (validé par Alex le 18/12).
22. **Messages de confirmation** : ils s'empilent au milieu, en bas, et masquent le contenu. Les placer dans un coin, et en garder un seul à la fois.
