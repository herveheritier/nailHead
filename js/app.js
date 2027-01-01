/*
 * Cascade — logique de l'interface : partie, animations, indices, réglages.
 */
(function () {
  'use strict';

  const E = window.CascadeEngine;
  const R = window.CascadeRenderer;
  const S = window.CascadeSound;

  if (!E || !R) {
    console.error('Cascade : moteur ou rendu introuvable.');
    return;
  }

  const TYPE_DEFS = E.TYPE_DEFS;
  const STORAGE_CONFIG = 'cascade.config.v1';
  const STORAGE_BEST = 'cascade.best.v1';

  const SETTING_FIELDS = [
    { id: 'setCols', key: 'cols', min: 6, max: 12, label: 'Colonnes' },
    { id: 'setRows', key: 'rows', min: 6, max: 12, label: 'Lignes' },
    { id: 'setTypes', key: 'typeCount', min: 3, max: 8, label: 'Types de pièces' }
  ];

  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const MOTION = reducedMotion
    ? { shift: 55, fall: 45, remove: 100, reveal: 260, spawn: 130, rotate: 0 }
    : { shift: 145, fall: 112, remove: 240, reveal: 780, spawn: 380, rotate: 460 };

  const numberFormatter = (function () {
    try {
      return new Intl.NumberFormat('fr-FR');
    } catch (err) {
      return { format: function (n) { return String(n); } };
    }
  })();

  const els = {
    boardHost: document.getElementById('boardHost'),
    canvas: document.getElementById('glCanvas'),
    fxLayer: document.getElementById('fxLayer'),
    toast: document.getElementById('toast'),
    scoreValue: document.getElementById('scoreValue'),
    scoreValue2: document.getElementById('scoreValue2'),
    scoreStat: document.getElementById('scoreStat'),
    scoreStat2: document.getElementById('scoreStat2'),
    bestValue: document.getElementById('bestValue'),
    piecesValue: document.getElementById('piecesValue'),
    scoreLabel: document.getElementById('scoreLabel'),
    scoreLabel2: document.getElementById('scoreLabel2'),
    finalScoreLabel: document.getElementById('finalScoreLabel'),
    hintBtn: document.getElementById('hintBtn'),
    rotateLeftBtn: document.getElementById('rotateLeftBtn'),
    rotateRightBtn: document.getElementById('rotateRightBtn'),
    rulesBtn: document.getElementById('rulesBtn'),
    soundBtn: document.getElementById('soundBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    newBtn: document.getElementById('newBtn'),
    brandLink: document.getElementById('brandLink'),
    legend: document.getElementById('legend'),
    reviewBar: document.getElementById('reviewBar'),
    reviewCompare: document.getElementById('reviewCompare'),
    reviewKeep: document.getElementById('reviewKeep'),
    reviewStay: document.getElementById('reviewStay'),
    reviewUndo: document.getElementById('reviewUndo'),
    modeBadge: document.getElementById('modeBadge'),
    boardFooter: document.getElementById('boardFooter'),
    historyPrev: document.getElementById('historyPrev'),
    historyNext: document.getElementById('historyNext'),
    rewindOverlay: document.getElementById('rewindOverlay'),
    statusPill: document.getElementById('statusPill'),
    statusText: document.getElementById('statusText'),
    gameOver: document.getElementById('gameOver'),
    gameOverEyebrow: document.getElementById('gameOverEyebrow'),
    gameOverTitle: document.getElementById('gameOverTitle'),
    gameOverText: document.getElementById('gameOverText'),
    finalScore: document.getElementById('finalScore'),
    finalRecord: document.getElementById('finalRecord'),
    finalMoves: document.getElementById('finalMoves'),
    finalBestGroup: document.getElementById('finalBestGroup'),
    finalChain: document.getElementById('finalChain'),
    overlayReplay: document.getElementById('overlayReplay'),
    overlaySettings: document.getElementById('overlaySettings'),
    rulesModal: document.getElementById('rulesModal'),
    settingsModal: document.getElementById('settingsModal'),
    settingsForm: document.getElementById('settingsForm'),
    settingsPreview: document.getElementById('settingsPreview'),
    settingsError: document.getElementById('settingsError'),
    settingsApply: document.getElementById('settingsApply'),
    bgAnim: document.getElementById('setBgAnim'),
    typesHint: document.getElementById('typesHint'),
    legendItems: []
  };

  let renderer = null;
  let state = null;
  let visual = new Map();
  let config = loadConfig();
  let best = loadBest();

  let gameMode = 'solo';
  let machineLevel = 'confirme';
  let playerScores = [0, 0];
  let activePlayer = 0;
  let machinePending = false;
  let machineTimer = null;
  // Coups déjà joués dans un mode à plusieurs joueurs depuis la dernière
  // élimination : aucun d'eux ne peut être rejoué tant que le dernier coup
  // n'a pas éliminé un groupe de pièces.
  let forbiddenMoves = [];
  let machineDotTimer = null;
  const MACHINE_THINK = { debutant: 900, confirme: 1300, expert: 1700 };
  const MACHINE_PREVIEW = 1600;
  const MACHINE_ACT = 320;
  // Vitesse standard des animations de coups, pour tout le jeu (2 fois plus
  // lente que la vitesse d'origine).
  const STANDARD_PACE = reducedMotion ? 1 : 2;

  let displayScore = 0;
  let recordAtStart = 0;
  let newRecordThisGame = false;
  let bestGroup = 0;
  let maxChain = 1;
  let lastMove = null;
  let clearedBonusGiven = false;

  let epoch = 0;
  let animating = false;
  let analyzing = false;
  let gameOver = false;
  let hover = null;
  let currentHint = null;

  let analysisToken = 0;
  let analysisTimer = null;
  let modalId = null;
  let toastTimer = null;
  let reviewToken = 0;
  let reviewTimer = null;
  let reviewRestore = null;
  let reviewNav = null;
  let reviewing = false;
  let pendingReview = null;
  // Après « Revenir avant mon coup », le meilleur coup a déjà été montré :
  // le prochain coup joué depuis ce plateau n'est pas analysé.
  let skipNextReview = false;
  let rewindHideTimer = null;
  // Historique des coups en mode Entraînement : un instantané après chaque
  // coup, le premier élément étant le plateau de départ.
  let moveHistory = [];
  let historyIndex = 0;

  /* ------------------------------------------------------------------ */
  /* Stockage local                                                      */
  /* ------------------------------------------------------------------ */

  function loadConfig() {
    try {
      const raw = JSON.parse(window.localStorage.getItem(STORAGE_CONFIG) || 'null');
      if (raw && typeof raw === 'object') return E.normalizeConfig(raw);
    } catch (err) { /* stockage indisponible */ }
    return E.normalizeConfig(E.DEFAULT_CONFIG);
  }

  function saveConfig() {
    try {
      window.localStorage.setItem(STORAGE_CONFIG, JSON.stringify(config));
    } catch (err) { /* stockage indisponible */ }
  }

  function loadBest() {
    try {
      const n = parseInt(window.localStorage.getItem(STORAGE_BEST) || '0', 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBest(value) {
    try {
      window.localStorage.setItem(STORAGE_BEST, String(value));
    } catch (err) { /* stockage indisponible */ }
  }

  /* ------------------------------------------------------------------ */
  /* Petits utilitaires                                                  */
  /* ------------------------------------------------------------------ */

  function $(id) {
    return document.getElementById(id);
  }

  function formatNumber(n) {
    return numberFormatter.format(n);
  }

  function plural(n, singular, pluralForm) {
    return n > 1 ? pluralForm : singular;
  }

  function lineWithIndex(index, axis) {
    return (axis === 'col' ? 'la colonne ' : 'la ligne ') + (index + 1);
  }

  // dir -1 = haut (ou gauche pour une colonne), +1 = bas (ou droite).
  function directionLabel(dir, axis) {
    if (axis === 'col') return dir === 1 ? 'la droite' : 'la gauche';
    return dir === 1 ? 'le bas' : 'le haut';
  }

  function bump(el) {
    if (!el) return;
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  function setStatus(text, kind) {
    els.statusText.textContent = text;
    els.statusPill.classList.remove('is-idle', 'is-busy', 'is-analyzing', 'is-hint', 'is-over');
    if (kind && kind !== 'idle') els.statusPill.classList.add('is-' + kind);
    else els.statusPill.classList.add('is-idle');
  }

  function showToast(text, ms, center) {
    window.clearTimeout(toastTimer);
    els.toast.textContent = text;
    els.toast.classList.toggle('is-center', Boolean(center));
    els.toast.classList.add('show');
    toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('show');
    }, ms || 2300);
  }

  function hideToast() {
    window.clearTimeout(toastTimer);
    els.toast.classList.remove('show');
  }

  function hideRewindOverlay() {
    if (rewindHideTimer !== null) {
      window.clearTimeout(rewindHideTimer);
      rewindHideTimer = null;
    }
    if (!els.rewindOverlay) return;
    els.rewindOverlay.classList.remove('show');
    els.rewindOverlay.classList.add('hidden');
  }

  // L'horloge s'efface en douceur à la fin du rembobinage.
  function endRewindOverlay() {
    if (!els.rewindOverlay) return;
    els.rewindOverlay.classList.remove('show');
    if (rewindHideTimer !== null) window.clearTimeout(rewindHideTimer);
    rewindHideTimer = window.setTimeout(function () {
      rewindHideTimer = null;
      if (els.rewindOverlay) els.rewindOverlay.classList.add('hidden');
    }, 300);
  }

  function isSoloMode() {
    return gameMode === 'solo' || gameMode === 'training';
  }

  function forbiddenList() {
    if (isSoloMode()) return [];
    return forbiddenMoves;
  }

  function forbiddenKeys() {
    return forbiddenList().map(function (move) { return E.moveKey(move); });
  }

  function isForbiddenMove(line, dir, axis) {
    const keys = forbiddenKeys();
    if (keys.length === 0) return false;
    const key = E.moveKey({ axis: axis || 'row', row: line, dir: dir });
    return keys.indexOf(key) !== -1;
  }

  function playSound(name, opts) {
    if (!S) return;
    try { S.play(name, opts); } catch (err) { /* son ignoré */ }
  }

  function updateSoundUI() {
    if (!els.soundBtn) return;
    const on = S ? S.isEnabled() : false;
    els.soundBtn.classList.toggle('is-muted', !on);
    els.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    els.soundBtn.title = on ? 'Couper les sons' : 'Activer les sons';
  }

  /* ------------------------------------------------------------------ */
  /* Légende                                                             */
  /* ------------------------------------------------------------------ */

  function shapeSvg(shape) {
    const open = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">';
    const close = '</svg>';
    switch (shape) {
      case 'diamond':
        return open + '<polygon points="12,2.4 21.6,12 12,21.6 2.4,12" fill="currentColor"/>' + close;
      case 'circle':
        return open + '<circle cx="12" cy="12" r="8.8" fill="currentColor"/>' + close;
      case 'square':
        return open + '<rect x="3.4" y="3.4" width="17.2" height="17.2" rx="4.6" fill="currentColor"/>' + close;
      case 'triangle':
        return open + '<polygon points="12,3 21.6,19.8 2.4,19.8" fill="currentColor"/>' + close;
      case 'star':
        return open + '<polygon points="12,2.3 14.9,8.7 21.8,9.6 16.7,14.3 18,21.2 12,17.8 6,21.2 7.3,14.3 2.2,9.6 9.1,8.7" fill="currentColor"/>' + close;
      case 'hexagon':
        return open + '<polygon points="7.2,3.5 16.8,3.5 21.7,12 16.8,20.5 7.2,20.5 2.3,12" fill="currentColor"/>' + close;
      case 'cross':
        return open + '<path d="M9.2 3.2h5.6v6h6v5.6h-6v6H9.2v-6h-6V9.2h6z" fill="currentColor"/>' + close;
      default:
        return open + '<polygon points="8.4,3 15.6,3 20.9,8.3 20.9,15.7 15.6,21 8.4,21 3.1,15.7 3.1,8.3" fill="currentColor"/>' + close;
    }
  }

  function buildLegend() {
    els.legend.innerHTML = '';
    els.legendItems = TYPE_DEFS.map(function (def) {
      const li = document.createElement('li');
      li.className = 'legend-item';
      li.dataset.type = String(def.id);

      const icon = document.createElement('span');
      icon.className = 'legend-icon';
      icon.style.color = def.color;
      icon.innerHTML = shapeSvg(def.shape);

      const name = document.createElement('span');
      name.className = 'legend-name';
      name.textContent = def.name;

      const count = document.createElement('span');
      count.className = 'legend-count';
      count.textContent = '×0';

      li.appendChild(icon);
      li.appendChild(name);
      li.appendChild(count);
      els.legend.appendChild(li);
      return { li: li, count: count, id: def.id };
    });
  }

  function updateLegend() {
    if (!state) return;
    const counts = E.findTypeCounts(state);
    for (const item of els.legendItems) {
      const active = item.id < state.config.typeCount;
      item.li.classList.toggle('hidden', !active);
      if (!active) continue;
      const n = counts[item.id] || 0;
      item.count.textContent = '×' + n;
      item.count.classList.toggle('is-zero', n === 0);
      item.li.classList.toggle('is-empty', n === 0);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Affichage des compteurs                                             */
  /* ------------------------------------------------------------------ */

  function machineLevelLabel() {
    if (machineLevel === 'debutant') return 'Débutant';
    if (machineLevel === 'expert') return 'Expert';
    return 'Confirmé';
  }

  function modeLabel() {
    if (gameMode === 'versus') return 'Humain vs Humain';
    if (gameMode === 'machine') return 'Contre la machine (' + machineLevelLabel() + ')';
    if (gameMode === 'training') return 'Entraînement';
    return 'En solitaire';
  }

  function updateScoreLabel() {
    if (!els.scoreLabel) return;
    const solo = isSoloMode();
    const names = gameMode === 'versus' ? ['Joueur 1', 'Joueur 2'] : ['Vous', 'Machine'];
    els.scoreLabel.textContent = solo ? 'Score' : names[0];
    if (els.scoreLabel2) els.scoreLabel2.textContent = names[1];
    if (els.scoreStat2) els.scoreStat2.classList.toggle('hidden', solo);
    if (els.scoreStat) {
      els.scoreStat.classList.toggle('is-turn', !solo && activePlayer === 0);
      els.scoreStat.classList.toggle('is-dim', !solo && activePlayer !== 0);
    }
    if (els.scoreStat2) {
      els.scoreStat2.classList.toggle('is-turn', !solo && activePlayer === 1);
      els.scoreStat2.classList.toggle('is-dim', !solo && activePlayer !== 1);
    }
  }

  function updateScoreUI(withBump) {
    if (!state) return;
    if (isSoloMode()) {
      if (displayScore > best) {
        best = displayScore;
        saveBest(best);
        els.bestValue.textContent = formatNumber(best);
        bump(els.bestValue);
      }
      if (displayScore > recordAtStart) newRecordThisGame = true;
      els.scoreValue.textContent = formatNumber(displayScore);
      if (withBump) bump(els.scoreValue);
    } else {
      els.scoreValue.textContent = formatNumber(playerScores[0] || 0);
      if (els.scoreValue2) els.scoreValue2.textContent = formatNumber(playerScores[1] || 0);
      if (withBump) bump(activePlayer === 0 ? els.scoreValue : els.scoreValue2);
    }
  }

  function updatePiecesCount() {
    if (!state) return;
    els.piecesValue.textContent = formatNumber(E.countPieces(state));
    els.piecesValue.title = 'Pièces restantes (maximum au départ : ' + formatNumber(state.startPieces) + ')';
  }

  function updateConfigSummary() {
    if (!state || !els.modeBadge) return;
    const badge = els.modeBadge;
    badge.dataset.mode = gameMode;
    const name = gameMode === 'versus'
      ? 'Humain vs Humain'
      : (gameMode === 'machine' ? 'Contre la machine' : (gameMode === 'training' ? 'Entraînement' : 'En solitaire'));
    badge.innerHTML = '';
    const label = document.createElement('span');
    label.className = 'mode-name';
    label.textContent = name;
    badge.appendChild(label);
    if (gameMode === 'machine') {
      const level = document.createElement('span');
      level.className = 'mode-level';
      level.textContent = machineLevelLabel();
      badge.appendChild(level);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Contrôles et scène                                                  */
  /* ------------------------------------------------------------------ */

  function isInteractive() {
    return !!renderer && !!state && !animating && !analyzing && !reviewing && !machinePending && !gameOver && !modalId && !historyViewing();
  }

  function updateCursor() {
    if (!els.canvas) return;
    const hintClick = !!(renderer && reviewing && renderer.scene.hint && renderer.scene.hint.preview);
    els.canvas.style.cursor = ((renderer && renderer.scene.interactive && hover) || hintClick) ? 'pointer' : 'default';
  }

  function refreshControls() {
    if (!renderer) return;
    if (!state) {
      renderer.updateScene({ interactive: false, hover: null, forbid: null });
      els.hintBtn.disabled = true;
      els.rotateLeftBtn.disabled = true;
      els.rotateRightBtn.disabled = true;
      updateHistoryButtons();
      updateCursor();
      return;
    }
    const interactive = isInteractive();
    const rows = state.rows;
    const cols = state.cols;
    const lineHasPieces = new Array(rows).fill(false);
    const canNeg = new Array(rows).fill(false);
    const canPos = new Array(rows).fill(false);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (state.grid[r][c] !== null) {
          lineHasPieces[r] = true;
          break;
        }
      }
      canNeg[r] = E.canPush(state, r, -1, 'row') && !isForbiddenMove(r, -1, 'row');
      canPos[r] = E.canPush(state, r, 1, 'row') && !isForbiddenMove(r, 1, 'row');
    }
    const colHasPieces = new Array(cols).fill(false);
    const canColNeg = new Array(cols).fill(false);
    const canColPos = new Array(cols).fill(false);
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if (state.grid[r][c] !== null) {
          colHasPieces[c] = true;
          break;
        }
      }
      canColNeg[c] = E.canPush(state, c, -1, 'col') && !isForbiddenMove(c, -1, 'col');
      canColPos[c] = E.canPush(state, c, 1, 'col') && !isForbiddenMove(c, 1, 'col');
    }
    if (!interactive) hover = null;
    renderer.updateScene({
      mode: 'mix',
      interactive: interactive,
      lineHasPieces: lineHasPieces,
      canNeg: canNeg,
      canPos: canPos,
      colHasPieces: colHasPieces,
      canColNeg: canColNeg,
      canColPos: canColPos,
      hover: interactive ? hover : null,
      forbid: interactive ? forbiddenList() : null
    });
    els.hintBtn.disabled = !interactive;
    els.rotateLeftBtn.disabled = !interactive;
    els.rotateRightBtn.disabled = !interactive;
    updateHistoryButtons();
    updateCursor();
  }

  /* ------------------------------------------------------------------ */
  /* Analyse : reste-t-il un coup gagnant ?                              */
  /* ------------------------------------------------------------------ */

  function cancelAnalysis() {
    if (analysisTimer !== null) {
      window.clearTimeout(analysisTimer);
      analysisTimer = null;
    }
    analysisToken += 1;
    analyzing = false;
  }

  function analyzeState(wantHintNow, afterMove) {
    if (!state || !renderer) return;
    cancelAnalysis();
    const token = ++analysisToken;
    const wantHint = !!wantHintNow;

    analyzing = true;
    currentHint = null;
    els.hintBtn.classList.remove('has-hint');
    refreshControls();

    const search = E.beginSearch(state, forbiddenKeys());

    function step(budget) {
      if (token !== analysisToken) return;
      if (search.status === 'pending') {
        E.advanceSearch(search, budget);
        if (search.status === 'pending') {
          analyzing = true;
          refreshControls();
          setStatus('Analyse du plateau…', 'analyzing');
          analysisTimer = window.setTimeout(function () {
            step(5000);
          }, 14);
          return;
        }
      }

      analysisTimer = null;
      analyzing = false;

      if (token !== analysisToken) return;

      if (search.status === 'solved') {
        currentHint = search.firstMove || null;
        if (afterMove && !isSoloMode() && !gameOver) {
          activePlayer = 1 - activePlayer;
          updateScoreLabel();
        }
        if (afterMove && gameMode === 'machine' && activePlayer === 1 && !gameOver) {
          currentHint = null;
          updateScoreUI(false);
          scheduleMachineMove();
          return;
        }
        refreshControls();
        updateScoreUI(false);
        if (afterMove && gameMode === 'training' && pendingReview && !gameOver) {
          const review = pendingReview;
          pendingReview = null;
          runTrainingReview(review.state, review.played, review.meta, review.points);
        } else if (wantHint && currentHint) {
          showHint(currentHint);
        } else if (!gameOver) {
          setTurnStatus();
        }
      } else if (search.status === 'dead') {
        currentHint = null;
        if (!isSoloMode() && E.legalMoves(state, forbiddenKeys()).length === 0) {
          finishGame('draw');
        } else {
          finishGame(E.deadAction(state));
        }
      } else {
        // Ne devrait pas arriver : on rend la main sans conclure.
        refreshControls();
        if (!gameOver) setTurnStatus();
      }
    }

    step(7000);
  }

  function showHint(move) {
    if (!renderer || !move) return;
    currentHint = move;
    hover = null;
    renderer.updateScene({
      hint: { line: move.row, dir: move.dir, axis: move.axis || 'row', start: performance.now() },
      hover: null,
      shake: null
    });
    els.hintBtn.classList.add('has-hint');
    playSound('hint');
    const axis = move.axis || 'row';
    const b = move.dir === 1 ? move.row : move.row - 1;
    setStatus(
      'Indice : échangez ' + (axis === 'col' ? 'les colonnes ' : 'les lignes ') +
      (b + 1) + ' et ' + (b + 2) + '.',
      'hint'
    );
    updateCursor();
  }

  /* ------------------------------------------------------------------ */
  /* Mode entraînement : meilleur coup du plateau précédent              */
  /* ------------------------------------------------------------------ */

  function snapshotState(s) {
    return {
      config: s.config,
      rows: s.rows,
      cols: s.cols,
      grid: s.grid.map(function (row) {
        return row.map(function (p) { return p ? { id: p.id, type: p.type } : null; });
      }),
      nextId: s.nextId,
      score: s.score,
      moves: s.moves,
      orientation: (((s.orientation || 0) % 4) + 4) % 4,
      seed: s.seed,
      gameOver: !!s.gameOver,
      startPieces: s.startPieces,
      startedAt: s.startedAt
    };
  }

  function buildVisualFromState(s) {
    const map = new Map();
    for (let r = 0; r < s.rows; r++) {
      for (let c = 0; c < s.cols; c++) {
        const p = s.grid[r][c];
        if (p) map.set(p.id, { type: p.type, r: r, c: c, scale: 1, alpha: 1, reveal: 0 });
      }
    }
    return map;
  }

  /* ------------------------------------------------------------------ */
  /* Mode entraînement : historique des coups                            */
  /* ------------------------------------------------------------------ */

  function historyViewing() {
    return gameMode === 'training' && moveHistory.length > 0 && historyIndex < moveHistory.length - 1;
  }

  function canBrowseHistory() {
    return gameMode === 'training' && !!state && !animating && !analyzing && !reviewing &&
      !machinePending && !gameOver && !modalId;
  }

  function currentHistoryMeta() {
    return {
      lastMove: lastMove ? { points: lastMove.points, chain: lastMove.chain, groups: lastMove.groups } : null,
      maxChain: maxChain,
      bestGroup: bestGroup,
      clearedBonusGiven: clearedBonusGiven,
      newRecordThisGame: newRecordThisGame
    };
  }

  function updateHistoryButtons() {
    const training = gameMode === 'training';
    if (els.boardFooter) els.boardFooter.classList.toggle('has-history', training);
    const show = training && !reviewing;
    if (els.historyPrev) els.historyPrev.classList.toggle('hidden', !show);
    if (els.historyNext) els.historyNext.classList.toggle('hidden', !show);
    const can = canBrowseHistory();
    if (els.historyPrev) els.historyPrev.disabled = !can || historyIndex <= 0;
    if (els.historyNext) els.historyNext.disabled = !can || historyIndex >= moveHistory.length - 1;
  }

  function resetMoveHistory() {
    moveHistory = [];
    historyIndex = 0;
    if (gameMode !== 'training' || !state) {
      updateHistoryButtons();
      return;
    }
    moveHistory.push({ snap: snapshotState(state), meta: currentHistoryMeta() });
    historyIndex = 0;
    updateHistoryButtons();
  }

  function pushMoveHistory(res) {
    if (gameMode !== 'training' || !state) return;
    moveHistory = moveHistory.slice(0, historyIndex + 1);
    moveHistory.push({
      snap: snapshotState(state),
      meta: currentHistoryMeta(),
      // Événements du coup : ils permettent de rejouer les animations
      // quand on navigue dans l'historique.
      events: res && res.events ? res.events : null
    });
    historyIndex = moveHistory.length - 1;
    updateHistoryButtons();
  }

  function replaceLastMoveHistory() {
    if (gameMode !== 'training' || !state || moveHistory.length === 0) return;
    moveHistory[moveHistory.length - 1] = { snap: snapshotState(state), meta: currentHistoryMeta() };
    historyIndex = moveHistory.length - 1;
    updateHistoryButtons();
  }

  function dropLastMoveHistory() {
    if (gameMode !== 'training' || moveHistory.length <= 1) return;
    moveHistory.pop();
    historyIndex = moveHistory.length - 1;
    updateHistoryButtons();
  }

  // Affiche le plateau d'un coup passé (ou du coup le plus récent).
  function showHistoryEntry(index) {
    if (!renderer || !moveHistory[index]) return;
    const entry = moveHistory[index];
    const m = entry.meta || {};
    historyIndex = index;
    state = snapshotState(entry.snap);
    state.gameOver = false;
    lastMove = m.lastMove ? { points: m.lastMove.points, chain: m.lastMove.chain, groups: m.lastMove.groups } : null;
    if (m.maxChain != null) maxChain = m.maxChain;
    if (m.bestGroup != null) bestGroup = m.bestGroup;
    clearedBonusGiven = !!m.clearedBonusGiven;
    newRecordThisGame = !!m.newRecordThisGame;
    displayScore = state.score;
    hover = null;
    currentHint = null;
    if (els.hintBtn) els.hintBtn.classList.remove('has-hint');
    if (els.fxLayer) els.fxLayer.innerHTML = '';
    visual = buildVisualFromState(state);
    renderer.clearParticles();
    renderer.setPieces(visual);
    renderer.updateScene({
      hint: null, hover: null, shake: null,
      rotation: ((state.orientation || 0) % 4) * Math.PI / 2
    });
    if (els.scoreValue) els.scoreValue.textContent = formatNumber(displayScore);
    updatePiecesCount();
    updateLegend();
    refreshControls();
    if (index === moveHistory.length - 1) {
      updateScoreUI(false);
      setTurnStatus();
    } else {
      setStatus('Historique : coup ' + index + ' sur ' + (moveHistory.length - 1) + '.', 'hint');
    }
  }

  // Anime le plateau affiché jusqu'à l'instantané donné : les pièces
  // glissent vers leur place, les pièces éliminées réapparaissent et les
  // pièces arrivées s'effacent.
  async function animateVisualToSnapshot(targetSnap) {
    const startMap = new Map();
    for (const entry of visual) {
      const p = entry[1];
      startMap.set(entry[0], { type: p.type, r: p.r, c: p.c });
    }
    const endMap = new Map();
    for (let r = 0; r < targetSnap.rows; r++) {
      for (let c = 0; c < targetSnap.cols; c++) {
        const p = targetSnap.grid[r][c];
        if (p) endMap.set(p.id, { type: p.type, r: r, c: c });
      }
    }
    const rw = new Map();
    const toMove = [];
    const toAppear = [];
    const toVanish = [];
    for (const entry of endMap) {
      const id = entry[0];
      const target = entry[1];
      const src = startMap.get(id);
      if (src) {
        const p = { type: target.type, r: src.r, c: src.c, scale: 1, alpha: 1, reveal: 0 };
        rw.set(id, p);
        toMove.push({ p: p, fromR: src.r, fromC: src.c, toR: target.r, toC: target.c });
      } else {
        const p = { type: target.type, r: target.r, c: target.c, scale: 0.4, alpha: 0, reveal: 0 };
        rw.set(id, p);
        toAppear.push(p);
      }
    }
    for (const entry of startMap) {
      if (endMap.has(entry[0])) continue;
      const src = entry[1];
      const p = { type: src.type, r: src.r, c: src.c, scale: 1, alpha: 1, reveal: 0 };
      rw.set(entry[0], p);
      toVanish.push(p);
    }
    visual = rw;
    renderer.setPieces(visual);
    const duration = reducedMotion ? 280 : 1800;
    return tween(duration, function (t) {
      const k = easeInOutQuad(t);
      for (const it of toMove) {
        it.p.r = it.fromR + (it.toR - it.fromR) * k;
        it.p.c = it.fromC + (it.toC - it.fromC) * k;
      }
      for (const p of toAppear) {
        p.alpha = k;
        p.scale = 0.4 + 0.6 * k;
      }
      for (const p of toVanish) {
        p.alpha = 1 - k;
        p.scale = 1 - 0.5 * k;
      }
    });
  }

  // Rejoue les animations du coup menant à l'entrée donnée (échange, chute,
  // élimination, arrivée) et les sons associés.
  async function animateHistoryForward(toEntry, myEpoch) {
    const events = toEntry.events;
    renderer.updateScene({ hint: null, hover: null, shake: null });
    if (!events || events.length === 0) {
      setStatus('Les pièces reprennent leur place…', 'busy');
      return animateVisualToSnapshot(toEntry.snap);
    }
    for (const ev of events) {
      if (myEpoch !== epoch) return false;
      if (ev.kind === 'swap') {
        setStatus(ev.axis === 'col' ? 'Les colonnes échangent leurs places…' : 'Les lignes échangent leurs places…', 'busy');
      } else if (ev.kind === 'fall') {
        setStatus('Les pièces tombent…', 'busy');
      } else if (ev.kind === 'remove') {
        const total = ev.groups.reduce(function (n, group) { return n + group.cells.length; }, 0);
        setStatus(ev.chain > 1 ? 'Chaîne ×' + ev.chain + ' !' : 'Regroupement de ' + total + ' pièces !', 'busy');
      } else if (ev.kind === 'spawn') {
        setStatus('De nouvelles pièces arrivent par le haut…', 'busy');
      }
      const ok = await animateEvent(ev, myEpoch, STANDARD_PACE, true);
      if (!ok) return false;
    }
    return true;
  }

  // Boutons précédent / suivant : le passage d'un coup à l'autre est animé.
  async function stepHistory(delta) {
    if (!canBrowseHistory()) return;
    const target = historyIndex + delta;
    if (target < 0 || target >= moveHistory.length) return;
    const myEpoch = epoch;
    animating = true;
    refreshControls();
    let ok = false;
    if (delta > 0) {
      ok = await animateHistoryForward(moveHistory[target], myEpoch);
    } else {
      setStatus('Retour en arrière…', 'busy');
      ok = await animateVisualToSnapshot(moveHistory[target].snap);
    }
    if (myEpoch !== epoch) return;
    animating = false;
    if (!ok) {
      refreshControls();
      return;
    }
    showHistoryEntry(target);
  }

  function endReviewVisual() {
    if (!reviewRestore) return;
    const fn = reviewRestore;
    reviewRestore = null;
    fn();
  }

  function cancelReview() {
    if (reviewTimer !== null) {
      window.clearTimeout(reviewTimer);
      reviewTimer = null;
    }
    reviewToken += 1;
    pendingReview = null;
    hideRewindOverlay();
    endReviewVisual();
  }

  // Points rapportés par un coup joué depuis le plateau d'avant coup : le
  // gain réel de score, bonus de 500 compris si le plateau est vidé.
  function scoreReviewMove(reviewState, mv, meta) {
    const sim = snapshotState(reviewState);
    const before = sim.score;
    const res = E.push(sim, mv.row, mv.dir, mv.axis);
    if (!res.ok) return null;
    let points = sim.score - before;
    if (E.countPieces(sim) === 0 && !(meta && meta.clearedBonusGiven)) points += 500;
    return { move: mv, points: points };
  }

  // Meilleur coup : un coup qui rapporte strictement plus de points que le
  // coup joué. Un coup de même score ne compte pas comme meilleur. Les points
  // du coup joué viennent du coup réel quand ils sont fournis.
  function findBestReviewMove(reviewState, played, meta, playedPointsActual) {
    let playedPoints = 0;
    if (playedPointsActual != null) {
      playedPoints = playedPointsActual;
    } else {
      const playedScore = scoreReviewMove(reviewState, played, meta);
      playedPoints = playedScore ? playedScore.points : 0;
    }
    let best = null;
    for (const mv of E.legalMoves(reviewState, [])) {
      const scored = scoreReviewMove(reviewState, mv, meta);
      if (!scored) continue;
      if (!best || scored.points > best.points) best = scored;
    }
    const bestPoints = best ? best.points : 0;
    return {
      move: best && bestPoints > playedPoints ? best.move : null,
      points: bestPoints,
      playedPoints: playedPoints
    };
  }

  function runTrainingReview(reviewState, played, meta, playedPoints) {
    cancelReview();
    const token = ++reviewToken;
    const myEpoch = epoch;
    setStatus('Analyse du meilleur coup…', 'analyzing');

    const result = findBestReviewMove(reviewState, played, meta, playedPoints);
    if (token !== reviewToken || myEpoch !== epoch || gameOver) return;

    if (!result.move) {
      if (result.points === 0 && result.playedPoints === 0) {
        setStatus('Aucun meilleur coup : aucune élimination possible.', 'idle');
      } else {
        setStatus('Meilleur coup ! Vous avez joué le meilleur coup.', 'hint');
        showToast('Meilleur coup !', 2000);
      }
      return;
    }

    const move = result.move;
    setStatus('Un meilleur coup existe. Il va être montré.', 'hint');
    playReviewMove(reviewState, move, played, token, myEpoch, meta, result);
  }

  // Étapes du meilleur coup : chaque étape est un plateau complet,
  // accompagné de l'événement du moteur qui la produit.
  function buildReviewFrames(reviewState, move) {
    const sim = snapshotState(reviewState);
    const res = E.push(sim, move.row, move.dir, move.axis);
    if (!res.ok) return null;

    const pieces = new Map();
    for (let r = 0; r < reviewState.rows; r++) {
      for (let c = 0; c < reviewState.cols; c++) {
        const p = reviewState.grid[r][c];
        if (p) pieces.set(p.id, { type: p.type, r: r, c: c });
      }
    }
    function snapshot() {
      const map = new Map();
      for (const entry of pieces) {
        map.set(entry[0], { type: entry[1].type, r: entry[1].r, c: entry[1].c });
      }
      return map;
    }

    const events = res.events;
    const frames = [{ text: 'Plateau avant votre coup.', map: snapshot(), eventIndex: -1 }];
    for (let ei = 0; ei < events.length; ei++) {
      const ev = events[ei];
      let text = '';
      if (ev.kind === 'swap') {
        const colAxis = ev.axis === 'col';
        for (const p of pieces.values()) {
          const pos = colAxis ? p.c : p.r;
          if (pos === ev.row) {
            if (colAxis) p.c = ev.other; else p.r = ev.other;
          } else if (pos === ev.other) {
            if (colAxis) p.c = ev.row; else p.r = ev.row;
          }
        }
        text = 'Meilleur coup : ' + (colAxis ? 'échange des colonnes ' : 'échange des lignes ') +
          (ev.row + 1) + ' et ' + (ev.other + 1) + '.';
      } else if (ev.kind === 'fall') {
        for (const m of ev.moves) {
          const p = pieces.get(m.id);
          if (p) { p.r = m.toR; p.c = m.toC; }
        }
        text = 'Meilleur coup : les pièces tombent.';
      } else if (ev.kind === 'remove') {
        let total = 0;
        for (const group of ev.groups) {
          for (const cell of group.cells) { pieces.delete(cell.id); total += 1; }
        }
        text = ev.chain > 1
          ? 'Meilleur coup : chaîne ×' + ev.chain + ', ' + total + ' pièces éliminées (+' + formatNumber(ev.points) + ').'
          : 'Meilleur coup : regroupement de ' + total + ' pièces éliminées (+' + formatNumber(ev.points) + ').';
      } else if (ev.kind === 'spawn') {
        for (const sp of ev.pieces) pieces.set(sp.id, { type: sp.type, r: sp.r, c: sp.c });
        const n = ev.pieces.length;
        text = 'Meilleur coup : ' + n + ' nouvelle' + (n > 1 ? 's' : '') + ' pièce' + (n > 1 ? 's' : '') +
          (n > 1 ? ' arrivent.' : ' arrive.');
      }
      frames.push({ text: text, map: snapshot(), eventIndex: ei });
    }
    frames.push({
      text: 'Meilleur coup : plateau après le coup' +
        (res.turnPoints > 0 ? ' (+' + formatNumber(res.turnPoints) + ' points).' : '.'),
      map: snapshot(),
      eventIndex: -1
    });
    return { frames: frames, events: events };
  }

  // Après le rembobinage, le bouton du meilleur coup clignote : un clic sur
  // ce bouton déroule le coup en entier, à la vitesse standard du jeu.
  // Les trois choix s'affichent ensuite.
  // (le coup est choisi par findBestReviewMove : il rapporte plus de points
  // que celui du joueur)
  async function playReviewMove(reviewState, move, played, token, myEpoch, meta, result) {
    if (!renderer || !reviewState) return;
    const plan = buildReviewFrames(reviewState, move);
    if (!plan) return;
    const frames = plan.frames;
    const events = plan.events;
    const bestPoints = result && result.points != null ? result.points : 0;
    const playedPoints = result && result.playedPoints != null ? result.playedPoints : 0;

    const axis = move.axis || 'row';

    const realVisual = visual;
    reviewing = true;
    refreshControls();

    const session = { index: 0, busy: false, closed: false, phase: 'wait' };
    let runId = 0;

    function alive() {
      return token === reviewToken && myEpoch === epoch && !gameOver && !session.closed;
    }

    function teardown() {
      if (reviewRestore === restoreReal) reviewRestore = null;
      reviewNav = null;
      reviewing = false;
      session.closed = true;
      session.busy = false;
      runId += 1;
      hideRewindOverlay();
      hideToast();
      if (els.reviewBar) els.reviewBar.classList.add('hidden');
      if (els.statusPill) els.statusPill.classList.remove('hidden');
      if (renderer) renderer.updateScene({ hint: null, hover: null, shake: null });
      updateCursor();
    }

    // Quitte la revue et remet le plateau réel (celui d'après votre coup).
    function restoreReal() {
      visual = realVisual;
      for (const p of realVisual.values()) { p.alpha = 1; p.scale = 1; p.reveal = 0; }
      if (state) displayScore = state.score;
      teardown();
      if (renderer) {
        renderer.clearParticles();
        renderer.setPieces(visual);
        if (state) updateScoreUI(false);
        refreshControls();
      }
    }
    reviewRestore = restoreReal;

    function frameVisual(k, alpha) {
      const map = new Map();
      for (const entry of frames[k].map) {
        map.set(entry[0], {
          type: entry[1].type, r: entry[1].r, c: entry[1].c,
          scale: 1, alpha: alpha === undefined ? 1 : alpha, reveal: 0
        });
      }
      return map;
    }

    // Les trois choix ne s'affichent qu'après le déroulé du meilleur coup.
    function updateReviewBar() {
      if (!els.reviewBar) return;
      const show = session.phase === 'choose';
      els.reviewBar.classList.toggle('hidden', !show);
      if (!show) {
        if (els.statusPill) els.statusPill.classList.remove('hidden');
        return;
      }
      // Le panneau de choix remplace la zone de message.
      if (els.statusPill) els.statusPill.classList.add('hidden');
      if (els.reviewCompare) {
        els.reviewCompare.textContent =
          'Votre coup : +' + formatNumber(playedPoints) + ' points. ' +
          'Meilleur coup : +' + formatNumber(bestPoints) + ' points.';
      }
      if (els.reviewKeep) els.reviewKeep.disabled = session.busy;
      if (els.reviewStay) els.reviewStay.disabled = session.busy;
      if (els.reviewUndo) els.reviewUndo.disabled = session.busy;
    }

    // Si le plateau affiché n'est plus celui d'avant le coup (des étapes du
    // meilleur coup ont été parcourues), on rembobine jusqu'à ce plateau.
    async function rewindToStartIfNeeded() {
      if (session.index <= 0) return true;
      const run = ++runId;
      session.busy = true;
      updateReviewBar();
      setStatus('Retour avant votre coup…', 'hint');
      renderer.updateScene({ hint: null, hover: null, shake: null });
      const ok = await rewindPlayedMove();
      if (run !== runId || !alive() || !ok) return false;
      endRewindOverlay();
      hideToast();
      session.index = 0;
      session.busy = false;
      updateReviewBar();
      return alive();
    }

    // Remet l'état de jeu juste avant le coup du joueur (le coup est retiré
    // de l'historique), sans rien animer.
    function restoreBeforeMove() {
      const m = meta || {};
      state = snapshotState(reviewState);
      state.gameOver = false;
      lastMove = m.lastMove || null;
      maxChain = m.maxChain != null ? m.maxChain : maxChain;
      bestGroup = m.bestGroup != null ? m.bestGroup : bestGroup;
      clearedBonusGiven = !!m.clearedBonusGiven;
      newRecordThisGame = !!m.newRecordThisGame;
      if (m.forbiddenMoves) forbiddenMoves = m.forbiddenMoves.slice();
      if (m.playerScores) playerScores = m.playerScores.slice();
      if (m.activePlayer != null) activePlayer = m.activePlayer;
      displayScore = state.score;
      dropLastMoveHistory();
      if (els.fxLayer) els.fxLayer.innerHTML = '';
      currentHint = null;
      els.hintBtn.classList.remove('has-hint');
      visual = buildVisualFromState(state);
      renderer.clearParticles();
      renderer.setPieces(visual);
      teardown();
      updateScoreUI(false);
      updatePiecesCount();
      updateLegend();
      refreshControls();
      setTurnStatus();
    }

    // Montre le coup qui va être joué (surbrillance des deux lignes ou
    // colonnes), laisse un temps pour le voir, puis le joue pour de vrai.
    async function playChosenMove(chosen, skipReview) {
      const ax = chosen.axis || 'row';
      const b = chosen.dir === 1 ? chosen.row : chosen.row - 1;
      animating = true;
      refreshControls();
      setStatus(
        'Échange des ' + (ax === 'col' ? 'colonnes ' : 'lignes ') +
        (b + 1) + ' et ' + (b + 2) + '.',
        'hint'
      );
      renderer.updateScene({
        hint: { line: chosen.row, dir: chosen.dir, axis: ax, start: performance.now(), preview: true },
        hover: null,
        shake: null
      });
      playSound('hint');
      await waitMs(reducedMotion ? 250 : 900);
      if (myEpoch !== epoch || token !== reviewToken || gameOver) {
        animating = false;
        refreshControls();
        return;
      }
      renderer.updateScene({ hint: null });
      animating = false;
      performPush(chosen.row, chosen.dir, ax, STANDARD_PACE, skipReview);
    }

    // Conserve le meilleur coup : le déroulé a déjà montré la situation
    // finale, qui est celle du plateau affiché. Le coup est donc validé
    // sans rembobinage ni nouveau rejeu. Le coup du joueur est remplacé par
    // le meilleur coup dans l'historique.
    async function keepBest() {
      if (session.busy || !alive()) return;
      const m = meta || {};
      const before = snapshotState(reviewState);
      const sim = snapshotState(reviewState);
      const res = E.push(sim, move.row, move.dir, axis);
      if (!res.ok) return;

      state = sim;
      state.gameOver = false;
      lastMove = m.lastMove || null;
      maxChain = m.maxChain != null ? m.maxChain : maxChain;
      bestGroup = m.bestGroup != null ? m.bestGroup : bestGroup;
      clearedBonusGiven = !!m.clearedBonusGiven;
      newRecordThisGame = !!m.newRecordThisGame;
      if (m.forbiddenMoves) forbiddenMoves = m.forbiddenMoves.slice();
      if (m.playerScores) playerScores = m.playerScores.slice();
      if (m.activePlayer != null) activePlayer = m.activePlayer;

      let bonus = 0;
      if (E.countPieces(state) === 0 && !clearedBonusGiven) {
        clearedBonusGiven = true;
        bonus = 500;
        state.score += bonus;
        playSound('bonus');
      }
      lastMove = { points: res.turnPoints + bonus, chain: res.lastChain || 0, groups: res.groupsCleared };
      maxChain = Math.max(maxChain, res.lastChain || 1);
      bestGroup = Math.max(bestGroup, res.bestGroup || 0);
      displayScore = state.score;
      dropLastMoveHistory();
      pushMoveHistory(res);

      teardown();
      if (els.fxLayer) els.fxLayer.innerHTML = '';
      currentHint = null;
      if (els.hintBtn) els.hintBtn.classList.remove('has-hint');
      visual = buildVisualFromState(state);
      renderer.clearParticles();
      renderer.setPieces(visual);
      renderer.updateScene({
        hint: null, hover: null, shake: null,
        rotation: ((state.orientation || 0) % 4) * Math.PI / 2
      });
      updateScoreUI(false);
      updatePiecesCount();
      updateLegend();
      refreshControls();
      pendingReview = {
        state: before,
        played: { axis: axis === 'col' ? 'col' : 'row', row: move.row, dir: move.dir },
        meta: m,
        points: res.turnPoints + bonus
      };
      analyzeState(false, true);
    }

    // Rester sur mon coup : le coup du joueur est joué pour de vrai.
    async function stayOnMove() {
      if (session.busy || !alive()) return;
      const ready = await rewindToStartIfNeeded();
      if (!ready) return;
      restoreBeforeMove();
      if (played) playChosenMove(played, true);
    }

    // Revenir à la situation avant votre coup : votre coup est annulé.
    // Le meilleur coup a déjà été montré : le prochain coup joué depuis ce
    // plateau ne sera pas examiné.
    async function undoMove() {
      if (session.busy || !alive()) return;
      const ready = await rewindToStartIfNeeded();
      if (!ready) return;
      restoreBeforeMove();
      skipNextReview = true;
      showToast('Retour avant votre coup.', 1800);
    }

    // Avance d'une étape : rejoue l'événement du moteur (échange, chute,
    // élimination, arrivée) avec son animation et son son.
    // 3) Le meilleur coup est proposé : son bouton clignote. Un clic sur ce
    // bouton lance le déroulé du coup.
    function askForClick() {
      session.phase = 'wait';
      updateReviewBar();
      setStatus('Meilleur coup : cliquez sur le bouton en surbrillance pour le voir.', 'hint');
      renderer.updateScene({
        hint: { line: move.row, dir: move.dir, axis: axis, start: performance.now(), preview: true },
        hover: null,
        shake: null
      });
      playSound('hint');
      updateCursor();
    }

    function onHintHit(hit) {
      if (session.phase !== 'wait' || session.busy || !alive()) return false;
      const hitAxis = hit.axis || 'row';
      const hitBoundary = hit.dir === 1 ? hit.line : hit.line - 1;
      const targetBoundary = move.dir === 1 ? move.row : move.row - 1;
      if (hitAxis !== axis || hitBoundary !== targetBoundary) return true;
      startDemo();
      return true;
    }

    // Déroulé automatique du meilleur coup, à la vitesse standard, puis
    // affichage des trois choix.
    async function startDemo() {
      if (session.busy || !alive()) return;
      const run = ++runId;
      session.busy = true;
      session.phase = 'demo';
      updateReviewBar();
      renderer.updateScene({ hint: null, hover: null, shake: null });
      updateCursor();
      const pace = STANDARD_PACE;
      for (let k = 1; k < frames.length; k++) {
        const evIndex = frames[k].eventIndex;
        setStatus(frames[k].text, 'hint');
        if (evIndex >= 0 && events[evIndex]) {
          const ok = await animateEvent(events[evIndex], myEpoch, pace, true);
          if (run !== runId || !alive() || !ok) return;
        }
        session.index = k;
      }
      session.busy = false;
      session.phase = 'choose';
      updateReviewBar();
    }

    reviewNav = {
      hintHit: onHintHit,
      stay: stayOnMove,
      keepBest: keepBest,
      undo: undoMove
    };

    // Rembobinage : le coup joué est annulé à l'écran, dans le sens inverse,
    // pendant qu'une horloge tourne à l'envers au centre de la grille.
    async function rewindPlayedMove() {
      const startMap = new Map();
      for (const entry of visual) {
        const p = entry[1];
        startMap.set(entry[0], { type: p.type, r: p.r, c: p.c });
      }
      const endMap = frames[0].map;
      const rw = new Map();
      const toMove = [];
      const toAppear = [];
      const toVanish = [];
      for (const entry of endMap) {
        const id = entry[0];
        const target = entry[1];
        const src = startMap.get(id);
        if (src) {
          const p = { type: target.type, r: src.r, c: src.c, scale: 1, alpha: 1, reveal: 0 };
          rw.set(id, p);
          toMove.push({ p: p, fromR: src.r, fromC: src.c, toR: target.r, toC: target.c });
        } else {
          // Pièce éliminée par votre coup : elle réapparaît à sa place.
          const p = { type: target.type, r: target.r, c: target.c, scale: 0.4, alpha: 0, reveal: 0 };
          rw.set(id, p);
          toAppear.push(p);
        }
      }
      for (const entry of startMap) {
        if (endMap.has(entry[0])) continue;
        // Pièce arrivée après votre coup : elle s'efface.
        const src = entry[1];
        const p = { type: src.type, r: src.r, c: src.c, scale: 1, alpha: 1, reveal: 0 };
        rw.set(entry[0], p);
        toVanish.push(p);
      }
      visual = rw;
      renderer.setPieces(visual);

      if (els.rewindOverlay) {
        els.rewindOverlay.classList.remove('hidden');
        void els.rewindOverlay.offsetWidth;
        els.rewindOverlay.classList.add('show');
      }
      playSound('rewind');

      const fromScore = displayScore;
      const toScore = reviewState.score;
      const duration = reducedMotion ? 280 : 2400;
      const ok = await tween(duration, function (t) {
        const k = easeInOutQuad(t);
        for (const it of toMove) {
          it.p.r = it.fromR + (it.toR - it.fromR) * k;
          it.p.c = it.fromC + (it.toC - it.fromC) * k;
        }
        for (const p of toAppear) {
          p.alpha = k;
          p.scale = 0.4 + 0.6 * k;
        }
        for (const p of toVanish) {
          p.alpha = 1 - k;
          p.scale = 1 - 0.5 * k;
        }
        if (toScore !== fromScore && els.scoreValue) {
          displayScore = Math.round(fromScore + (toScore - fromScore) * k);
          els.scoreValue.textContent = formatNumber(displayScore);
        }
      });
      if (!ok) { hideRewindOverlay(); return false; }
      visual = frameVisual(0);
      renderer.setPieces(visual);
      displayScore = toScore;
      if (els.scoreValue) els.scoreValue.textContent = formatNumber(displayScore);
      return true;
    }

    // 1) Annonce : un meilleur coup existe et il va être montré.
    const announce = 'Un meilleur coup existe. Il va être montré.';
    setStatus(announce, 'hint');
    showToast(announce, reducedMotion ? 1000 : 2000, true);
    await waitMs(reducedMotion ? 1000 : 2000);
    if (!alive()) { endReviewVisual(); return; }
    hideToast();

    // 2) Rembobinage : votre coup est annulé à l'écran.
    setStatus('Retour avant votre coup…', 'hint');
    const rewound = await rewindPlayedMove();
    if (!alive()) { endReviewVisual(); return; }
    if (!rewound) return;
    endRewindOverlay();
    askForClick();
  }

  function onHintClick() {
    if (!isInteractive() || !state) return;
    if (currentHint) {
      showHint(currentHint);
      showToast('Cliquez sur le bouton lumineux entre les deux lignes ou colonnes.', 2000);
      return;
    }
    analyzeState(true);
  }

  /* ------------------------------------------------------------------ */
  /* Fin de partie                                                       */
  /* ------------------------------------------------------------------ */

  function finishGame(outcome) {
    if (!state || !renderer) return;
    cancelReview();
    analysisToken += 1;
    if (analysisTimer !== null) {
      window.clearTimeout(analysisTimer);
      analysisTimer = null;
    }
    clearMachine();
    analyzing = false;
    gameOver = true;
    state.gameOver = true;
    currentHint = null;
    hover = null;

    displayScore = state.score;
    updateScoreUI(false);

    renderer.updateScene({ hint: null, hover: null, shake: null });
    refreshControls();
    els.hintBtn.classList.remove('has-hint');

    const pieces = E.countPieces(state);
    const noWinner = outcome === 'draw';
    const victory = !noWinner && (outcome === 'victory' || (outcome !== 'defeat' && pieces === 0));
    playSound(victory ? 'victory' : 'defeat');
    if (isSoloMode()) {
      els.gameOverEyebrow.textContent = victory ? 'Victoire' : 'Défaite';
      els.gameOverTitle.textContent = victory ? 'Plus une seule pièce !' : 'Plus aucun alignement possible';
      els.gameOverText.textContent = victory
        ? 'Vous avez éliminé toutes les pièces. Le bonus de 500 points est inclus dans votre score.'
        : 'Plus aucun alignement n’est possible sans réussir à vider le plateau.';
      els.finalScoreLabel.textContent = 'Score final';
      els.finalScore.textContent = formatNumber(state.score);
    } else {
      const names = gameMode === 'machine' ? ['Vous', 'La machine'] : ['Joueur 1', 'Joueur 2'];
      const p0 = playerScores[0] || 0;
      const p1 = playerScores[1] || 0;
      const winner = p0 === p1 ? null : (p0 > p1 ? 0 : 1);
      els.gameOverEyebrow.textContent = noWinner || !victory ? 'Partie terminée' : 'Victoire';
      els.gameOverTitle.textContent = noWinner
        ? 'Aucun vainqueur'
        : (winner === null ? 'Égalité !' : (names[winner] + ' gagne !'));
      els.gameOverText.textContent = noWinner
        ? 'Plus aucun coup n’est possible : tous les échanges disponibles ont déjà été joués depuis la dernière élimination.'
        : (victory
          ? 'Toutes les pièces ont été éliminées. Le bonus de 500 points est inclus dans le score.'
          : 'Plus aucun alignement n’est possible.');
      els.finalScoreLabel.textContent = names[0] + ' — ' + names[1];
      els.finalScore.textContent = formatNumber(p0) + ' – ' + formatNumber(p1);
    }
    els.finalMoves.textContent = formatNumber(state.moves);
    els.finalBestGroup.textContent = String(bestGroup);
    els.finalChain.textContent = '×' + maxChain;
    els.finalRecord.classList.toggle('hidden', !(isSoloMode() && newRecordThisGame && state.score > 0));

    els.gameOver.classList.remove('hidden');
    els.gameOver.classList.toggle('is-victory', victory);
    els.gameOver.classList.toggle('is-defeat', !victory);
    setStatus(
      noWinner ? 'Partie terminée : aucun vainqueur' : (victory ? 'Victoire : plateau vidé !' : 'Défaite : partie terminée'),
      'over'
    );

    window.setTimeout(function () {
      if (gameOver && !modalId && document.activeElement !== els.overlayReplay) {
        try { els.overlayReplay.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
    }, 80);
  }

  /* ------------------------------------------------------------------ */
  /* Animations                                                          */
  /* ------------------------------------------------------------------ */

  function easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function easeInCubic(t) {
    return t * t * t;
  }

  function tween(duration, update) {
    return new Promise(function (resolve) {
      const myEpoch = epoch;
      const start = performance.now();
      function frame(now) {
        if (myEpoch !== epoch) {
          resolve(false);
          return;
        }
        const t = duration <= 0 ? 1 : Math.min(1, (now - start) / duration);
        update(t);
        if (t < 1) {
          window.requestAnimationFrame(frame);
        } else {
          resolve(true);
        }
      }
      window.requestAnimationFrame(frame);
    });
  }

  function waitMs(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms);
    });
  }

  function spawnScorePopup(x, y, mainText, subText, extraClass) {
    const pop = document.createElement('div');
    pop.className = 'score-pop' + (extraClass ? ' ' + extraClass : '');
    pop.style.left = Math.round(x) + 'px';
    pop.style.top = Math.round(y) + 'px';

    const main = document.createElement('span');
    main.textContent = mainText;
    pop.appendChild(main);

    if (subText) {
      const sub = document.createElement('small');
      sub.textContent = subText;
      pop.appendChild(sub);
    }

    els.fxLayer.appendChild(pop);
    pop.addEventListener('animationend', function () { pop.remove(); });
    window.setTimeout(function () { pop.remove(); }, 1600);
  }

  async function animateEvent(ev, myEpoch, pace, review) {
    if (myEpoch !== epoch) return false;
    const k_pace = pace || STANDARD_PACE;

    if (ev.kind === 'spawn') {
      playSound('spawn');
      // Nouvelles pièces ajoutées après une élimination : elles surgissent
      // en haut de la grille avec un halo, avant de tomber si elles n'ont
      // pas d'appui.
      // Les pièces déjà présentes sur le plateau restent en place.
      const items = [];
      for (const sp of ev.pieces) {
        const p = { type: sp.type, r: sp.r, c: sp.c, scale: 0.25, alpha: 0, reveal: 0 };
        visual.set(sp.id, p);
        items.push(p);
      }
      const ok = await tween(MOTION.spawn * k_pace, function (t) {
        const k = 1 - Math.pow(1 - t, 3);
        for (const p of items) {
          p.scale = 0.25 + 0.75 * k + 0.12 * Math.sin(Math.PI * t);
          p.alpha = Math.min(1, t * 1.6);
          p.reveal = 1 - t;
        }
      });
      if (!ok) return false;
      for (const p of items) {
        p.scale = 1;
        p.alpha = 1;
        p.reveal = 0;
      }
      return true;
    }

    if (ev.kind === 'swap') {
      playSound('swap');
      // Les pièces des deux rangées (ou colonnes) voisines glissent d'une
      // ligne dans l'autre.
      const colAxis = ev.axis === 'col';
      const row = ev.row;
      const other = ev.other;
      const items = [];
      for (const p of visual.values()) {
        const pos = colAxis ? p.c : p.r;
        if (pos === row) items.push({ p: p, from: row, to: other });
        else if (pos === other) items.push({ p: p, from: other, to: row });
      }
      return tween(MOTION.shift * k_pace, function (t) {
        const k = easeInOutQuad(t);
        for (const it of items) {
          if (colAxis) it.p.c = it.from + (it.to - it.from) * k;
          else it.p.r = it.from + (it.to - it.from) * k;
        }
      });
    }

    if (ev.kind === 'fall') {
      playSound('fall');
      const items = [];
      for (const m of ev.moves) {
        const p = visual.get(m.id);
        if (p) items.push({ p: p, fromR: p.r, toR: m.toR, fromC: p.c, toC: m.toC });
      }
      return tween(MOTION.fall * k_pace, function (t) {
        const k = t * t;
        for (const it of items) {
          it.p.r = it.fromR + (it.toR - it.fromR) * k;
          it.p.c = it.fromC + (it.toC - it.fromC) * k;
        }
      });
    }

    if (ev.kind === 'remove') {
      const cells = [];
      let sx = 0;
      let sy = 0;
      for (const group of ev.groups) {
        for (const cell of group.cells) {
          cells.push(cell);
          const cc = renderer.cellCenter(cell.r, cell.c);
          sx += cc.x;
          sy += cc.y;
        }
      }
      if (cells.length === 0) return true;

      const targets = [];
      for (const cell of cells) {
        const p = visual.get(cell.id);
        if (p) targets.push(p);
      }
      const targetSet = new Set(targets);
      const others = [];
      for (const p of visual.values()) {
        if (!targetSet.has(p)) others.push(p);
      }

      // Phase d'observation : le groupe est agrandi et entouré d'un halo,
      // tandis que les autres pièces s'assombrissent. La forme du
      // regroupement reste ainsi lisible avant la disparition.
      if (targets.length > 0) {
        const revealOk = await tween(MOTION.reveal * k_pace, function (t) {
          const ramp = Math.min(1, t / 0.2);
          const pulse = reducedMotion ? 0 : 0.5 - 0.5 * Math.cos(t * Math.PI * 4);
          for (const p of targets) {
            p.reveal = ramp;
            p.scale = 1 + 0.11 * ramp + 0.045 * ramp * pulse;
            p.alpha = 1;
          }
          for (const p of others) p.alpha = 1 - 0.58 * ramp;
        });
        if (!revealOk) return false;
        for (const p of others) p.alpha = 1;
      }

      playSound('remove', { chain: ev.chain || 1, size: cells.length, groups: ev.groups.length });
      renderer.spawnBurst(cells);
      if (!review) {
        displayScore += ev.points;
        if (!isSoloMode()) playerScores[activePlayer] += ev.points;
        updateScoreUI(true);
      }
      const sub = ev.chain > 1
        ? 'Chaîne ×' + ev.chain
        : (ev.groups.length > 1 ? ev.groups.length + ' groupes' : '');
      const popPos = renderer.toScreen(sx / cells.length, sy / cells.length);
      spawnScorePopup(popPos.x, popPos.y, '+' + formatNumber(ev.points), sub, '');

      if (targets.length > 0) {
        const ok = await tween(MOTION.remove * k_pace, function (t) {
          const k = easeInCubic(t);
          for (const p of targets) {
            p.scale = 1.1 * (1 - 0.9 * k);
            p.alpha = 1 - k;
            p.reveal = 1;
          }
        });
        if (!ok) return false;
      }
      for (const cell of cells) visual.delete(cell.id);
      return true;
    }

    return true;
  }

  async function performPush(line, dir, axis, pace, skipReview) {
    if (!isInteractive()) return;
    const myEpoch = epoch;

    cancelReview();
    currentHint = null;
    hover = null;
    renderer.updateScene({ hint: null, hover: null, shake: null });
    els.hintBtn.classList.remove('has-hint');

    const reviewBefore = gameMode === 'training' ? snapshotState(state) : null;
    const reviewMeta = gameMode === 'training' ? {
      lastMove: lastMove,
      maxChain: maxChain,
      bestGroup: bestGroup,
      clearedBonusGiven: clearedBonusGiven,
      newRecordThisGame: newRecordThisGame,
      forbiddenMoves: forbiddenMoves.slice(),
      playerScores: playerScores.slice(),
      activePlayer: activePlayer
    } : null;
    const playedMove = { axis: axis === 'col' ? 'col' : 'row', row: line, dir: dir };
    const res = E.push(state, line, dir, axis);
    if (!res.ok) {
      refreshControls();
      return;
    }

    // Le coup ajouté aux coups interdits ne l'est que s'il n'a éliminé
    // aucune pièce ; une élimination remet la liste à zéro.
    if (!isSoloMode()) {
      if (res.groupsCleared > 0) {
        forbiddenMoves = [];
      } else {
        const played = { axis: axis === 'col' ? 'col' : 'row', row: line, dir: dir };
        const key = E.moveKey(played);
        if (!forbiddenMoves.some(function (move) { return E.moveKey(move) === key; })) {
          forbiddenMoves.push(played);
        }
      }
    }

    animating = true;
    refreshControls();
    const busyText = axis === 'col'
      ? 'Les colonnes échangent leurs places…'
      : 'Les lignes échangent leurs places…';
    setStatus(busyText, 'busy');

    for (const ev of res.events) {
      if (ev.kind === 'fall') {
        setStatus('Les pièces tombent…', 'busy');
      } else if (ev.kind === 'remove') {
        const total = ev.groups.reduce(function (n, group) { return n + group.cells.length; }, 0);
        setStatus(ev.chain > 1 ? 'Chaîne ×' + ev.chain + ' !' : 'Regroupement de ' + total + ' pièces !', 'busy');
      } else if (ev.kind === 'spawn') {
        setStatus('De nouvelles pièces arrivent par le haut…', 'busy');
      }
      const ok = await animateEvent(ev, myEpoch, pace);
      if (!ok || myEpoch !== epoch) return;
    }

    let bonus = 0;
    if (E.countPieces(state) === 0 && !clearedBonusGiven) {
      clearedBonusGiven = true;
      bonus = 500;
      playSound('bonus');
      state.score += bonus;
      displayScore += bonus;
      if (!isSoloMode()) playerScores[activePlayer] += bonus;
      updateScoreUI(true);
      const L = renderer.layout;
      if (L) {
        const bonusPos = renderer.toScreen(L.boardLeft + L.boardW / 2, L.boardTop + L.boardH * 0.42);
        spawnScorePopup(bonusPos.x, bonusPos.y, '+500', 'Plateau vidé', 'is-bonus');
      }
      setStatus('Plateau vidé ! +500 points', 'busy');
      await new Promise(function (resolve) { window.setTimeout(resolve, reducedMotion ? 80 : 240); });
      if (myEpoch !== epoch) return;
    }

    if (displayScore !== state.score) {
      displayScore = state.score;
      updateScoreUI(false);
    }

    lastMove = { points: res.turnPoints + bonus, chain: res.lastChain || 0, groups: res.groupsCleared };
    maxChain = Math.max(maxChain, res.lastChain || 1);
    bestGroup = Math.max(bestGroup, res.bestGroup || 0);
    pushMoveHistory(res);

    animating = false;
    updateScoreUI(false);
    updatePiecesCount();
    updateLegend();
    refreshControls();
    const skipThisReview = skipNextReview;
    skipNextReview = false;
    pendingReview = (reviewBefore && !skipReview && !skipThisReview)
      ? { state: reviewBefore, played: playedMove, meta: reviewMeta, points: res.turnPoints + bonus }
      : null;
    analyzeState(false, true);
  }

  /* ------------------------------------------------------------------ */
  /* Modes de jeu : tours et machine                                     */
  /* ------------------------------------------------------------------ */

  function setTurnStatus() {
    if (gameOver) return;
    if (isSoloMode()) {
      setStatus('À vous de jouer.', 'idle');
    } else if (gameMode === 'versus') {
      setStatus(activePlayer === 0 ? 'Au tour du joueur 1.' : 'Au tour du joueur 2.', 'idle');
    } else if (activePlayer === 1) {
      setStatus('La machine (' + machineLevelLabel() + ') réfléchit…', 'analyzing');
    } else {
      setStatus('À vous de jouer.', 'idle');
    }
  }

  function clearMachine() {
    if (machineTimer !== null) {
      window.clearTimeout(machineTimer);
      machineTimer = null;
    }
    if (machineDotTimer !== null) {
      window.clearInterval(machineDotTimer);
      machineDotTimer = null;
    }
    machinePending = false;
  }

  /**
   * Fait jouer la machine après un temps de réflexion visible : un temps
   * d'attente propre au niveau, avec des points animés dans le message,
   * puis une courte pause avant la poussée pour que le joueur suive.
   */
  function scheduleMachineMove() {
    if (gameMode !== 'machine' || activePlayer !== 1 || gameOver) return;
    clearMachine();
    machinePending = true;
    refreshControls();
    setTurnStatus();
    const myEpoch = epoch;
    const level = machineLevel;
    const scale = reducedMotion ? 0.5 : 1;
    const thinkDelay = Math.round((MACHINE_THINK[level] || MACHINE_THINK.confirme) * scale);
    const actDelay = Math.round(MACHINE_ACT * scale);
    const base = 'La machine (' + machineLevelLabel() + ') réfléchit';
    let dots = 0;

    function valid() {
      return myEpoch === epoch && !gameOver && gameMode === 'machine' && activePlayer === 1;
    }

    function stopDots() {
      if (machineDotTimer !== null) {
        window.clearInterval(machineDotTimer);
        machineDotTimer = null;
      }
    }

    function startDots() {
      stopDots();
      dots = 1;
      setStatus(base + '.', 'analyzing');
      machineDotTimer = window.setInterval(function () {
        dots = dots % 3 + 1;
        setStatus(base + '.'.repeat(dots), 'analyzing');
      }, 400);
    }

    function think() {
      machineTimer = null;
      if (!valid()) {
        machinePending = false;
        return;
      }
      if (modalId) {
        stopDots();
        machineTimer = window.setTimeout(think, 300);
        return;
      }
      stopDots();
      setStatus(base + '…', 'analyzing');
      const move = E.chooseMove(state, level, forbiddenKeys());
      if (!valid()) {
        machinePending = false;
        return;
      }
      if (!move) {
        machinePending = false;
        if (gameMode === 'machine' && E.legalMoves(state, forbiddenKeys()).length === 0) {
          finishGame('draw');
        } else {
          refreshControls();
          setTurnStatus();
        }
        return;
      }
      const axis = move.axis || 'row';
      const b = move.dir === 1 ? move.row : move.row - 1;
      const lineName = axis === 'col' ? 'colonnes' : 'lignes';
      setStatus('La machine va échanger les ' + lineName + ' ' + (b + 1) + ' et ' + (b + 2) + '.', 'busy');
      renderer.updateScene({
        hint: { line: move.row, dir: move.dir, axis: axis, start: performance.now(), preview: true },
        hover: null
      });

      // Étape 1 : montrer les deux lignes (ou colonnes) que la machine va
      // échanger, avec un temps d'observation.
      const previewDelay = Math.round(MACHINE_PREVIEW * scale);
      machineTimer = window.setTimeout(function () {
        machineTimer = null;
        if (!valid()) {
          machinePending = false;
          return;
        }
        renderer.updateScene({ hint: null });
        setStatus('La machine joue son coup…', 'busy');
        // Étape 2 : jouer le coup à la vitesse standard du jeu, pour que
        // chaque opération (échange, chute, élimination, arrivée) soit lisible.
        machineTimer = window.setTimeout(function () {
          machineTimer = null;
          if (!valid()) {
            machinePending = false;
            return;
          }
          machinePending = false;
          performPush(move.row, move.dir, axis, STANDARD_PACE);
        }, actDelay);
      }, previewDelay);
    }

    startDots();
    machineTimer = window.setTimeout(think, thinkDelay);
  }

  /* ------------------------------------------------------------------ */
  /* Rotation du plateau                                                 */
  /* ------------------------------------------------------------------ */

  function rotateBoard(direction) {
    if (!renderer || !isInteractive()) return;
    cancelReview();
    playSound('rotate', { dir: direction });
    const startAngle = renderer.scene.rotation || 0;
    const delta = direction * Math.PI / 2;
    const target = startAngle + delta;
    const myEpoch = epoch;

    hover = null;
    animating = true;
    renderer.updateScene({ hover: null, shake: null });
    refreshControls();
    setStatus(
      direction > 0 ? 'Rotation du plateau vers la droite…' : 'Rotation du plateau vers la gauche…',
      'busy'
    );

    tween(MOTION.rotate * STANDARD_PACE, function (t) {
      const k = easeInOutQuad(t);
      renderer.updateScene({ rotation: startAngle + delta * k });
    }).then(function (ok) {
      if (!ok || myEpoch !== epoch) return;
      renderer.updateScene({ rotation: target });
      const quarter = Math.round(target / (Math.PI / 2));
      state.orientation = ((quarter % 4) + 4) % 4;
      currentHint = null;
      els.hintBtn.classList.remove('has-hint');
      animating = false;
      refreshControls();
      setTurnStatus();
      analyzeState(false);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Nouvelle partie                                                     */
  /* ------------------------------------------------------------------ */

  function startNewGame(nextConfig, mode, level) {
    if (!renderer) return;

    cancelAnalysis();
    cancelReview();
    epoch += 1;
    skipNextReview = false;
    clearMachine();
    if (mode === 'solo' || mode === 'training' || mode === 'versus' || mode === 'machine') gameMode = mode;
    if (level === 'debutant' || level === 'confirme' || level === 'expert') machineLevel = level;

    animating = false;
    analyzing = false;
    gameOver = false;
    hover = null;
    currentHint = null;
    playerScores = [0, 0];
    activePlayer = 0;

    const normalized = E.normalizeConfig(nextConfig || config);
    state = E.newGame(normalized);
    config = Object.assign({}, state.config);
    saveConfig();

    recordAtStart = best;
    newRecordThisGame = false;
    displayScore = 0;
    bestGroup = 0;
    maxChain = 1;
    lastMove = null;
    forbiddenMoves = [];
    clearedBonusGiven = false;
    resetMoveHistory();

    renderer.clearParticles();
    els.fxLayer.innerHTML = '';
    hideToast();

    renderer.updateScene({ hover: null, hint: null, shake: null, rotation: 0 });
    renderer.setBoard(state.rows, state.cols);
    fitBoardHost();

    visual = new Map();
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const p = state.grid[r][c];
        if (p) visual.set(p.id, { type: p.type, r: r, c: c, scale: 1, alpha: 1 });
      }
    }
    renderer.setPieces(visual);

    els.gameOver.classList.add('hidden');
    els.hintBtn.classList.remove('has-hint');
    els.finalRecord.classList.add('hidden');

    updateConfigSummary();
    updateLegend();
    updateScoreLabel();
    updateScoreUI(false);
    updatePiecesCount();

    refreshControls();
    analyzeState(false, false);
  }

  /* ------------------------------------------------------------------ */
  /* Interactions avec le plateau                                        */
  /* ------------------------------------------------------------------ */

  function hitFromEvent(e) {
    if (!renderer || !renderer.layout) return null;
    const rect = els.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = (e.clientX - rect.left) * (renderer.layout.W / rect.width);
    const y = (e.clientY - rect.top) * (renderer.layout.H / rect.height);
    return renderer.hitTestPush(x, y);
  }

  function onCanvasClick(e) {
    // Revue du meilleur coup : un clic sur le bouton en surbrillance lance le
    // déroulé du coup.
    if (reviewNav && reviewNav.hintHit) {
      const hit = hitFromEvent(e);
      if (hit && reviewNav.hintHit(hit)) return;
    }
    if (!isInteractive()) return;
    const hit = hitFromEvent(e);
    if (!hit) return;

    const hitAxis = hit.axis || 'row';
    const isEmpty = !E.canPush(state, hit.line, hit.dir, hitAxis);
    const isForbidden = !isEmpty && isForbiddenMove(hit.line, hit.dir, hitAxis);
    if (isEmpty || isForbidden) {
      const start = performance.now();
      renderer.updateScene({ shake: { axis: hitAxis, line: hit.line, dir: hit.dir, side: hit.side, slot: hit.slot, start: start } });
      window.setTimeout(function () {
        if (renderer.scene.shake && renderer.scene.shake.start === start) {
          renderer.updateScene({ shake: null });
        }
      }, 380);
      playSound('blocked');
      showToast(
        isForbidden
          ? 'Coup interdit : ce coup a déjà été joué depuis la dernière élimination.'
          : (hitAxis === 'col' ? 'Ces deux colonnes' : 'Ces deux lignes') +
            ' sont vides : il n’y a rien à échanger.',
        2800,
        isForbidden
      );
      return;
    }

    performPush(hit.line, hit.dir, hit.axis);
  }

  function onPointerMove(e) {
    if (e.pointerType === 'touch') return;
    if (!renderer || !isInteractive()) {
      if (hover) {
        hover = null;
        renderer.updateScene({ hover: null });
        updateCursor();
      }
      return;
    }
    const hit = hitFromEvent(e);
    const same = (hit === null && hover === null) ||
      (hit && hover && hit.line === hover.line && hit.dir === hover.dir &&
        hit.slot === hover.slot && (hit.axis || 'row') === (hover.axis || 'row'));
    if (same) return;
    hover = hit;
    renderer.updateScene({ hover: hover });
    updateCursor();
  }

  function onPointerLeave() {
    if (!renderer) return;
    if (hover) {
      hover = null;
      renderer.updateScene({ hover: null });
    }
    updateCursor();
  }

  /* ------------------------------------------------------------------ */
  /* Modales                                                             */
  /* ------------------------------------------------------------------ */

  function openModal(id) {
    const modal = $(id);
    if (!modal) return;
    modalId = id;
    hover = null;
    if (renderer) renderer.updateScene({ hover: null });
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    refreshControls();
    updateCursor();

    window.setTimeout(function () {
      if (modalId !== id) return;
      const target = modal.querySelector('input.num-input') ||
        modal.querySelector('.modal-actions .btn-primary') ||
        modal.querySelector('.icon-btn') ||
        modal;
      try { target.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }, 30);
  }

  function closeModal(id) {
    const targetId = id || modalId;
    if (!targetId) return;
    const modal = $(targetId);
    if (modal) {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    }
    if (modalId === targetId) modalId = null;
    refreshControls();
    updateCursor();
    if (gameOver) {
      window.setTimeout(function () {
        if (gameOver && !modalId) {
          try { els.overlayReplay.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
        }
      }, 30);
    }
  }

  function openSettings() {
    for (const f of SETTING_FIELDS) {
      const input = $(f.id);
      if (input) input.value = String(config[f.key]);
    }
    if (els.bgAnim && window.BG) els.bgAnim.checked = window.BG.isEnabled();
    handleSettingsChange();
    openModal('settingsModal');
  }

  function readSettings() {
    const raw = {};
    const errors = [];
    for (const f of SETTING_FIELDS) {
      const input = $(f.id);
      const value = Number(input ? input.value : NaN);
      if (!input || input.value.trim() === '' || !Number.isFinite(value) || Math.floor(value) !== value || value < f.min || value > f.max) {
        errors.push(f.label + ' : entrez un nombre entier entre ' + f.min + ' et ' + f.max + '.');
      }
      raw[f.key] = value;
    }
    raw.mode = 'mix';
    return { raw: raw, errors: errors };
  }

  function handleSettingsChange() {
    const result = readSettings();
    if (result.errors.length > 0) {
      els.settingsApply.disabled = true;
      els.settingsError.textContent = result.errors[0];
      els.settingsError.classList.remove('hidden');
      els.settingsPreview.innerHTML = '<span>Corrigez les valeurs pour voir l’aperçu du plateau.</span>';
      return;
    }
    els.settingsApply.disabled = false;
    els.settingsError.textContent = '';
    els.settingsError.classList.add('hidden');

    const c = E.normalizeConfig(result.raw);
    const types = TYPE_DEFS.slice(0, c.typeCount).map(function (def) { return def.name; }).join(', ');

    let board = '<span class="mini-board" aria-hidden="true">';
    for (let i = 0; i < c.cols; i++) board += '<i></i>';
    board += '</span>';

    els.settingsPreview.innerHTML =
      board +
      '<span>Grille <strong>' + c.cols + ' × ' + c.rows + '</strong></span>' +
      '<span class="sep">·</span>' +
      '<span><strong>' + c.typeCount + ' types</strong> : ' + types + '</span>' +
      '<span class="sep">·</span>' +
      '<span>Échange <strong>lignes et colonnes</strong></span>';
  }

  function onSettingsSubmit(e) {
    e.preventDefault();
    const result = readSettings();
    if (result.errors.length > 0) {
      els.settingsError.textContent = result.errors[0];
      els.settingsError.classList.remove('hidden');
      els.settingsApply.disabled = true;
      return;
    }
    closeModal('settingsModal');
    startNewGame(result.raw);
    showToast(
      'Nouvelle grille : ' + config.cols + ' × ' + config.rows +
      ' · échange de lignes et de colonnes.',
      2000
    );
  }

  function stepSetting(button) {
    const input = $(button.dataset.target);
    if (!input) return;
    const f = SETTING_FIELDS.find(function (item) { return item.id === input.id; });
    if (!f) return;
    let v = Number(input.value);
    if (!Number.isFinite(v)) v = f.min;
    v = Math.round(v) + Number(button.dataset.step);
    v = Math.min(f.max, Math.max(f.min, v));
    input.value = String(v);
    handleSettingsChange();
  }

  /* ------------------------------------------------------------------ */
  /* Rendu et redimensionnement                                          */
  /* ------------------------------------------------------------------ */

  function initRenderer() {
    try {
      renderer = new R.Renderer(els.canvas, TYPE_DEFS);
      renderer.start();
      return true;
    } catch (err) {
      console.error(err);
      renderer = null;
      els.canvas.classList.add('hidden');
      const box = document.createElement('div');
      box.className = 'webgl-error';
      const strong = document.createElement('strong');
      strong.textContent = 'WebGL est indisponible.';
      const span = document.createElement('span');
      span.textContent = 'Activez WebGL ou essayez un navigateur récent pour jouer à Cascade.';
      box.appendChild(strong);
      box.appendChild(span);
      els.boardHost.insertBefore(box, els.fxLayer);
      setStatus('WebGL indisponible', 'over');
      els.hintBtn.disabled = true;
      return false;
    }
  }

  function resizeRenderer() {
    if (!renderer) return;
    const rect = els.boardHost.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    // Le bouton d'aide et les boutons de rotation ont la même dimension
    // que la longueur des pastilles d'échange.
    const L = renderer.layout;
    if (L) {
      const size = Math.max(18, Math.round(L.cell * 0.56));
      const half = size / 2;
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--help-btn-size', size + 'px');
      rootStyle.setProperty('--rot-left', Math.round(L.leftButtonX - half) + 'px');
      rootStyle.setProperty('--rot-right', Math.round(L.W - L.rightButtonX - half) + 'px');
      rootStyle.setProperty('--rot-bottom', Math.round(L.H - L.bottomButtonY - half) + 'px');
      rootStyle.setProperty('--hint-left', Math.round(L.leftButtonX - half) + 'px');
      rootStyle.setProperty('--hint-top', Math.round(L.topButtonY - half) + 'px');
      // Boutons d'historique : même format que les pastilles de la grille,
      // centrés sur la colonne de boutons gauche et droite du plateau.
      const histSize = Math.max(20, Math.round(L.cell * 0.56));
      rootStyle.setProperty('--history-btn-size', histSize + 'px');
      rootStyle.setProperty('--hist-pad', Math.round(Math.max(0, L.leftButtonX - histSize / 2)) + 'px');
    }
  }

  /**
   * Ajuste la hauteur du canvas pour que le plateau occupe la largeur
   * disponible sans laisser un grand vide vertical, surtout sur mobile.
   */
  function fitBoardHost() {
    if (!renderer || !state) {
      resizeRenderer();
      return;
    }
    const width = els.boardHost.clientWidth;
    if (width < 2) return;
    const railFactor = 0.86;
    const marginX = Math.min(16, width * 0.03);
    const maxDim = Math.max(state.rows, state.cols);
    const cellByWidth = (width - 2 * marginX) / (maxDim + 2 * railFactor);
    // Le plateau peut tourner d'un quart de tour : on garde de la place
    // pour les deux orientations.
    const ideal = (maxDim + 2 * railFactor) * cellByWidth + 32;
    const cap = Math.max(300, Math.min(window.innerHeight * 0.72, 720));
    const target = Math.round(Math.min(cap, Math.max(300, ideal)));
    if (Math.abs(els.boardHost.getBoundingClientRect().height - target) > 0.5) {
      els.boardHost.style.height = target + 'px';
    }
    resizeRenderer();
  }

  function setupResize() {
    resizeRenderer();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(function () { fitBoardHost(); });
      ro.observe(els.boardHost);
    }
    window.addEventListener('resize', fitBoardHost);
    window.addEventListener('orientationchange', function () {
      window.setTimeout(fitBoardHost, 120);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Écouteurs                                                           */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    els.hintBtn.addEventListener('click', onHintClick);
    if (els.reviewKeep) els.reviewKeep.addEventListener('click', function () {
      if (reviewNav) reviewNav.keepBest();
    });
    if (els.reviewStay) els.reviewStay.addEventListener('click', function () {
      if (reviewNav) reviewNav.stay();
    });
    if (els.reviewUndo) els.reviewUndo.addEventListener('click', function () {
      if (reviewNav) reviewNav.undo();
    });
    if (els.historyPrev) els.historyPrev.addEventListener('click', function () { stepHistory(-1); });
    if (els.historyNext) els.historyNext.addEventListener('click', function () { stepHistory(1); });
    els.rotateLeftBtn.addEventListener('click', function () { rotateBoard(-1); });
    els.rotateRightBtn.addEventListener('click', function () { rotateBoard(1); });
    els.newBtn.addEventListener('click', function () {
      if (renderer) openModal('modeModal');
    });
    if (els.modeBadge) {
      els.modeBadge.addEventListener('click', function () {
        if (renderer) openModal('modeModal');
      });
    }
    if (els.bgAnim) {
      els.bgAnim.addEventListener('change', function () {
        if (window.BG) window.BG.setEnabled(els.bgAnim.checked);
      });
    }
    const modeChoices = document.querySelectorAll('.mode-choice[data-mode]');
    for (const btn of modeChoices) {
      btn.addEventListener('click', function () {
        const mode = btn.dataset.mode;
        closeModal('modeModal');
        startNewGame(config, mode, mode === 'machine' ? machineLevel : undefined);
      });
    }
    const levelChoices = document.querySelectorAll('.level-choice[data-level]');
    for (const btn of levelChoices) {
      btn.addEventListener('click', function () {
        closeModal('modeModal');
        startNewGame(config, 'machine', btn.dataset.level);
      });
    }
    els.overlayReplay.addEventListener('click', function () {
      if (renderer) startNewGame(config);
    });
    els.rulesBtn.addEventListener('click', function () { openModal('rulesModal'); });
    if (els.soundBtn) {
      els.soundBtn.addEventListener('click', function () {
        if (!S) {
          showToast('Les sons ne sont pas disponibles dans ce navigateur.', 2200);
          return;
        }
        const next = !S.isEnabled();
        S.setEnabled(next);
        updateSoundUI();
        if (next) playSound('hint');
      });
      updateSoundUI();
    }
    els.settingsBtn.addEventListener('click', openSettings);
    els.overlaySettings.addEventListener('click', openSettings);

    els.canvas.addEventListener('click', onCanvasClick);
    els.canvas.addEventListener('pointermove', onPointerMove);
    els.canvas.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('blur', onPointerLeave);

    els.brandLink.addEventListener('click', function (e) { e.preventDefault(); });

    const closers = document.querySelectorAll('[data-close]');
    for (const btn of closers) {
      btn.addEventListener('click', function () { closeModal(btn.dataset.close); });
    }

    const backdrops = document.querySelectorAll('.modal-backdrop');
    for (const backdrop of backdrops) {
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modalId) closeModal(modalId);
    });

    if (els.settingsForm) {
      els.settingsForm.addEventListener('submit', onSettingsSubmit);
      const inputs = els.settingsForm.querySelectorAll('.num-input');
      for (const input of inputs) {
        input.addEventListener('input', handleSettingsChange);
        input.addEventListener('blur', function () {
          const f = SETTING_FIELDS.find(function (item) { return item.id === input.id; });
          if (!f) return;
          const v = Number(input.value);
          if (Number.isFinite(v)) {
            input.value = String(Math.min(f.max, Math.max(f.min, Math.round(v))));
            handleSettingsChange();
          }
        });
      }
      const steppers = els.settingsForm.querySelectorAll('[data-step]');
      for (const btn of steppers) {
        btn.addEventListener('click', function () { stepSetting(btn); });
      }
    }

    // Le canvas peut recevoir le focus pour les raccourcis clavier.
    els.canvas.setAttribute('tabindex', '0');
    els.canvas.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && isInteractive()) {
        e.preventDefault();
        onHintClick();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Démarrage                                                           */
  /* ------------------------------------------------------------------ */

  function init() {
    buildLegend();
    bindEvents();
    els.bestValue.textContent = formatNumber(best);
    if (!initRenderer()) return;
    setupResize();
    startNewGame(config);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
