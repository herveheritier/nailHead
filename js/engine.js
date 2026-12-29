/*
 * Cascade — moteur de jeu (sans dépendance).
 *
 * Grille : grid[r][c], r = 0 en haut, r = rows - 1 en bas (sol).
 * Une pièce est un objet { id, type }. Une case vide vaut null.
 *
 * Règles :
 *  - une poussée ne déplace que le bloc de pièces adjacentes le plus proche
 *    du côté poussé : ce bloc glisse d'une case vers le côté opposé ; les
 *    autres pièces de la ligne restent en place ;
 *  - la pièce qui arrive au bord sort de la grille : elle est replacée dans
 *    une case libre de la rangée du haut, choisie au hasard (tirage
 *    reproductible à partir de la graine de la partie pour que le solveur
 *    suive exactement la même partie) ;
 *  - la gravité fait descendre d'une case, à chaque passe, toute pièce
 *    qui n'a pas de pièce juste en dessous ; le sol arrête la chute ;
 *  - dès que la grille est stable, tout groupe de 4 pièces identiques ou
 *    plus est éliminé (contact par un bord, et par un coin si le paramètre
 *    de jeu `diagonal` est actif, ce qui est le cas par défaut) ; la gravité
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
    empty: { min: 0, max: 4 },
    types: { min: 3, max: 8 },
    minActiveCols: 3
  };

  const DEFAULT_CONFIG = Object.freeze({
    cols: 8,
    rows: 8,
    leftEmpty: 1,
    rightEmpty: 1,
    typeCount: 8,
    diagonal: true,
    pushMode: 'adjacent'
  });

  /* ------------------------------------------------------------------ */
  /* Utilitaires                                                         */
  /* ------------------------------------------------------------------ */

  function clampInt(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  /** Borne une configuration et garantit au moins 3 colonnes actives. */
  function normalizeConfig(input) {
    const src = input || {};
    const d = DEFAULT_CONFIG;
    let cols = clampInt(src.cols, LIMITS.cols.min, LIMITS.cols.max, d.cols);
    let rows = clampInt(src.rows, LIMITS.rows.min, LIMITS.rows.max, d.rows);
    let leftEmpty = clampInt(src.leftEmpty, LIMITS.empty.min, LIMITS.empty.max, d.leftEmpty);
    let rightEmpty = clampInt(src.rightEmpty, LIMITS.empty.min, LIMITS.empty.max, d.rightEmpty);
    const typeCount = clampInt(src.typeCount, LIMITS.types.min, LIMITS.types.max, d.typeCount);
    const diagonal = src.diagonal === undefined || src.diagonal === null ? d.diagonal : !!src.diagonal;
    const pushMode = src.pushMode === 'row' ? 'row' : 'adjacent';

    // Trop de colonnes vides : on retire d'abord à droite, puis à gauche.
    while (cols - leftEmpty - rightEmpty < LIMITS.minActiveCols) {
      if (rightEmpty > 0) rightEmpty -= 1;
      else if (leftEmpty > 0) leftEmpty -= 1;
      else break;
    }
    return { cols, rows, leftEmpty, rightEmpty, typeCount, diagonal, pushMode };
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
   * Groupes connexes de même type, taille >= 4. Le contact par un bord compte
   * toujours ; le contact par un coin (diagonale) compte si le paramètre de
   * jeu `diagonal` n'est pas désactivé (il est actif par défaut).
   */
  function findGroups(state, minSize) {
    const need = minSize || 4;
    const { grid, rows, cols } = state;
    const diagonal = !(state.config && state.config.diagonal === false);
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
          if (diagonal) {
            if (cr > 0 && cc > 0) tryPush(pos - cols - 1);
            if (cr > 0 && cc < cols - 1) tryPush(pos - cols + 1);
            if (cr < rows - 1 && cc > 0) tryPush(pos + cols - 1);
            if (cr < rows - 1 && cc < cols - 1) tryPush(pos + cols + 1);
          }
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
    const useDiagonal = !(cfg.diagonal === false);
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
        if (componentSize(state.grid, state.rows, state.cols, cell.r, cell.c, useDiagonal) < 4 && dfs(i + 1)) {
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
          const size = componentSize(state.grid, state.rows, state.cols, cell.r, cell.c, useDiagonal);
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
   * Fait glisser d'une case le bloc de pièces adjacentes le plus proche du
   * côté poussé (côté opposé à `dir`). Seules ces pièces bougent ; les blocs
   * séparés par un vide restent en place. Quand `allowExit` est vrai, la pièce
   * de tête du bloc peut sortir de la grille si elle est au bord.
   * Retourne { line, moves, exitPiece } sans modifier la ligne d'origine.
   */
  function scanRow(line, emptyValue, dir, allowExit) {
    const cols = line.length;
    const out = line.slice();
    const moves = [];
    let exitPiece = null;
    let freedC = -1;

    if (dir === -1) {
      // Poussée depuis la droite, vers la gauche : bloc le plus à droite.
      let end = -1;
      for (let c = cols - 1; c >= 0; c--) {
        if (out[c] !== emptyValue) { end = c; break; }
      }
      if (end < 0) return { line: out, moves, exitPiece, freedC };
      let start = end;
      while (start > 0 && out[start - 1] !== emptyValue) start--;

      if (start === 0) {
        if (!allowExit) return { line: out, moves, exitPiece, freedC };
        const p = out[0];
        out[0] = emptyValue;
        exitPiece = p;
        freedC = end;
        moves.push({ piece: p, fromC: 0, toC: -1, exit: true });
      }
      const first = start === 0 ? 1 : start;
      for (let c = first; c <= end; c++) {
        const p = out[c];
        out[c - 1] = p;
        out[c] = emptyValue;
        moves.push({ piece: p, fromC: c, toC: c - 1, exit: false });
      }
    } else {
      // Poussée depuis la gauche, vers la droite : bloc le plus à gauche.
      let start = -1;
      for (let c = 0; c < cols; c++) {
        if (out[c] !== emptyValue) { start = c; break; }
      }
      if (start < 0) return { line: out, moves, exitPiece, freedC };
      let end = start;
      while (end < cols - 1 && out[end + 1] !== emptyValue) end++;

      if (end === cols - 1) {
        if (!allowExit) return { line: out, moves, exitPiece, freedC };
        const p = out[cols - 1];
        out[cols - 1] = emptyValue;
        exitPiece = p;
        freedC = start;
        moves.push({ piece: p, fromC: cols - 1, toC: cols, exit: true });
      }
      const last = end === cols - 1 ? cols - 2 : end;
      for (let c = last; c >= start; c--) {
        const p = out[c];
        out[c + 1] = p;
        out[c] = emptyValue;
        moves.push({ piece: p, fromC: c, toC: c + 1, exit: false });
      }
    }
    return { line: out, moves, exitPiece, freedC };
  }

  /**
   * Poussée de toute la ligne : chaque pièce glisse d'une case dans la
   * direction demandée. La pièce de tête au bord sort si `allowExit` est
   * vrai ; sinon la ligne ne bouge pas. Retourne le même format que scanRow.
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

  function wholeRowMode(state) {
    return !!(state && state.config && state.config.pushMode === 'row');
  }

  /**
   * Prépare une poussée sans modifier l'état. En mode « adjacent », seul le
   * bloc le plus proche du côté poussé glisse. En mode « row », toute la
   * ligne glisse d'une case. La pièce de tête qui sort est replacée dans une
   * case libre de la rangée du haut ; si la rangée du haut est pleine, elle
   * reprend la case libérée par le glissement, au bout de sa propre ligne :
   * le bloc (ou la ligne) tourne d'une case. Retourne null si aucun
   * mouvement n'est possible.
   */
  function planRowPush(state, row, dir) {
    const { grid, cols } = state;
    const line = grid[row];
    const whole = wholeRowMode(state);
    const scanLine = whole ? scanRowWhole : scanRow;
    const hash = hashPlacement(gridToBytes(state), state.seed, row, dir);
    const scan = scanLine(line, null, dir, true);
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

  function formatMove(move, row) {
    if (move.exit) {
      return { id: move.piece.id, type: move.piece.type, row, fromC: move.fromC, toC: move.toC, exit: true };
    }
    return { id: move.piece.id, type: move.piece.type, row, fromC: move.fromC, toC: move.toC };
  }

  function applyRowPlan(state, row, plan) {
    state.grid[row] = plan.line;
    if (plan.wrap && row !== 0 && plan.wrap.toR === 0) {
      state.grid[0][plan.wrap.toC] = plan.wrap.piece;
    }
  }

  /**
   * Pousse la ligne `row` dans la direction `dir` (-1 = gauche, +1 = droite).
   * Seul le bloc de pièces adjacentes le plus proche du côté poussé glisse
   * d'une case ; les autres pièces de la ligne ne bougent pas. La pièce de
   * tête du bloc sort de la grille si elle est au bord, et rejoint une case
   * libre du haut.
   * Retourne la liste des déplacements (vide si la poussée est impossible).
   */
  function shiftRowInPlace(state, row, dir) {
    const plan = planRowPush(state, row, dir);
    if (!plan) return [];
    applyRowPlan(state, row, plan);
    return plan.moves.map((m) => formatMove(m, row));
  }

  /** Vrai si la ligne peut être poussée dans cette direction. */
  function canPush(state, row, dir) {
    if (row < 0 || row >= state.rows || (dir !== -1 && dir !== 1)) return false;
    return planRowPush(state, row, dir) !== null;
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
  function push(state, row, dir) {
    if (!state || state.gameOver) return { ok: false, reason: 'over', events: [] };
    if (row < 0 || row >= state.rows || (dir !== -1 && dir !== 1)) {
      return { ok: false, reason: 'invalid', events: [] };
    }

    const plan = planRowPush(state, row, dir);
    if (!plan) return { ok: false, reason: 'blocked', events: [] };
    applyRowPlan(state, row, plan);

    const moves = plan.moves.map((m) => formatMove(m, row));
    const events = [{ kind: 'shift', row, dir, moves }];
    if (plan.wrap) {
      events.push({
        kind: 'wrap',
        id: plan.wrap.id,
        type: plan.wrap.type,
        fromC: plan.wrap.fromC,
        toR: plan.wrap.toR,
        toC: plan.wrap.toC,
        dir
      });
    }
    const stats = newStats();
    resolveBoard(state, stats, events);
    state.moves += 1;

    return {
      ok: true,
      row,
      dir,
      wrapped: !!plan.wrap,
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

  function hasGroupBytes(bytes, rows, cols, diagonal) {
    const useDiagonal = diagonal === undefined ? true : !!diagonal;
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
        if (useDiagonal) {
          if (pr > 0 && pc > 0) add(pos - cols - 1);
          if (pr > 0 && pc < cols - 1) add(pos - cols + 1);
          if (pr < rows - 1 && pc > 0) add(pos + cols - 1);
          if (pr < rows - 1 && pc < cols - 1) add(pos + cols + 1);
        }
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
  function pushBytes(bytes, rows, cols, row, dir, seed, diagonal, pushMode) {
    const out = new Uint8Array(bytes);
    const base = row * cols;
    const oldLine = Array.prototype.slice.call(out.subarray(base, base + cols));
    const hash = hashPlacement(bytes, seed, row, dir);
    const scanLine = pushMode === 'row' ? scanRowWhole : scanRow;
    let scan = scanLine(oldLine, EMPTY, dir, true);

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

    return { state: out, scored: hasGroupBytes(out, rows, cols, diagonal) };
  }

  /** Ordre des coups explorés : bas du plateau d'abord, puis vers le haut. */
  function moveOrder(rows) {
    const out = [];
    for (let r = rows - 1; r >= 0; r--) {
      out.push({ row: r, dir: 1 });
      out.push({ row: r, dir: -1 });
    }
    return out;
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
    const search = {
      rows,
      cols,
      order: moveOrder(rows),
      seed: (state.seed || 0) >>> 0,
      diagonal: !(state.config && state.config.diagonal === false),
      pushMode: state.config && state.config.pushMode === 'row' ? 'row' : 'adjacent',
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
        const result = pushBytes(current.state, search.rows, search.cols, move.row, move.dir, search.seed, search.diagonal, search.pushMode);
        if (!result) continue;

        if (result.scored) {
          const path = [{ row: move.row, dir: move.dir }];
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
        search.parents.set(key, { prev: current.key, move: { row: move.row, dir: move.dir } });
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
  function componentSize(grid, rows, cols, r, c, diagonal) {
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
      if (diagonal) {
        if (pr > 0 && pc > 0) visit(pr - 1, pc - 1);
        if (pr > 0 && pc < cols - 1) visit(pr - 1, pc + 1);
        if (pr < rows - 1 && pc > 0) visit(pr + 1, pc - 1);
        if (pr < rows - 1 && pc < cols - 1) visit(pr + 1, pc + 1);
      }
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

    const useDiagonal = config.diagonal !== false;
    const hole = { r: 0, c: cols - 2 };
    const gem = Math.floor(rng() * typeCount);

    function place(r, c, type) {
      grid[r][c] = { id: id++, type };
    }

    place(hole.r, hole.c - 1, gem);
    place(hole.r, hole.c - 2, gem);
    place(hole.r + 1, hole.c - 1, gem);
    place(rows - 1, 0, gem);

    // Remplissage sans jamais former de groupe de 4. Quand aucun type ne
    // convient à une case, le remplissage revient en arrière pour changer
    // les cases précédentes.
    const order = [];
    for (let t = 0; t < typeCount; t++) order.push(t);

    const cells = [];
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] !== null) continue;
        if (r === hole.r && c === hole.c) continue;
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
        if (componentSize(grid, rows, cols, cell.r, cell.c, useDiagonal) < 4 && fill(i + 1)) {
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

  const MAX_REFILLS = 3;

  /** Nombre de cases des colonnes actives : le plateau est plein à ce total. */
  function boardCapacity(state) {
    const cfg = state.config || {};
    const left = cfg.leftEmpty || 0;
    const right = cfg.rightEmpty || 0;
    return state.rows * Math.max(0, state.cols - left - right);
  }

  function makeState(config, grid, nextId, seed) {
    const state = {
      config: { cols: config.cols, rows: config.rows, leftEmpty: config.leftEmpty, rightEmpty: config.rightEmpty, typeCount: config.typeCount, diagonal: config.diagonal !== false, pushMode: config.pushMode === 'row' ? 'row' : 'adjacent' },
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
    state.startPieces = state.rows * state.cols - 1;
    state.refillsLeft = MAX_REFILLS;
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
    state.startPieces = state.rows * state.cols - 1;
    return state;
  }

  function refillSeed(state) {
    const bytes = gridToBytes(state);
    let seed = hashPlacement(bytes, state.seed || 0, state.rows || 0, state.cols || 0);
    seed = (seed ^ Math.imul((state.nextId || 1) >>> 0, 0x9e3779b1)) >>> 0;
    seed = (seed ^ Math.imul(((state.moves || 0) + 1) >>> 0, 0x85ebca6b)) >>> 0;
    return (seed || 1) >>> 0;
  }

  /**
   * Décide ce qui arrive quand plus aucune élimination n'est possible :
   * - 'victory' : le plateau est vide ;
   * - 'refill' : il reste un rechargement ;
   * - 'defeat' : les rechargements sont épuisés.
   */
  function deadAction(state) {
    const pieces = countPieces(state);
    if (pieces === 0) return 'victory';
    const left = state.refillsLeft === undefined ? 0 : state.refillsLeft;
    return left > 0 ? 'refill' : 'defeat';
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

  function cloneGrid(grid) {
    return grid.map(function (row) { return row.map(function (p) { return p ? { id: p.id, type: p.type } : null; }); });
  }

  /**
   * Rechargement : le plateau est bloqué. Les pièces présentes restent en
   * place ; de nouvelles pièces arrivent dans les cases libres de la
   * rangée du haut, dans les colonnes actives, par vagues, jusqu'à ce que
   * toutes les cases actives soient remplies : le plateau est de nouveau
   * plein. Après chaque vague, la gravité et les éliminations s'appliquent
   * comme après une poussée.
   * Retourne { target, added, waves, winnable, events }. Si le plateau est
   * déjà plein, rien n'est ajouté : le plateau d'origine est conservé et
   * `winnable` vaut false.
   */
  function refill(state, options) {
    const opts = options || {};
    const cfg = state.config || normalizeConfig(DEFAULT_CONFIG);
    const rng = typeof opts.rng === 'function' ? opts.rng : makeRng(refillSeed(state));
    const left = cfg.leftEmpty || 0;
    const right = cfg.rightEmpty || 0;
    const first = left;
    const last = state.cols - right - 1;
    const target = boardCapacity(state);
    const typeCount = cfg.typeCount || 3;
    const savedGrid = cloneGrid(state.grid);
    const savedNextId = state.nextId;
    const savedScore = state.score;
    const events = [];
    const stats = newStats();
    let added = 0;
    let waves = 0;

    function activePieces() {
      let n = 0;
      for (let r = 0; r < state.rows; r++) {
        for (let c = first; c <= last; c++) {
          if (state.grid[r][c] !== null) n += 1;
        }
      }
      return n;
    }

    const useDiagonal = !(cfg.diagonal === false);

    // Plan de remplissage : on choisit à l'avance un type pour chaque case
    // libre des colonnes actives, sans jamais former de groupe de 4, avec
    // retour arrière. Les vagues suivent ensuite ce plan : le plateau se
    // remplit sans élimination et redevient plein.
    const plan = new Array(state.rows * state.cols).fill(-1);
    let planned = false;

    function planFill() {
      const cells = [];
      for (let r = state.rows - 1; r >= 0; r--) {
        for (let c = first; c <= last; c++) {
          if (state.grid[r][c] === null) cells.push({ r: r, c: c });
        }
      }
      if (cells.length === 0) return true;

      const types = [];
      for (let t = 0; t < typeCount; t++) types.push(t);
      let steps = 0;
      const budget = 60000;

      function dfs(i) {
        if (i === cells.length) return true;
        if (++steps > budget) return false;
        const cell = cells[i];
        for (let k = types.length - 1; k > 0; k--) {
          const j = Math.floor(rng() * (k + 1));
          const tmp = types[k];
          types[k] = types[j];
          types[j] = tmp;
        }
        for (let k = 0; k < types.length; k++) {
          const t = types[k];
          state.grid[cell.r][cell.c] = { id: 0, type: t };
          if (componentSize(state.grid, state.rows, state.cols, cell.r, cell.c, useDiagonal) < 4 && dfs(i + 1)) {
            return true;
          }
          state.grid[cell.r][cell.c] = null;
        }
        return false;
      }

      const ok = dfs(0);
      for (const cell of cells) {
        if (ok) plan[cell.r * state.cols + cell.c] = state.grid[cell.r][cell.c].type;
        state.grid[cell.r][cell.c] = null;
      }
      return ok;
    }

    planned = planFill();

    // Une vague dont les pièces disparaissent aussitôt ne remplit rien :
    // après plusieurs vagues sans progrès, le rechargement abandonne.
    const maxWaves = Math.max(32, target * 4);
    let stalled = 0;

    while (activePieces() < target && waves < maxWaves) {
      const before = activePieces();
      const free = [];
      for (let c = first; c <= last; c++) {
        if (state.grid[0][c] === null) free.push(c);
      }
      if (free.length === 0) break;

      // Les cases libres de la rangée du haut reçoivent les nouvelles
      // pièces dans un ordre tiré au hasard.
      for (let i = free.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = free[i];
        free[i] = free[j];
        free[j] = tmp;
      }

      const deficit = target - activePieces();
      const take = Math.min(deficit, free.length);
      const pieces = [];

      if (planned) {
        // Types prévus par le plan : chaque pièce tombe au-dessus de la
        // pile de sa colonne, dans la case libre la plus basse.
        for (let i = 0; i < take; i++) {
          const c = free[i];
          let h = 0;
          for (let r = state.rows - 1; r >= 0 && state.grid[r][c] !== null; r--) h += 1;
          const landR = state.rows - 1 - h;
          if (landR < 0) continue;
          const piece = { id: state.nextId++, type: plan[landR * state.cols + c] };
          state.grid[0][c] = piece;
          pieces.push({ id: piece.id, type: piece.type, r: 0, c: c });
        }
      } else {
        // Repli rare : aucun plan sans groupe n'a été trouvé. On choisit un
        // type au hasard qui ne forme pas de groupe si possible.
        const wave = [];
        for (let i = 0; i < take; i++) {
          const c = free[i];
          let h = 0;
          for (let r = state.rows - 1; r >= 0 && state.grid[r][c] !== null; r--) h += 1;
          const landR = state.rows - 1 - h;
          if (landR < 0) continue;
          const piece = { id: state.nextId++, type: -1 };
          state.grid[landR][c] = piece;
          wave.push({ piece: piece, c: c, landR: landR });
        }

        const types = [];
        for (let t = 0; t < typeCount; t++) types.push(t);

        for (const item of wave) {
          const piece = item.piece;
          const start = Math.floor(rng() * typeCount);
          let chosen = types[start];
          for (let k = 0; k < typeCount; k++) {
            const t = types[(start + k) % typeCount];
            piece.type = t;
            if (componentSize(state.grid, state.rows, state.cols, item.landR, item.c, useDiagonal) < 4) {
              chosen = t;
              break;
            }
          }
          piece.type = chosen;
        }

        for (const item of wave) {
          state.grid[item.landR][item.c] = null;
          state.grid[0][item.c] = item.piece;
          pieces.push({ id: item.piece.id, type: item.piece.type, r: 0, c: item.c });
        }
      }

      added += pieces.length;
      waves += 1;
      events.push({ kind: 'spawn', wave: waves, pieces: pieces });
      resolveBoard(state, stats, events);
      if (activePieces() <= before) stalled += 1;
      else stalled = 0;
      if (stalled >= 8) break;
      // Après une élimination, on recalcule le plan sans groupe.
      if (!planned && activePieces() < target) planned = planFill();
    }

    if (activePieces() < target || added === 0) {
      state.grid = savedGrid;
      state.nextId = savedNextId;
      state.score = savedScore;
      return { target: target, added: 0, waves: 0, winnable: false, events: [] };
    }

    return { target: target, added: added, waves: waves, winnable: true, events: events };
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
    refill,
    boardCapacity,
    deadAction,
    MAX_REFILLS
  };
});
