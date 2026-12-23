# Spec : app de compta des soirées commerce DAWNFALL

**Version décrite : 1.4 (23/12/2026).** Ce fichier fait foi. Il est mis à jour dans la même PR que le code, à chaque version.
Historique des versions : [CHANGELOG.md](CHANGELOG.md). Spec d'origine (1.0, archivée) : [Claude Doc](https://claude.ai/artifact/MC6mQiVS6TEogU5kDaCGUw).

## 1. Objectif

L'app dit, pour chaque soirée commerce, qui doit virer combien à qui. Elle rembourse d'abord ceux qui ont avancé l'argent, puis partage le bénéfice (ou la perte) entre les participants.

1. On achète des marchandises à un endroit pour les revendre ailleurs.
2. Plusieurs acheteurs et plusieurs vendeurs par soirée. Celui qui achète n'est pas forcément celui qui vend.
3. Un achat peut se revendre en plusieurs fois, et une vente peut puiser dans plusieurs achats.
4. Les pertes sont gérées : vaisseau détruit, vol, vente sous le prix prévu.
5. Un décompte par soirée, et un solde cumulé par membre, avec compensation.

Tout le bénéfice va aux participants. Aucune part n'est prélevée pour la caisse de la corpo. Monnaie : aUEC.

## 2. Utilisateurs et droits

Connexion par Discord. Un membre du serveur Discord DAWNFALL est validé tout seul à sa première connexion. Tout autre compte demande l'accès et ne voit rien tant qu'un Trésorier ou un Admin ne l'a pas validé. Le premier compte connecté devient Admin fondateur (Alex) : personne ne peut lui retirer ce statut. Chaque membre a un pseudo, pré-rempli avec son pseudo Discord et modifiable. L'app ne demande aucun email.

Une session dure 7 jours par appareil. On peut être connecté sur plusieurs appareils en même temps (PC et téléphone).

| Action | Membre | Trésorier | Admin |
|---|---|---|---|
| Ouvrir une soirée, y participer, la renommer (si participant) | Oui | Oui | Oui |
| Ajouter un membre à la soirée (si participant) | Oui | Oui | Oui |
| Retirer un participant (avec confirmation) | Oui | Oui | Oui |
| Saisir un achat, une vente, une perte, un butin | Oui | Oui | Oui |
| Ajouter une marchandise | Oui | Oui | Oui |
| Régler le partage d'un lot | Oui | Oui | Oui |
| Clôturer une soirée (si participant, avec confirmation) | Oui | Oui | Oui |
| Corriger ou annuler une saisie | Les siennes, soirée ouverte | Oui | Oui |
| Marquer un virement réglé | S'il paie | Oui | Oui |
| Annuler un "Réglé" | S'il l'a posé ou s'il paie | Oui | Oui |
| Saisir dans une soirée clôturée, la rouvrir | Non | Oui | Oui |
| Renommer ou fusionner des marchandises | Non | Oui | Oui |
| Valider une demande d'accès, voir le solde de tous | Non | Oui | Oui |
| Purger une vieille soirée | Non | Non | Oui |
| Retirer un accès, nommer ou retirer un Trésorier ou un Admin | Non | Non | Oui |

Partout où un statut s'affiche, le survoler (PC) ou appuyer dessus (téléphone) montre ses droits. Chaque action est journalisée : qui, quand, quoi.

## 3. Règles de calcul

