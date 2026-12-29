/*
 * Cascade — logique de l'interface : partie, animations, indices, réglages.
 */
(function () {
  'use strict';

  const E = window.CascadeEngine;
  const R = window.CascadeRenderer;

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
    { id: 'setLeft', key: 'leftEmpty', min: 0, max: 4, label: 'Vides à gauche' },
    { id: 'setRight', key: 'rightEmpty', min: 0, max: 4, label: 'Vides à droite' },
    { id: 'setTypes', key: 'typeCount', min: 3, max: 8, label: 'Types de pièces' }
  ];

  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const MOTION = reducedMotion
    ? { shift: 55, fall: 45, remove: 100, wrap: 260, reveal: 260, spawn: 130 }
    : { shift: 145, fall: 112, remove: 240, wrap: 820, reveal: 780, spawn: 380 };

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
    bestValue: document.getElementById('bestValue'),
    piecesValue: document.getElementById('piecesValue'),
    refillsValue: document.getElementById('refillsValue'),
    hintBtn: document.getElementById('hintBtn'),
    rulesBtn: document.getElementById('rulesBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    newBtn: document.getElementById('newBtn'),
    brandLink: document.getElementById('brandLink'),
    legend: document.getElementById('legend'),
    lastMoveValue: document.getElementById('lastMoveValue'),
    bestChainValue: document.getElementById('bestChainValue'),
    configSummary: document.getElementById('configSummary'),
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
    setDiagonal: document.getElementById('setDiagonal'),
    pushModeInputs: document.querySelectorAll('input[name="setPushMode"]'),
    typesHint: document.getElementById('typesHint'),
    legendItems: []
  };

  let renderer = null;
  let state = null;
  let visual = new Map();
  let config = loadConfig();
  let best = loadBest();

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

  function showToast(text, ms) {
    window.clearTimeout(toastTimer);
    els.toast.textContent = text;
    els.toast.classList.add('show');
    toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('show');
    }, ms || 2300);
  }

  function hideToast() {
    window.clearTimeout(toastTimer);
    els.toast.classList.remove('show');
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

  function updateScoreUI(withBump) {
    if (!state) return;
    if (displayScore > best) {
      best = displayScore;
      saveBest(best);
      els.bestValue.textContent = formatNumber(best);
      bump(els.bestValue);
    }
    if (displayScore > recordAtStart) newRecordThisGame = true;
    els.scoreValue.textContent = formatNumber(displayScore);
    if (withBump) bump(els.scoreValue);
  }

  function updatePiecesCount() {
    if (!state) return;
    els.piecesValue.textContent = formatNumber(E.countPieces(state));
    els.piecesValue.title = 'Pièces restantes (maximum au départ : ' + formatNumber(state.startPieces) + ')';
  }

  function updateLastMove() {
    els.lastMoveValue.classList.remove('is-zero');
    if (!lastMove) {
      els.lastMoveValue.textContent = '—';
      return;
    }
    if (lastMove.points > 0) {
      els.lastMoveValue.textContent = '+' + formatNumber(lastMove.points);
      bump(els.lastMoveValue);
    } else {
      els.lastMoveValue.textContent = '0';
      els.lastMoveValue.classList.add('is-zero');
    }
  }

  function updateMaxChain() {
    els.bestChainValue.textContent = '×' + maxChain;
  }

  function updateRefillsUI(withBump) {
    if (!state || !els.refillsValue) return;
    els.refillsValue.textContent = String(state.refillsLeft);
    els.refillsValue.title = 'Rechargements restants';
    if (withBump) bump(els.refillsValue);
  }

  function updateConfigSummary() {
    if (!state) return;
    const c = state.config;
    const active = c.cols - c.leftEmpty - c.rightEmpty;
    els.configSummary.innerHTML =
      '<strong>Grille ' + c.cols + ' × ' + c.rows + '</strong> · ' +
      c.leftEmpty + ' ' + plural(c.leftEmpty, 'vide', 'vides') + ' à gauche · ' +
      c.rightEmpty + ' ' + plural(c.rightEmpty, 'vide', 'vides') + ' à droite<br>' +
      '<strong>' + active + ' ' + plural(active, 'colonne active', 'colonnes actives') + '</strong> · ' +
      '<strong>' + c.typeCount + ' types</strong> de pièces<br>' +
      'Diagonale : <strong>' + (c.diagonal ? 'incluse' : 'exclue') + '</strong> · ' +
      'Poussée : <strong>' + (c.pushMode === 'row' ? 'toute la ligne' : 'pièces adjacentes') + '</strong><br>' +
      '<strong>' + formatNumber(state.startPieces) + '</strong> pièces au départ';
  }

  /* ------------------------------------------------------------------ */
  /* Contrôles et scène                                                  */
  /* ------------------------------------------------------------------ */

  function isInteractive() {
    return !!renderer && !!state && !animating && !analyzing && !gameOver && !modalId;
  }

  function updateCursor() {
    if (!els.canvas) return;
    els.canvas.style.cursor = (renderer && renderer.scene.interactive && hover) ? 'pointer' : 'default';
  }

  function refreshControls() {
    if (!renderer) return;
    if (!state) {
      renderer.updateScene({ interactive: false, hover: null });
      els.hintBtn.disabled = true;
      updateCursor();
      return;
    }
    const interactive = isInteractive();
    const rows = state.rows;
    const rowHasPieces = new Array(rows).fill(false);
    const canLeft = new Array(rows).fill(false);
    const canRight = new Array(rows).fill(false);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        if (state.grid[r][c] !== null) {
          rowHasPieces[r] = true;
          break;
        }
      }
      canLeft[r] = E.canPush(state, r, -1);
      canRight[r] = E.canPush(state, r, 1);
    }
    if (!interactive) hover = null;
    renderer.updateScene({
      interactive: interactive,
      rowHasPieces: rowHasPieces,
      canLeft: canLeft,
      canRight: canRight,
      hover: interactive ? hover : null
    });
    els.hintBtn.disabled = !interactive;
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

  function analyzeState(wantHintNow) {
    if (!state || !renderer) return;
    cancelAnalysis();
    const token = ++analysisToken;
    const wantHint = !!wantHintNow;

    analyzing = true;
    currentHint = null;
    els.hintBtn.classList.remove('has-hint');
    refreshControls();

    const search = E.beginSearch(state);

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
        refreshControls();
        if (wantHint && currentHint) {
          showHint(currentHint);
        } else if (!gameOver) {
          setStatus('À vous de jouer.', 'idle');
        }
      } else if (search.status === 'dead') {
        currentHint = null;
        const action = E.deadAction(state);
        if (action === 'refill') {
          runRefill();
        } else {
          finishGame(action);
        }
      } else {
        // Ne devrait pas arriver : on rend la main sans conclure.
        refreshControls();
        setStatus('À vous de jouer.', 'idle');
      }
    }

    step(7000);
  }

  function showHint(move) {
    if (!renderer || !move) return;
    currentHint = move;
    hover = null;
    renderer.updateScene({
      hint: { row: move.row, dir: move.dir, start: performance.now() },
      hover: null,
      shake: null
    });
    els.hintBtn.classList.add('has-hint');
    setStatus('Indice : poussez la ligne ' + (move.row + 1) + ' vers ' + (move.dir === 1 ? 'la droite' : 'la gauche') + '.', 'hint');
    updateCursor();
  }

  function onHintClick() {
    if (!isInteractive() || !state) return;
    if (currentHint) {
      showHint(currentHint);
      showToast('Cliquez sur la flèche lumineuse pour pousser la ligne.', 2000);
      return;
    }
    analyzeState(true);
  }

  /* ------------------------------------------------------------------ */
  /* Fin de partie                                                       */
  /* ------------------------------------------------------------------ */

  function finishGame(outcome) {
    if (!state || !renderer) return;
    analysisToken += 1;
    if (analysisTimer !== null) {
      window.clearTimeout(analysisTimer);
      analysisTimer = null;
    }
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
    const victory = outcome === 'victory' || (outcome !== 'defeat' && pieces === 0);
    els.gameOverEyebrow.textContent = victory ? 'Victoire' : 'Défaite';
    els.gameOverTitle.textContent = victory ? 'Plus une seule pièce !' : 'Plus aucun alignement possible';
    els.gameOverText.textContent = victory
      ? 'Vous avez éliminé toutes les pièces. Le bonus de 500 points est inclus dans votre score.'
      : (state.refillsLeft > 0
        ? 'Plus aucun alignement n’est possible et le plateau est déjà plein : aucune pièce ne peut être ajoutée.'
        : 'Vous avez utilisé tous les rechargements sans réussir à vider le plateau.');
    els.finalScore.textContent = formatNumber(state.score);
    els.finalMoves.textContent = formatNumber(state.moves);
    els.finalBestGroup.textContent = String(bestGroup);
    els.finalChain.textContent = '×' + maxChain;
    els.finalRecord.classList.toggle('hidden', !(newRecordThisGame && state.score > 0));

    els.gameOver.classList.remove('hidden');
    els.gameOver.classList.toggle('is-victory', victory);
    els.gameOver.classList.toggle('is-defeat', !victory);
    setStatus(victory ? 'Victoire : plateau vidé !' : 'Défaite : partie terminée', 'over');

    window.setTimeout(function () {
      if (gameOver && !modalId && document.activeElement !== els.overlayReplay) {
        try { els.overlayReplay.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
    }, 80);
  }

  /**
   * Le plateau est bloqué : de nouvelles pièces apparaissent en haut, par
   * vagues, jusqu'à ce que le plateau soit de nouveau plein. Chaque vague
   * est animée puis l'analyse reprend pour chercher un nouvel alignement.
   */
  async function runRefill() {
    if (!state || !renderer || gameOver) return;
    const myEpoch = epoch;
    cancelAnalysis();
    analyzing = true;
    currentHint = null;
    hover = null;
    renderer.updateScene({ hint: null, hover: null, shake: null });
    els.hintBtn.classList.remove('has-hint');
    refreshControls();

    const res = E.refill(state);
    if (!res || !res.winnable || res.events.length === 0) {
      analyzing = false;
      refreshControls();
      finishGame('defeat');
      return;
    }

    state.refillsLeft = Math.max(0, (state.refillsLeft || 0) - 1);
    updateRefillsUI(true);
    setStatus('Aucun alignement possible : rechargement…', 'busy');
    showToast(
      'Rechargement : ' + formatNumber(res.added) + ' ' +
      plural(res.added, 'nouvelle pièce arrive', 'nouvelles pièces arrivent') + ' sur la ligne du haut (' +
      state.refillsLeft + ' ' + plural(state.refillsLeft, 'rechargement restant', 'rechargements restants') + ').',
      3000
    );

    for (const ev of res.events) {
      if (ev.kind === 'spawn') {
        setStatus('De nouvelles pièces arrivent sur la ligne du haut…', 'busy');
      }
      const ok = await animateEvent(ev, myEpoch);
      if (!ok || myEpoch !== epoch) return;
    }
    if (myEpoch !== epoch) return;

    if (displayScore !== state.score) {
      displayScore = state.score;
      updateScoreUI(false);
    }
    updatePiecesCount();
    updateLegend();
    updateMaxChain();
    analyzing = false;
    refreshControls();
    analyzeState(false);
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

  async function animateEvent(ev, myEpoch) {
    if (myEpoch !== epoch) return false;

    if (ev.kind === 'spawn') {
      // Nouvelles pièces du rechargement : elles surgissent dans la rangée
      // du haut avec un halo, avant de tomber si elles n'ont pas d'appui.
      // Les pièces déjà présentes sur le plateau restent en place.
      const items = [];
      for (const sp of ev.pieces) {
        const p = { type: sp.type, r: sp.r, c: sp.c, scale: 0.25, alpha: 0, reveal: 0 };
        visual.set(sp.id, p);
        items.push(p);
      }
      const ok = await tween(MOTION.spawn, function (t) {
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

    if (ev.kind === 'shift') {
      const cols = renderer.layout ? renderer.layout.cols : state.cols;
      const items = [];
      for (const m of ev.moves) {
        const p = visual.get(m.id);
        if (!p) continue;
        let toC = m.toC;
        // La pièce qui sort glisse légèrement au-delà du bord avant de remonter.
        if (m.exit) toC = m.toC < 0 ? -0.82 : cols - 0.18;
        items.push({ p: p, fromC: p.c, toC: toC, fromR: p.r, toR: m.row, exit: !!m.exit });
      }
      return tween(MOTION.shift, function (t) {
        const k = easeInOutQuad(t);
        for (const it of items) {
          it.p.c = it.fromC + (it.toC - it.fromC) * k;
          it.p.r = it.fromR + (it.toR - it.fromR) * k;
          if (it.exit) {
            it.p.scale = 1 - 0.12 * k;
            it.p.alpha = 1 - 0.06 * k;
          }
        }
      });
    }

    if (ev.kind === 'wrap') {
      const p = visual.get(ev.id);
      if (!p || !renderer.layout) return true;
      const cols = renderer.layout.cols;
      const startR = p.r;
      const startC = ev.dir === -1 ? -0.82 : cols - 0.18;
      const topLane = -0.02;
      const targetR = ev.toR;
      const targetC = ev.toC;
      let lastTrail = 0;

      function dropTrail() {
        const now = performance.now();
        if (now - lastTrail < 16) return;
        lastTrail = now;
        const L = renderer.layout;
        if (!L) return;
        renderer.addTrail(
          L.boardLeft + (p.c + 0.5) * L.cell,
          L.boardTop + (p.r + 0.5) * L.cell,
          p.type
        );
      }

      const ok = await tween(MOTION.wrap, function (t) {
        if (t < 0.30) {
          // Remontée le long du bord sortant.
          const k = easeInOutQuad(t / 0.30);
          p.r = startR + (topLane - startR) * k;
          p.c = startC;
        } else if (t < 0.78) {
          // Traversée au-dessus de la rangée du haut.
          const k = easeInOutQuad((t - 0.30) / 0.48);
          p.r = topLane - 0.08 * Math.sin(Math.PI * k);
          p.c = startC + (targetC - startC) * k;
        } else {
          // Pose dans la case choisie.
          const k = easeInCubic((t - 0.78) / 0.22);
          p.r = topLane + (targetR - topLane) * k;
          p.c = targetC;
        }
        p.scale = 1.08;
        p.alpha = 1;
        dropTrail();
      });
      if (!ok) return false;
      p.r = targetR;
      p.c = targetC;
      p.scale = 1;
      p.alpha = 1;
      return true;
    }

    if (ev.kind === 'fall') {
      const items = [];
      for (const m of ev.moves) {
        const p = visual.get(m.id);
        if (p) items.push({ p: p, fromR: p.r, toR: m.toR, fromC: p.c, toC: m.c });
      }
      return tween(MOTION.fall, function (t) {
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
        const revealOk = await tween(MOTION.reveal, function (t) {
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

      renderer.spawnBurst(cells);
      displayScore += ev.points;
      updateScoreUI(true);

      const sub = ev.chain > 1
        ? 'Chaîne ×' + ev.chain
        : (ev.groups.length > 1 ? ev.groups.length + ' groupes' : '');
      spawnScorePopup(sx / cells.length, sy / cells.length, '+' + formatNumber(ev.points), sub, '');

      if (targets.length > 0) {
        const ok = await tween(MOTION.remove, function (t) {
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

  async function performPush(row, dir) {
    if (!isInteractive()) return;
    const myEpoch = epoch;

    currentHint = null;
    hover = null;
    renderer.updateScene({ hint: null, hover: null, shake: null });
    els.hintBtn.classList.remove('has-hint');

    const res = E.push(state, row, dir);
    if (!res.ok) {
      refreshControls();
      return;
    }

    animating = true;
    refreshControls();
    setStatus('La ligne glisse…', 'busy');

    for (const ev of res.events) {
      if (ev.kind === 'wrap') {
        setStatus('Une pièce sort et reprend sa place…', 'busy');
      } else if (ev.kind === 'fall') {
        setStatus('Les pièces tombent…', 'busy');
      } else if (ev.kind === 'remove') {
        const total = ev.groups.reduce(function (n, group) { return n + group.cells.length; }, 0);
        setStatus(ev.chain > 1 ? 'Chaîne ×' + ev.chain + ' !' : 'Regroupement de ' + total + ' pièces !', 'busy');
      } else if (ev.kind === 'spawn') {
        setStatus('De nouvelles pièces arrivent par le haut…', 'busy');
      }
      const ok = await animateEvent(ev, myEpoch);
      if (!ok || myEpoch !== epoch) return;
    }

    let bonus = 0;
    if (E.countPieces(state) === 0 && !clearedBonusGiven) {
      clearedBonusGiven = true;
      bonus = 500;
      state.score += bonus;
      displayScore += bonus;
      updateScoreUI(true);
      const L = renderer.layout;
      if (L) {
        spawnScorePopup(L.boardLeft + L.boardW / 2, L.boardTop + L.boardH * 0.42, '+500', 'Plateau vidé', 'is-bonus');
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

    animating = false;
    updateScoreUI(false);
    updatePiecesCount();
    updateLegend();
    updateLastMove();
    updateMaxChain();
    refreshControls();
    analyzeState(false);
  }

  /* ------------------------------------------------------------------ */
  /* Nouvelle partie                                                     */
  /* ------------------------------------------------------------------ */

  function startNewGame(nextConfig) {
    if (!renderer) return;

    cancelAnalysis();
    epoch += 1;

    animating = false;
    analyzing = false;
    gameOver = false;
    hover = null;
    currentHint = null;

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
    clearedBonusGiven = false;

    renderer.clearParticles();
    els.fxLayer.innerHTML = '';
    hideToast();

    renderer.updateScene({ hover: null, hint: null, shake: null });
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
    updateScoreUI(false);
    updatePiecesCount();
    updateLastMove();
    updateMaxChain();
    updateRefillsUI(false);

    refreshControls();
    analyzeState(false);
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
    if (!isInteractive()) return;
    const hit = hitFromEvent(e);
    if (!hit) return;

    if (!E.canPush(state, hit.row, hit.dir)) {
      const start = performance.now();
      renderer.updateScene({ shake: { row: hit.row, side: hit.side, start: start } });
      window.setTimeout(function () {
        if (renderer.scene.shake && renderer.scene.shake.start === start) {
          renderer.updateScene({ shake: null });
        }
      }, 380);
      const blockedWhat = state.config.pushMode === 'row'
        ? 'toute la ligne est bloquée au bord'
        : 'le bloc adjacent est bloqué au bord';
      showToast(
        'Cette ligne ne peut pas être poussée vers ' + (hit.dir === 1 ? 'la droite' : 'la gauche') +
        ' : ' + blockedWhat + ' et aucune case libre n’est disponible en haut.',
        2800
      );
      return;
    }

    performPush(hit.row, hit.dir);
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
      (hit && hover && hit.row === hover.row && hit.side === hover.side);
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
    if (els.setDiagonal) els.setDiagonal.checked = config.diagonal !== false;
    if (els.pushModeInputs) {
      for (const input of els.pushModeInputs) input.checked = input.value === config.pushMode;
    }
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
    raw.diagonal = els.setDiagonal ? !!els.setDiagonal.checked : true;
    raw.pushMode = 'adjacent';
    if (els.pushModeInputs) {
      for (const input of els.pushModeInputs) if (input.checked) raw.pushMode = input.value;
    }
    if (errors.length === 0) {
      const active = raw.cols - raw.leftEmpty - raw.rightEmpty;
      if (active < E.LIMITS.minActiveCols) {
        errors.push(
          'Il faut au moins ' + E.LIMITS.minActiveCols + ' colonnes actives : avec ' +
          raw.leftEmpty + ' + ' + raw.rightEmpty + ' colonnes vides, la grille de ' +
          raw.cols + ' colonnes est trop petite.'
        );
      }
    }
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
    const active = c.cols - c.leftEmpty - c.rightEmpty;
    const types = TYPE_DEFS.slice(0, c.typeCount).map(function (def) { return def.name; }).join(', ');

    let board = '<span class="mini-board" aria-hidden="true">';
    for (let i = 0; i < c.cols; i++) {
      const empty = i < c.leftEmpty || i >= c.cols - c.rightEmpty;
      board += '<i' + (empty ? ' class="is-empty"' : '') + '></i>';
    }
    board += '</span>';

    els.settingsPreview.innerHTML =
      board +
      '<span>Grille <strong>' + c.cols + ' × ' + c.rows + '</strong></span>' +
      '<span class="sep">·</span>' +
      '<span><strong>' + active + '</strong> ' + plural(active, 'colonne active', 'colonnes actives') + '</span>' +
      '<span class="sep">·</span>' +
      '<span><strong>' + c.leftEmpty + '</strong> ' + plural(c.leftEmpty, 'vide', 'vides') + ' à gauche, ' +
      '<strong>' + c.rightEmpty + '</strong> ' + plural(c.rightEmpty, 'vide', 'vides') + ' à droite</span>' +
      '<span class="sep">·</span>' +
      '<span><strong>' + c.typeCount + ' types</strong> : ' + types + '</span>' +
      '<span class="sep">·</span>' +
      '<span>Diagonale <strong>' + (c.diagonal ? 'incluse' : 'exclue') + '</strong></span>' +
      '<span class="sep">·</span>' +
      '<span>Poussée <strong>' + (c.pushMode === 'row' ? 'toute la ligne' : 'pièces adjacentes') + '</strong></span>';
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
    showToast('Nouvelle grille : ' + config.cols + ' × ' + config.rows + '.', 2000);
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
    const cellByWidth = (width - 2 * marginX) / (state.cols + 2 * railFactor);
    const ideal = state.rows * cellByWidth * 1.07 + 14;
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
    els.newBtn.addEventListener('click', function () {
      if (renderer) startNewGame(config);
    });
    els.overlayReplay.addEventListener('click', function () {
      if (renderer) startNewGame(config);
    });
    els.rulesBtn.addEventListener('click', function () { openModal('rulesModal'); });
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
      if (els.setDiagonal) els.setDiagonal.addEventListener('change', handleSettingsChange);
      for (const input of els.pushModeInputs) input.addEventListener('change', handleSettingsChange);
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
