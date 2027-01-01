/*
 * Cascade — bruitages synthétisés en Web Audio (aucun fichier externe).
 */
(function () {
  'use strict';

  const STORAGE_SOUND = 'cascade.sound.v1';

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let lastFall = -1;
  let enabled = loadEnabled();

  function loadEnabled() {
    try {
      return window.localStorage.getItem(STORAGE_SOUND) !== '0';
    } catch (err) {
      return true;
    }
  }

  function saveEnabled() {
    try {
      window.localStorage.setItem(STORAGE_SOUND, enabled ? '1' : '0');
    } catch (err) { /* stockage indisponible */ }
  }

  function ensure() {
    if (!enabled) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.32;
        master.connect(ctx.destination);
      } catch (err) {
        ctx = null;
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (err) { /* ignore */ }
    }
    return ctx;
  }

  function noise() {
    if (!noiseBuf) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  function envelope(t0, attack, dur, peak) {
    const g = ctx.createGain();
    const p = Math.max(0.0002, peak);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(p, t0 + Math.max(0.001, attack));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(attack + 0.01, dur));
    g.connect(master);
    return g;
  }

  function tone(opts) {
    const t0 = opts.at != null ? opts.at : ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(Math.max(20, opts.f0), t0);
    if (opts.f1 != null && opts.f1 !== opts.f0) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f1), t0 + (opts.glide || opts.dur));
    }
    const g = envelope(t0, opts.attack != null ? opts.attack : 0.008, opts.dur, opts.vol != null ? opts.vol : 0.2);
    o.connect(g);
    o.start(t0);
    o.stop(t0 + opts.dur + 0.04);
  }

  function noiseSweep(opts) {
    const t0 = opts.at != null ? opts.at : ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise();
    const filt = ctx.createBiquadFilter();
    filt.type = opts.filter || 'bandpass';
    filt.Q.value = opts.q != null ? opts.q : 1.2;
    filt.frequency.setValueAtTime(Math.max(40, opts.f0), t0);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.f1), t0 + opts.dur);
    const g = envelope(t0, opts.attack != null ? opts.attack : 0.01, opts.dur, opts.vol != null ? opts.vol : 0.18);
    src.connect(filt);
    filt.connect(g);
    src.start(t0);
    src.stop(t0 + opts.dur + 0.04);
  }

  const SOUNDS = {
    // Échange de deux lignes ou colonnes : glissement bref.
    swap: function () {
      const t = ctx.currentTime;
      noiseSweep({ f0: 500, f1: 1700, dur: 0.16, vol: 0.2, q: 1.4, at: t });
      tone({ type: 'sine', f0: 170, f1: 240, dur: 0.14, vol: 0.15, at: t });
    },

    // Chute d'une pièce : petit coup sourd.
    fall: function () {
      const t = ctx.currentTime;
      tone({ type: 'sine', f0: 200, f1: 85, dur: 0.1, vol: 0.22, at: t });
      noiseSweep({ f0: 1400, f1: 500, dur: 0.05, vol: 0.06, q: 0.8, at: t });
    },

    // Arrivée de nouvelles pièces par le haut : « pop ».
    spawn: function () {
      const t = ctx.currentTime;
      tone({ type: 'triangle', f0: 380, f1: 620, dur: 0.11, vol: 0.12, at: t });
    },

    // Élimination d'un groupe : arpège qui monte avec la chaîne.
    remove: function (o) {
      o = o || {};
      const chain = Math.max(1, o.chain || 1);
      const size = Math.max(4, o.size || 4);
      const t = ctx.currentTime;
      const steps = [0, 2, 4, 7, 9, 12, 14, 16];
      const base = 523.25 * Math.pow(2, (chain - 1) / 6);
      const notes = Math.min(6, 2 + Math.floor((size - 4) / 2));
      for (let i = 0; i < notes; i++) {
        const f = base * Math.pow(2, steps[i % steps.length] / 12);
        const at = t + i * 0.055;
        tone({ type: 'triangle', f0: f, dur: 0.2, vol: Math.max(0.08, 0.2 - i * 0.015), at: at });
        tone({ type: 'sine', f0: f * 2, dur: 0.14, vol: 0.06, at: at });
      }
      noiseSweep({ f0: 2400, f1: 900, dur: 0.22, vol: 0.06, q: 0.9, at: t });
    },

    // Bonus du plateau vidé : arpège brillant.
    bonus: function () {
      const t = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      for (let i = 0; i < notes.length; i++) {
        tone({ type: 'triangle', f0: notes[i], dur: 0.28, vol: 0.17, at: t + i * 0.075 });
      }
    },

    // Indice : deux notes claires.
    hint: function () {
      const t = ctx.currentTime;
      tone({ type: 'sine', f0: 880, dur: 0.14, vol: 0.12, at: t });
      tone({ type: 'sine', f0: 1174.66, dur: 0.2, vol: 0.1, at: t + 0.09 });
    },

    // Rembobinage : souffle qui descend et petits tics d'horloge.
    rewind: function () {
      const t = ctx.currentTime;
      noiseSweep({ f0: 1700, f1: 380, dur: 0.7, vol: 0.13, q: 1.2, at: t });
      for (let i = 0; i < 6; i++) {
        tone({ type: 'square', f0: 240 - i * 12, dur: 0.05, vol: 0.035, at: t + i * 0.3 });
      }
    },

    // Échange impossible : bref bourdonnement grave.
    blocked: function () {
      const t = ctx.currentTime;
      tone({ type: 'square', f0: 110, f1: 96, dur: 0.13, vol: 0.08, at: t });
    },

    // Rotation du plateau : souffle qui monte ou qui descend.
    rotate: function (o) {
      const t = ctx.currentTime;
      const up = !!(o && o.dir > 0);
      noiseSweep({ f0: up ? 700 : 1800, f1: up ? 1800 : 700, dur: 0.3, vol: 0.15, q: 1.6, at: t });
      tone({ type: 'sine', f0: up ? 260 : 420, f1: up ? 420 : 260, dur: 0.28, vol: 0.09, at: t, glide: 0.28 });
    },

    // Victoire : fanfare montante.
    victory: function () {
      const t = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
      for (let i = 0; i < notes.length; i++) {
        const at = t + i * 0.11;
        tone({ type: 'triangle', f0: notes[i], dur: 0.34, vol: 0.19, at: at });
        tone({ type: 'sine', f0: notes[i] * 2, dur: 0.2, vol: 0.06, at: at });
      }
    },

    // Défaite : descente grave.
    defeat: function () {
      const t = ctx.currentTime;
      const notes = [392, 329.63, 261.63, 196];
      for (let i = 0; i < notes.length; i++) {
        tone({ type: 'triangle', f0: notes[i], dur: 0.32, vol: 0.17, at: t + i * 0.14 });
      }
      tone({ type: 'sine', f0: 98, dur: 0.5, vol: 0.13, at: t + 0.42 });
    }
  };

  function play(name, opts) {
    if (!enabled) return;
    const fn = SOUNDS[name];
    if (!fn) return;
    const c = ensure();
    if (!c) return;
    // Les chutes s'enchaînent : on évite que les coups se superposent.
    if (name === 'fall') {
      if (c.currentTime - lastFall < 0.05) return;
      lastFall = c.currentTime;
    }
    try {
      fn(opts || {});
    } catch (err) { /* son ignoré si le contexte audio échoue */ }
  }

  function setEnabled(value) {
    enabled = !!value;
    saveEnabled();
    if (enabled) {
      ensure();
    } else if (ctx) {
      try { ctx.suspend(); } catch (err) { /* ignore */ }
    }
  }

  // Le navigateur n'autorise le son qu'après un geste de l'utilisateur :
  // on crée le contexte au premier clic ou à la première touche.
  function arm() {
    function unlock() {
      ensure();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    }
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  window.CascadeSound = {
    play: play,
    setEnabled: setEnabled,
    isEnabled: function () { return enabled; },
    unlock: function () { ensure(); }
  };

  arm();
})();
