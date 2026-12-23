// Built by scripts/gen_wardrobe.py. Edit the script and run it again to change the wardrobe.
export interface WardrobeDesign {
  id: string;
  name: string;
  tagline: string;
  /** Main colors, also used for the tile glow. */
  dark: string;
  base: string;
  bright: string;
  glow: string;
}

export const WARDROBE: WardrobeDesign[] = [
  { id: 'ender', name: 'Ender', tagline: 'Violet void walker', dark: '#150a30', base: '#4c1d95', bright: '#a78bfa', glow: '#f0abfc' },
  { id: 'ember', name: 'Ember', tagline: 'Born in the Nether', dark: '#260806', base: '#b91c1c', bright: '#fb923c', glow: '#fde047' },
  { id: 'frost', name: 'Frostbite', tagline: 'Cold as the peaks', dark: '#0a2238', base: '#0e7490', bright: '#7dd3fc', glow: '#e0f2fe' },
  { id: 'tide', name: 'Tide', tagline: 'Ruler of the deep', dark: '#04202c', base: '#0e7490', bright: '#22d3ee', glow: '#a5f3fc' },
  { id: 'thunder', name: 'Thunder', tagline: 'Strike fast', dark: '#12122a', base: '#4338ca', bright: '#facc15', glow: '#fef9c3' },
  { id: 'sakura', name: 'Sakura', tagline: 'Spring blade', dark: '#3a0d24', base: '#db2777', bright: '#f9a8d4', glow: '#fff1f2' },
  { id: 'shadow', name: 'Shadow', tagline: 'Silent step', dark: '#0b0b12', base: '#374151', bright: '#9ca3af', glow: '#e5e7eb' },
  { id: 'gold', name: 'Royal Gold', tagline: 'Crown of fortune', dark: '#2a1a04', base: '#b45309', bright: '#f5c542', glow: '#fef3c7' },
  { id: 'neon', name: 'Neon Pulse', tagline: 'Turn it up', dark: '#06131a', base: '#0d9488', bright: '#39ff14', glow: '#ecfccb' },
  { id: 'aurora', name: 'Aurora', tagline: 'Night sky lights', dark: '#081a2f', base: '#0d9488', bright: '#34d399', glow: '#c7f9e3' },
  { id: 'crimson', name: 'Crimson', tagline: 'Blade dancer', dark: '#2a050d', base: '#be123c', bright: '#ef4444', glow: '#fecdd3' },
  { id: 'emerald', name: 'Emerald', tagline: 'Jungle guardian', dark: '#04241a', base: '#047857', bright: '#10b981', glow: '#d1fae5' },
  { id: 'galaxy', name: 'Galaxy', tagline: 'Across the stars', dark: '#0d0628', base: '#6d28d9', bright: '#a78bfa', glow: '#fde68a' },
  { id: 'nether', name: 'Nether', tagline: 'Ash and fire', dark: '#1a0505', base: '#7f1d1d', bright: '#f97316', glow: '#fed7aa' },
  { id: 'prism', name: 'Prism', tagline: 'Every color at once', dark: '#12122a', base: '#db2777', bright: '#f472b6', glow: '#fde68a' },
  { id: 'void', name: 'Void', tagline: 'Nothing remains', dark: '#05050a', base: '#312e81', bright: '#6366f1', glow: '#c7d2fe' },
  { id: 'circuit', name: 'Circuit', tagline: 'Wired for speed', dark: '#03140f', base: '#0f766e', bright: '#2dd4bf', glow: '#99f6e4' },
  { id: 'sunset', name: 'Sunset', tagline: 'Golden hour', dark: '#2b0f2e', base: '#c2410c', bright: '#fb923c', glow: '#fde68a' },
  { id: 'toxic', name: 'Toxic', tagline: 'Handle with care', dark: '#101a04', base: '#4d7c0f', bright: '#a3e635', glow: '#ecfccb' },
  { id: 'royal', name: 'Royal Blue', tagline: 'Knight of the realm', dark: '#0a1235', base: '#1d4ed8', bright: '#3b82f6', glow: '#bfdbfe' },
];

export const capeUrl = (id: string) => `/wardrobe/capes/${id}.png`;
export const skinUrl = (id: string) => `/wardrobe/skins/${id}.png`;

export function findDesign(id?: string | null) {
  if (!id) return null;
  return WARDROBE.find((d) => d.id === id) ?? null;
}
