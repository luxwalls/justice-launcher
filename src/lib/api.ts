import { invoke } from '@tauri-apps/api/core';
import type {
  CreateInstanceInput,
  Instance,
  JobEvent,
  Loader,
  LoaderVersion,
  McVersion,
  Profile,
  Settings,
} from './types';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS } from './types';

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
let tauriListenerReady = false;

function emit(e: JobEvent) {
  listeners.forEach((cb) => cb(e));
}

export function subscribeJob(cb: (e: JobEvent) => void): () => void {
  listeners.add(cb);
  if (isTauri && !tauriListenerReady) {
    tauriListenerReady = true;
    import('@tauri-apps/api/event')
      .then(({ listen }) => listen<JobEvent>('job', (ev) => emit(ev.payload)))
      .catch(() => {
        tauriListenerReady = false;
      });
  }
  return () => {
    listeners.delete(cb);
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

export async function installInstance(inst: Instance): Promise<void> {
  if (isTauri) {
    await invoke('install_instance', { id: inst.id });
    return;
  }
  await demoInstall(inst);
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
  const stage = async (label: string, progress: number, detail: string) => {
    emit({ instanceId: id, type: 'stage', label, progress, detail });
    await wait(260);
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
