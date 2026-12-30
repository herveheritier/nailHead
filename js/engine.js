/*
 * Cascade — moteur de jeu (sans dépendance).
 *
 * Grille : grid[r][c], r = 0 en haut, r = rows - 1 en bas (sol).
 * Une pièce est un objet { id, type }. Une case vide vaut null.
 *
 * Règles :
 *  - toutes les cases sont remplies au départ ;
 *  - une action échange tout le contenu de deux rangées voisines (haut / bas)
 *    ou de deux colonnes voisines (gauche / droite) ;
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
    mode: 'mix'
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
    return { cols, rows, typeCount, mode: 'mix' };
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

  /** Vrai si la rangée contient au moins une pièce. */
  function rowHasPieces(grid, row, cols) {
    for (let c = 0; c < cols; c++) if (grid[row][c] !== null) return true;
    return false;
  }

  /**
   * Renvoie l'indice de la rangée voisine avec laquelle la rangée `row`
   * peut échanger son contenu (row - 1 pour dir = -1, row + 1 pour
   * dir = +1), ou -1 si le mouvement est impossible (bord de la grille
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
   * Renvoie l'indice de la colonne voisine avec laquelle la colonne `col`
   * peut échanger son contenu (col - 1 pour dir = -1, col + 1 pour
   * dir = +1), ou -1 si le mouvement est impossible (bord de la grille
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
   * Vrai si la ligne (ou la colonne) peut être échangée dans cette direction :
   *  - `axis` = 'row' : dir = -1 vers le haut (échange avec la rangée du
   *    dessus), +1 vers le bas (échange avec la rangée du dessous) ;
   *  - `axis` = 'col' : dir = -1 vers la gauche, +1 vers la droite.
   */
  function canPush(state, line, dir, axis) {
    if (!state || (dir !== -1 && dir !== 1)) return false;
    if (axis === 'col') return swapNeighborCol(state, line, dir) !== -1;
    return swapNeighbor(state, line, dir) !== -1;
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
    const colAxis = axis === 'col';
    if (row < 0 || row >= (colAxis ? state.cols : state.rows) || (dir !== -1 && dir !== 1)) {
      return { ok: false, reason: 'invalid', events: [] };
    }

    let events;
    if (colAxis) {
      const other = swapNeighborCol(state, row, dir);
      if (other < 0) return { ok: false, reason: 'blocked', events: [] };
      swapCols(state, row, other);
      events = [{ kind: 'swap', axis: 'col', row, other, dir }];
    } else {
      const other = swapNeighbor(state, row, dir);
      if (other < 0) return { ok: false, reason: 'blocked', events: [] };
      swapRows(state, row, other);
      events = [{ kind: 'swap', axis: 'row', row, other, dir }];
    }
    const stats = newStats();
    resolveBoard(state, stats, events);
    state.moves += 1;

    return {
      ok: true,
      axis: colAxis ? 'col' : 'row',
      line: row,
      row,
      dir,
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

  /** Échange de deux rangées voisines sur une grille compacte. */
  function pushBytesSwap(bytes, rows, cols, row, dir) {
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

  /** Échange de deux colonnes voisines sur une grille compacte. */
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
    if (axis === 'col') return pushBytesSwapCol(bytes, rows, cols, row, dir);
    return pushBytesSwap(bytes, rows, cols, row, dir);
  }

  /**
   * Ordre des coups explorés : bas du plateau d'abord, puis vers le haut.
   * Les échanges de colonnes sont ajoutés après ceux des rangées.
   */
  function moveOrder(rows, cols) {
    const out = [];
    for (let r = rows - 1; r >= 0; r--) {
      out.push({ axis: 'row', row: r, dir: 1 });
      out.push({ axis: 'row', row: r, dir: -1 });
    }
    for (let c = cols - 1; c >= 0; c--) {
      out.push({ axis: 'col', row: c, dir: 1 });
      out.push({ axis: 'col', row: c, dir: -1 });
    }
    return out;
  }

  /** Copie d'un coup pour l'indice et l'historique de recherche. */
  function hintMove(move) {
    return { row: move.row, dir: move.dir, axis: move.axis || 'row' };
  }

  /**
   * Prépare une recherche de solution. Le parcours est un BFS mémoïsé :
   * il trouve une suite de poussées la plus courte possible. Chaque plateau
   * stable non éliminatoire n'est exploré qu'une fois.
   * Utiliser advanceSearch() pour progresser par petits blocs.
   *
   * search.status : 'pending' | 'solved' | 'dead'
   * search.path   : coups { row, dir, axis } jusqu'à la poussée qui élimine.
   */
  function beginSearch(state) {
    const { rows, cols } = state;
    const search = {
      rows,
      cols,
      order: moveOrder(rows, cols),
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
        const result = pushBytes(current.state, search.rows, search.cols, move.row, move.dir, search.seed, 'mix', move.axis);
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
   * Toutes les cases sont remplies de pièces.
   *
   * Le motif gagnant : trois gemmes identiques sont alignées dans la rangée
   * 2 (colonnes 2 à 4) et une quatrième gemme du même type est dans la
   * rangée 4 (colonne 3). Échanger les rangées 3 et 4 (monter la rangée 4 ou
   * descendre la rangée 3) amène la quatrième gemme juste sous les trois
   * autres, et forme un groupe de 4.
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

    const gem = Math.floor(rng() * typeCount);

    function place(r, c, type) {
      grid[r][c] = { id: id++, type };
    }

    place(1, 1, gem);
    place(1, 2, gem);
    place(1, 3, gem);
    place(3, 2, gem);

    // Remplissage sans jamais former de groupe de 4. Quand aucun type ne
    // convient à une case, le remplissage revient en arrière pour changer
    // les cases précédentes.
    const order = [];
    for (let t = 0; t < typeCount; t++) order.push(t);

    const cells = [];
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== null) continue;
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
        mode: 'mix'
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
    state.startPieces = state.rows * state.cols;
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
    state.startPieces = state.rows * state.cols;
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
