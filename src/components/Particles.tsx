import { useEffect, useRef } from 'react';
import { hexToRgb } from '../lib/format';

interface Mist {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  a: number;
  c: [number, number, number];
}

interface Glitter {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  ph: number;
  sp: number;
  depth: number;
  tint: number;
}

const TINTS: [number, number, number][] = [
  [255, 255, 255],
  [124, 58, 237],
  [236, 205, 255],
  [170, 200, 255],
];

function parseAccent(hex: string): [number, number, number] {
  const parts = hexToRgb(hex || '#7c3aed').split(',').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return [124, 58, 237];
  return [parts[0], parts[1], parts[2]];
}

/**
 * Drifting mist blobs plus twinkling glitter dust. Drawn on a canvas that sits
 * above the aurora backdrop and below the UI, so panels glow through it.
 */
export function Particles({ accent }: { accent: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const accentRef = useRef(accent);
  accentRef.current = accent;

  useEffect(() => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;

    let w = 0;
    let h = 0;
    let raf = 0;
    let last = performance.now();
    let mist: Mist[] = [];
    let dust: Glitter[] = [];
    let acc = parseAccent(accentRef.current);
    let lastAccent = accentRef.current;

    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 128;
    const sc = sprite.getContext('2d');
    if (sc) {
      const sg = sc.createRadialGradient(64, 64, 0, 64, 64, 64);
      sg.addColorStop(0, 'rgba(255,255,255,0.9)');
      sg.addColorStop(0.45, 'rgba(255,255,255,0.26)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      sc.fillStyle = sg;
      sc.fillRect(0, 0, 128, 128);
    }

    const seed = () => {
      mist = Array.from({ length: 7 }, (_, i) => {
        const hue = i % 3;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: 90 + Math.random() * 180,
          vx: (Math.random() - 0.5) * 6,
          vy: (Math.random() - 0.5) * 5,
          a: 0.045 + Math.random() * 0.05,
          c: hue === 0 ? [168, 110, 250] : hue === 1 ? [232, 170, 255] : [96, 150, 250],
        };
      });

      const count = Math.min(88, Math.max(44, Math.round((w * h) / 10800)));
      dust = Array.from({ length: count }, () => {
        const depth = 0.35 + Math.random() * 0.65;
        const kind = Math.random();
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: (0.5 + Math.pow(Math.random(), 2.4) * 2.2) * depth,
          vx: (Math.random() - 0.5) * 10 * depth,
          vy: -(3 + Math.random() * 10) * depth,
          ph: Math.random() * Math.PI * 2,
          sp: 0.6 + Math.random() * 2.2,
          depth,
          tint: kind < 0.5 ? 0 : kind < 0.8 ? 1 : kind < 0.92 ? 2 : 3,
        };
      });
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = Math.max(1, Math.round(rect.width));
      h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    window.addEventListener('resize', resize);

    const still =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let t = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      t += dt;
      if (accentRef.current !== lastAccent) {
        acc = parseAccent(accentRef.current);
        lastAccent = accentRef.current;
      }
      c.clearRect(0, 0, w, h);

      // Soft mist blobs
      for (const m of mist) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.x < -m.r) m.x = w + m.r;
        else if (m.x > w + m.r) m.x = -m.r;
        if (m.y < -m.r) m.y = h + m.r;
        else if (m.y > h + m.r) m.y = -m.r;
        const alpha = m.a * (0.72 + 0.28 * Math.sin(t * 0.35 + m.x * 0.01 + m.y * 0.01));
        const g = c.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r);
        g.addColorStop(0, `rgba(${m.c[0]},${m.c[1]},${m.c[2]},${alpha})`);
        g.addColorStop(1, `rgba(${m.c[0]},${m.c[1]},${m.c[2]},0)`);
        c.globalAlpha = 1;
        c.fillStyle = g;
        c.fillRect(m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
      }

      // Glitter dust
      c.globalCompositeOperation = 'lighter';
      for (const p of dust) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.ph += p.sp * dt;
        if (p.y < -6) {
          p.y = h + 6;
          p.x = Math.random() * w;
        }
        if (p.x < -6) p.x = w + 6;
        else if (p.x > w + 6) p.x = -6;

        const tw = 0.5 + 0.5 * Math.sin(p.ph);
        const flick = tw * tw * tw;
        const a = (0.1 + 0.9 * flick) * (0.45 + 0.55 * p.depth);
        const tint = p.tint === 1 ? acc : TINTS[p.tint];
        const rgb = `${tint[0]},${tint[1]},${tint[2]}`;

        c.globalAlpha = Math.min(1, a);
        c.fillStyle = `rgb(${rgb})`;
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        c.fill();

        if (p.r > 1.15 && tw > 0.55 && sc) {
          const len = p.r * (3.2 + 4.5 * tw) * p.depth;
          c.globalAlpha = Math.min(1, a * 0.7);
          c.strokeStyle = `rgb(${rgb})`;
          c.lineWidth = Math.max(0.5, p.r * 0.3);
          c.beginPath();
          c.moveTo(p.x - len, p.y);
          c.lineTo(p.x + len, p.y);
          c.moveTo(p.x, p.y - len);
          c.lineTo(p.x, p.y + len);
          c.stroke();
          c.globalAlpha = Math.min(1, a * 0.32);
          c.drawImage(sprite, p.x - p.r * 4.5, p.y - p.r * 4.5, p.r * 9, p.r * 9);
        }
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';

      if (!still) raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame((n) => {
      last = n;
      frame(n);
    });

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas id="particles" ref={canvasRef} aria-hidden="true" />;
}
