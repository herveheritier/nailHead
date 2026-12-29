# Cascade

Jeu de réflexion sur plateau, rendu en **WebGL 1.0** avec du JavaScript natif. Le projet n'utilise aucune bibliothèque, aucun cadre et aucune ressource externe : ni image, ni police, ni CDN.

## Lancer le jeu

Le plus simple : ouvrir `index.html` dans un navigateur récent.

Pour passer par un petit serveur local :

```bash
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

Le jeu fonctionne aussi avec `npm start` (même serveur Python).

## Règles

- Le plateau est une grille de `colonnes × lignes` cases. Au départ, toute la grille est remplie de pièces sauf une seule case libre, dans la rangée du haut (colonne `cols − 2`), marges comprises.
- Les pièces sont empilées et soumises à la gravité. Il existe jusqu'à 8 types de pièces, chacun avec une couleur et une forme propres.
- Chaque ligne qui contient des pièces affiche une flèche à gauche et une à droite. Le paramètre **Façon de pousser une ligne** propose deux modes :
  - **Pièces adjacentes** (par défaut) : une pression sur la flèche **de droite** pousse vers la **gauche** le bloc de pièces adjacentes le plus proche de la droite ; une pression sur la flèche **de gauche** pousse vers la **droite** le bloc le plus proche de la gauche. Seul ce bloc, fait de pièces qui se touchent par un bord, glisse d'une case ; les autres pièces de la ligne restent en place, même si elles sont séparées par un vide ;
  - **Toute la ligne** : toutes les pièces de la ligne glissent ensemble d'une case dans le même sens.
  - Les types des pièces n'ont aucune importance. Une flèche est active si la ligne peut avancer ou si une pièce de tête peut sortir de la grille.
- Quand la pièce de tête poussée dépasse le bord de la grille (celle du bloc adjacent ou celle de toute la ligne selon le mode), elle en sort et est replacée dans une case libre de la rangée du haut, choisie au hasard. Si la rangée du haut est pleine, la pièce reprend la case libérée par le glissement, à l'autre bout de sa ligne : le bloc (ou la ligne entière) tourne d'une case. Ainsi, toute ligne qui contient au moins une pièce peut toujours être poussée des deux côtés. Son trajet est animé : sortie latérale, remontée le long du bord, traversée du haut du plateau, puis pose dans la case choisie.
- Après chaque poussée, toute pièce qui n'a pas de pièce juste en dessous tombe d'une case. Les passes de gravité se répètent jusqu'à ce que le plateau soit stable. Le sol arrête les pièces.
- Une fois le plateau stable, chaque groupe de **4 pièces identiques ou plus**, reliées par un bord, est éliminé. Par défaut, deux pièces identiques qui se touchent par un coin (en diagonale) font aussi partie du même groupe ; le paramètre **Inclure les contacts en diagonale** permet de les exclure.
- Avant de disparaître, chaque groupe est mis en évidence pendant un court instant : ses pièces grandissent, reçoivent un halo et un contour lumineux, et les autres pièces s'assombrissent. Le score et les particules arrivent au moment de la disparition.
- Après une élimination, les pièces restantes se tassent, puis autant de nouvelles pièces que de pièces éliminées arrivent par le haut de la grille, dans les colonnes touchées, et tombent à leur tour. Une nouvelle chute peut former un autre groupe.
- Un groupe de `n` pièces rapporte `10 × n + 5 × (n − 4)` points. La deuxième élimination d'un même coup (après une chute) est multipliée par 2, la troisième par 3, etc.
- Un plateau vidé rapporte 500 points de bonus.
- Quand aucune suite de poussées ne peut plus mener à une élimination, un **rechargement** garde les pièces présentes et fait arriver de nouvelles pièces dans les cases libres de la **rangée du haut**, dans les colonnes actives, par vagues, jusqu'à ce que toutes les cases actives soient remplies : le plateau est de nouveau plein. Les types des nouvelles pièces sont choisis pour ne pas former de groupe de 4 ; s'il n'existe pas de remplissage sans groupe, les groupes formés sont éliminés comme après une poussée et le remplissage continue. Après chaque vague, les nouvelles pièces tombent par gravité. Si le plateau est déjà plein, le rechargement est impossible. Chaque rechargement utilisé est décompté : la partie en accorde **3**.
- **Victoire** : éliminer toutes les pièces du plateau (bonus de 500 points). **Défaite** : plus aucun alignement n'est possible et les 3 rechargements sont épuisés (ou aucune nouvelle pièce ne peut arriver sur la ligne du haut) sans que le plateau ait été vidé. Le bouton **Indice** montre une flèche qui mène à une élimination en tenant compte du mode de poussée.
- Le record est conservé dans le stockage local du navigateur.

## Paramètres

Le bouton **Paramètres** (ou **Changer de grille** en fin de partie) permet de régler avant une nouvelle partie :

| Paramètre | Valeurs |
| --- | --- |
| Colonnes | 6 à 12 |
| Lignes | 6 à 12 |
| Vides à gauche | 0 à 4 |
| Vides à droite | 0 à 4 |
| Types de pièces | 3 à 8 (8 par défaut) |
| Inclure les contacts en diagonale | coché par défaut ; décoché, seul le contact par un bord compte |
| Façon de pousser une ligne | Pièces adjacentes (par défaut) ou Toute la ligne |

Il faut au moins 3 colonnes actives entre les deux zones vides. Les réglages sont mémorisés pour la prochaine visite.

## Détails techniques

```
index.html          structure de la page et fenêtres (règles, paramètres, fin de partie)
styles.css          mise en page responsive, animations d'interface
js/engine.js        moteur : gravité, poussées, groupes, score, solveur, génération
js/renderer.js      rendu WebGL : shader de formes SDF, plateau, gemmes, particules
js/app.js           interface : boucle de jeu, animations, indices, réglages
```

- **Rendu** : un seul programme WebGL. Un shader de distance signée dessine les rectangles arrondis, cercles, losanges, triangles, étoiles, hexagones, croix et octogones. Les gemmes, le panneau, les flèches et les particules sont tous produits par ce shader. Le canvas est transparent ; le fond est en CSS.
- **Gravité** : chaque passe ne déplace que les pièces qui n'avaient pas d'appui au début de la passe. Une pièce posée sur une autre qui tombe n'est pas entraînée dans la même passe.
- **Poussée** : le paramètre `pushMode` vaut `'adjacent'` par défaut ou `'row'`. En mode adjacent, seul le bloc de pièces adjacentes le plus proche du côté poussé glisse d'une case ; les autres blocs de la ligne restent en place. En mode ligne, toutes les pièces de la ligne glissent ensemble d'une case. La pièce de tête sort de la grille si elle atteint le bord, et rejoint une case libre de la rangée du haut. Le tirage de cette case dépend de la graine de la partie et de l'état du plateau : il est aléatoire pour le joueur, mais reproductible pour que le solveur simule exactement la même partie. Si la rangée du haut est pleine, la pièce reprend la case libérée dans sa propre ligne (le bloc ou la ligne tourne d'une case), donc toute ligne avec des pièces reste poussable.
- **Groupes** : le contact par un bord compte toujours ; le contact diagonal est pris en compte sauf si le paramètre `diagonal` vaut `false`. Le moteur, le solveur et la génération utilisent le même réglage.
- **Mise en évidence** : avant chaque élimination, une phase d'observation agrandit et illumine les pièces du groupe (halo, doubles contours) tout en assombrissant les autres pièces. La durée est réduite si le système demande moins d'animations.
- **Rechargement** : la partie accorde 3 rechargements (`refillsLeft`, `MAX_REFILLS`) et `boardCapacity(state)` donne le nombre de cases des colonnes actives. Quand la recherche ne trouve plus aucune élimination, `refill(state)` garde les pièces du plateau et ajoute des pièces dans les cases libres de la rangée du haut, dans les colonnes actives, par vagues, jusqu'à ce que le plateau soit plein. Un plan de remplissage (`planFill`) choisit à l'avance le type de chaque case libre sans former de groupe de 4, avec retour arrière et les `typeCount` types de la partie ; chaque vague suit ce plan et produit un événement `spawn`, puis la gravité est appliquée (`fall`). S'il n'existe aucun plan sans groupe, un repli rare choisit les types au random et applique les éliminations (`remove`) comme après une poussée, puis recalcule le plan. Si le plateau est déjà plein, `refill` rend la main sans modifier le plateau (`winnable: false`). L'interface anime les vagues puis relance l'analyse.
- **Fin de partie** : un parcours en largeur mémoïsé explore les plateaux stables accessibles par poussées sans élimination, replacement en haut compris, en tenant compte de `pushMode`. Il s'arrête dès qu'une poussée mène à un groupe et donne la suite de coups la plus courte. La recherche est découpée en petits blocs pour ne pas bloquer l'interface ; elle est exacte et sans limite de profondeur. `deadAction(state)` décide de la suite : plateau vide = victoire ; sinon rechargement s'il en reste, défaite sinon. Le HUD affiche les rechargements restants et la fenêtre de fin distingue victoire et défaite.
- **Génération** : toute la grille est remplie au départ sauf une case libre dans la rangée du haut (colonne `cols − 2`). Le plateau est stable, sans groupe déjà formé, et possède au moins un coup éliminatoire immédiat : trois pièces identiques entourent la case libre et une quatrième pièce du même type est au bord gauche de la rangée du bas. Pousser la rangée du bas vers la gauche fait sortir cette pièce de gauche : elle est replacée dans la seule case libre du haut, contre les trois autres, et forme un groupe de 4. Le reste est rempli sans jamais créer de groupe de 4 ; le remplissage revient en arrière quand aucun type ne convient à une case.
- **Accessibilité** : navigation au clavier dans les fenêtres et les boutons, fermeture par `Échap`, textes de remplacement sur le canvas, animations réduites si le système le demande.

Aucune dépendance n'est nécessaire pour jouer.
