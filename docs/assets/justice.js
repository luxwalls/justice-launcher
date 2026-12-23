/*
 * Justice Launcher site FX.
 * 1. Aurora night-sky backdrop with twinkling glitter dust (lightweight canvas).
 * 2. Small synthesized click sounds (Web Audio API, no audio files).
 */
(function () {
  'use strict';

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ================= BACKDROP ================= */
  function buildBackdrop() {
    if (document.getElementById('justiceBg')) return;
    var bg = document.createElement('div');
    bg.id = 'justiceBg';
    bg.setAttribute('aria-hidden', 'true');
    bg.innerHTML =
      '<span class="jb jb1"></span><span class="jb jb2"></span><span class="jb jb3"></span>' +
      '<span class="jglow"></span><span class="jstars"></span>' +
      '<canvas id="justiceDust"></canvas>';
    document.body.insertBefore(bg, document.body.firstChild);
    startDust(document.getElementById('justiceDust'));
  }

  function startDust(canvas) {
    if (!canvas || !canvas.getContext || reduce) return;
    var c = canvas.getContext('2d');
    if (!c) return;

    var w = 0, h = 0, raf = 0, last = 0, resizeT = 0;
    var dust = [];
    var TINTS = [[255, 255, 255], [124, 58, 237], [236, 205, 255], [170, 200, 255]];
    var FRAME = 1000 / 32; /* 32 fps: slow dust does not need 60 */

    /* One soft glow sprite per tint. Each particle is a single cheap blit. */
    var sprites = TINTS.map(function (t) {
      var s = document.createElement('canvas');
      s.width = s.height = 32;
      var sc = s.getContext('2d');
      if (sc) {
        var g = sc.createRadialGradient(16, 16, 0, 16, 16, 16);
        g.addColorStop(0, 'rgba(255,255,255,0.95)');
        g.addColorStop(0.22, 'rgba(' + t[0] + ',' + t[1] + ',' + t[2] + ',0.55)');
        g.addColorStop(1, 'rgba(' + t[0] + ',' + t[1] + ',' + t[2] + ',0)');
        sc.fillStyle = g;
        sc.fillRect(0, 0, 32, 32);
      }
      return s;
    });

    function seed() {
      var count = Math.min(30, Math.max(14, Math.round((w * h) / 46000)));
      dust = [];
      for (var j = 0; j < count; j++) {
        var depth = 0.35 + Math.random() * 0.65;
        var kind = Math.random();
        dust.push({
          x: Math.random() * w, y: Math.random() * h,
          r: Math.round((1.2 + Math.pow(Math.random(), 2) * 3.2) * depth * 2) / 2,
          vx: (Math.random() - 0.5) * 10 * depth, vy: -(3 + Math.random() * 10) * depth,
          ph: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 2.2,
          depth: depth,
          tint: kind < 0.5 ? 0 : kind < 0.8 ? 1 : kind < 0.92 ? 2 : 3
        });
      }
    }

    function draw(dt) {
      c.clearRect(0, 0, w, h);
      c.globalCompositeOperation = 'lighter';
      for (var k = 0; k < dust.length; k++) {
        var p = dust[k];
        p.x += p.vx * dt; p.y += p.vy * dt; p.ph += p.sp * dt;
        if (p.y < -12) { p.y = h + 12; p.x = Math.random() * w; }
        if (p.x < -12) p.x = w + 12; else if (p.x > w + 12) p.x = -12;
        var tw = 0.5 + 0.5 * Math.sin(p.ph);
        var a = (0.12 + 0.88 * tw * tw * tw) * (0.45 + 0.55 * p.depth);
        c.globalAlpha = a > 1 ? 1 : a;
        var r = p.r;
        c.drawImage(sprites[p.tint], p.x - r, p.y - r, r * 2, r * 2);
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }

    function resize() {
      w = Math.max(1, window.innerWidth || 1);
      h = Math.max(1, window.innerHeight || 1);
      canvas.width = w; /* 1x pixels: the glow is soft, HiDPI adds no visible detail */
      canvas.height = h;
      seed();
      draw(0);
    }

    window.addEventListener('resize', function () {
      if (resizeT) return;
      resizeT = setTimeout(function () { resizeT = 0; resize(); }, 150);
    }, { passive: true });

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME) return;
      var dt = Math.min(0.06, Math.max(0, (now - last) / 1000));
      last = now;
      draw(dt);
    }
    function start() {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

    resize();
    start();
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop(); else start();
    });
  }

  /* ================= CLICK SOUNDS ================= */
  var ctx = null;
  function audio() {
    try {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }
  function tone(ac, o) {
    var t0 = ac.currentTime + (o.at || 0);
    var osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.from, t0);
    if (o.to && o.to !== o.from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g); g.connect(ac.destination);
    osc.start(t0); osc.stop(t0 + o.dur + 0.03);
  }
  function noise(ac, o) {
    var len = Math.max(1, Math.floor(ac.sampleRate * o.dur));
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = o.hp || 2500;
    var g = ac.createGain(); g.gain.value = o.gain;
    src.connect(f); f.connect(g); g.connect(ac.destination);
    src.start(ac.currentTime + (o.at || 0));
  }
  function sfxClick() {
    var ac = audio(); if (!ac) return;
    try {
      tone(ac, { from: 1850, to: 1250, type: 'sine', dur: 0.05, gain: 0.055 });
      tone(ac, { from: 2750, to: 2300, type: 'sine', dur: 0.035, gain: 0.02, at: 0.004 });
      noise(ac, { dur: 0.022, gain: 0.032, hp: 3200 });
    } catch (e) {}
  }
  function sfxTab() {
    var ac = audio(); if (!ac) return;
    try {
      tone(ac, { from: 1150, to: 960, type: 'triangle', dur: 0.055, gain: 0.04 });
      tone(ac, { from: 2300, to: 2000, type: 'sine', dur: 0.04, gain: 0.018, at: 0.005 });
      noise(ac, { dur: 0.018, gain: 0.024, hp: 3600 });
    } catch (e) {}
  }
  function sfxPrimary() {
    var ac = audio(); if (!ac) return;
    try {
      tone(ac, { from: 620, to: 250, type: 'sine', dur: 0.16, gain: 0.085 });
      tone(ac, { from: 130, to: 95, type: 'sine', dur: 0.14, gain: 0.085 });
      tone(ac, { from: 1320, type: 'sine', dur: 0.24, gain: 0.028, at: 0.03 });
      tone(ac, { from: 1980, type: 'sine', dur: 0.26, gain: 0.02, at: 0.07 });
      noise(ac, { dur: 0.03, gain: 0.03, hp: 4200 });
    } catch (e) {}
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.btn, .top-cta, .cta a.primary, .ad-cta-primary, #arrivalDismissBtn')) sfxPrimary();
    else if (t.closest('.btn-secondary, .chip, nav a, .nav-links a, .mobile-drawer a, #soundBtn, #replay, .back, #oreFab, #oreClose, .arrival-close')) sfxTab();
    else if (t.closest('a, button')) sfxClick();
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildBackdrop);
  else buildBackdrop();
})();
