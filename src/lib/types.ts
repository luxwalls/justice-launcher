export type Loader = 'vanilla' | 'fabric' | 'forge' | 'neoforge';

export type Page = 'play' | 'instances' | 'skins';

export interface Instance {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion?: string | null;
  createdAt: number;
  lastPlayed?: number | null;
  installed: boolean;
  ramMb?: number | null;
  playtimeSec?: number;
}

export interface McVersion {
  id: string;
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha';
  releaseTime: string;
  url: string;
}

export interface LoaderVersion {
  version: string;
  stable?: boolean;
}

export interface Profile {
  name: string;
  model: 'classic' | 'slim';
  skinDataUrl?: string | null;
}

export interface Settings {
  ramMb: number;
  javaPath: string;
  gameDir: string;
  accent: string;
  showSnapshots: boolean;
  keepOpen: boolean;
}

export interface JobEvent {
  instanceId?: string;
  type: 'stage' | 'log' | 'done' | 'error' | 'running' | 'exit';
  label?: string;
  detail?: string;
  progress?: number;
  line?: string;
  message?: string;
  code?: number;
}

export interface CreateInstanceInput {
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion?: string | null;
}

export const LOADERS: { id: Loader; label: string; blurb: string }[] = [
  { id: 'vanilla', label: 'Vanilla', blurb: 'Official game, no mods' },
  { id: 'fabric', label: 'Fabric', blurb: 'Lightweight and fast mod loader' },
  { id: 'forge', label: 'Forge', blurb: 'Classic mod loader, large mod packs' },
  { id: 'neoforge', label: 'NeoForge', blurb: 'Modern fork of Forge' },
];

export const ACCENTS: { id: string; label: string; hex: string }[] = [
  { id: 'violet', label: 'Violet', hex: '#7c3aed' },
  { id: 'magenta', label: 'Magenta', hex: '#c026d3' },
  { id: 'blue', label: 'Blue', hex: '#2563eb' },
  { id: 'cyan', label: 'Cyan', hex: '#0891b2' },
  { id: 'emerald', label: 'Emerald', hex: '#059669' },
  { id: 'rose', label: 'Rose', hex: '#e11d48' },
  { id: 'amber', label: 'Amber', hex: '#d97706' },
];

export const DEFAULT_SETTINGS: Settings = {
  ramMb: 2048,
  javaPath: '',
  gameDir: '',
  accent: '#7c3aed',
  showSnapshots: false,
  keepOpen: true,
};

export const DEFAULT_PROFILE: Profile = {
  name: 'Player',
  model: 'classic',
  skinDataUrl: null,
};
