# Cascade

Jeu de réflexion sur plateau, rendu en **WebGL 1.0** avec du JavaScript natif. Le projet n'utilise aucune bibliothèque, aucun cadre et aucune ressource externe : ni image, ni police, ni CDN.

Jouer en ligne : <https://herveheritier.github.io/nailHead/>

## Lancer le jeu

Le plus simple : ouvrir `index.html` dans un navigateur récent.

Pour passer par un petit serveur local :

```bash
python3 -m http.server 8080
# puis ouvrir http://localhost:8080
```

Le jeu fonctionne aussi avec `npm start` (même serveur Python).

## Règles

- Le plateau est une grille de `colonnes × lignes` cases. Au départ, toute la grille est remplie de pièces sauf une seule case libre, dans la rangée du haut (colonne `cols − 2`), marges comprises. En mode **Mixte**, toutes les cases sont remplies au départ.
- Les pièces sont empilées et soumises à la gravité. Il existe jusqu'à 8 types de pièces, chacun avec une couleur et une forme propres.
- Trois modes de jeu sont proposés dans **Paramètres** :
  - **Glissement (par défaut)** : chaque rangée qui contient des pièces affiche une flèche à gauche et une à droite. Une pression sur la flèche **de droite** fait glisser toute la rangée d'une case vers la **gauche** ; une pression sur la flèche **de gauche** la fait glisser d'une case vers la **droite**.
  - **Échange** : chaque rangée qui contient des pièces affiche une flèche vers le **haut** à gauche et une flèche vers le **bas** à droite. La flèche du haut échange tout le contenu de la rangée avec la rangée juste **au-dessus** ; la flèche du bas l'échange avec la rangée juste **en dessous**. La rangée du haut ne peut pas monter, la rangée du bas ne peut pas descendre.
  - **Mixte** : comme le mode Échange pour les rangées (flèches haut / bas à gauche et à droite), plus l'échange de deux **colonnes** voisines : chaque colonne affiche une flèche vers la **gauche** et une vers la **droite** au-dessus et au-dessous. La flèche de gauche échange la colonne avec celle juste à gauche ; celle de droite avec celle juste à droite. La colonne de gauche ne peut pas aller à gauche, celle de droite ne peut pas aller à droite.
  Les types des pièces n'ont aucune importance. En mode Glissement, une flèche est active si la ligne peut avancer ou si une pièce de tête peut sortir de la grille.
- En mode Glissement, quand la pièce de tête poussée dépasse le bord de la grille, elle en sort et est replacée dans une case libre de la rangée du haut, choisie au hasard. Si la rangée du haut est pleine, la pièce reprend la case libérée par le glissement, à l'autre bout de sa ligne : la ligne tourne d'une case. Ainsi, toute ligne qui contient au moins une pièce peut toujours être poussée des deux côtés. Son trajet est animé : sortie latérale, remontée le long du bord, traversée du haut du plateau, puis pose dans la case choisie. En modes Échange et Mixte, aucune pièce ne sort de la grille.
- Après chaque poussée, toute pièce qui n'a pas de pièce juste en dessous tombe d'une case. Les passes de gravité se répètent jusqu'à ce que le plateau soit stable. Le sol arrête les pièces.
- Une fois le plateau stable, chaque groupe de **4 pièces identiques ou plus**, reliées par un bord ou par un coin (en diagonale), est éliminé.
- Avant de disparaître, chaque groupe est mis en évidence pendant un court instant : ses pièces grandissent, reçoivent un halo et un contour lumineux, et les autres pièces s'assombrissent. Le score et les particules arrivent au moment de la disparition.
- Après une élimination, les pièces restantes se tassent, puis autant de nouvelles pièces que de pièces éliminées arrivent par le haut de la grille, dans les colonnes touchées, et tombent à leur tour. Une nouvelle chute peut former un autre groupe.
- Un groupe de `n` pièces rapporte `10 × n + 5 × (n − 4)` points. La deuxième élimination d'un même coup (après une chute) est multipliée par 2, la troisième par 3, etc.
- Un plateau vidé rapporte 500 points de bonus.
- **Victoire** : éliminer toutes les pièces du plateau (bonus de 500 points). **Défaite** : plus aucun alignement n'est possible sans que le plateau ait été vidé. Le bouton **Indice** montre une flèche qui mène à une élimination.
- Le record est conservé dans le stockage local du navigateur.

