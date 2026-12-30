/*
 * Cascade — moteur de jeu (sans dépendance).
 *
 * Grille : grid[r][c], r = 0 en haut, r = rows - 1 en bas (sol).
 * Une pièce est un objet { id, type }. Une case vide vaut null.
 *
 * Règles :
 *  - une poussée fait glisser toute la ligne d'une case vers le côté opposé ;
 *  - la pièce qui arrive au bord sort de la grille : elle est replacée dans
 *    une case libre de la rangée du haut, choisie au hasard (tirage
 *    reproductible à partir de la graine de la partie pour que le solveur
 *    suive exactement la même partie) ;
 *  - la gravité fait descendre d'une case, à chaque passe, toute pièce
 *    qui n'a pas de pièce juste en dessous ; le sol arrête la chute ;
 *  - dès que la grille est stable, tout groupe de 4 pièces identiques ou
 *    plus est éliminé (contact par un bord ou par un coin) ; la gravité
 *    reprend ensuite.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CascadeEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EMPTY = 255;

  const TYPE_DEFS = [
    { id: 0, name: 'Rubis', color: '#ff4d6d', shape: 'diamond' },
    { id: 1, name: 'Saphir', color: '#4f8cff', shape: 'circle' },
    { id: 2, name: 'Émeraude', color: '#35d07f', shape: 'square' },
    { id: 3, name: 'Ambre', color: '#ffb224', shape: 'triangle' },
    { id: 4, name: 'Améthyste', color: '#b477ff', shape: 'star' },
    { id: 5, name: 'Opale', color: '#35dfe0', shape: 'hexagon' },
    { id: 6, name: 'Corail', color: '#ff8a3d', shape: 'cross' },
    { id: 7, name: 'Mauve', color: '#e879f9', shape: 'octagon' }
  ];

  const LIMITS = {
    cols: { min: 6, max: 12 },
    rows: { min: 6, max: 12 },
    types: { min: 3, max: 8 }
  };

  const DEFAULT_CONFIG = Object.freeze({
    cols: 8,
    rows: 8,
    typeCount: 8,
    mode: 'row'
  });

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  function clampInt(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  /** Borne une configuration. */
  function normalizeConfig(input) {
    const src = input || {};
    const d = DEFAULT_CONFIG;
    const cols = clampInt(src.cols, LIMITS.cols.min, LIMITS.cols.max, d.cols);
    const rows = clampInt(src.rows, LIMITS.rows.min, LIMITS.rows.max, d.rows);
    const typeCount = clampInt(src.typeCount, LIMITS.types.min, LIMITS.types.max, d.typeCount);
    const mode = src.mode === 'swap' ? 'swap' : (src.mode === 'mix' ? 'mix' : 'row');
    return { cols, rows, typeCount, mode };
  }

  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function rng() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createEmptyGrid(rows, cols) {
    const grid = new Array(rows);
    for (let r = 0; r < rows; r++) grid[r] = new Array(cols).fill(null);
    return grid;
  }

  function pointsForGroup(size) {
    return size * 10 + Math.max(0, size - 4) * 5;
  }

  /* ------------------------------------------------------------------ */
  /* Gravité, groupes, poussées (état avec pièces objet)                 */
  /* ------------------------------------------------------------------ */

  /**
   * Fait tomber d'une seule case chaque pièce qui n'a pas d'appui, des
   * pièces soutenues au début de la passe. Une pièce posée sur une autre
   * qui tombe n'est donc pas entraînée dans la même passe.
   */
  function gravityStep(state) {
    const { grid, rows, cols } = state;
    const falling = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== null && grid[r + 1][c] === null) falling.push(r, c);
      }
    }
    const moves = [];
    for (let i = 0; i < falling.length; i += 2) {
      const r = falling[i];
      const c = falling[i + 1];
      const p = grid[r][c];
      grid[r + 1][c] = p;
      grid[r][c] = null;
      moves.push({ id: p.id, type: p.type, fromR: r, toR: r + 1, c });
    }
    return moves;
  }

  function isStable(state) {
    const { grid, rows, cols } = state;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== null && grid[r + 1][c] === null) return false;
      }
    }
    return true;
  }

  /**
   * Groupes connexes de même type, taille >= 4. Le contact par un bord et le
   * contact par un coin (diagonale) comptent tous les deux.
   */
  function findGroups(state, minSize) {
    const need = minSize || 4;
    const { grid, rows, cols } = state;
    const seen = new Uint8Array(rows * cols);
    const groups = [];
    const stack = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const start = r * cols + c;
        if (seen[start] || grid[r][c] === null) continue;
        const type = grid[r][c].type;
        const cells = [];
        stack.length = 0;
        stack.push(start);
        seen[start] = 1;

        while (stack.length) {
          const pos = stack.pop();
          const cr = (pos / cols) | 0;
          const cc = pos - cr * cols;
          cells.push({ r: cr, c: cc, id: grid[cr][cc].id, type });

          if (cr > 0) tryPush(pos - cols);
          if (cr < rows - 1) tryPush(pos + cols);
          if (cc > 0) tryPush(pos - 1);
          if (cc < cols - 1) tryPush(pos + 1);
          if (cr > 0 && cc > 0) tryPush(pos - cols - 1);
          if (cr > 0 && cc < cols - 1) tryPush(pos - cols + 1);
          if (cr < rows - 1 && cc > 0) tryPush(pos + cols - 1);
          if (cr < rows - 1 && cc < cols - 1) tryPush(pos + cols + 1);
        }

        function tryPush(np) {
          if (seen[np]) return;
          const nr = (np / cols) | 0;
          const nc = np - nr * cols;
          const piece = grid[nr][nc];
          if (piece !== null && piece.type === type) {
            seen[np] = 1;
            stack.push(np);
          }
        }

        if (cells.length >= need) groups.push({ type, cells });
      }
    }
    return groups;
  }

  function removeGroups(state, groups) {
    for (const group of groups) {
      for (const cell of group.cells) {
        state.grid[cell.r][cell.c] = null;
      }
    }
  }

  /** Graine déterministe du tirage des pièces ajoutées après une élimination. */
  function spawnSeed(state) {
    let h = (0x811c9dc5 ^ ((state.seed || 0) >>> 0)) >>> 0;
    h = Math.imul(h ^ ((state.nextId || 1) >>> 0), 0x01000193) >>> 0;
    h = Math.imul(h ^ (((state.moves || 0) + 1) >>> 0), 0x85ebca6b) >>> 0;
    h ^= h >>> 16;
    return (h || 1) >>> 0;
  }

  /**
   * Ajoute par le haut de la grille autant de nouvelles pièces que de pièces
   * éliminées : `columnCounts[c]` pièces dans la colonne c, dans les cases
   * libres du haut (rows 0 .. columnCounts[c] - 1). La gravité les fait
   * ensuite tomber. Un événement `spawn` est ajouté pour l'animation.
   */
  function spawnReplacements(state, columnCounts, events) {
    const cfg = state.config || {};
    const typeCount = Math.max(1, cfg.typeCount || 3);
    const rng = makeRng(spawnSeed(state));
    const pieces = [];
    const types = [];
    for (let t = 0; t < typeCount; t++) types.push(t);

    // Cases d'atterrissage des nouvelles pièces, de bas en haut.
    const cells = [];
    for (let c = 0; c < state.cols; c++) {
      const count = columnCounts[c] || 0;
      if (count <= 0) continue;
      let height = 0;
      for (let r = state.rows - 1; r >= 0 && state.grid[r][c] !== null; r--) height += 1;
      const n = Math.min(count, state.rows - height);
      for (let i = 0; i < n; i++) {
        const landR = state.rows - 1 - height - i;
        cells.push({ r: landR, spawnR: n - 1 - i, c, piece: { id: state.nextId++, type: 0 } });
      }
    }
    if (cells.length === 0) return;
    // Ordre rangée par rangée, du bas vers le haut : le remplissage trouve
    // plus vite une solution sans groupe.
    cells.sort((a, b) => (b.r - a.r) || (a.c - b.c));

    // Choisit un type pour chaque case sans former de groupe de 4, avec
    // retour arrière : une élimination n'entraîne pas de cascade infinie
    // de nouvelles pièces.
    const budget = 100000;
    let steps = 0;

    function shuffleTypes() {
      for (let k = types.length - 1; k > 0; k--) {
        const j = Math.floor(rng() * (k + 1));
        const tmp = types[k];
        types[k] = types[j];
        types[j] = tmp;
      }
    }

    function dfs(i) {
      if (i === cells.length) return true;
      if (++steps > budget) return false;
      const cell = cells[i];
      shuffleTypes();
      for (let k = 0; k < types.length; k++) {
        cell.piece.type = types[k];
        state.grid[cell.r][cell.c] = cell.piece;
        if (componentSize(state.grid, state.rows, state.cols, cell.r, cell.c) < 4 && dfs(i + 1)) {
          return true;
        }
        state.grid[cell.r][cell.c] = null;
      }
      return false;
    }

    if (!dfs(0)) {
      // Repli rare : aucun remplissage sans groupe n'a été trouvé. On
      // choisit pour chaque case le type qui forme le plus petit groupe.
      for (const cell of cells) {
        let bestType = 0;
        let bestSize = Infinity;
        for (let t = 0; t < types.length; t++) {
          cell.piece.type = t;
          state.grid[cell.r][cell.c] = cell.piece;
          const size = componentSize(state.grid, state.rows, state.cols, cell.r, cell.c);
          if (size < bestSize) {
            bestSize = size;
            bestType = t;
          }
        }
        cell.piece.type = bestType;
        state.grid[cell.r][cell.c] = cell.piece;
      }
    }

    // On remonte les pièces dans les cases libres du haut : la gravité, au
    // prochain passage, les fera tomber jusqu'à leur case d'atterrissage.
    for (const cell of cells) state.grid[cell.r][cell.c] = null;
    for (const cell of cells) {
      state.grid[cell.spawnR][cell.c] = cell.piece;
      pieces.push({ id: cell.piece.id, type: cell.piece.type, r: cell.spawnR, c: cell.c });
    }

    if (pieces.length > 0) {
      events.push({ kind: 'spawn', wave: null, pieces, source: 'removal' });
    }
  }

  /** Applique la gravité jusqu'à stabilité et ajoute les événements de chute. */
  function settleBoard(state, events) {
    let moves;
    while ((moves = gravityStep(state)).length > 0) {
      events.push({ kind: 'fall', moves });
    }
  }

  /**
   * Tire une case de replacement à partir de l'état courant. Le calcul est
   * déterministe (même plateau, même graine, même poussée donnent la même
   * case) afin que le solveur simule exactement le moteur. La graine est
   * tirée au hasard au début de chaque partie.
   */
  function hashPlacement(bytes, seed, row, dir) {
    let h = (0x811c9dc5 ^ ((seed || 0) >>> 0)) >>> 0;
    h = Math.imul(h ^ (row + 1), 0x01000193) >>> 0;
    h = Math.imul(h ^ ((dir + 2) & 7), 0x01000193) >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
  }

  /** Choisit la colonne libre de la rangée du haut, ou -1 si elle est pleine. */
  function chooseWrapColumn(topLine, emptyValue, hash) {
    const free = [];
    for (let c = 0; c < topLine.length; c++) {
      if (topLine[c] === emptyValue) free.push(c);
    }
    if (free.length === 0) return -1;
    return free[hash % free.length];
  }

  /**
   * Poussée de toute la ligne : chaque pièce glisse d'une case dans la
   * direction demandée. La pièce de tête au bord sort si `allowExit` est
   * vrai ; sinon la ligne ne bouge pas.
   * Retourne { line, moves, exitPiece, freedC } sans modifier la ligne d'origine.
   */
  function scanRowWhole(line, emptyValue, dir, allowExit) {
    const cols = line.length;
    const out = line.slice();
    const moves = [];
    let exitPiece = null;
    let freedC = -1;

    if (dir === -1) {
      const head = out[0];
      if (head !== emptyValue) {
        if (!allowExit) return { line: out, moves, exitPiece, freedC };
        exitPiece = head;
        freedC = cols - 1;
        moves.push({ piece: head, fromC: 0, toC: -1, exit: true });
      }
      for (let c = 1; c < cols; c++) out[c - 1] = out[c];
      out[cols - 1] = emptyValue;
      for (let c = 1; c < cols; c++) {
        const p = line[c];
        if (p !== emptyValue) moves.push({ piece: p, fromC: c, toC: c - 1, exit: false });
      }
    } else {
      const head = out[cols - 1];
      if (head !== emptyValue) {
        if (!allowExit) return { line: out, moves, exitPiece, freedC };
        exitPiece = head;
        freedC = 0;
        moves.push({ piece: head, fromC: cols - 1, toC: cols, exit: true });
      }
      for (let c = cols - 1; c >= 1; c--) out[c] = line[c - 1];
      out[0] = emptyValue;
      for (let c = 0; c < cols - 1; c++) {
        const p = line[c];
        if (p !== emptyValue) moves.push({ piece: p, fromC: c, toC: c + 1, exit: false });
      }
    }
    return { line: out, moves, exitPiece, freedC };
  }

  /**
   * Prépare une poussée sans modifier l'état. Toute la ligne glisse d'une
   * case. La pièce de tête qui sort est replacée dans une case libre de la
   * rangée du haut ; si la rangée du haut est pleine, elle reprend la case
   * libérée par le glissement, au bout de sa propre ligne : la ligne tourne
   * d'une case. Retourne null si aucun mouvement n'est possible.
   */
  function planRowPush(state, row, dir) {
    const { grid, cols } = state;
    const line = grid[row];
    const hash = hashPlacement(gridToBytes(state), state.seed, row, dir);
    const scan = scanRowWhole(line, null, dir, true);
    let wrap = null;

    if (scan.exitPiece !== null) {
      const wrapPiece = scan.exitPiece;
      const topLine = row === 0 ? scan.line : grid[0];
      const targetC = chooseWrapColumn(topLine, null, hash);
      const fromC = dir === -1 ? -1 : cols;
      if (targetC >= 0) {
        if (row === 0) scan.line[targetC] = wrapPiece;
        wrap = {
          piece: wrapPiece,
          id: wrapPiece.id,
          type: wrapPiece.type,
          fromC: fromC,
          toR: 0,
          toC: targetC
        };
      } else {
        // Rangée du haut pleine : la pièce reprend la case libérée dans sa
        // propre ligne.
        scan.line[scan.freedC] = wrapPiece;
        wrap = {
          piece: wrapPiece,
          id: wrapPiece.id,
          type: wrapPiece.type,
          fromC: fromC,
          toR: row,
          toC: scan.freedC
        };
      }
    }

    if (scan.moves.length === 0) return null;
    return { line: scan.line, moves: scan.moves, wrap };
  }

  function formatMove(move, line) {
    return { id: move.piece.id, type: move.piece.type, from: move.fromC, to: move.toC, exit: !!move.exit };
  }

  function applyRowPlan(state, row, plan) {
    state.grid[row] = plan.line;
    if (plan.wrap && row !== 0 && plan.wrap.toR === 0) {
      state.grid[0][plan.wrap.toC] = plan.wrap.piece;
    }
  }

  /**
   * Mode de poussée :
   *  - 'row'  : chaque rangée glisse d'une case vers la gauche ou la droite ;
   *  - 'swap' : chaque rangée échange son contenu avec la rangée voisine,
   *             au-dessus (dir = -1) ou en dessous (dir = +1) ;
   *  - 'mix'  : chaque rangée échange avec la rangée voisine et chaque
   *             colonne échange avec la colonne voisine. L'axe est alors
   *             précisé par `axis` ('row' ou 'col').
   */
  function axisMode(state) {
    const m = state && state.config && state.config.mode;
    return m === 'swap' || m === 'mix' ? m : 'row';
  }

  /** Vrai si la rangée contient au moins une pièce. */
  function rowHasPieces(grid, row, cols) {
    for (let c = 0; c < cols; c++) if (grid[row][c] !== null) return true;
    return false;
  }

  /**
   * Mode échange : renvoie l'indice de la rangée voisine avec laquelle la
   * rangée `row` peut échanger son contenu (row - 1 pour dir = -1, row + 1
   * pour dir = +1), ou -1 si le mouvement est impossible (bord de la grille
   * ou rangée vide).
   */
  function swapNeighbor(state, row, dir) {
    if (row < 0 || row >= state.rows || (dir !== -1 && dir !== 1)) return -1;
    if (!rowHasPieces(state.grid, row, state.cols)) return -1;
    const other = row + dir;
    if (other < 0 || other >= state.rows) return -1;
    return other;
  }

  /** Échange tout le contenu de deux rangées. */
  function swapRows(state, row, other) {
    const tmp = state.grid[row];
    state.grid[row] = state.grid[other];
    state.grid[other] = tmp;
  }

  /** Vrai si la colonne contient au moins une pièce. */
  function colHasPieces(grid, rows, col) {
    for (let r = 0; r < rows; r++) if (grid[r][col] !== null) return true;
    return false;
  }

  /**
   * Mode mixte : renvoie l'indice de la colonne voisine avec laquelle la
   * colonne `col` peut échanger son contenu (col - 1 pour dir = -1, col + 1
   * pour dir = +1), ou -1 si le mouvement est impossible (bord de la grille
   * ou colonne vide).
   */
  function swapNeighborCol(state, col, dir) {
    if (col < 0 || col >= state.cols || (dir !== -1 && dir !== 1)) return -1;
    if (!colHasPieces(state.grid, state.rows, col)) return -1;
    const other = col + dir;
    if (other < 0 || other >= state.cols) return -1;
    return other;
  }

  /** Échange tout le contenu de deux colonnes. */
  function swapCols(state, col, other) {
    for (let r = 0; r < state.rows; r++) {
      const tmp = state.grid[r][col];
      state.grid[r][col] = state.grid[r][other];
      state.grid[r][other] = tmp;
    }
  }

  /**
   * Pousse la ligne `row` dans la direction `dir` (-1 = gauche, +1 = droite).
   * Toute la ligne glisse d'une case. La pièce de tête sort de la grille si
   * elle est au bord, et rejoint une case libre du haut.
   * Retourne la liste des déplacements (vide si la poussée est impossible).
   */
  function shiftRowInPlace(state, row, dir) {
    const plan = planRowPush(state, row, dir);
    if (!plan) return [];
    applyRowPlan(state, row, plan);
    return plan.moves.map((m) => formatMove(m, row));
  }

  /**
   * Vrai si la ligne (ou la colonne) peut être déplacée dans cette direction :
   *  - mode lignes : dir = -1 vers la gauche, +1 vers la droite ;
   *  - mode échange : dir = -1 vers le haut (échange avec la rangée du
   *    dessus), +1 vers le bas (échange avec la rangée du dessous) ;
   *  - mode mixte : `axis` = 'row' pour une rangée (haut / bas) ou 'col'
   *    pour une colonne (gauche / droite).
   */
  function canPush(state, line, dir, axis) {
    if (!state || (dir !== -1 && dir !== 1)) return false;
    const mode = axisMode(state);
    if (mode === 'mix' && axis === 'col') return swapNeighborCol(state, line, dir) !== -1;
    if (mode === 'swap' || mode === 'mix') return swapNeighbor(state, line, dir) !== -1;
    if (line < 0 || line >= state.rows) return false;
    return planRowPush(state, line, dir) !== null;
  }

  function countPieces(state) {
    let n = 0;
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) if (state.grid[r][c] !== null) n++;
    }
    return n;
  }

  function findTypeCounts(state) {
    const counts = new Array(TYPE_DEFS.length).fill(0);
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const p = state.grid[r][c];
        if (p !== null) counts[p.type]++;
      }
    }
    return counts;
  }

  /* ------------------------------------------------------------------ */
  /* Résolution complète d'un plateau                                    */
  /* ------------------------------------------------------------------ */

  /**
   * Applique gravité + éliminations jusqu'à stabilité.
   * `stats` est mis à jour (score, chaîne, points du tour...).
   * Les événements sont ajoutés à `events` pour l'animation.
   */
  function resolveBoard(state, stats, events) {
    // Chaque tour élimine les groupes tant qu'il y en a, puis ajoute par le
    // haut de la grille autant de nouvelles pièces que de pièces éliminées.
    // Si ces nouvelles pièces forment malgré tout un groupe (cas rare avec
    // 3 types), ce groupe est éliminé au tour suivant.
    for (let round = 0; round < 100; round++) {
      const pending = new Array(state.cols).fill(0);

      for (;;) {
        settleBoard(state, events);

        const groups = findGroups(state, 4);
        if (groups.length === 0) break;

        stats.chain += 1;
        stats.maxChain = Math.max(stats.maxChain, stats.chain);

        let basePoints = 0;
        let removedCount = 0;
        const removedGroups = [];
        for (const group of groups) {
          const size = group.cells.length;
          basePoints += pointsForGroup(size);
          removedCount += size;
          stats.bestGroup = Math.max(stats.bestGroup, size);
          for (const cell of group.cells) pending[cell.c] += 1;
          removedGroups.push({
            type: group.type,
            size,
            cells: group.cells.map((cell) => ({ r: cell.r, c: cell.c, id: cell.id, type: cell.type }))
          });
        }

        const points = basePoints * stats.chain;
        state.score += points;
        stats.turnPoints += points;
        stats.groupsCleared += groups.length;
        stats.piecesCleared += removedCount;

        events.push({
          kind: 'remove',
          groups: removedGroups,
          chain: stats.chain,
          basePoints,
          points
        });

        removeGroups(state, groups);
      }

      let spawned = 0;
      for (let c = 0; c < state.cols; c++) spawned += pending[c];
      if (spawned === 0) break;
      spawnReplacements(state, pending, events);
      settleBoard(state, events);
    }
    return stats;
  }

  function newStats() {
    return {
      chain: 0,
      maxChain: 0,
      turnPoints: 0,
      groupsCleared: 0,
      piecesCleared: 0,
      bestGroup: 0
    };
  }

  /**
   * Joue une poussée : déplacement de la ligne, gravité, éliminations.
   * Modifie `state` et retourne { ok, events, ...stats }.
   * En cas de poussée impossible, l'état n'est pas modifié.
   */
  function push(state, row, dir, axis) {
    if (!state || state.gameOver) return { ok: false, reason: 'over', events: [] };
    const mode = axisMode(state);
    const colAxis = mode === 'mix' && axis === 'col';
    if (row < 0 || row >= (colAxis ? state.cols : state.rows) || (dir !== -1 && dir !== 1)) {
      return { ok: false, reason: 'invalid', events: [] };
    }

    let events;
    let wrapped = false;

    if (colAxis) {
      const other = swapNeighborCol(state, row, dir);
      if (other < 0) return { ok: false, reason: 'blocked', events: [] };
      swapCols(state, row, other);
      events = [{ kind: 'swap', mode, axis: 'col', row, other, dir }];
    } else if (mode === 'swap' || mode === 'mix') {
      const other = swapNeighbor(state, row, dir);
      if (other < 0) return { ok: false, reason: 'blocked', events: [] };
      swapRows(state, row, other);
      events = [{ kind: 'swap', mode, axis: 'row', row, other, dir }];
    } else {
      const plan = planRowPush(state, row, dir);
      if (!plan) return { ok: false, reason: 'blocked', events: [] };
      applyRowPlan(state, row, plan);
      const moves = plan.moves.map((m) => formatMove(m, row));
      events = [{ kind: 'shift', mode, line: row, dir, moves }];
      if (plan.wrap) {
        wrapped = true;
        events.push({
          kind: 'wrap',
          mode,
          line: row,
          dir,
          id: plan.wrap.id,
          type: plan.wrap.type,
          toR: plan.wrap.toR,
          toC: plan.wrap.toC
        });
      }
    }
    const stats = newStats();
    resolveBoard(state, stats, events);
    state.moves += 1;

    return {
      ok: true,
      mode,
      axis: colAxis ? 'col' : 'row',
      line: row,
      row,
      dir,
      wrapped,
      events,
      chain: stats.maxChain,
      lastChain: stats.chain,
      turnPoints: stats.turnPoints,
      groupsCleared: stats.groupsCleared,
      piecesCleared: stats.piecesCleared,
      bestGroup: stats.bestGroup
    };
  }

  /* ------------------------------------------------------------------ */
  /* Solver : reste-t-il un moyen d'éliminer des pièces ?                */
  /* ------------------------------------------------------------------ */

  function gridToBytes(state) {
    const { rows, cols, grid } = state;
    const bytes = new Uint8Array(rows * cols);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = grid[r][c];
        bytes[r * cols + c] = p === null ? EMPTY : p.type;
      }
    }
    return bytes;
  }

  function bytesKey(bytes) {
    // Les types vont de 0 à 5, le vide vaut 255 : un caractère par case.
    return String.fromCharCode.apply(null, bytes);
  }

  function hasGroupBytes(bytes, rows, cols) {
    const seen = new Uint8Array(rows * cols);
    const stack = [];
    for (let start = 0; start < bytes.length; start++) {
      if (seen[start] || bytes[start] === EMPTY) continue;
      const type = bytes[start];
      let count = 0;
      stack.length = 0;
      stack.push(start);
      seen[start] = 1;
      while (stack.length) {
        const pos = stack.pop();
        count++;
        if (count >= 4) return true;
        const pr = (pos / cols) | 0;
        const pc = pos - pr * cols;
        if (pr > 0) add(pos - cols);
        if (pr < rows - 1) add(pos + cols);
        if (pc > 0) add(pos - 1);
        if (pc < cols - 1) add(pos + 1);
        if (pr > 0 && pc > 0) add(pos - cols - 1);
        if (pr > 0 && pc < cols - 1) add(pos - cols + 1);
        if (pr < rows - 1 && pc > 0) add(pos + cols - 1);
        if (pr < rows - 1 && pc < cols - 1) add(pos + cols + 1);
      }
      function add(np) {
        if (!seen[np] && bytes[np] === type) {
          seen[np] = 1;
          stack.push(np);
        }
      }
    }
    return false;
  }

  /**
   * Simule une poussée sur une grille compacte, avec la même règle de sortie
   * et de replacement (tirage déterministe lié à la graine), puis stabilise
   * par gravité. Retourne null si la poussée ne déplace rien, sinon
   * { state, scored }.
   */
  /** Applique la gravité (descente d'une case) jusqu'à stabilité sur une grille compacte. */
  function compactBytes(out, rows, cols) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let r = rows - 2; r >= 0; r--) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          if (out[idx] !== EMPTY && out[idx + cols] === EMPTY) {
            out[idx + cols] = out[idx];
            out[idx] = EMPTY;
            changed = true;
          }
        }
      }
    }
  }

  /** Poussée d'une rangée (mode lignes) sur une grille compacte. */
  function pushBytesRow(bytes, rows, cols, row, dir, seed) {
    const out = new Uint8Array(bytes);
    const base = row * cols;
    const oldLine = Array.prototype.slice.call(out.subarray(base, base + cols));
    const hash = hashPlacement(bytes, seed, row, dir);
    const scan = scanRowWhole(oldLine, EMPTY, dir, true);

    if (scan.exitPiece !== null) {
      let targetC;
      if (row === 0) {
        targetC = chooseWrapColumn(scan.line, EMPTY, hash);
      } else {
        const topLine = Array.prototype.slice.call(out.subarray(0, cols));
        targetC = chooseWrapColumn(topLine, EMPTY, hash);
      }
      if (targetC >= 0) {
        if (row === 0) scan.line[targetC] = scan.exitPiece;
        else out[targetC] = scan.exitPiece;
      } else {
        // Rangée du haut pleine : la pièce reprend la case libérée dans sa ligne.
        scan.line[scan.freedC] = scan.exitPiece;
      }
    }
    if (scan.moves.length === 0) return null;
    for (let c = 0; c < cols; c++) out[base + c] = scan.line[c];
    compactBytes(out, rows, cols);
    return { state: out, scored: hasGroupBytes(out, rows, cols) };
  }

  /** Échange de deux rangées voisines (mode échange) sur une grille compacte. */
  function pushBytesSwap(bytes, rows, cols, row, dir, seed) {
    const other = row + dir;
    if (row < 0 || row >= rows || other < 0 || other >= rows) return null;
    let has = false;
    for (let c = 0; c < cols; c++) {
      if (bytes[row * cols + c] !== EMPTY) {
        has = true;
        break;
      }
    }
    if (!has) return null;
    const out = new Uint8Array(bytes);
    const a = row * cols;
    const b = other * cols;
    for (let c = 0; c < cols; c++) {
      const t = out[a + c];
      out[a + c] = out[b + c];
      out[b + c] = t;
    }
    compactBytes(out, rows, cols);
    return { state: out, scored: hasGroupBytes(out, rows, cols) };
  }

  /** Échange de deux colonnes voisines (mode mixte) sur une grille compacte. */
  function pushBytesSwapCol(bytes, rows, cols, col, dir) {
    const other = col + dir;
    if (col < 0 || col >= cols || other < 0 || other >= cols) return null;
    let has = false;
    for (let r = 0; r < rows; r++) {
      if (bytes[r * cols + col] !== EMPTY) {
        has = true;
        break;
      }
    }
    if (!has) return null;
    const out = new Uint8Array(bytes);
    for (let r = 0; r < rows; r++) {
      const a = r * cols + col;
      const b = r * cols + other;
      const t = out[a];
      out[a] = out[b];
      out[b] = t;
    }
    compactBytes(out, rows, cols);
    return { state: out, scored: hasGroupBytes(out, rows, cols) };
  }

  function pushBytes(bytes, rows, cols, row, dir, seed, mode, axis) {
    if (mode === 'mix' && axis === 'col') return pushBytesSwapCol(bytes, rows, cols, row, dir);
    if (mode === 'swap' || mode === 'mix') return pushBytesSwap(bytes, rows, cols, row, dir, seed);
    return pushBytesRow(bytes, rows, cols, row, dir, seed);
  }

  /**
   * Ordre des coups explorés : bas du plateau d'abord, puis vers le haut.
   * En mode mixte, les échanges de colonnes sont ajoutés après ceux des rangées.
   */
  function moveOrder(mode, rows, cols) {
    const out = [];
    for (let r = rows - 1; r >= 0; r--) {
      const a = mode === 'mix' ? { axis: 'row', row: r, dir: 1 } : { row: r, dir: 1 };
      const b = mode === 'mix' ? { axis: 'row', row: r, dir: -1 } : { row: r, dir: -1 };
      out.push(a);
      out.push(b);
    }
    if (mode === 'mix') {
      for (let c = cols - 1; c >= 0; c--) {
        out.push({ axis: 'col', row: c, dir: 1 });
        out.push({ axis: 'col', row: c, dir: -1 });
      }
    }
    return out;
  }

  /** Copie d'un coup pour l'indice et l'historique de recherche. */
  function hintMove(move) {
    return move.axis
      ? { row: move.row, dir: move.dir, axis: move.axis }
      : { row: move.row, dir: move.dir };
  }

  /**
   * Prépare une recherche de solution. Le parcours est un BFS mémoïsé :
   * il trouve une suite de poussées la plus courte possible. Chaque plateau
   * stable non éliminatoire n'est exploré qu'une fois.
   * Utiliser advanceSearch() pour progresser par petits blocs.
   *
   * search.status : 'pending' | 'solved' | 'dead'
   * search.path   : coups { row, dir } jusqu'à la poussée qui élimine.
   */
  function beginSearch(state) {
    const { rows, cols } = state;
    const mode = axisMode(state);
    const search = {
      rows,
      cols,
      mode,
      order: moveOrder(mode, rows, cols),
      seed: (state.seed || 0) >>> 0,
      visited: new Set(),
      parents: new Map(),
      queue: [],
      head: 0,
      nodes: 0,
      status: 'pending',
      path: [],
      firstMove: null,
      immediate: false
    };

    if (findGroups(state, 4).length > 0) {
      search.status = 'solved';
      search.immediate = true;
      return search;
    }

    const counts = findTypeCounts(state);
    if (!counts.some((n) => n >= 4)) {
      search.status = 'dead';
      return search;
    }

    const start = gridToBytes(state);
    const startKey = bytesKey(start);
    search.visited.add(startKey);
    search.queue.push({ state: start, key: startKey });
    search.nodes = 1;
    return search;
  }

  /** Avance la recherche d'au plus `budget` plateaux développés. */
  function advanceSearch(search, budget) {
    if (search.status !== 'pending') return search;
    const limit = budget === undefined ? 10000 : budget;
    let expanded = 0;

    while (search.head < search.queue.length && expanded < limit) {
      const current = search.queue[search.head++];
      for (const move of search.order) {
        const result = pushBytes(current.state, search.rows, search.cols, move.row, move.dir, search.seed, search.mode, move.axis);
        if (!result) continue;

        if (result.scored) {
          const path = [hintMove(move)];
          let key = current.key;
          while (search.parents.has(key)) {
            const parent = search.parents.get(key);
            path.push(parent.move);
            key = parent.prev;
          }
          path.reverse();
          search.path = path;
          search.firstMove = path[0];
          search.status = 'solved';
          return search;
        }

        const key = bytesKey(result.state);
        if (search.visited.has(key)) continue;
        search.visited.add(key);
        search.parents.set(key, { prev: current.key, move: hintMove(move) });
        search.queue.push({ state: result.state, key });
        search.nodes++;
      }
      expanded++;
    }

    if (search.head >= search.queue.length) search.status = 'dead';
    return search;
  }

  /**
   * Cherche la suite de poussées la plus courte qui aboutit à une élimination.
   *
   * options.maxNodes : nombre maximal de plateaux développés (Infinity par défaut).
   * Retourne { solvable, firstMove, path, nodes, exhausted, immediate }.
   *  - solvable true  : path = suite de coups la plus courte ; firstMove = path[0].
   *  - solvable false : aucune suite n'existe (exhausted true).
   *  - solvable null  : limite atteinte, on ne sait pas encore.
   */
  function findSolution(state, options) {
    const opts = options || {};
    const maxNodes = opts.maxNodes === undefined ? Infinity : opts.maxNodes;
    const search = beginSearch(state);
    if (search.status === 'pending') {
      advanceSearch(search, maxNodes === Infinity ? Number.MAX_SAFE_INTEGER : maxNodes);
    }
    if (search.status === 'solved') {
      return {
        solvable: true,
        firstMove: search.firstMove,
        path: search.path.slice(),
        nodes: search.nodes,
        exhausted: true,
        immediate: search.immediate
      };
    }
    if (search.status === 'dead') {
      return { solvable: false, firstMove: null, path: [], nodes: search.nodes, exhausted: true };
    }
    return { solvable: null, firstMove: null, path: [], nodes: search.nodes, exhausted: false };
  }

  /* ------------------------------------------------------------------ */
  /* Generation d'un plateau                                             */
  /* ------------------------------------------------------------------ */

  /** Taille du groupe de même type qui contient la pièce en (r, c). */
  function componentSize(grid, rows, cols, r, c) {
    const type = grid[r][c].type;
    const seen = new Uint8Array(rows * cols);
    const stack = [r * cols + c];
    seen[r * cols + c] = 1;
    let size = 0;

    while (stack.length > 0) {
      const pos = stack.pop();
      size++;
      const pr = (pos / cols) | 0;
      const pc = pos - pr * cols;
      if (pr > 0) visit(pr - 1, pc);
      if (pr < rows - 1) visit(pr + 1, pc);
      if (pc > 0) visit(pr, pc - 1);
      if (pc < cols - 1) visit(pr, pc + 1);
      if (pr > 0 && pc > 0) visit(pr - 1, pc - 1);
      if (pr > 0 && pc < cols - 1) visit(pr - 1, pc + 1);
      if (pr < rows - 1 && pc > 0) visit(pr + 1, pc - 1);
      if (pr < rows - 1 && pc < cols - 1) visit(pr + 1, pc + 1);
    }
    return size;

    function visit(rr, cc) {
      const idx = rr * cols + cc;
      const piece = grid[rr][cc];
      if (!seen[idx] && piece !== null && piece.type === type) {
        seen[idx] = 1;
        stack.push(idx);
      }
    }
  }

  /**
   * Construit un plateau stable, sans groupe formé, avec un coup gagnant.
   *
   * Toute la grille est remplie de pièces sauf une seule case libre, dans
   * la rangée du haut (colonne cols - 2), marges comprises.
   *
   * Le motif gagnant entoure cette case : trois gemmes identiques sont
   * posées à côté et juste en dessous d'elle, et une quatrième gemme du
   * même type est au bord gauche de la rangée du bas. Pousser la rangée du
   * bas vers la gauche fait sortir cette gemme : elle est replacée dans la
   * seule case libre du haut, contre les trois autres, et forme un groupe
   * de 4.
   *
   * Pour chaque autre case, on choisit un type qui ne crée pas de groupe
   * de 4 avec les pièces déjà posées : le plateau de départ ne contient
   * donc aucun groupe. Retourne null si aucun type ne convient pour une
   * case (très rare).
   */
  function buildBoard(config, rng) {
    const { rows, cols, typeCount } = config;
    const grid = createEmptyGrid(rows, cols);
    let id = 1;

    // Mode mixte : toutes les cases sont remplies au départ, il n'y a
    // donc pas de case libre.
    const hole = config.mode === 'mix' ? null : { r: 0, c: cols - 2 };
    const gem = Math.floor(rng() * typeCount);

    function place(r, c, type) {
      grid[r][c] = { id: id++, type };
    }

    if (config.mode === 'swap' || config.mode === 'mix') {
      // Modes échange et mixte : trois gemmes alignées dans la rangée 2
      // (indice 1) et une quatrième dans la rangée 4 (indice 3), colonne 3
      // (indice 2). Échanger les rangées d'indice 2 et 3 (monter la
      // rangée 4 ou descendre la rangée 3) amène la quatrième gemme juste
      // sous les trois autres : elles forment un groupe de 4.
      place(1, 1, gem);
      place(1, 2, gem);
      place(1, 3, gem);
      place(3, 2, gem);
    } else {
      place(hole.r, hole.c - 1, gem);
      place(hole.r, hole.c - 2, gem);
      place(hole.r + 1, hole.c - 1, gem);
      place(rows - 1, 0, gem);
    }

    // Remplissage sans jamais former de groupe de 4. Quand aucun type ne
    // convient à une case, le remplissage revient en arrière pour changer
    // les cases précédentes.
    const order = [];
    for (let t = 0; t < typeCount; t++) order.push(t);

    const cells = [];
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== null) continue;
        if (hole && r === hole.r && c === hole.c) continue;
        cells.push({ r, c });
      }
    }

    const budget = 8000;
    let steps = 0;

    function fill(i) {
      if (i === cells.length) return true;
      if (++steps > budget) return false;
      const cell = cells[i];

      for (let k = order.length - 1; k > 0; k--) {
        const j = Math.floor(rng() * (k + 1));
        const tmp = order[k];
        order[k] = order[j];
        order[j] = tmp;
      }

      for (let k = 0; k < order.length; k++) {
        const t = order[k];
        grid[cell.r][cell.c] = { id: 0, type: t };
        if (componentSize(grid, rows, cols, cell.r, cell.c) < 4 && fill(i + 1)) {
          return true;
        }
        grid[cell.r][cell.c] = null;
      }
      return false;
    }

    if (!fill(0)) return null;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== null) grid[r][c].id = id++;
      }
    }

    return { grid, nextId: id };
  }

  function makeState(config, grid, nextId, seed) {
    const state = {
      config: {
        cols: config.cols,
        rows: config.rows,
        typeCount: config.typeCount,
        mode: config.mode === 'swap' ? 'swap' : (config.mode === 'mix' ? 'mix' : 'row')
      },
      rows: config.rows,
      cols: config.cols,
      grid,
      nextId,
      score: 0,
      moves: 0,
      gameOver: false,
      seed: seed === undefined ? null : seed,
      startedAt: Date.now()
    };
    state.startPieces = state.config.mode === 'mix' ? state.rows * state.cols : state.rows * state.cols - 1;
    return state;
  }

  function emergencyGrid(config, rng) {
    const { rows, cols, typeCount } = config;
    const grid = createEmptyGrid(rows, cols);
    let id = 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        grid[r][c] = { id: id++, type: Math.floor(rng() * typeCount) };
      }
    }
    return { grid, nextId: id };
  }

  /**
   * Crée une nouvelle partie : plateau stable, sans groupe immédiat,
   * et avec au moins un coup qui mène à une élimination.
   */
  function newGame(inputConfig, options) {
    const opts = options || {};
    const config = normalizeConfig(inputConfig);
    const seed = opts.seed !== undefined ? (opts.seed >>> 0) : ((Math.random() * 0xffffffff) >>> 0);
    const rng = makeRng(seed);
    const maxAttempts = opts.maxAttempts || 250;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const built = buildBoard(config, rng);
      if (built) return makeState(config, built.grid, built.nextId, seed);
    }

    // Repli de sécurité, presque jamais atteint : on retire les groupes
    // d'un plateau aléatoire classique jusqu'à obtenir un plateau stable.
    const built = emergencyGrid(config, rng);
    const state = makeState(config, built.grid, built.nextId, seed);
    let guard = 0;
    while (findGroups(state, 4).length > 0 && guard++ < 80) {
      resolveBoard(state, newStats(), []);
    }
    state.score = 0;
    state.startPieces = state.config.mode === 'mix' ? state.rows * state.cols : state.rows * state.cols - 1;
    return state;
  }

  /**
   * Décide ce qui arrive quand plus aucune élimination n'est possible :
   * - 'victory' : le plateau est vide ;
   * - 'defeat' : des pièces restent sur le plateau.
   */
  function deadAction(state) {
    return countPieces(state) === 0 ? 'victory' : 'defeat';
  }

  function cloneForSim(state) {
    return {
      config: state.config,
      rows: state.rows,
      cols: state.cols,
      grid: state.grid.map(function (row) { return row.map(function (p) { return p ? { id: p.id, type: p.type } : null; }); }),
      nextId: state.nextId,
      score: 0,
      moves: 0,
      gameOver: false,
      seed: state.seed
    };
  }

  return {
    EMPTY,
    TYPE_DEFS,
    LIMITS,
    DEFAULT_CONFIG,
    normalizeConfig,
    makeRng,
    createEmptyGrid,
    pointsForGroup,
    gravityStep,
    isStable,
    findGroups,
    removeGroups,
    shiftRowInPlace,
    canPush,
    countPieces,
    findTypeCounts,
    newStats,
    resolveBoard,
    push,
    gridToBytes,
    bytesKey,
    hasGroupBytes,
    pushBytes,
    beginSearch,
    advanceSearch,
    findSolution,
    newGame,
    deadAction
  };
});
