/*
 * Cascade — rendu WebGL 1.0 sans bibliothèque externe.
 *
 * Tout le plateau est dessiné avec un seul shader de formes (SDF) :
 * cases, panneau, boutons de poussée, gemmes, particules.
 * Les coordonnées de dessin sont en pixels CSS, origine en haut à gauche.
 */
(function (root) {
  'use strict';

  const SHAPE = {
    ROUND_RECT: 0,
    CIRCLE: 1,
    DIAMOND: 2,
    TRIANGLE: 3,
    STAR: 4,
    HEXAGON: 5,
    CROSS: 6,
    OCTAGON: 7
  };

  const SHAPE_BY_NAME = {
    square: SHAPE.ROUND_RECT,
    circle: SHAPE.CIRCLE,
    diamond: SHAPE.DIAMOND,
    triangle: SHAPE.TRIANGLE,
    star: SHAPE.STAR,
    hexagon: SHAPE.HEXAGON,
    cross: SHAPE.CROSS,
    octagon: SHAPE.OCTAGON
  };

  const VERTEX_SHADER = [
    'attribute vec2 a_pos;',
    'uniform vec2 u_res;',
    'uniform vec2 u_center;',
    'uniform vec2 u_half;',
    'varying vec2 v_uv;',
    'void main() {',
    '  v_uv = a_pos;',
    '  vec2 p = u_center + a_pos * u_half;',
    '  vec2 clip = vec2(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0);',
    '  gl_Position = vec4(clip, 0.0, 1.0);',
    '}'
  ].join('\n');

  const FRAGMENT_SHADER = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    '',
    'varying vec2 v_uv;',
    'uniform float u_aspect;',
    'uniform float u_radius;',
    'uniform float u_rot;',
    'uniform float u_shape;',
    'uniform float u_mode;', // 0 = gemme, 1 = aplat/flou, 2 = contour
    'uniform float u_alpha;',
    'uniform float u_soft;',
    'uniform float u_stroke;',
    'uniform float u_glint;',
    'uniform float u_aa;',
    'uniform vec3 u_colA;',
    'uniform vec3 u_colB;',
    '',
    'float sdRoundBox(vec2 p, vec2 b, float r) {',
    '  vec2 q = abs(p) - b + r;',
    '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;',
    '}',
    '',
    'float sdSegment(vec2 p, vec2 a, vec2 b) {',
    '  vec2 pa = p - a;',
    '  vec2 ba = b - a;',
    '  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);',
    '  return length(pa - ba * h);',
    '}',
    '',
    'float sdTriangle(vec2 p) {',
    '  vec2 a = vec2(0.0, 0.95);',
    '  vec2 b = vec2(-0.95, -0.68);',
    '  vec2 c = vec2(0.95, -0.68);',
    '  float d = min(min(sdSegment(p, a, b), sdSegment(p, b, c)), sdSegment(p, c, a));',
    '  float s1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);',
    '  float s2 = (c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x);',
    '  float s3 = (a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x);',
    '  if (s1 >= 0.0 && s2 >= 0.0 && s3 >= 0.0) return -d;',
    '  return d;',
    '}',
    '',
    'float sdStar5(vec2 p, float r, float rf) {',
    '  const vec2 k1 = vec2(0.809016994375, -0.587785252292);',
    '  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);',
    '  p.x = abs(p.x);',
    '  p -= 2.0 * max(dot(k1, p), 0.0) * k1;',
    '  p -= 2.0 * max(dot(k2, p), 0.0) * k2;',
    '  p.x = abs(p.x);',
    '  p.y -= r;',
    '  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);',
    '  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);',
    '  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);',
    '}',
    '',
    'float sdHexagon(vec2 p, float r) {',
    '  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);',
    '  p = abs(p);',
    '  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;',
    '  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);',
    '  return length(p) * sign(p.y);',
    '}',
    '',
    'float sdCross(vec2 p) {',
    '  float a = sdRoundBox(p, vec2(0.9, 0.3), 0.12);',
    '  float b = sdRoundBox(p, vec2(0.3, 0.9), 0.12);',
    '  return min(a, b);',
    '}',
    '',
    'float sdOctagon(vec2 p, float r) {',
    '  vec2 q = abs(p);',
    '  return max(max(q.x, q.y), (q.x + q.y) * 0.70710678) - r;',
    '}',
    '',
    'float shapeDist(vec2 p) {',
    '  if (u_shape < 0.5) return sdRoundBox(p, vec2(u_aspect, 1.0), u_radius);',
    '  if (u_shape < 1.5) return length(p) - 0.86;',
    '  if (u_shape < 2.5) return (abs(p.x) + abs(p.y) - 0.95) * 0.70710678;',
    '  if (u_shape < 3.5) return sdTriangle(p);',
    '  if (u_shape < 4.5) return sdStar5(p, 0.95, 0.45);',
    '  if (u_shape < 5.5) return sdHexagon(p, 0.9);',
    '  if (u_shape < 6.5) return sdCross(p);',
    '  return sdOctagon(p, 0.86);',
    '}',
    '',
    'void main() {',
    '  // v_uv.y = +1 est le bas de la forme : on inverse pour avoir +y vers le haut.',
    '  vec2 p = vec2(v_uv.x, -v_uv.y);',
    '  float c = cos(u_rot);',
    '  float s = sin(u_rot);',
    '  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);',
    '  q.x *= u_aspect;',
    '  float d = shapeDist(q);',
    '  float aa = u_aa;',
    '  vec4 outColor = vec4(0.0);',
    '',
    '  if (u_mode < 0.5) {',
    '    float alpha = 1.0 - smoothstep(-aa, aa, d);',
    '    if (alpha <= 0.001) discard;',
    '    float t = clamp(0.5 + 0.36 * q.x + 0.42 * q.y, 0.0, 1.0);',
    '    vec3 col = mix(u_colB, u_colA, t);',
    '    float rim = smoothstep(-0.20, -0.01, d);',
    '    col = mix(col, vec3(1.0), 0.15 * rim);',
    '    col = mix(col, u_colB * 0.62, smoothstep(-0.075, 0.0, d) * 0.55);',
    '    vec2 hp = q - vec2(-0.26, 0.38);',
    '    float hl = smoothstep(0.30, 0.0, length(hp * vec2(0.9, 1.5)));',
    '    vec2 sp = q - vec2(-0.43, 0.58);',
    '    float spec = smoothstep(0.085, 0.0, length(sp));',
    '    col += vec3(1.0) * (0.24 * hl + 0.30 * spec) * u_glint;',
    '    float a = alpha * u_alpha;',
    '    outColor = vec4(clamp(col, 0.0, 1.0) * a, a);',
    '  } else if (u_mode < 1.5) {',
    '    float a = (1.0 - smoothstep(-u_soft, u_soft, d)) * u_alpha;',
    '    if (a <= 0.001) discard;',
    '    outColor = vec4(u_colA * a, a);',
    '  } else {',
    '    float band = abs(d + u_stroke * 0.5) - u_stroke * 0.5;',
    '    float a = (1.0 - smoothstep(-aa, aa, band)) * u_alpha;',
    '    if (a <= 0.001) discard;',
    '    outColor = vec4(u_colA * a, a);',
    '  }',
    '  gl_FragColor = outColor;',
    '}'
  ].join('\n');

  /* ------------------------------------------------------------------ */
  /* Couleurs                                                            */
  /* ------------------------------------------------------------------ */

  const colorCache = new Map();

  function rgb(hex) {
    let c = colorCache.get(hex);
    if (c) return c;
    const n = parseInt(hex.slice(1), 16);
    c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    colorCache.set(hex, c);
    return c;
  }

  function mixRgb(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  const COLORS = {
    panel: rgb('#0a1332'),
    panelEdge: rgb('#6c8cf0'),
    cellA: rgb('#0c1739'),
    cellB: rgb('#0f1c44'),
    rowHover: rgb('#4cb8ff'),
    rowHint: rgb('#ffbe55'),
    floor: rgb('#5fd2ff'),
    buttonBg: rgb('#131f45'),
    buttonBgHover: rgb('#284683'),
    buttonBgHint: rgb('#5b3d10'),
    buttonBgBlocked: rgb('#2a1420'),
    buttonRing: rgb('#7f9bea'),
    buttonRingHover: rgb('#a8d6ff'),
    buttonRingHint: rgb('#ffd27a'),
    buttonRingBlocked: rgb('#ff6b7c'),
    arrow: rgb('#d9e6ff'),
    arrowHint: rgb('#fff6de'),
    amber: rgb('#ffbe55'),
    cyan: rgb('#5fd2ff'),
    white: [1, 1, 1],
    black: [0, 0, 0]
  };

  const gemPalettes = new Map();

  function gemPalette(typeDef) {
    let pal = gemPalettes.get(typeDef.id);
    if (pal) return pal;
    const base = rgb(typeDef.color);
    const light = mixRgb(base, [1, 1, 1], 0.34);
    const dark = mixRgb(base, [0.03, 0.04, 0.16], 0.58);
    pal = { base, light, dark };
    gemPalettes.set(typeDef.id, pal);
    return pal;
  }

  /* ------------------------------------------------------------------ */
  /* Renderer                                                            */
  /* ------------------------------------------------------------------ */

  function Renderer(canvas, typeDefs) {
    this.canvas = canvas;
    this.typeDefs = typeDefs;
    this.gl = null;
    this.program = null;
    this.uniforms = {};
    this.pieces = new Map();
    this.particles = [];
    this.trails = [];
    this.layout = null;
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;
    this._lastTime = 0;
    this._running = false;
    this.scene = {
      rows: 8,
      cols: 8,
      mode: 'row',
      interactive: false,
      lineHasPieces: [],
      canNeg: [],
      canPos: [],
      colHasPieces: [],
      canColNeg: [],
      canColPos: [],
      hover: null,
      hint: null,
      shake: null
    };
    this._initGL();
  }

  Renderer.prototype._initGL = function () {
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false
    }) || this.canvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL n’est pas disponible dans ce navigateur.');
    this.gl = gl;

    const vs = this._compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this._compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'a_pos');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('Erreur de liaison du shader : ' + gl.getProgramInfoLog(program));
    }
    this.program = program;
    gl.useProgram(program);

    const names = [
      'u_res', 'u_center', 'u_half', 'u_aspect', 'u_radius', 'u_rot', 'u_shape',
      'u_mode', 'u_alpha', 'u_soft', 'u_stroke', 'u_glint', 'u_aa', 'u_colA', 'u_colB'
    ];
    for (const name of names) this.uniforms[name] = gl.getUniformLocation(program, name);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // Sortie prémultipliée : le canvas est composé proprement sur le fond CSS.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  };

  Renderer.prototype._compile = function (type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('Erreur de compilation du shader : ' + log);
    }
    return shader;
  };

  /* ---------------------------- Dimensions --------------------------- */

  Renderer.prototype.resize = function (cssW, cssH, dpr) {
    const w = Math.max(1, Math.round(cssW));
    const h = Math.max(1, Math.round(cssH));
    const ratio = Math.max(1, Math.min(3, dpr || 1));
    const bw = Math.round(w * ratio);
    const bh = Math.round(h * ratio);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.cssW = w;
    this.cssH = h;
    this.dpr = ratio;
    this.gl.viewport(0, 0, bw, bh);
    this._recomputeLayout();
  };

  Renderer.prototype.setBoard = function (rows, cols, mode) {
    this.scene.rows = rows;
    this.scene.cols = cols;
    this.scene.mode = mode === 'swap' ? 'swap' : (mode === 'mix' ? 'mix' : 'row');
    this._recomputeLayout();
  };

  Renderer.prototype._recomputeLayout = function () {
    const W = this.cssW;
    const H = this.cssH;
    const rows = this.scene.rows;
    const cols = this.scene.cols;
    if (W < 20 || H < 20 || !rows || !cols) {
      this.layout = null;
      return;
    }
    const railFactor = 0.86;
    const both = this.scene.mode === 'mix';
    const marginX = Math.min(16, W * 0.03);
    const marginY = Math.min(12, H * 0.025);
    // Mode mixte : une marge aussi au-dessus et au-dessous du plateau pour
    // les flèches des colonnes.
    const cellW = (W - 2 * marginX) / (cols + 2 * railFactor);
    const cellH = (H - 2 * marginY) / (rows + (both ? 2 * railFactor : 0));
    const cell = Math.max(14, Math.min(cellW, cellH));
    const rail = cell * railFactor;
    const boardW = cols * cell;
    const boardH = rows * cell;
    const totalW = boardW + 2 * rail;
    const totalH = boardH + (both ? 2 * rail : 0);
    const originX = (W - totalW) / 2;
    const originY = (H - totalH) / 2;
    const boardLeft = originX + rail;
    const boardTop = originY + (both ? rail : 0);
    this.layout = {
      W, H, rows, cols, cell, rail,
      originX, originY,
      boardLeft, boardTop,
      boardRight: boardLeft + boardW,
      boardBottom: boardTop + boardH,
      boardW, boardH,
      leftButtonX: boardLeft - rail * 0.5,
      rightButtonX: boardLeft + boardW + rail * 0.5,
      topButtonY: boardTop - rail * 0.5,
      bottomButtonY: boardTop + boardH + rail * 0.5
    };
  };

  Renderer.prototype.cellCenter = function (r, c) {
    const L = this.layout;
    return {
      x: L.boardLeft + (c + 0.5) * L.cell,
      y: L.boardTop + (r + 0.5) * L.cell
    };
  };

  /** Renvoie { line, side, dir } sous le pointeur, ou null. */
  Renderer.prototype.hitTestPush = function (x, y) {
    const L = this.layout;
    const sc = this.scene;
    if (!L || !sc.interactive) return null;
    if (x < 0 || y < 0 || x > L.W || y > L.H) return null;
    const reach = L.cell * 0.46;

    if (sc.mode === 'mix') {
      // Flèches des rangées : haut / bas, dans les marges gauche et droite.
      const row = Math.floor((y - L.boardTop) / L.cell);
      if (row >= 0 && row < L.rows && sc.lineHasPieces[row]) {
        if (Math.abs(x - L.leftButtonX) <= reach) return { axis: 'row', line: row, side: -1, dir: -1 };
        if (Math.abs(x - L.rightButtonX) <= reach) return { axis: 'row', line: row, side: 1, dir: 1 };
      }
      // Flèches des colonnes : gauche / droite, dans les marges haute et basse.
      const col = Math.floor((x - L.boardLeft) / L.cell);
      if (col >= 0 && col < L.cols && sc.colHasPieces[col]) {
        if (Math.abs(y - L.topButtonY) <= reach) return { axis: 'col', line: col, side: -1, dir: -1 };
        if (Math.abs(y - L.bottomButtonY) <= reach) return { axis: 'col', line: col, side: 1, dir: 1 };
      }
      return null;
    }

    const line = Math.floor((y - L.boardTop) / L.cell);
    if (line < 0 || line >= L.rows) return null;
    if (!sc.lineHasPieces[line]) return null;
    const swap = sc.mode === 'swap';
    // Mode lignes : bouton gauche -> dir +1 (droite), bouton droit -> dir -1 (gauche).
    // Mode échange : bouton gauche -> dir -1 (haut), bouton droit -> dir +1 (bas).
    if (Math.abs(x - L.leftButtonX) <= reach) return { line, side: -1, dir: swap ? -1 : 1 };
    if (Math.abs(x - L.rightButtonX) <= reach) return { line, side: 1, dir: swap ? 1 : -1 };
    return null;
  };

  Renderer.prototype.setPieces = function (map) {
    this.pieces = map;
  };

  Renderer.prototype.updateScene = function (patch) {
    Object.assign(this.scene, patch);
  };

  /* --------------------------- Particules ---------------------------- */

  Renderer.prototype.spawnBurst = function (cells) {
    const L = this.layout;
    if (!L) return;
    const cell = L.cell;
    for (const item of cells) {
      const def = this.typeDefs[item.type];
      if (!def) continue;
      const pal = gemPalette(def);
      const center = this.cellCenter(item.r, item.c);
      const count = 4;
      for (let i = 0; i < count; i++) {
        const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 2.6;
        const speed = cell * (2.6 + Math.random() * 4.2);
        this.particles.push({
          x: center.x + (Math.random() - 0.5) * cell * 0.22,
          y: center.y + (Math.random() - 0.5) * cell * 0.22,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: cell * 15,
          half: cell * (0.065 + Math.random() * 0.07),
          typeId: item.type,
          rot: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 9,
          life: 0.5 + Math.random() * 0.45,
          maxLife: 0.95
        });
      }
    }
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
  };

  Renderer.prototype.clearParticles = function () {
    this.particles.length = 0;
    this.trails.length = 0;
  };

  /** Ajoute une trace lumineuse sur le passage d’une pièce en vol. */
  Renderer.prototype.addTrail = function (x, y, type) {
    const L = this.layout;
    if (!L) return;
    this.trails.push({
      x, y, type,
      life: 0.46,
      maxLife: 0.46,
      half: L.cell * 0.24
    });
    if (this.trails.length > 96) this.trails.splice(0, this.trails.length - 96);
  };

  Renderer.prototype._updateParticles = function (dt) {
    if (dt <= 0) return;
    if (this.trails.length > 0) {
      for (const t of this.trails) t.life -= dt;
      this.trails = this.trails.filter((t) => t.life > 0);
    }
    if (this.particles.length === 0) return;
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  };

  /* ----------------------- Primitives de dessin ---------------------- */

  Renderer.prototype._draw = function (shape, opts) {
    const gl = this.gl;
    const u = this.uniforms;
    const halfW = opts.halfW;
    const halfH = opts.halfH;
    const aspect = opts.aspect !== undefined ? opts.aspect : halfW / halfH;
    const aa = 1.15 / Math.max(0.001, Math.min(halfW, halfH));
    const stroke = opts.stroke !== undefined ? opts.stroke : 0;
    const colA = opts.colA || COLORS.white;
    const colB = opts.colB || COLORS.black;

    gl.uniform2f(u.u_center, opts.cx, opts.cy);
    gl.uniform2f(u.u_half, halfW, halfH);
    gl.uniform1f(u.u_aspect, aspect);
    gl.uniform1f(u.u_radius, opts.radius || 0);
    gl.uniform1f(u.u_rot, opts.rot || 0);
    gl.uniform1f(u.u_shape, shape);
    gl.uniform1f(u.u_mode, opts.mode === undefined ? 1 : opts.mode);
    gl.uniform1f(u.u_alpha, opts.alpha === undefined ? 1 : opts.alpha);
    gl.uniform1f(u.u_soft, opts.soft === undefined ? aa : opts.soft);
    gl.uniform1f(u.u_stroke, stroke);
    gl.uniform1f(u.u_glint, opts.glint === undefined ? 0 : opts.glint);
    gl.uniform1f(u.u_aa, aa);
    gl.uniform3f(u.u_colA, colA[0], colA[1], colA[2]);
    gl.uniform3f(u.u_colB, colB[0], colB[1], colB[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };

  /** Rectangle arrondi défini par son coin haut-gauche et sa taille en px. */
  Renderer.prototype.roundRect = function (x, y, w, h, radiusPx, opts) {
    const halfW = w / 2;
    const halfH = h / 2;
    if (halfW <= 0 || halfH <= 0) return;
    const aspect = halfW / halfH;
    const rNorm = Math.min(Math.max(radiusPx || 0, 0) / halfH, Math.min(aspect, 1));
    const o = Object.assign({}, opts, {
      cx: x + halfW,
      cy: y + halfH,
      halfW,
      halfH,
      aspect,
      radius: rNorm
    });
    if (opts && opts.softPx !== undefined) o.soft = opts.softPx / halfH;
    if (opts && opts.strokePx !== undefined) o.stroke = opts.strokePx / halfH;
    this._draw(SHAPE.ROUND_RECT, o);
  };

  /** Forme centrée, de demi-taille `half` pixels (carré). */
  Renderer.prototype.shape = function (shape, cx, cy, half, opts) {
    if (half <= 0) return;
    const o = Object.assign({}, opts, {
      cx, cy, halfW: half, halfH: half, aspect: 1, radius: 0
    });
    if (opts && opts.softPx !== undefined) o.soft = opts.softPx / half;
    if (opts && opts.strokePx !== undefined) o.stroke = opts.strokePx / half;
    this._draw(shape, o);
  };

  /* ------------------------------ Rendu ------------------------------ */

  Renderer.prototype._drawBoard = function (now) {
    const L = this.layout;
    const sc = this.scene;
    const pad = Math.max(4, L.cell * 0.09);
    const bx = L.boardLeft - pad;
    const by = L.boardTop - pad;
    const bw = L.boardW + 2 * pad;
    const bh = L.boardH + 2 * pad;
    const panelRadius = Math.max(12, L.cell * 0.32);

    // Halos d'ambiance derrière le panneau.
    this.roundRect(bx - bw * 0.14, by + bh * 0.12, bw * 0.68, bh * 0.66, bw * 0.3, {
      mode: 1, colA: rgb('#2447ff'), alpha: 0.09, softPx: bw * 0.16
    });
    this.roundRect(bx + bw * 0.52, by + bh * 0.28, bw * 0.62, bh * 0.6, bw * 0.3, {
      mode: 1, colA: rgb('#13c8ff'), alpha: 0.055, softPx: bw * 0.16
    });

    // Ombre puis panneau.
    this.roundRect(bx, by + 10, bw, bh, panelRadius, {
      mode: 1, colA: COLORS.black, alpha: 0.4, softPx: 18
    });
    this.roundRect(bx, by, bw, bh, panelRadius, {
      mode: 1, colA: COLORS.panel, alpha: 0.985
    });
    this.roundRect(bx, by, bw, bh, panelRadius, {
      mode: 2, colA: COLORS.panelEdge, alpha: 0.32, strokePx: 1.4
    });
    // Reflet supérieur du panneau.
    this.roundRect(L.boardLeft + 8, by + 2, L.boardW - 16, 1.5, 0.75, {
      mode: 1, colA: COLORS.white, alpha: 0.08
    });

    const hoverLine = sc.hover ? sc.hover.line : -1;
    const hintLine = sc.hint ? sc.hint.line : -1;
    const activeLine = hintLine >= 0 ? hintLine : hoverLine;
    const activeIsHint = hintLine >= 0;
    const activeAxis = activeLine < 0 ? 'row' : (((activeIsHint ? sc.hint.axis : sc.hover.axis) || 'row'));
    const vertical = activeAxis === 'col';
    const pulse = 0.5 + 0.5 * Math.sin(now / 190);

    // Bandeau de la rangée (ou de la colonne) survolée / indiquée.
    if (activeLine >= 0) {
      if (vertical) {
        const x = L.boardLeft + activeLine * L.cell + 2;
        this.roundRect(x, L.boardTop - pad + 2, L.cell - 4, L.boardH + 2 * pad - 4, L.cell * 0.24, {
          mode: 1, colA: activeIsHint ? COLORS.rowHint : COLORS.rowHover,
          alpha: activeIsHint ? 0.055 + 0.06 * pulse : 0.07, softPx: 1
        });
      } else {
        const y = L.boardTop + activeLine * L.cell + 2;
        this.roundRect(L.boardLeft - pad + 2, y, L.boardW + 2 * pad - 4, L.cell - 4, L.cell * 0.24, {
          mode: 1, colA: activeIsHint ? COLORS.rowHint : COLORS.rowHover,
          alpha: activeIsHint ? 0.055 + 0.06 * pulse : 0.07, softPx: 1
        });
      }
    }

    // Cases.
    const inset = Math.max(1.4, L.cell * 0.055);
    const wellHalf = L.cell * 0.5 - inset;
    const wellRadius = Math.max(5, L.cell * 0.17);
    for (let r = 0; r < L.rows; r++) {
      for (let c = 0; c < L.cols; c++) {
        const cc = this.cellCenter(r, c);
        const col = (r + c) % 2 === 0 ? COLORS.cellA : COLORS.cellB;
        this.roundRect(cc.x - wellHalf, cc.y - wellHalf, wellHalf * 2, wellHalf * 2, wellRadius, {
          mode: 1, colA: col, alpha: 0.94
        });
      }
    }

    // Contour des cases de la ligne active.
    if (activeLine >= 0) {
      const ringCol = activeIsHint ? COLORS.amber : COLORS.cyan;
      const ringA = activeIsHint ? 0.3 + 0.35 * pulse : 0.3;
      const count = vertical ? L.rows : L.cols;
      for (let i = 0; i < count; i++) {
        const cc = vertical ? this.cellCenter(i, activeLine) : this.cellCenter(activeLine, i);
        this.roundRect(cc.x - wellHalf, cc.y - wellHalf, wellHalf * 2, wellHalf * 2, wellRadius, {
          mode: 2, colA: ringCol, alpha: ringA, strokePx: activeIsHint ? 2 : 1.4
        });
      }
    }

    // Sol du plateau : fine ligne lumineuse.
    const fy = L.boardBottom + pad * 0.42;
    this.roundRect(L.boardLeft, fy - 4, L.boardW, 8, 4, {
      mode: 1, colA: COLORS.floor, alpha: 0.16, softPx: 7
    });
    this.roundRect(L.boardLeft + 3, fy - 1.25, L.boardW - 6, 2.5, 1.25, {
      mode: 1, colA: COLORS.floor, alpha: 0.62
    });
  };

  Renderer.prototype._drawButtons = function (now) {
    const L = this.layout;
    const sc = this.scene;
    const btnHalf = Math.min(L.rail * 0.31, L.cell * 0.32);
    const swap = sc.mode === 'swap' || sc.mode === 'mix';
    const buttons = [];

    // Boutons des rangées : flèches haut / bas dans les marges gauche et droite.
    // side -1 : bouton de gauche ; side 1 : bouton de droite.
    for (let line = 0; line < L.rows; line++) {
      if (!sc.lineHasPieces[line]) continue;
      const cy = L.boardTop + (line + 0.5) * L.cell;
      for (const side of [-1, 1]) {
        // Mode lignes : gauche = vers la droite (canPos), droite = vers la gauche (canNeg).
        // Modes échange et mixte : gauche = vers le haut (canNeg), droite = vers le bas (canPos).
        buttons.push({
          axis: 'row', line, side,
          cx: side === -1 ? L.leftButtonX : L.rightButtonX, cy,
          dir: swap ? side : -side,
          canDir: swap
            ? (side === -1 ? !!sc.canNeg[line] : !!sc.canPos[line])
            : (side === -1 ? !!sc.canPos[line] : !!sc.canNeg[line]),
          rot: swap ? (side === -1 ? 0 : Math.PI) : (side === -1 ? Math.PI / 2 : -Math.PI / 2)
        });
      }
    }

    // Mode mixte : boutons des colonnes, flèches gauche / droite en haut et en bas.
    if (sc.mode === 'mix') {
      for (let col = 0; col < L.cols; col++) {
        if (!sc.colHasPieces || !sc.colHasPieces[col]) continue;
        const cx = L.boardLeft + (col + 0.5) * L.cell;
        for (const side of [-1, 1]) {
          buttons.push({
            axis: 'col', line: col, side, cx,
            cy: side === -1 ? L.topButtonY : L.bottomButtonY,
            dir: side,
            canDir: side === -1 ? !!sc.canColNeg[col] : !!sc.canColPos[col],
            rot: side === -1 ? -Math.PI / 2 : Math.PI / 2
          });
        }
      }
    }

    for (const b of buttons) {
        const line = b.line;
        const side = b.side;
        const axis = b.axis;
        let cx = b.cx;
        let cy = b.cy;
        const enabled = sc.interactive && b.canDir;
        const hovered = !!(sc.interactive && sc.hover && (sc.hover.axis || 'row') === axis && sc.hover.line === line && sc.hover.side === side);
        const isHint = !!(sc.interactive && sc.hint && (sc.hint.axis || 'row') === axis && sc.hint.line === line && sc.hint.dir === b.dir);
        const shaking = !!(sc.shake && (sc.shake.axis || 'row') === axis && sc.shake.line === line && sc.shake.side === side);

        if (shaking) {
          const t = (now - sc.shake.start) / 1000;
          if (t >= 0 && t < 0.34) {
            const d = Math.sin(t * 72) * 5.5 * (1 - t / 0.34);
            if (axis === 'col') cy += d;
            else cx += d;
          }
        }

        const hintPulse = 0.5 + 0.5 * Math.sin(now / 190);
        const h = btnHalf;

        // Halo.
        if (isHint) {
          const glow = h * (1.7 + 0.18 * hintPulse);
          this.shape(SHAPE.CIRCLE, cx, cy, glow, {
            mode: 1, colA: COLORS.amber, alpha: 0.34 + 0.2 * hintPulse, softPx: glow * 0.75
          });
        } else if (enabled && hovered) {
          this.shape(SHAPE.CIRCLE, cx, cy, h * 1.75, {
            mode: 1, colA: COLORS.cyan, alpha: 0.28, softPx: h * 0.9
          });
        }

        // Fond.
        let bgCol = COLORS.buttonBg;
        let bgA = enabled ? 0.92 : (sc.interactive ? 0.45 : 0.28);
        if (isHint) {
          bgCol = COLORS.buttonBgHint;
          bgA = 0.98;
        } else if (enabled && hovered) {
          bgCol = COLORS.buttonBgHover;
          bgA = 0.98;
        } else if (shaking) {
          bgCol = COLORS.buttonBgBlocked;
          bgA = 0.8;
        } else if (!enabled) {
          bgA = sc.interactive ? 0.22 : 0.1;
        }
        this.roundRect(cx - h, cy - h, 2 * h, 2 * h, h * 0.44, {
          mode: 1, colA: bgCol, alpha: bgA, softPx: 0.7
        });

        // Contour.
        let ringCol = COLORS.buttonRing;
        let ringA = enabled ? 0.38 : 0.14;
        if (isHint) {
          ringCol = COLORS.buttonRingHint;
          ringA = 0.95;
        } else if (shaking) {
          ringCol = COLORS.buttonRingBlocked;
          ringA = 0.8;
        } else if (enabled && hovered) {
          ringCol = COLORS.buttonRingHover;
          ringA = 0.92;
        } else if (!sc.interactive) {
          ringA = 0.06;
        }
        this.roundRect(cx - h, cy - h, 2 * h, 2 * h, h * 0.44, {
          mode: 2, colA: ringCol, alpha: ringA, strokePx: (enabled && hovered) || isHint ? 1.9 : 1.3
        });

        // Flèche : la pointe montre le sens du déplacement.
        const arrowHalf = h * 0.6;
        const rot = b.rot;
        let arrowCol = COLORS.arrow;
        let arrowA = enabled ? 0.9 : (sc.interactive ? 0.24 : 0.12);
        if (isHint) {
          arrowCol = COLORS.arrowHint;
          arrowA = 1;
        } else if (enabled && hovered) {
          arrowCol = COLORS.white;
          arrowA = 1;
        } else if (shaking) {
          arrowCol = COLORS.buttonRingBlocked;
          arrowA = 0.85;
        }
        this.shape(SHAPE.TRIANGLE, cx, cy, arrowHalf, {
          mode: 1, colA: arrowCol, alpha: arrowA, rot
        });
    }
  };

  Renderer.prototype._drawTrails = function () {
    for (const t of this.trails) {
      const def = this.typeDefs[t.type];
      if (!def) continue;
      const shape = SHAPE_BY_NAME[def.shape];
      const pal = gemPalette(def);
      const k = Math.max(0, Math.min(1, t.life / t.maxLife));
      this.shape(shape, t.x, t.y, t.half * (0.5 + 0.55 * k), {
        mode: 1, colA: pal.base, alpha: 0.46 * k, softPx: t.half * 0.9
      });
    }
  };

  Renderer.prototype._drawPieces = function () {
    const L = this.layout;
    const baseHalf = L.cell * 0.36;

    for (const p of this.pieces.values()) {
      const def = this.typeDefs[p.type];
      if (!def || p.alpha <= 0.008 || p.scale <= 0.008) continue;
      const shape = SHAPE_BY_NAME[def.shape];
      const pal = gemPalette(def);
      const cx = L.boardLeft + (p.c + 0.5) * L.cell;
      const cy = L.boardTop + (p.r + 0.5) * L.cell;
      const half = baseHalf * p.scale;
      const alpha = Math.max(0, Math.min(1, p.alpha));
      const reveal = Math.max(0, Math.min(1, p.reveal || 0));

      // Halo de mise en évidence du regroupement.
      if (reveal > 0.001) {
        this.shape(shape, cx, cy, half * 1.62, {
          mode: 1, colA: pal.light, alpha: 0.55 * reveal * alpha, softPx: half * 0.85
        });
      }
      // Lueur colorée.
      this.shape(shape, cx, cy, half * 1.3, {
        mode: 1, colA: pal.base, alpha: 0.16 * alpha, softPx: half * 0.55
      });
      // Ombre portée.
      this.shape(shape, cx, cy + L.cell * 0.06, half * 1.02, {
        mode: 1, colA: COLORS.black, alpha: 0.42 * alpha, softPx: Math.max(2, half * 0.28)
      });
      // Gemme.
      this.shape(shape, cx, cy, half, {
        mode: 0, colA: pal.light, colB: pal.dark, alpha, glint: 1
      });
      // Contours lumineux des pièces qui forment le groupe.
      if (reveal > 0.001) {
        this.shape(shape, cx, cy, half * 1.12, {
          mode: 2, colA: COLORS.white, alpha: 0.95 * reveal * alpha, strokePx: Math.max(2, half * 0.11)
        });
        this.shape(shape, cx, cy, half * 1.26, {
          mode: 2, colA: pal.light, alpha: 0.7 * reveal * alpha, strokePx: Math.max(1.4, half * 0.055)
        });
      }
    }
  };

  Renderer.prototype._drawParticles = function () {
    for (const p of this.particles) {
      const def = this.typeDefs[p.typeId];
      if (!def) continue;
      const shape = SHAPE_BY_NAME[def.shape];
      const pal = gemPalette(def);
      const fade = Math.min(1, p.life / 0.28);
      const scale = Math.min(1, p.life / 0.18 + 0.15);
      this.shape(shape, p.x, p.y, p.half * scale, {
        mode: 0, colA: pal.light, colB: pal.dark, alpha: fade, rot: p.rot, glint: 0.7
      });
    }
  };

  Renderer.prototype.draw = function (now) {
    const L = this.layout;
    const gl = this.gl;
    if (!L || !this.scene.rows) return;

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.uniforms.u_res, L.W, L.H);

    this._drawBoard(now);
    this._drawButtons(now);
    this._drawTrails();
    this._drawPieces();
    this._drawParticles();
  };

  Renderer.prototype.start = function () {
    if (this._running) return;
    this._running = true;
    const loop = (now) => {
      const dt = this._lastTime ? Math.min(0.05, (now - this._lastTime) / 1000) : 0;
      this._lastTime = now;
      this._updateParticles(dt);
      this.draw(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  };

  root.CascadeRenderer = {
    Renderer,
    SHAPE
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
