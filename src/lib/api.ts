import { invoke } from '@tauri-apps/api/core';
import type {
  Account,
  AccountStore,
  ContentEvent,
  ContentFile,
  ContentKind,
  CreateInstanceInput,
  DeviceCodeInfo,
  ElyLoginResult,
  Instance,
  InstanceContent,
  InstanceOverview,
  JobEvent,
  Loader,
  LoaderVersion,
  McVersion,
  MsPollResult,
  Profile,
  Settings,
} from './types';
import { DEFAULT_ACCOUNTS, DEFAULT_PROFILE, DEFAULT_SETTINGS } from './types';
import { capeUrl } from './wardrobe';

export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/* ------------------------------------------------------------------ */
/* Local storage helpers (browser preview mode)                        */
/* ------------------------------------------------------------------ */

const KEYS = {
  instances: 'jl.instances.v1',
  settings: 'jl.settings.v1',
  profile: 'jl.profile.v1',
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

/* ------------------------------------------------------------------ */
/* Event bus for progress / log messages                               */
/* ------------------------------------------------------------------ */

const listeners = new Set<(e: JobEvent) => void>();
const contentListeners = new Set<(e: ContentEvent) => void>();
let tauriListenerReady = false;
let tauriContentListenerReady = false;

function emit(e: JobEvent) {
  listeners.forEach((cb) => cb(e));
}

function emitContent(e: ContentEvent) {
  contentListeners.forEach((cb) => cb(e));
}

async function listenTauri<E>(
  name: string,
  deliver: (payload: E) => void,
  onFail: () => void,
) {
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen<E>(name, (ev) => deliver(ev.payload));
  } catch {
    onFail();
  }
}

export function subscribeJob(cb: (e: JobEvent) => void): () => void {
  listeners.add(cb);
  if (isTauri && !tauriListenerReady) {
    tauriListenerReady = true;
    void listenTauri<JobEvent>('job', emit, () => {
      tauriListenerReady = false;
    });
  }
  return () => {
    listeners.delete(cb);
  };
}

