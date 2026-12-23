import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icons';
import {
  deleteContent,
  installContent,
  listContent,
  toggleContent,
} from '../lib/api';
import { formatBytes, formatCount, loaderLabel } from '../lib/format';
import {
  getProject,
  getProjectVersions,
  KINDS,
  planInstall,
  searchModrinth,
  SORTS,
  supportsMods,
  type MrProject,
  type MrSearchHit,
  type MrVersion,
  type PlanItem,
  type SortIndex,
} from '../lib/modrinth';
import type { ContentKind, Instance, InstanceContent } from '../lib/types';

interface Props {
  instances: Instance[];
  defaultInstanceId: string | null;
}

type Tab = ContentKind | 'installed';

const TABS: { id: Tab; label: string }[] = [
  { id: 'mods', label: 'Mods' },
  { id: 'resourcepacks', label: 'Resource packs' },
  { id: 'shaderpacks', label: 'Shaders' },
  { id: 'installed', label: 'Installed' },
];

const EMPTY_CONTENT: InstanceContent = { mods: [], resourcepacks: [], shaderpacks: [] };
const PAGE = 18;

function kindLabel(kind: ContentKind): string {
  return KINDS.find((k) => k.id === kind)?.noun ?? kind;
}

export function ModsPage({ instances, defaultInstanceId }: Props) {
  const [instId, setInstId] = useState<string>('');
  const [tab, setTab] = useState<Tab>('mods');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortIndex>('relevance');
  const [compatibleOnly, setCompatibleOnly] = useState(true);

  const [hits, setHits] = useState<MrSearchHit[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [content, setContent] = useState<InstanceContent>(EMPTY_CONTENT);
  const [contentTick, setContentTick] = useState(0);

  const [detail, setDetail] = useState<{
    project: MrProject;
    versions: MrVersion[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [busyText, setBusyText] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());

  const searchSeq = useRef(0);

  /* Keep the selected instance valid. */
  useEffect(() => {
    if (!instances.length) {
      setInstId('');
      return;
    }
    if (instances.some((i) => i.id === instId)) return;
    const preferred =
      defaultInstanceId && instances.some((i) => i.id === defaultInstanceId)
        ? defaultInstanceId
        : instances[0].id;
    setInstId(preferred);
  }, [instances, instId, defaultInstanceId]);

  useEffect(() => {
    if (defaultInstanceId && instances.some((i) => i.id === defaultInstanceId)) {
      setInstId(defaultInstanceId);
    }
  }, [defaultInstanceId, instances]);

  const inst = instances.find((i) => i.id === instId) ?? null;

  /* Load installed content. */
  const refreshContent = useCallback(() => setContentTick((t) => t + 1), []);
  useEffect(() => {
    if (!instId) {
      setContent(EMPTY_CONTENT);
      return;
    }
    let cancelled = false;
    listContent(instId)
      .then((c) => {
        if (!cancelled) setContent({ ...EMPTY_CONTENT, ...c });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [instId, contentTick]);

  const contentKind: ContentKind | null = tab === 'installed' ? null : tab;
  const modsBlocked =
    tab === 'mods' && !!inst && !supportsMods(inst.loader);

  /* Search Modrinth (debounced), only for compatible versions by default. */
  useEffect(() => {
    if (!inst || !contentKind || modsBlocked) {
      setHits([]);
      setTotalHits(0);
      setSearchError('');
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    setSearchError('');
    const timer = window.setTimeout(() => {
      searchModrinth({
        query,
        kind: contentKind,
        inst,
        compatibleOnly,
        sort,
        offset: 0,
        limit: PAGE,
      })
        .then((res) => {
          if (seq !== searchSeq.current) return;
          setHits(res.hits);
          setTotalHits(res.total_hits);
        })
        .catch((e) => {
          if (seq !== searchSeq.current) return;
          setHits([]);
          setTotalHits(0);
          setSearchError(e instanceof Error ? e.message : String(e));
        })
        .finally(() => {
          if (seq === searchSeq.current) setSearching(false);
        });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [inst, contentKind, modsBlocked, query, compatibleOnly, sort]);

  const loadMore = async () => {
    if (!inst || !contentKind || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await searchModrinth({
        query,
        kind: contentKind,
        inst,
        compatibleOnly,
        sort,
        offset: hits.length,
        limit: PAGE,
      });
      setHits((prev) => [...prev, ...res.hits]);
      setTotalHits(res.total_hits);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingMore(false);
    }
  };

  /* Reset the notice when the instance or tab changes. */
  useEffect(() => {
    setNotice('');
    setError('');
  }, [instId, tab]);

  const installedNames = useMemo(() => {
    const set = new Set<string>();
    if (!contentKind) return set;
    for (const f of content[contentKind]) set.add(f.name);
    return set;
  }, [content, contentKind]);

  const openDetail = async (hit: MrSearchHit) => {
    if (!inst || !contentKind) return;
    setDetailLoading(true);
    setDetail(null);
    setDetailError('');
    try {
      const [project, versions] = await Promise.all([
        getProject(hit.project_id),
        getProjectVersions(hit.project_id, inst, contentKind, compatibleOnly),
      ]);
      setDetail({ project, versions });
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : String(e));
    } finally {
      setDetailLoading(false);
    }
  };

  const runInstall = async (
    projectId: string,
    title: string,
    version: MrVersion,
  ) => {
    if (!inst || !contentKind || busyText) return;
    setError('');
    setNotice('');
    try {
      setBusyText('Checking compatibility and dependencies…');
      const plan: PlanItem[] = await planInstall(
        projectId,
        title,
        version,
        inst,
        contentKind,
        compatibleOnly,
      );
      if (!plan.length) throw new Error('This version has no downloadable file.');
      for (const item of plan) {
        setBusyText(
          item.dependency
            ? `Installing dependency: ${item.title}`
            : `Installing ${item.title}…`,
        );
        await installContent(inst.id, contentKind, {
          url: item.file.url,
          filename: item.file.filename,
          sha1: item.file.hashes.sha1 ?? null,
          size: item.file.size,
        });
      }
      const deps = plan.length - 1;
      setNotice(
        `Installed ${title} into ${inst.name}${deps > 0 ? ` with ${deps} required ${deps === 1 ? 'dependency' : 'dependencies'}` : ''}.`,
      );
      setInstalledIds((prev) => new Set(prev).add(projectId));
      refreshContent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyText('');
    }
  };

  const onToggle = async (kind: ContentKind, name: string, enabled: boolean) => {
    if (!inst) return;
    try {
      await toggleContent(inst.id, kind, name, enabled);
      refreshContent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onDelete = async (kind: ContentKind, name: string) => {
    if (!inst) return;
    try {
      await deleteContent(inst.id, kind, name);
      refreshContent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  /* ---------------- empty: no instances ---------------- */
  if (!instances.length) {
    return (
      <div className="page-scroll">
        <div className="page-hdr">
          <div>
            <div className="page-title">
              Mods <span>&amp; Packs</span>
            </div>
            <div className="page-sub">
              Browse Modrinth and install straight into your instance
            </div>
          </div>
        </div>
        <div className="empty-card wide">
          <span className="empty-ico">
            <Icon name="puzzle" size={26} />
          </span>
          <b>No instances yet</b>
          <span>Create an instance first. Then come back to add mods, packs and shaders.</span>
        </div>
      </div>
    );
  }

  const hasMore = hits.length < totalHits;

  return (
    <div className="page-scroll mods-page">
      <div className="page-hdr">
        <div>
          <div className="page-title">
            Mods <span>&amp; Packs</span>
          </div>
          <div className="page-sub">
            Powered by Modrinth · only compatible files for the chosen instance
          </div>
        </div>
        <div className="page-hdr-r">
          <a
            className="btn ghost"
            href="https://modrinth.com"
            target="_blank"
            rel="noreferrer"
            title="Open Modrinth in your browser"
          >
            <Icon name="globe" size={14} />
            Modrinth
          </a>
        </div>
      </div>

      {/* Instance picker + compatibility filter */}
      <div className="mods-bar panel">
        <div className="mods-inst">
          <label htmlFor="mods-instance">Instance</label>
          <select
            id="mods-instance"
            value={instId}
            onChange={(e) => setInstId(e.target.value)}
          >
            {instances.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {i.mcVersion} {loaderLabel(i.loader)}
              </option>
            ))}
          </select>
        </div>
        {inst && (
          <div className="mods-compat">
            <span className="jc-chip">
              <i />
              {loaderLabel(inst.loader)}
            </span>
            <span className="jc-chip">
              <i />
              {inst.mcVersion}
            </span>
            <label className="mods-check" title="Show only files that match this instance">
              <input
                type="checkbox"
                checked={compatibleOnly}
                onChange={(e) => setCompatibleOnly(e.target.checked)}
              />
              <span>Compatible only</span>
            </label>
          </div>
        )}
      </div>

      {/* Tabs + search */}
      <div className="mods-tabs">
        <div className="jc-seg">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? 'on' : ''}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === 'installed' && (
                <em className="mods-tab-count">
                  {content.mods.length + content.resourcepacks.length + content.shaderpacks.length}
                </em>
              )}
            </button>
          ))}
        </div>
        {tab !== 'installed' && (
          <div className="mods-tools">
            <div className="jc-search">
              <Icon name="search" size={14} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${KINDS.find((k) => k.id === tab)?.label.toLowerCase() ?? ''}`}
              />
            </div>
            <select
              className="mods-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortIndex)}
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {busyText && (
        <div className="cm-notice amber mods-busy">
          <span className="spinner sm" /> {busyText}
        </div>
      )}
      {notice && <div className="cm-notice green">{notice}</div>}
      {error && <div className="cm-notice red">{error}</div>}

      {modsBlocked && (
        <div className="empty-card wide">
          <span className="empty-ico">
            <Icon name="puzzle" size={26} />
          </span>
          <b>Mods need a mod loader</b>
          <span>
            {inst?.name} is a Vanilla instance. Pick a Fabric, Forge or NeoForge instance
            for mods, or switch to Resource packs — those work on Vanilla.
          </span>
        </div>
      )}

      {tab === 'shaderpacks' && !modsBlocked && (
        <div className="mods-hint">
          Shader packs need a shader mod: <b>Iris</b> on Fabric (Sodium works well with it)
          or <b>Oculus</b> on Forge. Install it from the Mods tab first.
        </div>
      )}

      {/* ---------------- Installed tab ---------------- */}
      {tab === 'installed' && (
        <div className="mods-installed">
          {KINDS.map((k) => {
            const files = content[k.id];
            return (
              <div className="panel" key={k.id}>
                <div className="panel-title">
                  {k.label}
                  <span className="mods-count">{files.length}</span>
                </div>
                {!files.length ? (
                  <div className="cm-hint">
                    Nothing installed in this instance yet. Browse {k.label.toLowerCase()} to
                    add some.
                  </div>
                ) : (
                  <div className="mod-list">
                    {files.map((f) => (
                      <div className={`mod-row ${f.enabled ? '' : 'off'}`} key={f.name}>
                        <span className="mod-row-ico">
                          <Icon name={k.id === 'mods' ? 'puzzle' : 'image'} size={14} />
                        </span>
                        <span className="mod-row-name" title={f.name}>
                          {f.name.replace(/\.(jar|zip)$/i, '')}
                        </span>
                        <span className="mod-row-meta">
                          {f.size ? formatBytes(f.size) : ''}
                          {!f.enabled && ' · disabled'}
                        </span>
                        <button
                          className="btn sm"
                          onClick={() => onToggle(k.id, f.name, !f.enabled)}
                        >
                          {f.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          className="icon-btn danger"
                          title="Remove file"
                          onClick={() => onDelete(k.id, f.name)}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ---------------- Search results ---------------- */}
      {contentKind && !modsBlocked && (
        <>
          {searchError && (
            <div className="cm-notice red">
              Could not reach Modrinth: {searchError}. Check your internet connection.
            </div>
          )}
          <div className="mod-grid">
            {hits.map((hit) => (
              <button
                key={hit.project_id}
                className="mod-card"
                onClick={() => openDetail(hit)}
                title={hit.title}
              >
                <span className="mod-ico">
                  {hit.icon_url ? (
                    <img src={hit.icon_url} alt="" loading="lazy" />
                  ) : (
                    <Icon name="puzzle" size={22} />
                  )}
                </span>
                <span className="mod-body">
                  <span className="mod-name">{hit.title}</span>
                  <span className="mod-author">{hit.author ?? 'Unknown author'}</span>
                  <span className="mod-desc">{hit.description}</span>
                  <span className="mod-tags">
                    {hit.categories.slice(0, 3).map((c) => (
                      <em key={c}>{c.replace(/-/g, ' ')}</em>
                    ))}
                  </span>
                  <span className="mod-stats">
                    <span>
                      <Icon name="download" size={12} /> {formatCount(hit.downloads)}
                    </span>
                    <span>{compatibleOnly ? `${inst?.mcVersion} compatible` : hit.versions.slice(0, 1)[0] ?? ''}</span>
                    {installedIds.has(hit.project_id) && (
                      <span className="mod-done">
                        <Icon name="check" size={12} /> installed
                      </span>
                    )}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {searching && !hits.length && (
            <div className="mods-state">
              <span className="spinner" /> Searching Modrinth…
            </div>
          )}

          {!searching && !searchError && !hits.length && (
            <div className="empty-card wide">
              <span className="empty-ico">
                <Icon name="search" size={24} />
              </span>
              <b>
                No compatible {kindLabel(contentKind)} found
                {query.trim() ? ` for “${query.trim()}”` : ''}
              </b>
              <span>
                {compatibleOnly && inst
                  ? `Nothing matches Minecraft ${inst.mcVersion}${contentKind === 'mods' ? ` on ${loaderLabel(inst.loader)}` : ''}. Try another word, or turn off “Compatible only” to see everything.`
                  : 'Try another word or another category.'}
              </span>
            </div>
          )}

          {!!hits.length && (
            <div className="mods-foot">
              <span className="mods-count">
                Showing {hits.length} of {formatCount(totalHits)}
              </span>
              {hasMore && (
                <button className="btn" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? 'Loading…' : 'Load more'}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* ---------------- Detail modal ---------------- */}
      {(detail || detailLoading || detailError) && (
        <div
          className="modal-ov"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setDetail(null);
              setDetailError('');
            }
          }}
        >
          <div className="cm-box mod-modal" role="dialog" aria-modal="true">
            <div className="cm-hdr">
              <div className="mod-modal-head">
                {detail?.project.icon_url && (
                  <img className="mod-modal-ico" src={detail.project.icon_url} alt="" />
                )}
                <div>
                  <div className="cm-title">
                    {detail?.project.title ?? 'Loading…'}
                  </div>
                  <div className="cm-subtitle">
                    {detail
                      ? `${formatCount(detail.project.downloads)} downloads · ${formatCount(detail.project.followers)} followers`
                      : 'Reading project details'}
                  </div>
                </div>
              </div>
              <button
                className="cm-close"
                title="Close"
                onClick={() => {
                  setDetail(null);
                  setDetailError('');
                }}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
            <div className="cm-body">
              {detailLoading && <div className="cm-empty">Loading versions…</div>}
              {detailError && <div className="cm-notice red">{detailError}</div>}
              {detail && (
                <>
                  <p className="mod-modal-desc">{detail.project.description}</p>
                  <div className="mod-tags">
                    {inst && (
                      <>
                        <em className="ok">
                          {compatibleOnly ? 'Compatible with ' : 'Filter: '}
                          {inst.mcVersion}
                        </em>
                        {contentKind === 'mods' && (
                          <em className="ok">{loaderLabel(inst.loader)}</em>
                        )}
                      </>
                    )}
                    {detail.project.categories.slice(0, 5).map((c) => (
                      <em key={c}>{c.replace(/-/g, ' ')}</em>
                    ))}
                  </div>
                  {!detail.versions.length ? (
                    <div className="cm-notice amber">
                      No {inst ? `${compatibleOnly ? 'compatible ' : ''}file for ${inst.mcVersion}` : 'file'} was
                      found. {compatibleOnly ? 'Turn off “Compatible only” to see other versions.' : ''}
                    </div>
                  ) : (
                    <div className="mod-versions">
                      {detail.versions.slice(0, 10).map((v, idx) => {
                        const file = v.files.find((f) => f.primary) ?? v.files[0];
                        if (!file) return null;
                        const done = idx === 0 && installedNames.has(file.filename);
                        return (
                          <div className="mod-ver" key={v.id}>
                            <div className="mod-ver-main">
                              <b>{v.name || v.version_number}</b>
                              <span>
                                {v.version_number}
                                {v.version_type !== 'release' ? ` · ${v.version_type}` : ''}
                                {v.game_versions.length ? ` · ${v.game_versions.slice(0, 2).join(', ')}` : ''}
                              </span>
                              <span className="mod-ver-file">
                                {file.filename} · {formatBytes(file.size)}
                              </span>
                              {v.dependencies.filter((d) => d.dependency_type === 'required').length > 0 && (
                                <span className="mod-ver-dep">
                                  {v.dependencies.filter((d) => d.dependency_type === 'required').length} required{' '}
                                  {v.dependencies.filter((d) => d.dependency_type === 'required').length === 1
                                    ? 'dependency'
                                    : 'dependencies'}{' '}
                                  (installed automatically)
                                </span>
                              )}
                            </div>
                            <button
                              className="btn primary"
                              disabled={!!busyText}
                              onClick={() =>
                                runInstall(detail.project.id, detail.project.title, v)
                              }
                            >
                              <Icon name={done || installedIds.has(detail.project.id) ? 'check' : 'download'} size={14} />
                              {done ? 'Reinstall' : 'Install'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
