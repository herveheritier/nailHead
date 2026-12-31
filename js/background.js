/*
 * Cascade — fond animé : trois trames de points translucides superposées.
 * Chaque trame est un carré de points plus grand que la diagonale de l'écran.
 * Elle tourne seulement, autour du centre de l'écran, avec une vitesse qui
 * varie progressivement dans le temps (et peut changer de sens).
 * Leur superposition crée un effet de moiré doux. Débrayable par le bouton.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'cascade.background.v1';

  const canvas = document.getElementById('bgWaves');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Trois trames de points. Le pas de chaque trame est un nombre premier (5, 7, 11)
  // pour renforcer le moiré entre les trames. Chaque trame a son pas, son angle de départ
  // et sa rotation : w0 est la vitesse de base (rad/ms), m1/m2 et f1/f2
  // modulent cette vitesse en douceur, p1/p2 décalent les cycles.
  const LAYERS = [
    {
      spacing: 5, radius: 0.85, phase: 0.0, rgb: '95, 210, 255', alpha: 0.115,
      angle0: 0.38, w0: 0.000050, m1: 0.000065, f1: 0.00016, p1: 0.0, m2: 0.000030, f2: 0.00031, p2: 1.3
    },
    {
      spacing: 7, radius: 0.95, phase: 2.1, rgb: '109, 155, 255', alpha: 0.105,
      angle0: -0.82, w0: -0.000042, m1: 0.000060, f1: 0.00014, p1: 2.1, m2: 0.000026, f2: 0.00027, p2: 4.0
    },
    {
      spacing: 11, radius: 1.05, phase: 4.3, rgb: '138, 125, 255', alpha: 0.095,
      angle0: 1.27, w0: 0.000038, m1: 0.000055, f1: 0.00018, p1: 4.4, m2: 0.000028, f2: 0.00033, p2: 0.7
    }
  ];

  let dpr = 1;
  let cssW = 0;
  let cssH = 0;
  let frameSide = 0;
  let tiles = [];
  let rafId = 0;
  let running = false;
  let startedAt = 0;
  let enabled = loadEnabled();

  function loadEnabled() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw === '0') return false;
      if (raw === '1') return true;
    } catch (err) { /* stockage indisponible */ }
    return true;
  }

  function saveEnabled() {
    try { window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0'); } catch (err) { /* ignoré */ }
  }

  // Construit une image carrée de points pour une trame. Le côté vaut
  // frameSide (plus grand que la diagonale de l'écran). La rotation se
  // fait ensuite sans reconstruire l'image.
  function buildTile(layer) {
    const maxDim = 2048;
    const res = Math.min(dpr, maxDim / frameSide);
    const size = Math.max(1, Math.round(frameSide * res));
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const g = tile.getContext('2d');
    if (!g) return tile;

    const sp = layer.spacing;
    const half = frameSide / 2;
    const count = Math.ceil(half / sp) + 1;
    const r = layer.radius;
    // Taille des points et positions arrondies au pixel physique : tous les
    // points couvrent exactement le même nombre de pixels, donc la même
    // intensité de couleur, sans variation de lissage.
    const dotPx = Math.max(1, Math.round(r * 2 * res));

    g.fillStyle = 'rgba(' + layer.rgb + ', ' + layer.alpha + ')';
    for (let i = -count; i <= count; i++) {
      const px = half + i * sp + layer.phase;
      if (px < 0 || px > frameSide) continue;
      const x0 = Math.round((px - r) * res);
      for (let j = -count; j <= count; j++) {
        const py = half + j * sp + layer.phase;
        if (py < 0 || py > frameSide) continue;
        const y0 = Math.round((py - r) * res);
        g.fillRect(x0, y0, dotPx, dotPx);
      }
    }
    return tile;
  }

  function buildTiles() {
    tiles = [];
    for (let i = 0; i < LAYERS.length; i++) {
      tiles.push(buildTile(LAYERS[i]));
    }
  }

  function resize() {
    cssW = Math.max(1, window.innerWidth);
    cssH = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Trame plus grande que la diagonale : côté = 1,25 × diagonale.
    frameSide = Math.hypot(cssW, cssH) * 1.25;
    buildTiles();

    if (enabled) draw(performance.now());
  }

  // Angle de la trame à l'instant t. La vitesse est la dérivée de l'angle :
  // w0 + m1·sin(f1·t + p1) + m2·sin(f2·t + p2). Comme elle est continue,
  // les changements de vitesse et de sens sont progressifs.
  function layerAngle(layer, t) {
    return layer.angle0
      + layer.w0 * t
      - (layer.m1 / layer.f1) * Math.cos(layer.f1 * t + layer.p1)
      - (layer.m2 / layer.f2) * Math.cos(layer.f2 * t + layer.p2);
  }

  function draw(now) {
    const t = now - startedAt;
    ctx.clearRect(0, 0, cssW, cssH);

    const cx = cssW / 2;
    const cy = cssH / 2;
    const half = frameSide / 2;

    for (let i = 0; i < LAYERS.length; i++) {
      const layer = LAYERS[i];
      const tile = tiles[i];
      if (!tile) continue;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(layerAngle(layer, t));
      ctx.drawImage(tile, -half, -half, frameSide, frameSide);
      ctx.restore();
    }
  }

  function frame(now) {
    if (!running) return;
    draw(now);
    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (running) return;
    running = true;
    startedAt = performance.now();
    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function apply() {
    canvas.classList.toggle('is-on', enabled);
    if (enabled) {
      startedAt = performance.now();
      start();
    } else {
      stop();
      ctx.clearRect(0, 0, cssW, cssH);
    }
  }

  function setEnabled(next) {
    enabled = next;
    saveEnabled();
    apply();
  }

  // Réglage accessible depuis la fenêtre Paramètres.
  window.BG = {
    isEnabled: function () { return enabled; },
    setEnabled: setEnabled
  };

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else if (enabled) start();
  });

  resize();
  apply();
})();
