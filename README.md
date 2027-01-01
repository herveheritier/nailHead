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

- Le plateau est une grille de `colonnes × lignes` cases. Au départ, toutes les cases sont remplies de pièces.
- Les pièces sont empilées et soumises à la gravité. Il existe jusqu'à 8 types de pièces, chacun avec une couleur et une forme propres.
- Chaque rangée qui contient des pièces affiche une flèche vers le **haut** à gauche et une flèche vers le **bas** à droite. La flèche du haut échange tout le contenu de la rangée avec la rangée juste **au-dessus** ; la flèche du bas l'échange avec la rangée juste **en dessous**. La rangée du haut ne peut pas monter, la rangée du bas ne peut pas descendre.
- Chaque colonne qui contient des pièces affiche une flèche vers la **gauche** et une flèche vers la **droite** au-dessus et au-dessous. La flèche de gauche échange la colonne avec celle juste **à gauche** ; celle de droite avec celle juste **à droite**. La colonne de gauche ne peut pas aller à gauche, celle de droite ne peut pas aller à droite.
- Les types des pièces n'ont aucune importance. Aucune pièce ne sort de la grille : les deux rangées (ou colonnes) échangent tout leur contenu, puis la gravité et les éliminations s'appliquent.
- En **Humain vs Humain** et contre la machine, il est interdit de rejouer n'importe lequel des coups déjà joués depuis la dernière élimination tant que le dernier coup n'a éliminé aucune pièce. Les boutons correspondants restent alors inactifs et portent une croix rouge. Un coup qui élimine un groupe efface la liste des coups interdits. Si plus aucun coup n'est possible, la partie se termine sans vainqueur. La machine, l'indice et la détection de fin de partie respectent cette règle. Elle ne s'applique pas en solitaire.
- Après chaque échange, toute pièce qui n'a pas de pièce juste en dessous tombe d'une case. Les passes de gravité se répètent jusqu'à ce que le plateau soit stable. Le sol arrête les pièces.
- Une fois le plateau stable, chaque groupe de **4 pièces identiques ou plus**, reliées par un bord ou par un coin (en diagonale), est éliminé.
- Avant de disparaître, chaque groupe est mis en évidence pendant un court instant : ses pièces grandissent, reçoivent un halo et un contour lumineux, et les autres pièces s'assombrissent. Le score et les particules arrivent au moment de la disparition.
- Après une élimination, les pièces restantes se tassent, puis autant de nouvelles pièces que de pièces éliminées arrivent par le haut de la grille, dans les colonnes touchées, et tombent à leur tour. Une nouvelle chute peut former un autre groupe.
- Un groupe de `n` pièces rapporte `10 × n + 5 × (n − 4)` points. La deuxième élimination d'un même coup (après une chute) est multipliée par 2, la troisième par 3, etc.
- Un plateau vidé rapporte 500 points de bonus.
- **Victoire** : éliminer toutes les pièces du plateau (bonus de 500 points). **Défaite** : plus aucun alignement n'est possible sans que le plateau ait été vidé. Le bouton **Indice** montre une flèche qui mène à une élimination.
- **Entraînement** : mode solo sans règle de coups interdits. Après chaque échange, le jeu analyse le plateau tel qu'il était avant l'échange et indique le meilleur coup qui aurait pu être joué : le coup qui rapporte plus de points que celui du joueur. Si aucun coup ne rapporte plus que celui du joueur, le jeu signale que le joueur a joué le meilleur coup. Sinon, le jeu revient au plateau d'avant l'échange et déroule le meilleur coup étape par étape : les boutons Précédent et Suivant font passer d'une étape à l'autre, avec la mise en surbrillance et les animations de chaque action (échange, chute, élimination, arrivée). Trois choix sont proposés : Garder le meilleur coup (il remplace votre coup), Rester sur mon coup, ou Revenir avant mon coup (votre coup est annulé).
- Le record est conservé dans le stockage local du navigateur.

