import { hexToRgb, shade } from './format';

/**
 * Applies the theme colors: primary (brand, aurora, borders), accent
 * (highlight, buttons, glow) and bg (window background).
 * Keep this in one place so new CSS pieces can use the same variables.
 */
export function applyTheme(primary: string, accent: string, bg: string) {
  const root = document.documentElement.style;
  const p = primary || '#7c3aed';
  const a = accent || '#8b5cf6';
  const b = bg || '#070510';
  const prgb = hexToRgb(p);
  const argb = hexToRgb(a);
  const hi = shade(p, 0.34);

  // Old variable names stay: existing CSS reads --purple and --accent.
  root.setProperty('--primary', p);
  root.setProperty('--primary-rgb', prgb);
  root.setProperty('--purple', p);
  root.setProperty('--purple-hi', hi);
  root.setProperty('--purple-hi-rgb', hexToRgb(hi));
  root.setProperty('--purple-dim', shade(p, -0.22));
  root.setProperty('--accent', a);
  root.setProperty('--accent-rgb', argb);
  root.setProperty('--border', `rgba(${prgb},0.14)`);
  root.setProperty('--border-hi', `rgba(${prgb},0.34)`);

  root.setProperty('--bg0', b);
  root.setProperty('--bg1', shade(b, 0.035));
  root.setProperty('--bg2', shade(b, 0.07));
  root.setProperty('--bg3', shade(b, 0.1));
  root.setProperty('--bg4', shade(b, 0.14));

  // Aurora backdrop derived from the theme colors.
  root.setProperty('--aura-glow', `rgba(${prgb}, 0.36)`);
  root.setProperty(
    '--aura-bg',
    `linear-gradient(180deg, ${b} 0%, ${shade(p, -0.74)} 42%, ${shade(p, -0.58)} 72%, ${shade(b, 0.02)} 100%)`,
  );
}
