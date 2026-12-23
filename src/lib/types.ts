export type Loader = 'vanilla' | 'fabric' | 'forge' | 'neoforge';

export type Page = 'play' | 'instances' | 'mods' | 'skins';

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
  /** Id from lib/wardrobe.ts, or null for no cape. */
  capeId?: string | null;
}

export interface Settings {
  ramMb: number;
  javaPath: string;
  gameDir: string;
  /** Main theme color (brand, aurora, borders). */
  primary: string;
  /** Secondary theme color (highlight, buttons, glow). */
  accent: string;
  /** Window background color. */
  bg: string;
  showSnapshots: boolean;
  keepOpen: boolean;
  /** Parallel download connections (2 - 64). */
  downloadThreads: number;
}

export interface JobEvent {
  instanceId?: string;
  type: 'stage' | 'log' | 'done' | 'error' | 'running' | 'exit' | 'cancelled';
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

export interface WorldInfo {
  name: string;
  folder: string;
  sizeBytes: number;
  modified: number;
}

export interface InstanceOverview {
  root: string;
  worlds: WorldInfo[];
  mods: number;
  resourcepacks: number;
  shaderpacks: number;
  screenshots: number;
  sizeBytes: number;
}

export type ContentKind = 'mods' | 'resourcepacks' | 'shaderpacks';

export interface ContentFile {
  name: string;
  enabled: boolean;
  size: number;
  kind: ContentKind;
}

export interface InstanceContent {
  mods: ContentFile[];
  resourcepacks: ContentFile[];
  shaderpacks: ContentFile[];
}

export interface ContentEvent {
  instanceId: string;
  kind: ContentKind;
  name: string;
  phase: 'start' | 'done' | 'error';
  message?: string | null;
}

/* ------------------------------------------------------------------ */
/* Accounts: Microsoft (premium), Ely.by (free), guest (offline)       */
/* ------------------------------------------------------------------ */

export type AccountType = 'microsoft' | 'elyby' | 'guest';

export interface Account {
  id: string;
  type: AccountType;
  name: string;
  uuid: string;
  accessToken: string;
  refreshToken: string;
  clientToken: string;
  xuid?: string | null;
  /** Microsoft session expiry (ms since epoch). 0 for Ely.by and guest. */
  expiresAt: number;
  skin?: string | null;
  cape?: string | null;
}

export interface AccountStore {
  activeId: string | null;
  accounts: Account[];
}

export interface DeviceCodeInfo {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresIn: number;
}

export interface MsPollResult {
  status: 'pending' | 'slow_down' | 'done';
  account?: Account;
  interval?: number;
}

export interface ElyLoginResult {
  needsTwoFactor: boolean;
  account?: Account;
  message?: string;
}

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  microsoft: 'Microsoft · Premium',
  elyby: 'Ely.by · Free',
  guest: 'Guest · Offline',
};

export const ACCOUNT_TYPE_SHORT: Record<AccountType, string> = {
  microsoft: 'Premium',
  elyby: 'Ely.by free',
  guest: 'Guest',
};

export const DEFAULT_ACCOUNTS: AccountStore = { activeId: null, accounts: [] };

export const LOADERS: { id: Loader; label: string; blurb: string }[] = [
  { id: 'vanilla', label: 'Vanilla', blurb: 'Official game, no mods' },
  { id: 'fabric', label: 'Fabric', blurb: 'Lightweight and fast mod loader' },
  { id: 'forge', label: 'Forge', blurb: 'Classic mod loader, large mod packs' },
  { id: 'neoforge', label: 'NeoForge', blurb: 'Modern fork of Forge' },
];

/** Primary theme colors: brand, aurora and borders. */
export const PRIMARY_COLORS: { id: string; label: string; hex: string }[] = [
  { id: 'violet', label: 'Justice Violet', hex: '#7c3aed' },
  { id: 'indigo', label: 'Indigo', hex: '#4f46e5' },
  { id: 'blue', label: 'Royal Blue', hex: '#2563eb' },
  { id: 'cyan', label: 'Ocean', hex: '#0891b2' },
  { id: 'emerald', label: 'Emerald', hex: '#059669' },
  { id: 'crimson', label: 'Crimson', hex: '#dc2626' },
  { id: 'sunset', label: 'Sunset', hex: '#ea580c' },
  { id: 'rose', label: 'Rose', hex: '#e11d48' },
  { id: 'slate', label: 'Graphite', hex: '#475569' },
];

/** Secondary theme colors: highlight, buttons and glow. */
export const ACCENTS: { id: string; label: string; hex: string }[] = [
  { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
  { id: 'cyan', label: 'Cyan', hex: '#22d3ee' },
  { id: 'mint', label: 'Mint', hex: '#34d399' },
  { id: 'amber', label: 'Amber', hex: '#fbbf24' },
  { id: 'rose', label: 'Rose', hex: '#fb7185' },
  { id: 'blue', label: 'Sky', hex: '#60a5fa' },
  { id: 'lime', label: 'Lime', hex: '#a3e635' },
  { id: 'pink', label: 'Pink', hex: '#f472b6' },
];

export interface ThemePreset {
  id: string;
  label: string;
  primary: string;
  accent: string;
  bg: string;
}

/** One-click themes: primary + secondary + background. */
export const THEMES: ThemePreset[] = [
  { id: 'justice', label: 'Justice', primary: '#7c3aed', accent: '#8b5cf6', bg: '#070510' },
  { id: 'midnight', label: 'Midnight', primary: '#2563eb', accent: '#38bdf8', bg: '#050a18' },
  { id: 'tokyo', label: 'Tokyo', primary: '#e11d48', accent: '#f472b6', bg: '#0d0512' },
  { id: 'forest', label: 'Forest', primary: '#059669', accent: '#84cc16', bg: '#04100c' },
  { id: 'ember', label: 'Ember', primary: '#ea580c', accent: '#fbbf24', bg: '#120805' },
  { id: 'royal', label: 'Royal', primary: '#4f46e5', accent: '#f59e0b', bg: '#08071c' },
  { id: 'ice', label: 'Ice', primary: '#0891b2', accent: '#a5f3fc', bg: '#051018' },
  { id: 'graphite', label: 'Graphite', primary: '#475569', accent: '#94a3b8', bg: '#08090c' },
];

export const DEFAULT_SETTINGS: Settings = {
  ramMb: 2048,
  javaPath: '',
  gameDir: '',
  primary: '#7c3aed',
  accent: '#8b5cf6',
  bg: '#070510',
  showSnapshots: false,
  keepOpen: true,
  downloadThreads: 16,
};

export const DEFAULT_PROFILE: Profile = {
  name: 'Player',
  model: 'classic',
  skinDataUrl: null,
  capeId: null,
};