## Paramètres

Le bouton **Paramètres** (ou **Changer de grille** en fin de partie) permet de régler avant une nouvelle partie :

| Paramètre | Valeurs |
| --- | --- |
| Colonnes | 6 à 12 |
| Lignes | 6 à 12 |
| Types de pièces | 3 à 8 (8 par défaut) |

Les réglages sont mémorisés pour la prochaine visite.

## Détails techniques

```
index.html          structure de la page et fenêtres (règles, paramètres, fin de partie)
styles.css          mise en page responsive, animations d'interface
js/engine.js        moteur : gravité, poussées, groupes, score, solveur, génération
js/sound.js         bruitages synthétisés en Web Audio (aucun fichier audio externe)
js/renderer.js      rendu WebGL : shader de formes SDF, plateau, gemmes, particules
js/app.js           interface : boucle de jeu, animations, indices, entraînement, réglages
```

- **Rendu** : un seul programme WebGL. Un shader de distance signée dessine les rectangles arrondis, cercles, losanges, triangles, étoiles, hexagones, croix et octogones. Les gemmes, le panneau, les flèches et les particules sont tous produits par ce shader. Le canvas est transparent ; le fond est en CSS.
- **Gravité** : chaque passe ne déplace que les pièces qui n'avaient pas d'appui au début de la passe. Une pièce posée sur une autre qui tombe n'est pas entraînée dans la même passe.
- **Échange de lignes et de colonnes** : la rangée (ou la colonne) échange tout son contenu avec sa voisine, puis la gravité et les éliminations s'appliquent. Chaque coup porte un axe `row` ou `col`.
- **Groupes** : le contact par un bord et le contact diagonal comptent tous les deux. Le moteur, le solveur et la génération utilisent la même règle.
- **Mise en évidence** : avant chaque élimination, une phase d'observation agrandit et illumine les pièces du groupe (halo, doubles contours) tout en assombrissant les autres pièces. La durée est réduite si le système demande moins d'animations.
- **Fin de partie** : un parcours en largeur mémoïsé explore les plateaux stables accessibles par échanges sans élimination. Il s'arrête dès qu'un échange mène à un groupe et donne la suite de coups la plus courte. La recherche est découpée en petits blocs pour ne pas bloquer l'interface ; elle est exacte et sans limite de profondeur. Hors solitaire, elle tient compte des coups interdits : aucun échange déjà joué depuis la dernière élimination ne peut être rejoué. Si plus aucun coup n'est possible, la partie se termine sans vainqueur. `deadAction(state)` décide de la suite : plateau vide = victoire, sinon défaite. La fenêtre de fin distingue victoire, défaite et absence de vainqueur.
- **Génération** : toutes les cases sont remplies. Le plateau est stable, sans groupe déjà formé, et possède au moins un coup éliminatoire immédiat : trois pièces identiques sont alignées dans la rangée 2 (colonnes 2 à 4) et une quatrième est dans la rangée 4 (colonne 3) ; échanger les rangées 3 et 4 (monter la rangée 4 ou descendre la rangée 3) amène la quatrième pièce juste sous les trois autres et forme un groupe de 4. Le reste est rempli sans jamais créer de groupe de 4 ; le remplissage revient en arrière quand aucun type ne convient à une case.
- **Bruitages** : échange, chute, arrivée de pièces, élimination (arpège plus aigu avec la chaîne), plateau vidé, indice, rotation, échange impossible, victoire et défaite sont synthétisés à la volée avec Web Audio. Le bouton haut-parleur coupe ou réactive les sons ; le choix est gardé dans le stockage local.
- **Accessibilité** : navigation au clavier dans les fenêtres et les boutons, fermeture par `Échap`, textes de remplacement sur le canvas, animations réduites si le système le demande.

Aucune dépendance n'est nécessaire pour jouer.