## Paramètres

Le bouton **Paramètres** (ou **Changer de grille** en fin de partie) permet de régler avant une nouvelle partie :

| Paramètre | Valeurs |
| --- | --- |
| Colonnes | 6 à 12 |
| Lignes | 6 à 12 |
| Types de pièces | 3 à 8 (8 par défaut) |
| Mode de jeu | Glissement (gauche / droite), Échange (haut / bas) ou Mixte (lignes et colonnes) |

Les réglages sont mémorisés pour la prochaine visite.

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
- **Poussée** : en mode Glissement, toutes les pièces de la ligne glissent ensemble d'une case. La pièce de tête sort de la grille si elle atteint le bord, et rejoint une case libre de la rangée du haut. Le tirage de cette case dépend de la graine de la partie et de l'état du plateau : il est aléatoire pour le joueur, mais reproductible pour que le solveur simule exactement la même partie. Si la rangée du haut est pleine, la pièce reprend la case libérée dans sa propre ligne (la ligne tourne d'une case), donc toute ligne avec des pièces reste poussable. En modes Échange et Mixte, la rangée (ou, en mode Mixte, la colonne) échange tout son contenu avec sa voisine, puis la gravité et les éliminations s'appliquent. Le solveur et la génération gèrent les trois modes ; en mode Mixte, chaque coup porte un axe `row` ou `col`.
- **Groupes** : le contact par un bord et le contact diagonal comptent tous les deux. Le moteur, le solveur et la génération utilisent la même règle.
- **Mise en évidence** : avant chaque élimination, une phase d'observation agrandit et illumine les pièces du groupe (halo, doubles contours) tout en assombrissant les autres pièces. La durée est réduite si le système demande moins d'animations.
- **Fin de partie** : un parcours en largeur mémoïsé explore les plateaux stables accessibles par poussées sans élimination, replacement en haut compris. Il s'arrête dès qu'une poussée mène à un groupe et donne la suite de coups la plus courte. La recherche est découpée en petits blocs pour ne pas bloquer l'interface ; elle est exacte et sans limite de profondeur. `deadAction(state)` décide de la suite : plateau vide = victoire, sinon défaite. La fenêtre de fin distingue victoire et défaite.
- **Génération** : en modes Glissement et Échange, toute la grille est remplie au départ sauf une case libre dans la rangée du haut (colonne `cols − 2`) ; en mode Mixte, toutes les cases sont remplies. Le plateau est stable, sans groupe déjà formé, et possède au moins un coup éliminatoire immédiat. En mode Glissement : trois pièces identiques entourent la case libre et une quatrième pièce du même type est au bord gauche de la rangée du bas ; pousser la rangée du bas vers la gauche fait sortir cette pièce de gauche : elle est replacée dans la seule case libre du haut, contre les trois autres, et forme un groupe de 4. En modes Échange et Mixte : trois pièces identiques sont alignées dans la rangée 2 (colonnes 2 à 4) et une quatrième est dans la rangée 4 (colonne 3) ; échanger les rangées 3 et 4 (monter la rangée 4 ou descendre la rangée 3) amène la quatrième pièce juste sous les trois autres et forme un groupe de 4. Le reste est rempli sans jamais créer de groupe de 4 ; le remplissage revient en arrière quand aucun type ne convient à une case.
- **Accessibilité** : navigation au clavier dans les fenêtres et les boutons, fermeture par `Échap`, textes de remplacement sur le canvas, animations réduites si le système le demande.

Aucune dépendance n'est nécessaire pour jouer.
