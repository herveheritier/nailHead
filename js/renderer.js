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
    'uniform vec2 u_pivot;',
    'uniform float u_cos;',
    'uniform float u_sin;',
    'uniform float u_scale;',
    'varying vec2 v_uv;',
    'void main() {',
    '  v_uv = a_pos;',
    '  vec2 p = u_center + a_pos * u_half;',
    '  p = (p - u_pivot) * u_scale;',
    '  p = u_pivot + vec2(p.x * u_cos - p.y * u_sin, p.x * u_sin + p.y * u_cos);',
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
    buttonFaceA: rgb('#28437c'),
    buttonFaceB: rgb('#0b1430'),
    buttonFaceHoverA: rgb('#4f9fe0'),
    buttonFaceHoverB: rgb('#163062'),
    buttonFaceHintA: rgb('#d9ab5c'),
    buttonFaceHintB: rgb('#4d3410'),
    buttonFaceBlockedA: rgb('#9a4557'),
    buttonFaceBlockedB: rgb('#30101b'),
    buttonRing: rgb('#a9c4ff'),
    buttonRingHover: rgb('#d9f1ff'),
    buttonRingHint: rgb('#ffe2a6'),
    buttonRingBlocked: rgb('#ff8b9a'),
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
    this.view = { rot: 0, scale: 1, pivotX: 0, pivotY: 0 };
    this.scene = {
      rows: 8,
      cols: 8,
      rotation: 0,
      mode: 'mix',
      interactive: false,
      lineHasPieces: [],
      canNeg: [],
      canPos: [],
      colHasPieces: [],
      canColNeg: [],
      canColPos: [],
      hover: null,
      hint: null,
      shake: null,
      forbid: null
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
      'u_res', 'u_center', 'u_half', 'u_pivot', 'u_cos', 'u_sin', 'u_scale',
      'u_aspect', 'u_radius', 'u_rot', 'u_shape',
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

  Renderer.prototype.setBoard = function (rows, cols) {
    this.scene.rows = rows;
    this.scene.cols = cols;
    this.scene.mode = 'mix';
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
    const marginX = Math.min(16, W * 0.03);
    const marginY = Math.min(12, H * 0.025);
    // Marges gauche / droite pour les flèches des rangées, et haut / bas
    // pour les flèches des colonnes.
    // La grille peut tourner d'un quart de tour : on dimensionne les cases
    // pour que les deux orientations tiennent dans le canvas.
    const maxDim = Math.max(rows, cols);
    const cellW = (W - 2 * marginX) / (maxDim + 2 * railFactor);
    const cellH = (H - 2 * marginY) / (maxDim + 2 * railFactor);
    const cell = Math.max(14, Math.min(cellW, cellH));
    const rail = cell * railFactor;
    const boardW = cols * cell;
    const boardH = rows * cell;
    const totalW = boardW + 2 * rail;
    const totalH = boardH + 2 * rail;
    const originX = (W - totalW) / 2;
    const originY = (H - totalH) / 2;
    const boardLeft = originX + rail;
    const boardTop = originY + rail;
    // Un bouton d'échange par séparation, placé hors de la grille :
    // à gauche entre deux lignes, et en haut entre deux colonnes.
    const rowBtnY = [];
    const colBtnX = [];
    for (let k = 0; k < rows - 1; k++) rowBtnY.push(boardTop + (k + 1) * cell);
    for (let j = 0; j < cols - 1; j++) colBtnX.push(boardLeft + (j + 1) * cell);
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
      bottomButtonY: boardTop + boardH + rail * 0.5,
      rowBtnX: boardLeft - rail * 0.5,
      colBtnY: boardTop - rail * 0.5,
      rowBtnY, colBtnX
    };
  };

  Renderer.prototype.cellCenter = function (r, c) {
    const L = this.layout;
    return {
      x: L.boardLeft + (c + 0.5) * L.cell,
      y: L.boardTop + (r + 0.5) * L.cell
    };
  };

  /** Indice du bouton situé entre la ligne `line` et sa voisine selon `dir`. */
  function boundaryIndex(line, dir) {
    return dir === -1 ? line - 1 : line;
  }

  Renderer.prototype._rowPush = function (L, k) {
    const sc = this.scene;
    if (sc.canPos && sc.canPos[k]) return { axis: 'row', line: k, side: 1, dir: 1 };
    if (k + 1 < L.rows && sc.canNeg && sc.canNeg[k + 1]) return { axis: 'row', line: k + 1, side: -1, dir: -1 };
    return { axis: 'row', line: k, side: 1, dir: 1 };
  };

  Renderer.prototype._colPush = function (L, j) {
    const sc = this.scene;
    if (sc.canColPos && sc.canColPos[j]) return { axis: 'col', line: j, side: 1, dir: 1 };
    if (j + 1 < L.cols && sc.canColNeg && sc.canColNeg[j + 1]) return { axis: 'col', line: j + 1, side: -1, dir: -1 };
    return { axis: 'col', line: j, side: 1, dir: 1 };
  };

  /** Transforme un point du plateau (coordonnées locales) vers le canvas. */
  Renderer.prototype.toScreen = function (x, y) {
    const L = this.layout;
    if (!L) return { x: x, y: y };
    const v = this.view || { rot: 0, scale: 1, pivotX: L.W / 2, pivotY: L.H / 2 };
    const dx = (x - v.pivotX) * v.scale;
    const dy = (y - v.pivotY) * v.scale;
    const c = Math.cos(v.rot);
    const s = Math.sin(v.rot);
    return {
      x: v.pivotX + dx * c - dy * s,
      y: v.pivotY + dx * s + dy * c
    };
  };

  /** Renvoie { axis, line, side, dir } sous le pointeur, ou null. */
  Renderer.prototype.hitTestPush = function (x, y) {
    const L = this.layout;
    const sc = this.scene;
    if (!L) return null;
    // Hors interaction, seul le bouton en surbrillance d'une revue reste
    // cliquable.
    const previewHint = (!sc.interactive && sc.hint && sc.hint.preview) ? sc.hint : null;
    if (!sc.interactive && !previewHint) return null;
    if (x < 0 || y < 0 || x > L.W || y > L.H) return null;
    // Le plateau est dessiné tourné : on ramène le pointeur dans ses
    // coordonnées locales avant de tester les boutons.
    const v = this.view || { rot: 0, scale: 1, pivotX: L.W / 2, pivotY: L.H / 2 };
    const dx = x - v.pivotX;
    const dy = y - v.pivotY;
    const inv = -v.rot;
    const c = Math.cos(inv);
    const s = Math.sin(inv);
    const sca = v.scale || 1;
    x = v.pivotX + (dx * c - dy * s) / sca;
    y = v.pivotY + (dx * s + dy * c) / sca;
    const reachAcross = L.rail * 0.48;
    const reachAlong = L.cell * 0.38;

    // Boutons entre deux lignes : pastilles verticales à gauche et à droite.
    let rowSlot = 0;
    if (Math.abs(x - L.leftButtonX) <= reachAcross) rowSlot = -1;
    else if (Math.abs(x - L.rightButtonX) <= reachAcross) rowSlot = 1;
    if (rowSlot !== 0) {
      let bestK = -1;
      let bestD = Infinity;
      for (let k = 0; k < L.rowBtnY.length; k++) {
        const d = Math.abs(y - L.rowBtnY[k]);
        if (d <= reachAlong && d < bestD) { bestD = d; bestK = k; }
      }
      if (bestK >= 0) {
        if (previewHint) {
          const pax = previewHint.axis || 'row';
          const phb = previewHint.dir === 1 ? previewHint.line : previewHint.line - 1;
          if (pax === 'row' && bestK === phb) {
            return { axis: 'row', line: previewHint.line, dir: previewHint.dir, side: rowSlot };
          }
        } else {
          const hit = this._rowPush(L, bestK);
          hit.slot = rowSlot;
          return hit;
        }
      }
    }
    // Boutons entre deux colonnes : pastilles horizontales en haut et en bas.
    let colSlot = 0;
    if (Math.abs(y - L.topButtonY) <= reachAcross) colSlot = -1;
    else if (Math.abs(y - L.bottomButtonY) <= reachAcross) colSlot = 1;
    if (colSlot !== 0) {
      let bestJ = -1;
      let bestD = Infinity;
      for (let j = 0; j < L.colBtnX.length; j++) {
        const d = Math.abs(x - L.colBtnX[j]);
        if (d <= reachAlong && d < bestD) { bestD = d; bestJ = j; }
      }
      if (bestJ >= 0) {
        if (previewHint) {
          const pax = previewHint.axis || 'row';
          const phb = previewHint.dir === 1 ? previewHint.line : previewHint.line - 1;
          if (pax === 'col' && bestJ === phb) {
            return { axis: 'col', line: previewHint.line, dir: previewHint.dir, side: colSlot };
          }
        } else {
          const hit = this._colPush(L, bestJ);
          hit.slot = colSlot;
          return hit;
        }
      }
    }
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

    let activeBoundary = -1;
    let activeIsHint = false;
    let vertical = false;
    const hintVisible = !!(sc.hint && (sc.interactive || sc.hint.preview));
    if (hintVisible) {
      activeIsHint = true;
      vertical = (sc.hint.axis || 'row') === 'col';
      activeBoundary = boundaryIndex(sc.hint.line, sc.hint.dir);
    } else if (sc.hover && sc.interactive) {
      vertical = (sc.hover.axis || 'row') === 'col';
      activeBoundary = boundaryIndex(sc.hover.line, sc.hover.dir);
    }
    const maxBoundary = (vertical ? L.cols : L.rows) - 2;
    if (activeBoundary < 0 || activeBoundary > maxBoundary) activeBoundary = -1;
    const pulse = 0.5 + 0.5 * Math.sin(now / 190);
    const pairSpan = L.cell * 2;

    // Bandeau des deux lignes (ou colonnes) concernées par l'échange.
    if (activeBoundary >= 0) {
      if (vertical) {
        const x = L.boardLeft + activeBoundary * L.cell + 2;
        this.roundRect(x, L.boardTop - pad + 2, pairSpan - 4, L.boardH + 2 * pad - 4, L.cell * 0.24, {
          mode: 1, colA: activeIsHint ? COLORS.rowHint : COLORS.rowHover,
          alpha: activeIsHint ? 0.055 + 0.06 * pulse : 0.07, softPx: 1
        });
      } else {
        const y = L.boardTop + activeBoundary * L.cell + 2;
        this.roundRect(L.boardLeft - pad + 2, y, L.boardW + 2 * pad - 4, pairSpan - 4, L.cell * 0.24, {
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

    // Contour des cases des deux lignes (ou colonnes) actives.
    if (activeBoundary >= 0) {
      const ringCol = activeIsHint ? COLORS.amber : COLORS.cyan;
      const ringA = activeIsHint ? 0.3 + 0.35 * pulse : 0.3;
      const count = vertical ? L.rows : L.cols;
      for (const line of [activeBoundary, activeBoundary + 1]) {
        for (let i = 0; i < count; i++) {
          const cc = vertical ? this.cellCenter(i, line) : this.cellCenter(line, i);
          this.roundRect(cc.x - wellHalf, cc.y - wellHalf, wellHalf * 2, wellHalf * 2, wellRadius, {
            mode: 2, colA: ringCol, alpha: ringA, strokePx: activeIsHint ? 2 : 1.4
          });
        }
      }
    }

  };

  Renderer.prototype._drawButtons = function (now) {
    const L = this.layout;
    const sc = this.scene;
    const railThick = Math.min(L.rail * 0.62, L.cell * 0.54);
    const pillLong = L.cell * 0.56;
    const buttons = [];

    // Un bouton entre chaque paire de lignes, à gauche et à droite.
    // Pastille verticale : la longueur suit la séparation entre les lignes.
    for (let k = 0; k < L.rowBtnY.length; k++) {
      const can = !!(sc.canPos && sc.canPos[k]) ||
        !!(k + 1 < L.rows && sc.canNeg && sc.canNeg[k + 1]);
      for (const slot of [-1, 1]) {
        buttons.push({
          axis: 'row', boundary: k, slot,
          cx: slot === -1 ? L.leftButtonX : L.rightButtonX, cy: L.rowBtnY[k], can,
          w: railThick, h: pillLong,
          rotA: 0, rotB: Math.PI
        });
      }
    }

    // Un bouton entre chaque paire de colonnes, en haut et en bas.
    // Pastille horizontale : la longueur suit la séparation entre les colonnes.
    for (let j = 0; j < L.colBtnX.length; j++) {
      const can = !!(sc.canColPos && sc.canColPos[j]) ||
        !!(j + 1 < L.cols && sc.canColNeg && sc.canColNeg[j + 1]);
      for (const slot of [-1, 1]) {
        buttons.push({
          axis: 'col', boundary: j, slot,
          cx: L.colBtnX[j], cy: slot === -1 ? L.topButtonY : L.bottomButtonY, can,
          w: pillLong, h: railThick,
          rotA: -Math.PI / 2, rotB: Math.PI / 2
        });
      }
    }

    const hoverAxis = sc.hover ? (sc.hover.axis || 'row') : '';
    const hoverB = sc.hover ? boundaryIndex(sc.hover.line, sc.hover.dir) : -1;
    const hoverSlot = sc.hover ? sc.hover.slot : undefined;
    const hintAxis = sc.hint ? (sc.hint.axis || 'row') : '';
    const hintB = sc.hint ? boundaryIndex(sc.hint.line, sc.hint.dir) : -1;
    const shakeAxis = sc.shake ? (sc.shake.axis || 'row') : '';
    const shakeB = sc.shake ? boundaryIndex(sc.shake.line, sc.shake.dir) : -1;
    const shakeSlot = sc.shake ? sc.shake.slot : undefined;
    const forbidList = !sc.forbid ? [] : (Array.isArray(sc.forbid) ? sc.forbid : [sc.forbid]);
    const forbidKeys = new Set();
    for (const f of forbidList) {
      if (!f) continue;
      forbidKeys.add((f.axis || 'row') + ':' + boundaryIndex(f.row, f.dir));
    }
    const hintPulse = 0.5 + 0.5 * Math.sin(now / 190);

    for (const b of buttons) {
      let cx = b.cx;
      let cy = b.cy;
      const enabled = !!(sc.interactive && b.can);
      const hovered = !!(sc.interactive && sc.hover && b.axis === hoverAxis && b.boundary === hoverB &&
        (hoverSlot === undefined || b.slot === hoverSlot));
      const isHint = !!(sc.hint && (sc.interactive || sc.hint.preview) && b.axis === hintAxis && b.boundary === hintB);
      const shaking = !!(sc.shake && b.axis === shakeAxis && b.boundary === shakeB &&
        (shakeSlot === undefined || b.slot === shakeSlot));
      // Bouton d'un coup interdit (déjà joué depuis la dernière élimination) :
      // il reste inactif et porte une croix rouge pour le distinguer.
      const forbidden = !!(sc.interactive && forbidKeys.has(b.axis + ':' + b.boundary));

      if (shaking) {
        const t = (now - sc.shake.start) / 1000;
        if (t >= 0 && t < 0.34) {
          const d = Math.sin(t * 72) * 5.5 * (1 - t / 0.34);
          if (b.axis === 'col') cy += d;
          else cx += d;
        }
      }

      const hw = b.w * 0.5;
      const hh = b.h * 0.5;
      const radius = Math.min(b.w, b.h) * 0.5;
      const x = cx - hw;
      const y = cy - hh;

      // Halo.
      if (isHint) {
        this.roundRect(x - 4, y - 4, b.w + 8, b.h + 8, radius + 4, {
          mode: 1, colA: COLORS.amber, alpha: 0.24 + 0.12 * hintPulse, softPx: 7
        });
      } else if (enabled && hovered) {
        this.roundRect(x - 3, y - 3, b.w + 6, b.h + 6, radius + 3, {
          mode: 1, colA: COLORS.cyan, alpha: 0.16, softPx: 5
        });
      }

      // Ombre portée.
      this.roundRect(x, y + 1.5, b.w, b.h, radius, {
        mode: 1, colA: COLORS.black, alpha: enabled ? 0.28 : 0.13, softPx: 5
      });

      // Fond en dégradé, comme une petite gemme.
      let faceA = COLORS.buttonFaceA;
      let faceB = COLORS.buttonFaceB;
      let bgA = enabled ? 0.84 : (sc.interactive ? 0.32 : 0.18);
      if (isHint) {
        faceA = COLORS.buttonFaceHintA;
        faceB = COLORS.buttonFaceHintB;
        bgA = 0.96;
      } else if (enabled && hovered) {
        faceA = COLORS.buttonFaceHoverA;
        faceB = COLORS.buttonFaceHoverB;
        bgA = 0.94;
      } else if (forbidden) {
        faceA = COLORS.buttonFaceBlockedA;
        faceB = COLORS.buttonFaceBlockedB;
        bgA = 0.62;
      } else if (shaking) {
        faceA = COLORS.buttonFaceBlockedA;
        faceB = COLORS.buttonFaceBlockedB;
        bgA = 0.86;
      }
      this.roundRect(x, y, b.w, b.h, radius, {
        mode: 0, colA: faceA, colB: faceB, alpha: bgA, glint: enabled ? 0.3 : 0.12
      });

      // Contour.
      let ringCol = COLORS.buttonRing;
      let ringA = enabled ? 0.32 : 0.13;
      if (isHint) {
        ringCol = COLORS.buttonRingHint;
        ringA = 0.95;
      } else if (forbidden) {
        ringCol = COLORS.buttonRingBlocked;
        ringA = 0.72;
      } else if (shaking) {
        ringCol = COLORS.buttonRingBlocked;
        ringA = 0.82;
      } else if (enabled && hovered) {
        ringCol = COLORS.buttonRingHover;
        ringA = 0.8;
      } else if (!sc.interactive) {
        ringA = 0.06;
      }
      this.roundRect(x, y, b.w, b.h, radius, {
        mode: 2, colA: ringCol, alpha: ringA, strokePx: (enabled && hovered) || isHint ? 1.5 : 1
      });

      // Double flèche : les deux sens d'échange.
      let arrowCol = COLORS.arrow;
      let arrowA = enabled ? 0.78 : (sc.interactive ? 0.2 : 0.1);
      if (isHint) {
        arrowCol = COLORS.arrowHint;
        arrowA = 1;
      } else if (enabled && hovered) {
        arrowCol = COLORS.white;
        arrowA = 1;
      } else if (forbidden) {
        arrowCol = COLORS.buttonRingBlocked;
        arrowA = 0.28;
      } else if (shaking) {
        arrowCol = COLORS.buttonRingBlocked;
        arrowA = 0.85;
      }
      const arrowHalf = Math.max(2.5, L.cell * 0.08);
      const off = L.cell * 0.115;
      const positions = b.axis === 'row'
        ? [[cx, cy - off, b.rotA], [cx, cy + off, b.rotB]]
        : [[cx - off, cy, b.rotA], [cx + off, cy, b.rotB]];
      for (const pos of positions) {
        // Halo léger derrière chaque flèche.
        if (enabled) {
          this.shape(SHAPE.TRIANGLE, pos[0], pos[1], arrowHalf * 1.75, {
            mode: 1, colA: arrowCol, alpha: arrowA * 0.12, softPx: arrowHalf * 0.9, rot: pos[2]
          });
        }
        this.shape(SHAPE.TRIANGLE, pos[0], pos[1], arrowHalf, {
          mode: 1, colA: arrowCol, alpha: arrowA, rot: pos[2]
        });
      }
      if (forbidden) {
        // Croix placée au centre du bouton interdit.
        const crossHalf = Math.min(b.w, b.h) * 0.34;
        this.shape(SHAPE.CROSS, cx, cy, crossHalf, {
          mode: 1, colA: COLORS.black, alpha: 0.35
        });
        this.shape(SHAPE.CROSS, cx, cy, crossHalf * 0.86, {
          mode: 1, colA: COLORS.buttonRingBlocked, alpha: 0.95
        });
      }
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

    // Rotation de l'ensemble du plateau. Un léger dézoom pendant le
    // mouvement permet à la grille de tenir dans le canvas à 45°.
    const rot = this.scene.rotation || 0;
    const pivotX = L.W * 0.5;
    const pivotY = L.H * 0.5;
    const extra = L.rail * 0.95;
    const halfW = L.boardW * 0.5 + extra;
    const halfH = L.boardH * 0.5 + extra;
    const ac = Math.abs(Math.cos(rot));
    const as = Math.abs(Math.sin(rot));
    const bboxW = 2 * (halfW * ac + halfH * as);
    const bboxH = 2 * (halfW * as + halfH * ac);
    const scale = Math.min(1, (L.W - 6) / bboxW, (L.H - 6) / bboxH);
    this.view = { rot: rot, scale: scale, pivotX: pivotX, pivotY: pivotY };
    gl.uniform2f(this.uniforms.u_pivot, pivotX, pivotY);
    gl.uniform1f(this.uniforms.u_cos, Math.cos(rot));
    gl.uniform1f(this.uniforms.u_sin, Math.sin(rot));
    gl.uniform1f(this.uniforms.u_scale, scale);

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
