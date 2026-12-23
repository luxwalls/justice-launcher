/*
 * Justice Launcher site FX.
 * 1. Aurora night-sky backdrop with drifting mist and twinkling glitter dust.
 * 2. Small synthesized click sounds (Web Audio API, no audio files).
 */
(function () {
  'use strict';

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
    var c = canvas && canvas.getContext && canvas.getContext('2d');
    if (!canvas || !c) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var w = 0, h = 0, raf = 0, last = performance.now(), t = 0;
    var mist = [], dust = [];
    var TINTS = [[255, 255, 255], [124, 58, 237], [236, 205, 255], [170, 200, 255]];

    var sprite = document.createElement('canvas');
    sprite.width = sprite.height = 128;
    var sc = sprite.getContext('2d');
    if (sc) {
      var sg = sc.createRadialGradient(64, 64, 0, 64, 64, 64);
      sg.addColorStop(0, 'rgba(255,255,255,0.9)');
      sg.addColorStop(0.45, 'rgba(255,255,255,0.26)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      sc.fillStyle = sg;
      sc.fillRect(0, 0, 128, 128);
    }

    function seed() {
      mist = [];
      for (var i = 0; i < 7; i++) {
        var hue = i % 3;
        mist.push({
          x: Math.random() * w, y: Math.random() * h,
          r: 90 + Math.random() * 180,
          vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 5,
          a: 0.045 + Math.random() * 0.05,
          c: hue === 0 ? [168, 110, 250] : hue === 1 ? [232, 170, 255] : [96, 150, 250]
        });
      }
      var count = Math.min(80, Math.max(36, Math.round((w * h) / 12000)));
      dust = [];
      for (var j = 0; j < count; j++) {
        var depth = 0.35 + Math.random() * 0.65;
        var kind = Math.random();
        dust.push({
          x: Math.random() * w, y: Math.random() * h,
          r: (0.5 + Math.pow(Math.random(), 2.4) * 2.2) * depth,
          vx: (Math.random() - 0.5) * 10 * depth, vy: -(3 + Math.random() * 10) * depth,
          ph: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 2.2,
          depth: depth,
          tint: kind < 0.5 ? 0 : kind < 0.8 ? 1 : kind < 0.92 ? 2 : 3
        });
      }
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = Math.max(1, Math.round(rect.width || window.innerWidth || 1));
      h = Math.max(1, Math.round(rect.height || window.innerHeight || 1));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    }

    resize();
    window.addEventListener('resize', resize);

    function frame(now) {
      var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now; t += dt;
      c.clearRect(0, 0, w, h);

      for (var i = 0; i < mist.length; i++) {
        var m = mist[i];
        m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.x < -m.r) m.x = w + m.r; else if (m.x > w + m.r) m.x = -m.r;
        if (m.y < -m.r) m.y = h + m.r; else if (m.y > h + m.r) m.y = -m.r;
        var alpha = m.a * (0.72 + 0.28 * Math.sin(t * 0.35 + m.x * 0.01 + m.y * 0.01));
        var g = c.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r);
        var rgb = m.c[0] + ',' + m.c[1] + ',' + m.c[2];
        g.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')');
        g.addColorStop(1, 'rgba(' + rgb + ',0)');
        c.globalAlpha = 1;
        c.fillStyle = g;
        c.fillRect(m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
      }

      c.globalCompositeOperation = 'lighter';
      for (var k = 0; k < dust.length; k++) {
        var p = dust[k];
        p.x += p.vx * dt; p.y += p.vy * dt; p.ph += p.sp * dt;
        if (p.y < -6) { p.y = h + 6; p.x = Math.random() * w; }
        if (p.x < -6) p.x = w + 6; else if (p.x > w + 6) p.x = -6;
        var tw = 0.5 + 0.5 * Math.sin(p.ph);
        var flick = tw * tw * tw;
        var a = (0.1 + 0.9 * flick) * (0.45 + 0.55 * p.depth);
        var tint = TINTS[p.tint];
        var col = 'rgb(' + tint[0] + ',' + tint[1] + ',' + tint[2] + ')';
        c.globalAlpha = Math.min(1, a);
        c.fillStyle = col;
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill();
        if (p.r > 1.15 && tw > 0.55 && sc) {
          var len = p.r * (3.2 + 4.5 * tw) * p.depth;
          c.globalAlpha = Math.min(1, a * 0.7);
          c.strokeStyle = col;
          c.lineWidth = Math.max(0.5, p.r * 0.3);
          c.beginPath();
          c.moveTo(p.x - len, p.y); c.lineTo(p.x + len, p.y);
          c.moveTo(p.x, p.y - len); c.lineTo(p.x, p.y + len);
          c.stroke();
          c.globalAlpha = Math.min(1, a * 0.32);
          c.drawImage(sprite, p.x - p.r * 4.5, p.y - p.r * 4.5, p.r * 9, p.r * 9);
        }
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(function (n) { last = n; frame(n); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
      else if (!raf) { last = performance.now(); raf = requestAnimationFrame(function (n) { last = n; frame(n); }); }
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
