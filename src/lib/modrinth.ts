/**
 * Modrinth API helpers: search, versions, and install planning.
 * All calls are plain HTTPS fetch from the WebView. Files are downloaded by
 * the Rust side (see api.ts -> installContent).
 */
import type { ContentKind, Instance, Loader } from './types';

const API = 'https://api.modrinth.com/v2';

export interface MrSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  downloads: number;
  follows: number;
  icon_url?: string | null;
  author?: string;
  versions: string[];
  project_type: string;
  date_modified: string;
}

export interface MrSearchResult {
  hits: MrSearchHit[];
  offset: number;
  limit: number;
  total_hits: number;
}

export interface MrFile {
  filename: string;
  url: string;
  primary: boolean;
  size: number;
  hashes: { sha1?: string; sha512?: string };
}

export interface MrDependency {
  version_id?: string | null;
  project_id?: string | null;
  dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded';
}

export interface MrVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: string;
  game_versions: string[];
  loaders: string[];
  files: MrFile[];
  dependencies: MrDependency[];
  date_published: string;
  downloads: number;
}

export interface MrProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  body?: string;
  categories: string[];
  icon_url?: string | null;
  project_type: string;
  downloads: number;
  followers: number;
  source_url?: string | null;
  issues_url?: string | null;
}

export type SortIndex = 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated';

export const SORTS: { id: SortIndex; label: string }[] = [
  { id: 'relevance', label: 'Relevance' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'follows', label: 'Follows' },
  { id: 'newest', label: 'Newest' },
  { id: 'updated', label: 'Updated' },
];

export const KINDS: { id: ContentKind; label: string; noun: string }[] = [
  { id: 'mods', label: 'Mods', noun: 'mod' },
  { id: 'resourcepacks', label: 'Resource packs', noun: 'resource pack' },
  { id: 'shaderpacks', label: 'Shaders', noun: 'shader pack' },
];

/** Mod loaders a mod can run on. Vanilla has none. */
export function supportsMods(loader: Loader): boolean {
  return loader !== 'vanilla';
}

/** Build the Modrinth facets for one instance. Compatibility filter is on by default. */
export function buildFacets(inst: Instance, kind: ContentKind, compatibleOnly: boolean): string[][] {
  const facets: string[][] = [];
  if (kind === 'mods') {
    facets.push(['project_type:mod']);
    if (supportsMods(inst.loader)) facets.push([`categories:${inst.loader}`]);
  } else if (kind === 'resourcepacks') {
    facets.push(['project_type:resourcepack']);
  } else {
    facets.push(['project_type:shader']);
  }
  if (compatibleOnly && inst.mcVersion) facets.push([`versions:${inst.mcVersion}`]);
  return facets;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Modrinth returned HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function searchModrinth(opts: {
  query: string;
  kind: ContentKind;
  inst: Instance;
  compatibleOnly: boolean;
  sort: SortIndex;
  offset: number;
  limit?: number;
}): Promise<MrSearchResult> {
  const { query, kind, inst, compatibleOnly, sort, offset, limit = 18 } = opts;
  const facets = buildFacets(inst, kind, compatibleOnly);
  const params = new URLSearchParams();
  params.set('query', query.trim());
  params.set('facets', JSON.stringify(facets));
  params.set('index', sort === 'relevance' && !query.trim() ? 'downloads' : sort);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  return getJson<MrSearchResult>(`${API}/search?${params.toString()}`);
}

export async function getProject(id: string): Promise<MrProject> {
  return getJson<MrProject>(`${API}/project/${encodeURIComponent(id)}`);
}

/** Versions of a project that fit the instance (version + loader when needed). */
export async function getProjectVersions(
  projectId: string,
  inst: Instance,
  kind: ContentKind,
  compatibleOnly: boolean,
): Promise<MrVersion[]> {
  const params = new URLSearchParams();
  if (kind === 'mods' && supportsMods(inst.loader)) {
    params.set('loaders', JSON.stringify([inst.loader]));
  }
  if (compatibleOnly && inst.mcVersion) {
    params.set('game_versions', JSON.stringify([inst.mcVersion]));
  }
  const qs = params.toString();
  const list = await getJson<MrVersion[]>(
    `${API}/project/${encodeURIComponent(projectId)}/version${qs ? `?${qs}` : ''}`,
  );
  return [...list].sort((a, b) => (a.date_published < b.date_published ? 1 : -1));
}

export function primaryFile(v: MrVersion): MrFile | null {
  return v.files.find((f) => f.primary) ?? v.files[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Install planning (project + required dependencies)                  */
/* ------------------------------------------------------------------ */

export interface PlanItem {
  title: string;
  version: MrVersion;
  file: MrFile;
  dependency: boolean;
}

/**
 * Resolve the chosen version and its required dependencies for the instance.
 * Returns the files to install, in order (dependencies first).
 */
export async function planInstall(
  projectId: string,
  title: string,
  version: MrVersion,
  inst: Instance,
  kind: ContentKind,
  compatibleOnly: boolean,
): Promise<PlanItem[]> {
  const plan: PlanItem[] = [];
  const seenProjects = new Set<string>([projectId]);
  const seenFiles = new Set<string>();

  const add = (item: PlanItem) => {
    if (seenFiles.has(item.file.filename)) return;
    seenFiles.add(item.file.filename);
    plan.push(item);
  };

  const resolveDependency = async (
    dep: MrDependency,
  ): Promise<{ title: string; version: MrVersion } | null> => {
    if (dep.version_id) {
      try {
        const v = await getJson<MrVersion>(
          `${API}/version/${encodeURIComponent(dep.version_id)}`,
        );
        let depTitle = v.project_id;
        try {
          depTitle = (await getProject(v.project_id)).title;
        } catch {
          /* name is optional */
        }
        return { title: depTitle, version: v };
      } catch {
        return null;
      }
    }
    if (dep.project_id) {
      try {
        const project = await getProject(dep.project_id);
        const versions = await getProjectVersions(
          dep.project_id,
          inst,
          kind,
          compatibleOnly,
        );
        if (!versions.length) return null;
        return { title: project.title, version: versions[0] };
      } catch {
        return null;
      }
    }
    return null;
  };

  const visit = async (deps: MrDependency[], depth: number): Promise<void> => {
    if (depth > 4 || plan.length > 14) return;
    for (const dep of deps) {
      if (dep.dependency_type !== 'required') continue;
      const key = dep.version_id ?? dep.project_id ?? '';
      if (!key) continue;
      if (dep.project_id && seenProjects.has(dep.project_id)) continue;
      if (dep.project_id) seenProjects.add(dep.project_id);
      const resolved = await resolveDependency(dep);
      if (!resolved) continue;
      const file = primaryFile(resolved.version);
      if (!file) continue;
      await visit(resolved.version.dependencies, depth + 1);
      add({ title: resolved.title, version: resolved.version, file, dependency: true });
    }
  };

  await visit(version.dependencies, 0);
  const main = primaryFile(version);
  if (main) add({ title, version, file: main, dependency: false });
  return plan;
}