/** Progress events for Modrinth downloads (separate from the install job). */
export function subscribeContentJob(cb: (e: ContentEvent) => void): () => void {
  contentListeners.add(cb);
  if (isTauri && !tauriContentListenerReady) {
    tauriContentListenerReady = true;
    void listenTauri<ContentEvent>('content-job', emitContent, () => {
      tauriContentListenerReady = false;
    });
  }
  return () => {
    contentListeners.delete(cb);
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () =>
  Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

/* ------------------------------------------------------------------ */
/* Instances                                                           */
/* ------------------------------------------------------------------ */

export async function listInstances(): Promise<Instance[]> {
  if (isTauri) return invoke<Instance[]>('list_instances');
  return readList<Instance>(KEYS.instances);
}

export async function createInstance(input: CreateInstanceInput): Promise<Instance> {
  if (isTauri) return invoke<Instance>('create_instance', { input });
  const inst: Instance = {
    id: uid(),
    name: input.name.trim() || 'New Instance',
    mcVersion: input.mcVersion,
    loader: input.loader,
    loaderVersion: input.loaderVersion ?? null,
    createdAt: Date.now(),
    lastPlayed: null,
    installed: false,
    ramMb: null,
    playtimeSec: 0,
  };
  const all = readList<Instance>(KEYS.instances);
  all.unshift(inst);
  write(KEYS.instances, all);
  return inst;
}

export async function updateInstance(id: string, patch: Partial<Instance>): Promise<Instance> {
  if (isTauri) return invoke<Instance>('update_instance', { id, patch });
  const all = readList<Instance>(KEYS.instances);
  const idx = all.findIndex((i) => i.id === id);
  if (idx < 0) throw new Error('Instance not found');
  all[idx] = { ...all[idx], ...patch };
  write(KEYS.instances, all);
  return all[idx];
}

export async function deleteInstance(id: string): Promise<void> {
  if (isTauri) return invoke<void>('delete_instance', { id });
  const all = readList<Instance>(KEYS.instances).filter((i) => i.id !== id);
  write(KEYS.instances, all);
  try {
    localStorage.removeItem(`jl.content.v1.${id}`);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Settings + profile                                                  */
/* ------------------------------------------------------------------ */

export async function loadSettings(): Promise<Settings> {
  if (isTauri) return invoke<Settings>('get_settings');
  return read<Settings>(KEYS.settings, DEFAULT_SETTINGS);
}

export async function saveSettings(settings: Settings): Promise<void> {
  if (isTauri) {
    await invoke('save_settings', { settings });
    return;
  }
  write(KEYS.settings, settings);
}

export async function loadProfile(): Promise<Profile> {
  if (isTauri) return invoke<Profile>('get_profile');
  return read<Profile>(KEYS.profile, DEFAULT_PROFILE);
}

export async function saveProfile(profile: Profile): Promise<void> {
  if (isTauri) {
    await invoke('save_profile', { profile });
    return;
  }
  write(KEYS.profile, profile);
}

/* ------------------------------------------------------------------ */
/* Wardrobe (skin + cape files for the in-game wardrobe mod)           */
/* ------------------------------------------------------------------ */

function stripDataUrl(value: string): string {
  const idx = value.indexOf('base64,');
  return idx >= 0 ? value.slice(idx + 7) : value;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(stripDataUrl(String(reader.result)));
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.readAsDataURL(blob);
  });
}

/** Copy the chosen skin and cape into the wardrobe store (desktop app). */
export async function syncWardrobe(profile: Profile): Promise<void> {
  if (!isTauri) return;
  try {
    let capeB64: string | null = null;
    if (profile.capeId) {
      const res = await fetch(capeUrl(profile.capeId));
      if (res.ok) capeB64 = await blobToBase64(await res.blob());
    }
    await invoke('save_wardrobe', {
      payload: {
        skinPngB64: profile.skinDataUrl ? stripDataUrl(profile.skinDataUrl) : null,
        capePngB64: capeB64,
        slim: profile.model === 'slim',
        capeId: profile.capeId ?? null,
      },
    });
  } catch {
    /* the wardrobe sync is optional */
  }
}

/* ------------------------------------------------------------------ */
/* Minecraft version manifest                                          */
/* ------------------------------------------------------------------ */

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

const FALLBACK_VERSIONS: McVersion[] = [
  '1.21.4', '1.21.3', '1.21.1', '1.21', '1.20.6', '1.20.4', '1.20.1',
  '1.20', '1.19.4', '1.19.2', '1.18.2', '1.16.5', '1.12.2', '1.8.9',
].map((id, i) => ({
  id,
  type: 'release' as const,
  releaseTime: new Date(Date.UTC(2024, 11 - i, 10)).toISOString(),
  url: '',
}));

let manifestCache: McVersion[] | null = null;

export async function getMinecraftVersions(): Promise<{ versions: McVersion[]; live: boolean }> {
  if (manifestCache) return { versions: manifestCache, live: true };
  try {
    const res = await fetch(MANIFEST_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      versions: { id: string; type: string; url: string; releaseTime: string }[];
    };
    const versions: McVersion[] = data.versions
      .filter((v) => ['release', 'snapshot', 'old_beta', 'old_alpha'].includes(v.type))
      .map((v) => ({
        id: v.id,
        type: v.type as McVersion['type'],
        releaseTime: v.releaseTime,
        url: v.url,
      }));
    manifestCache = versions;
    return { versions, live: true };
  } catch {
    return { versions: FALLBACK_VERSIONS, live: false };
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function parseMavenVersions(xml: string): string[] {
  const out: string[] = [];
  const re = /<version>([^<]+)<\/version>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1].trim());
  return out;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(/[.\-+_]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.\-+_]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.localeCompare(b);
}

export async function getLoaderVersions(
  loader: Loader,
  mcVersion: string,
): Promise<LoaderVersion[]> {
  if (loader === 'vanilla') return [];
  try {
    if (loader === 'fabric') {
      const list = await fetchJson<{ loader: { version: string; stable: boolean } }[]>(
        `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`,
      );
      return list
        .slice(0, 15)
        .map((x) => ({ version: x.loader.version, stable: x.loader.stable }));
    }
    if (loader === 'forge') {
      const xml = await fetchText(
        'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml',
      );
      const all = parseMavenVersions(xml);
      const prefix = `${mcVersion}-`;
      const builds = all
        .filter((v) => v.startsWith(prefix))
        .map((v) => v.slice(prefix.length))
        .filter((v) => /^[\d.]+$/.test(v))
        .sort((a, b) => compareSemver(b, a));
      if (!builds.length) return [];
      let recommended: string | null = null;
      try {
        const promos = await fetchJson<{ promos: Record<string, string> }>(
          'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json',
        );
        recommended = promos.promos[`${mcVersion}-recommended`] ?? null;
      } catch {
        /* optional */
      }
      return builds
        .slice(0, 15)
        .map((version) => ({ version, stable: recommended === version }));
    }
    // neoforge: mc 1.21.4 -> neoforge 21.4.x, mc 1.21 -> 21.0.x
    const mapped = mcVersion.replace(/^1\./, '');
    const parts = mapped.split('.');
    const prefix = `${parts[0]}.${parts[1] ?? '0'}.`;
    const xml = await fetchText(
      'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml',
    );
    const builds = parseMavenVersions(xml)
      .filter((v) => v.startsWith(prefix))
      .sort((a, b) => compareSemver(b, a));
    return builds
      .slice(0, 15)
      .map((version) => ({ version, stable: !version.includes('-') }));
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Install + launch                                                    */
/* ------------------------------------------------------------------ */

const demoCancelled = new Set<string>();

export async function installInstance(inst: Instance): Promise<void> {
  if (isTauri) {
    await invoke('install_instance', { id: inst.id });
    return;
  }
  await demoInstall(inst);
}

export async function cancelInstall(id: string): Promise<boolean> {
  if (isTauri) return invoke<boolean>('cancel_install', { id });
  demoCancelled.add(id);
  return true;
}

export async function launchInstance(inst: Instance): Promise<void> {
  if (isTauri) {
    await invoke('launch_instance', { id: inst.id });
    return;
  }
  await demoLaunch(inst);
}

/** Browser preview mode: walks through the real stages with real counts. */
async function demoInstall(inst: Instance) {
  const id = inst.id;
  demoCancelled.delete(id);
  const stage = async (label: string, progress: number, detail: string) => {
    if (demoCancelled.has(id)) throw new Error('__cancelled__');
    emit({ instanceId: id, type: 'stage', label, progress, detail });
    await wait(260);
    if (demoCancelled.has(id)) throw new Error('__cancelled__');
  };
  const fail = (message: string) => emit({ instanceId: id, type: 'error', message });

  try {
    await stage('Resolve version', 3, `${inst.mcVersion}`);
    const { versions } = await getMinecraftVersions();
    const meta = versions.find((v) => v.id === inst.mcVersion);
    let libCount = 24;
    let assetCount = 420;
    if (meta?.url) {
      try {
        const vjson = await fetchJson<{
          libraries?: unknown[];
          assetIndex?: { totalSize?: number; size?: number };
        }>(meta.url);
        libCount = vjson.libraries?.length ?? libCount;
        assetCount = vjson.assetIndex?.totalSize ?? vjson.assetIndex?.size ?? assetCount;
      } catch {
        /* keep estimates */
      }
    }

    await stage('Download client', 8, `${inst.mcVersion}.jar`);
    for (let i = 0; i < 4; i++) {
      await stage('Download libraries', 10 + Math.round((i + 1) * (45 / 4)), `${Math.round(((i + 1) * libCount) / 4)} / ${libCount} files`);
    }
    for (let i = 0; i < 4; i++) {
      await stage('Download assets', 55 + Math.round((i + 1) * (28 / 4)), `${assetCount} objects`);
    }

    if (inst.loader !== 'vanilla') {
      const lv = inst.loaderVersion ?? '';
      await stage(
        inst.loader === 'fabric' ? 'Install Fabric' : 'Run loader installer',
        90,
        lv ? `${inst.loader} ${lv}` : inst.loader,
      );
      await stage('Check libraries', 97, 'verifying classpath');
    }

    await stage('Finalize', 100, 'ready');
    const updated = await updateInstance(id, { installed: true });
    emit({ instanceId: id, type: 'done', message: `${updated.name} is ready.`, progress: 100 });
  } catch (err) {
    if (err instanceof Error && err.message === '__cancelled__') {
      emit({
        instanceId: id,
        type: 'cancelled',
        message: 'Install cancelled. Downloaded files are kept for next time.',
      });
      return;
    }
    fail(err instanceof Error ? err.message : String(err));
  }
}

/** Browser preview mode: the game cannot start here, so this only reports. */
async function demoLaunch(inst: Instance) {
  const id = inst.id;
  emit({ instanceId: id, type: 'stage', label: 'Launch', progress: 6, detail: 'preparing arguments' });
  await wait(300);
  emit({ instanceId: id, type: 'log', line: `[Launcher] Version ${inst.mcVersion} (${inst.loader})` });
  await wait(250);
  emit({
    instanceId: id,
    type: 'error',
    message:
      'The browser preview cannot start Minecraft. Run the Tauri desktop app (npm run tauri dev) to launch the game with your local Java.',
  });
}

/* ------------------------------------------------------------------ */
/* Instance overview (worlds, counts, size)                            */
/* ------------------------------------------------------------------ */

const EMPTY_CONTENT: InstanceContent = { mods: [], resourcepacks: [], shaderpacks: [] };

export async function getInstanceOverview(id: string): Promise<InstanceOverview> {
  if (isTauri) return invoke<InstanceOverview>('get_instance_overview', { id });
  const content = await listContent(id);
  return {
    root: 'Browser preview mode',
    worlds: [],
    mods: content.mods.length,
    resourcepacks: content.resourcepacks.length,
    shaderpacks: content.shaderpacks.length,
    screenshots: 0,
    sizeBytes: 0,
  };
}

export async function openInstanceFolder(id: string, sub = ''): Promise<void> {
  if (isTauri) {
    await invoke('open_instance_folder', { id, sub: sub || null });
    return;
  }
  throw new Error('Folder opening works in the desktop app only.');
}

/* ------------------------------------------------------------------ */
/* Instance content (Mods page)                                        */
/* ------------------------------------------------------------------ */

const contentKey = (id: string) => `jl.content.v1.${id}`;

function demoContent(id: string): InstanceContent {
  try {
    const raw = localStorage.getItem(contentKey(id));
    if (!raw) return { mods: [], resourcepacks: [], shaderpacks: [] };
    return { ...EMPTY_CONTENT, ...(JSON.parse(raw) as Partial<InstanceContent>) };
  } catch {
    return { mods: [], resourcepacks: [], shaderpacks: [] };
  }
}

export async function listContent(id: string): Promise<InstanceContent> {
  if (isTauri) return invoke<InstanceContent>('list_content', { id });
  return demoContent(id);
}

export async function toggleContent(
  id: string,
  kind: ContentKind,
  name: string,
  enabled: boolean,
): Promise<void> {
  if (isTauri) {
    await invoke('toggle_content', { id, kind, name, enabled });
    return;
  }
  const content = demoContent(id);
  content[kind] = content[kind].map((f) =>
    f.name === name ? { ...f, enabled } : f,
  );
  write(contentKey(id), content);
}

export async function deleteContent(
  id: string,
  kind: ContentKind,
  name: string,
): Promise<void> {
  if (isTauri) {
    await invoke('delete_content', { id, kind, name });
    return;
  }
  const content = demoContent(id);
  content[kind] = content[kind].filter((f) => f.name !== name);
  write(contentKey(id), content);
}

export interface ContentInstallFile {
  url: string;
  filename: string;
  sha1?: string | null;
  size?: number;
}

/** Download one Modrinth file into the instance folder (mods/resourcepacks/shaderpacks). */
export async function installContent(
  instanceId: string,
  kind: ContentKind,
  file: ContentInstallFile,
): Promise<void> {
  if (isTauri) {
    await invoke('install_content', {
      id: instanceId,
      url: file.url,
      kind,
      filename: file.filename,
      sha1: file.sha1 ?? null,
    });
    return;
  }
  // Browser preview: fake the download so the page can be tested.
  emitContent({ instanceId, kind, name: file.filename, phase: 'start' });
  await wait(700);
  const content = demoContent(instanceId);
  const existing = content[kind].some((f) => f.name === file.filename);
  if (!existing) {
    const next: ContentFile = {
      name: file.filename,
      enabled: true,
      size: file.size ?? 0,
      kind,
    };
    content[kind] = [...content[kind], next].sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
    write(contentKey(instanceId), content);
  }
  emitContent({ instanceId, kind, name: file.filename, phase: 'done' });
}

/* ------------------------------------------------------------------ */
/* Accounts: Microsoft (premium), Ely.by (free), guest (offline)       */
/* ------------------------------------------------------------------ */

const ACCOUNTS_KEY = 'jl.accounts.v1';

function demoAccountStore(): AccountStore {
  const raw = read<AccountStore>(ACCOUNTS_KEY, DEFAULT_ACCOUNTS);
  return { activeId: raw.activeId ?? null, accounts: raw.accounts ?? [] };
}

function demoRemember(account: Account): Account {
  const store = demoAccountStore();
  const idx = store.accounts.findIndex((a) => a.id === account.id);
  if (idx >= 0) store.accounts[idx] = account;
  else store.accounts.push(account);
  store.activeId = account.id;
  write(ACCOUNTS_KEY, store);
  return account;
}

export async function getAccounts(): Promise<AccountStore> {
  if (isTauri) return invoke<AccountStore>('get_accounts');
  return demoAccountStore();
}

export async function setActiveAccount(id: string): Promise<AccountStore> {
  if (isTauri) return invoke<AccountStore>('set_active_account', { id });
  const store = demoAccountStore();
  if (!store.accounts.some((a) => a.id === id)) throw new Error('Account not found.');
  store.activeId = id;
  write(ACCOUNTS_KEY, store);
  return store;
}

export async function removeAccount(id: string): Promise<AccountStore> {
  if (isTauri) return invoke<AccountStore>('remove_account', { id });
  const store = demoAccountStore();
  store.accounts = store.accounts.filter((a) => a.id !== id);
  if (store.activeId === id) store.activeId = store.accounts[0]?.id ?? null;
  write(ACCOUNTS_KEY, store);
  return store;
}

let demoPoll = 0;

/** Step 1 of Microsoft sign-in: get the short code to type at microsoft.com/link. */
export async function microsoftStartLogin(): Promise<DeviceCodeInfo> {
  if (isTauri) return invoke<DeviceCodeInfo>('microsoft_start_login');
  demoPoll = 0;
  return {
    deviceCode: 'demo',
    userCode: 'JUST1CE',
    verificationUri: 'https://www.microsoft.com/link',
    interval: 2,
    expiresIn: 900,
  };
}

/** Step 2: poll until the user finished the browser sign-in. */
export async function microsoftPollLogin(deviceCode: string): Promise<MsPollResult> {
  if (isTauri) return invoke<MsPollResult>('microsoft_poll_login', { deviceCode });
  demoPoll += 1;
  if (demoPoll < 3) return { status: 'pending' };
  const account: Account = {
    id: 'microsoft:demo',
    type: 'microsoft',
    name: 'PremiumDemo',
    uuid: '00000000-0000-3000-8000-000000000001',
    accessToken: 'demo',
    refreshToken: 'demo',
    clientToken: '',
    xuid: '0',
    expiresAt: Date.now() + 3600_000,
    skin: null,
    cape: null,
  };
  return { status: 'done', account: demoRemember(account) };
}

/** Ely.by sign-in with email/nickname and password (plus 2FA code when asked). */
export async function elybyLogin(
  username: string,
  password: string,
  twoFactor?: string,
): Promise<ElyLoginResult> {
  if (isTauri) {
    return invoke<ElyLoginResult>('elyby_login', {
      username,
      password,
      twoFactor: twoFactor ?? null,
    });
  }
  if (!username.trim() || !password) {
    throw new Error('Enter your Ely.by email (or nickname) and password.');
  }
  if (password === '2fa' && !twoFactor) {
    return { needsTwoFactor: true, message: 'Preview demo: enter any code to continue.' };
  }
  if (password === 'bad') {
    throw new Error('Wrong email/nickname or password. Check your Ely.by details and try again.');
  }
  const base = username.split('@')[0].replace(/[^A-Za-z0-9_]/g, '').slice(0, 16) || 'ElyPlayer';
  const account: Account = {
    id: 'elyby:demo',
    type: 'elyby',
    name: base,
    uuid: '00000000-0000-3000-8000-000000000002',
    accessToken: 'demo',
    refreshToken: '',
    clientToken: 'demo',
    xuid: null,
    expiresAt: 0,
    skin: null,
    cape: null,
  };
  return { needsTwoFactor: false, account: demoRemember(account) };
}

/** Guest account: username only, no password. */
export async function guestLogin(username: string): Promise<Account> {
  if (isTauri) return invoke<Account>('guest_login', { username });
  const name = username.trim();
  if (name.length < 3 || name.length > 16) {
    throw new Error('Use 3 to 16 characters for the guest name.');
  }
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error('Use only letters, numbers and _ for the guest name.');
  }
  const account: Account = {
    id: `guest:${name.toLowerCase()}`,
    type: 'guest',
    name,
    uuid: '00000000-0000-3000-8000-000000000003',
    accessToken: '',
    refreshToken: '',
    clientToken: '',
    xuid: null,
    expiresAt: 0,
    skin: null,
    cape: null,
  };
  return demoRemember(account);
}

/** Open a web link in the default browser (desktop app). */
export async function openUrl(url: string): Promise<void> {
  if (isTauri) {
    await invoke('open_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