Deux règles coexistent. Chaque soirée garde celle avec laquelle elle a été ouverte (colonne `calcul` de l'onglet Soirees) :
- **Règle par acheteur** (soirées ouvertes depuis la 1.3, 21/12/2026) : chaque acheteur garde son stock dans le lot.
- **Lot commun** (soirées ouvertes avant la 1.3) : le stock du lot est commun, au coût moyen. Un stock reporté d'avant la 1.3 et repris plus tard garde cette règle.

### Lots

Un lot = une marchandise dans une soirée. Si 15 membres achètent de l'Atlasium dans la même soirée, il y a 1 lot et 15 achats.

### Règle par acheteur (depuis la 1.3)

1. **Chaque acheteur garde ses unités et son argent** dans le lot : quantité achetée (ou ramenée) et prix payé. Le butin va dans un lot à part (« Elespo (butin) »), dans le stock de celui qui le saisit, à coût zéro (1.4).
2. **Une vente ou une perte dit de quel stock elle vient** ("Stock de") : un acheteur du lot, ou "Commun", qui prend dans le stock de chacun au prorata de ce qui lui reste. Le champ est pré-rempli avec le vendeur s'il a du stock. On ne peut pas sortir plus que ce qui reste dans le stock choisi. Une vente sur deux stocks = deux saisies.
3. **Le coût des unités vendues rembourse leur propriétaire**, à son coût moyen à lui. Le reste de la vente est le bénéfice.
4. **Chaque vente garde son partage** (1.4) : qui touche, et combien de parts. Il se règle dans la fenêtre de vente ("Ce bénéfice va à", une case et un nombre de parts par personne) et il est enregistré avec la vente. Changer le lot, ajouter un joueur ou changer des parts plus tard ne touche pas les ventes déjà faites. Pour changer un partage, on corrige la vente. Le propriétaire du stock vendu garde toujours sa part (case cochée, non décochable).
   - Pré-remplissage : le partage de la dernière vente du lot. Un joueur arrivé dans la soirée depuis cette vente est coché d'office, avec la mention « nouveau ». Première vente : les participants présents, une part chacun. Un participant retiré n'est plus proposé.
   - Ventes saisies avant la 1.4 : `installer()` leur écrit le partage qui s'appliquait ce jour-là. Aucun chiffre ne bouge.
5. **Une perte reste à celui à qui appartenait le stock**, sauf si on coche "Partager cette perte" en la saisissant : son coût rembourse alors le propriétaire et se partage entre les personnes choisies, avec leurs parts, comme une vente.
6. **Un stock pas vendu n'est remboursé à personne** et ne compte pas dans le bénéfice : il reste à son acheteur.
7. **Résultat** = ventes − coût des unités vendues − pertes partagées. Chaque lot montre le détail par acheteur (acheté, sorti, en soute, remboursé) et la liste de ses ventes : quantité, vendeur, prix, qui est remboursé, qui touche combien (avec les parts).
8. **D'où vient le solde** (1.4) : pour chaque membre, remboursé, part du bénéfice, encaissé, solde (= remboursé + part − encaissé). **Net en poche** = encaissé − achats payés + solde : ce qu'il garde une fois tous les virements faits. L'écart avec sa part est le coût de son stock pas encore vendu. Un solde négatif veut dire « je dois aux autres », pas « je perds ».

Exemple (soirée du 21/12) : GhostHunter achète 46 SCU, Vapographe 66 SCU. GhostHunter vend ses 46 SCU depuis son stock : il est remboursé de son achat, et seul le bénéfice se partage. Les 66 SCU de Vapographe restent à Vapographe.

### Coût, résultat, solde (lot commun, soirées d'avant la 1.3 ; points 3 à 6 valables pour les deux règles)

1. **Coût moyen** d'un lot = total payé ÷ quantité entrée (achats + butin). Une vente consomme des unités au coût moyen. Elle ne peut pas dépasser le stock restant du lot.
2. **Résultat** = ventes − coût moyen × unités vendues − coût des unités perdues. Le stock pas encore vendu n'y compte pas.
3. **Solde** = avancé + part du résultat − encaissé. Positif : on lui doit. Négatif : il doit.
4. **Arrondi** à l'aUEC entier. Le reste d'arrondi va à celui qui a le plus de parts (au premier inscrit en cas d'égalité). La somme des soldes fait toujours zéro.
5. **Virements** : l'app compense les soldes et propose le moins de virements possible.
6. **Vue cumulée** : les soldes des soirées s'additionnent par membre. Celui qui paie marque le virement "réglé" ; il sort du solde. Un "Réglé" posé par erreur peut être annulé.

Exemple : A achète 100 SCU pour 100 000, B 50 SCU pour 60 000. C vend les 150 SCU pour 250 000. Résultat 90 000, soit 30 000 chacun. Soldes : A +130 000, B +90 000, C −220 000. Virements : C vire 130 000 à A et 90 000 à B.

### Partage du résultat (lot commun, soirées d'avant la 1.3)

Règle par acheteur : voir plus haut, le partage est sur chaque vente. Les pastilles et la "Règle de partage" du lot ne s'affichent plus pour ces lots (1.4).

1. Le partage se fait par lot, entre les personnes cochées sur ce lot.
2. À la création d'un lot, tous les participants présents sont cochés. Un participant arrivé plus tard est coché sur les nouveaux lots seulement. En l'ajoutant, on peut choisir de le cocher aussi sur les lots existants.
3. **Un acheteur reste toujours dans le partage de son lot** : on ne peut pas le décocher, ni lui mettre 0 part. Pour un stock reporté, la règle vaut seulement si le bénéfice va à la soirée d'achat ; l'acheteur d'origine est alors gardé dans le partage du lot repris.
4. Par défaut, parts égales. Un partage spécial se saisit en nombre de parts (A 2, B 1, C 1), affiché en barres avec parts, pourcentage et montant.
5. Décocher quelqu'un d'autre que soi demande une confirmation.

### Butin

Une marchandise récupérée entre en stock à coût zéro. Personne n'est remboursé. Règle par acheteur (1.4) : elle va dans un lot à part, séparé du stock acheté ; à la vente, l'app propose d'abord le lot acheté. Un butin ramené d'une soirée précédente retourne dans un lot butin. Lot commun : il fait baisser le coût moyen du lot.

### Clôture et stock invendu

**Règle par acheteur.** À la clôture, l'app note ce que chacun garde ("Vapographe garde 66 SCU"). Pour chaque lot, on choisit : "Chacun garde son stock" (par défaut) ou "Compter le stock comme perdu". Une perte reste à chacun, sauf "Partager cette perte entre les présents" (1.4 : une part chacun). Le stock gardé apparaît dans le bloc "Stock reporté" des soirées ouvertes, une ligne par propriétaire, avec :
1. **Ramener** : le propriétaire (ou un Trésorier, un Admin, un participant) choisit la quantité. Elle entre dans la soirée comme un achat du propriétaire, au coût unitaire d'origine. Le reste attend. On peut ramener plusieurs fois. Le bénéfice de sa vente va aux personnes de la soirée où il est vendu.
2. **Retirer** : le propriétaire (ou un Trésorier, un Admin) sort le stock de la liste s'il l'a vendu ou gardé hors soirée. Aucun solde ne change.
Les deux restent visibles dans les saisies de la soirée d'origine ("Sortie de stock") et s'annulent depuis là (annuler un ramener annule aussi l'entrée dans l'autre soirée). Quand le propriétaire s'inscrit à une soirée, l'app lui propose de tout ramener.

**Lot commun (avant la 1.3).** À la clôture, pour chaque lot avec du stock, on choisit : report (avec qui le garde en soute) ou perte. En cas de report, on choisit qui touchera le bénéfice de sa vente : "Ceux de cette soirée" (soirée d'achat) ou "Ceux de la soirée où il sera vendu". Dans les deux cas, les acheteurs d'origine sont remboursés en premier. Le stock reporté apparaît dans la soirée suivante avec sa quantité et son coût, et un bouton "Ramener dans cette soirée". Quand celui qui le garde s'inscrit à une soirée, l'app lui propose de le ramener.

### Retrait d'un participant

Ses saisies restent dans les chiffres. Il est toujours remboursé de ce qu'il a avancé. Un choix dit si sa part de bénéfice est redistribuée aux autres ou non. Il garde sa part sur les lots dont il est acheteur.

### Corrections

1. **Corriger une saisie** : tout peut changer, y compris le type (achat, vente, perte, butin), la marchandise ou le lot, le stock d'origine et les bénéficiaires. L'ancienne ligne est annulée, la nouvelle lui est liée. Un report de stock ne se corrige pas : on l'annule.
2. **Rouvrir une soirée clôturée** (Trésorier, Admin) : les pertes automatiques de la clôture sont annulées, on corrige, puis on reclôture avec d'autres choix. Impossible si son stock reporté a déjà été repris, ramené ou retiré ailleurs (il faut d'abord l'annuler).
3. **Renommer ou fusionner des marchandises** : la fusion déplace tous les lots vers la marchandise gardée. Les deux doivent avoir la même unité. L'ancien nom devient un autre nom de la marchandise gardée.
4. **Renommer une soirée.**

### Purge

Un Admin peut effacer une vieille soirée seulement si elle est clôturée, sans virement restant et sans stock reporté en attente. Les soldes ne changent pas. L'Historique ne propose le bouton que pour ces soirées.

## 4. Écrans

L'app marche sur PC (deuxième écran en jeu) et sur téléphone. Sur téléphone, la navigation est une barre d'onglets en bas.

1. **Connexion** : "Se connecter avec Discord". Au lancement, écran DAWNFALL (logo, "Compta", barre discrète) jusqu'à l'arrivée des données. Si l'appareil ne joint pas le serveur, l'app réessaie une fois toute seule, puis affiche "Ton appareil n'arrive pas à joindre le serveur de l'app" avec les pistes (autre réseau, VPN ou bloqueur, réglages iPhone, ouvrir hors de Discord) et "Réessayer".
2. **Soirées** (accueil) : les soirées ouvertes, avec "Ouvrir une soirée". Un bandeau rappelle les virements que je dois encore.
3. **Soirée** : retour aux soirées, Renommer, Clôturer (ou Rouvrir). Quatre grosses touches : Achat, Vente, Perte, Butin. Bénéfice de la soirée et ma part. Participants, avec "Ajouter un membre". Lots : lot commun avec "Partagent le bénéfice :" et pastilles par personne (acheteurs verrouillés) ; règle par acheteur : "Détail par acheteur" et "Ventes de ce lot" dépliables, sans pastilles. À côté de ma part : mon net en poche. Sous les virements : "D'où viennent ces montants". Notes de la soirée : chacun ajoute une ligne, signée et datée (participants, Trésoriers, Admins). Stock reporté, une ligne par propriétaire avec Ramener et Retirer. Qui vire combien à qui, avec Réglé et "Pas réglé en fait". Saisies : filtre Toutes / Mes saisies, recherche, Corriger, Annuler. Chaque encadré a un bandeau d'en-tête (filet orange, compteur à droite). Un clic sur le bandeau (ou sur sa flèche, au clavier) replie ou rouvre l'encadré ; replié, le compteur reste visible ; l'état est gardé sur l'appareil. Sur PC, Lots, Saisies et Stock reporté défilent à l'intérieur, titre collé en haut. Sur téléphone, les saisies s'arrêtent à 10, puis "Voir plus". À la clôture, "Même choix pour tous les lots".
4. **Saisie** : marchandise (liste du catalogue, FR ou EN), quantité, prix en total ou par unité (bascule et unité écrite dans le champ), qui a payé ou encaissé, lieu facultatif. Pour une vente, choix du lot avec son stock. Règle par acheteur : "Stock de" (vente, perte ; caché s'il n'y a qu'un propriétaire), "Ce bénéfice va à" avec les parts (vente), "Partager cette perte" (perte).
   - Achat : encadré en haut, "Déclare seulement ce qui est chargé en soute."
   - Vente courte : lot, quantité, prix, puis une ligne "Encaissé par toi, ton stock, partagé à 4" avec Modifier, qui déplie le reste. "Tout vendre" remplit la quantité avec le stock choisi. Un aperçu dit qui est remboursé et qui touche combien.
   - Prix suggéré : le dernier prix unitaire de la soirée pour cette marchandise et ce type (celui du même lieu d'abord), en mode "Par unité", marqué "suggéré". Il ne remplace jamais un prix tapé.
   - Alerte prix : si le prix unitaire s'écarte de plus de 30 % de la médiane des 5 dernières saisies (même marchandise, même type, toutes soirées), l'app demande de vérifier ; on appuie encore pour enregistrer. Calcul dans la page, sans appel au serveur. Pas d'alerte sans historique.
5. **Mon solde** : ce que je dois et ce qu'on me doit, toutes soirées confondues. Trésoriers et Admins voient tout le monde.
6. **Historique** : soirées passées, badge "Reste à régler", bouton Purger (Admin).
7. **Journal** : chaque action en phrase lisible, avec auteur et heure, groupée par jour.
8. **Gestion** (Trésorier, Admin) : demandes d'accès, membres et statuts, marchandises (renommer, fusionner). En bas, "Temps de réponse" : les 200 derniers appels mesurés sur cet appareil (médiane, lent, échecs), avec Copier et Effacer.
9. **Aide** : bulles d'explication sur les éléments principaux, et une visite guidée au premier passage, relançable avec le bouton "?".

Sur téléphone, les tableaux (soldes, historique, membres, marchandises, journal) s'affichent en cartes, une par ligne.

Montants rapides : l'app comprend "1.7M", "250k", "1 761 000". Bouton "Copier le récap" pour Discord. App installable sur l'écran d'accueil, avec le logo DAWNFALL comme icône.

### Catalogue des marchandises

La liste de choix vient de la base de la corpo : Sheet "DATA BASE", onglet Marchandise, colonne A = nom anglais, colonne B = nom français. L'onglet "Catalogue" du Sheet de compta la recopie par une formule IMPORTRANGE ; le script le lit et l'envoie à la page. Les deux noms désignent la même marchandise (recherche sans accents ni majuscules). Si l'onglet est vide, la page utilise la liste de secours du code (`docs/marchandises.js`). On peut toujours taper une marchandise absente du catalogue : l'app la crée et alerte si le nom ressemble à un existant.

## 5. Style

Identité du [site DAWNFALL](https://dawnfall-sc.fr/) : fond #0D0F12, orange #E85D1A, texte #E8EAED, texte secondaire #8B9299, bordures #2E343C, titres Rajdhani, texte Inter, coins 4 px. Logo en halo derrière le haut de page (atténué sur téléphone). Touches en relief "rétroéclairé", encadrés en relief discret. Animations courtes (100 à 150 ms) au survol, à l'appui et au relâchement ; aucune animation si l'appareil demande à les réduire.

## 6. Architecture

1. **Page web** sur GitHub Pages (dépôt AlexMic1/dawnfall-compta, dossier `docs/`).
2. **Apps Script** rattaché au Sheet, sur le compte Google de la corpo, déployé en "exécuter en tant que moi" et limité à ce seul fichier. Il vérifie la session, applique les droits, fait tous les calculs, lit et écrit le Sheet.
3. **Google Sheet** privé : Membres, Marchandises, Soirees, Participants, Lots, Concernes, Mouvements, Virements, Journal, plus Catalogue (lecture seule). À côté de chaque identifiant, le script écrit le pseudo ou le nom de la marchandise, pour qu'on puisse lire le Sheet.
4. **Connexion Discord** via une application OAuth (pas un bot). Le secret est dans les propriétés du script, jamais dans le dépôt.

Mise en service et mise à jour du script : [DEPLOIEMENT.md](DEPLOIEMENT.md). Évolutions à venir : [BACKLOG.md](BACKLOG.md).

## 7. Fiabilité et sécurité

1. Une écriture à la fois (verrou). Le serveur revérifie tout avant d'écrire : droits, soirée ouverte, stock suffisant.
2. Chaque saisie porte un identifiant unique : un double clic ne crée pas deux lignes.
3. Rien ne s'efface, sauf la purge : annuler marque la ligne "annulée", elle reste au journal.
4. **Affichage immédiat** : une nouvelle saisie apparaît tout de suite, marquée "envoi…", puis se confirme. Les envois partent un par un, dans l'ordre. En cas d'échec, la ligne reste avec "Réessayer" (et "Modifier" si le serveur a refusé). Une coupure réseau ne propose pas "Modifier" : la saisie a pu arriver, et "Réessayer" ne crée pas de doublon grâce à son identifiant. Quitter la page avec un envoi en cours déclenche un avertissement. Les corrections restent bloquantes (on attend la réponse).
5. La page recharge après chaque action, et toutes les 30 secondes si l'onglet est affiché, sauf pendant un envoi.
6. **Réactivité (1.3)** : le script lit chaque onglet en un seul appel et garde la base 2 minutes en cache. Chaque écriture change la "génération" du cache : on ne relit jamais une base périmée après une saisie. Une modification faite **à la main dans le Sheet** apparaît dans l'app au plus 2 minutes après. Le script n'écrit que les lignes qui changent. La réponse ne renvoie le catalogue que s'il a changé, et le journal seulement sur l'écran Journal. Le temps passé dans le script s'affiche dans Gestion > Temps de réponse.
7. **Bouton occupé** : si une action dure plus de 300 ms, une roue apparaît dans le bouton cliqué, qui ne réagit plus jusqu'à la réponse. Une fenêtre de confirmation reste ouverte jusqu'à la fin de l'action.
8. Retirer l'accès à un membre bloque sa connexion mais garde ses lignes et son solde.
9. Tout texte qui commence par = + − ou @ est neutralisé avant d'être écrit dans le Sheet.
10. Sauvegarde : l'historique des versions du Google Sheet. Il n'y a pas de copie automatique, car le script n'a accès qu'à ce fichier.
11. Risques restants : vol du compte Google corpo (à protéger par la validation en deux étapes), erreur dans le code (couverte par les tests automatiques, la simulation de soirées aléatoires et le test rapide `npm run rapide`).

## 8. Hors périmètre

1. Frais annexes : carburant, réparations, location, taxes.
2. Notifications Discord.
3. Prélèvement pour une caisse de la corpo.
4. Statistiques et export CSV.
