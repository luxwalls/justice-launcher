import { useMemo, useState } from 'react';
import { Aurora } from '../components/Aurora';
import { Icon } from '../components/Icons';
import { InstanceDash } from '../components/InstanceDash';
import { loaderLabel, ramGb, timeAgo } from '../lib/format';
import type { Instance, InstanceOverview, Profile } from '../lib/types';

export interface JobState {
  instanceId: string | null;
  mode: 'idle' | 'installing' | 'launching' | 'running' | 'error';
  label: string;
  detail: string;
  progress: number;
  error: string | null;
  log: string[];
}

interface Props {
  instances: Instance[];
  selected: Instance | null;
  job: JobState;
  profile: Profile;
  overview: InstanceOverview | null;
  overviewLoading: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onInstall: (inst: Instance) => void;
  onLaunch: (inst: Instance) => void;
  onDelete: (inst: Instance) => void;
  onCancel: () => void;
  onOpenSkins: () => void;
  onOpenSettings: () => void;
  onOpenMods: () => void;
  onOpenFolder: (sub?: string) => void;
  onRefreshOverview: () => void;
  onGoInstances: () => void;
}

type Filter = 'recent' | 'all' | 'vanilla' | 'fabric' | 'forge' | 'neoforge';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'all', label: 'All' },
  { id: 'vanilla', label: 'Vanilla' },
  { id: 'fabric', label: 'Fabric' },
  { id: 'forge', label: 'Forge' },
  { id: 'neoforge', label: 'NeoForge' },
];

function LoaderGlyph({ loader }: { loader: Instance['loader'] }) {
  const letter = { vanilla: 'V', fabric: 'F', forge: 'G', neoforge: 'N' }[loader];
  return <span className={`loader-glyph lg-${loader}`}>{letter}</span>;
}

export function PlayPage({
  instances,
  selected,
  job,
  profile,
  overview,
  overviewLoading,
  onSelect,
  onNew,
  onInstall,
  onLaunch,
  onDelete,
  onCancel,
  onOpenSkins,
  onOpenSettings,
  onOpenMods,
  onOpenFolder,
  onRefreshOverview,
  onGoInstances,
}: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('recent');

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = instances.filter((i) => {
      if (q && !`${i.name} ${i.mcVersion} ${i.loader}`.toLowerCase().includes(q)) return false;
      if (filter === 'all' || filter === 'recent') return true;
      return i.loader === filter;
    });
    list = [...list].sort((a, b) =>
      filter === 'recent'
        ? (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt)
        : b.createdAt - a.createdAt,
    );
    return list;
  }, [instances, query, filter]);

  const busyOn = (id: string) =>
    job.instanceId === id && (job.mode === 'installing' || job.mode === 'launching');
  const runningOn = (id: string) => job.instanceId === id && job.mode === 'running';
  const installingOn = (id: string) => job.instanceId === id && job.mode === 'installing';

  const primary = (inst: Instance) => {
    if (busyOn(inst.id)) return null;
    if (runningOn(inst.id)) return null;
    if (!inst.installed) return () => onInstall(inst);
    return () => onLaunch(inst);
  };

  return (
    <div className="jc-play">
      {selected ? (
        <div className="jc-hero">
          <Aurora className="hero-bg" />
          <div className="jc-hero-shade" />
          <div className="jc-hero-inner">
            <div className="jc-selname">
              <span className="jc-selico">
                <LoaderGlyph loader={selected.loader} />
              </span>
              <div>
                <p className="jc-eyebrow">Selected instance</p>
                <h2>{selected.name}</h2>
              </div>
            </div>

            <div className="jc-hero-right">
              {!selected.installed && !busyOn(selected.id) && (
                <span className="jc-hero-note">Not installed yet. Setup takes a few minutes.</span>
              )}
              <div className="jc-hero-cta">
                {primary(selected) ? (
                  <button
                    className="jc-playbtn"
                    onClick={primary(selected) ?? undefined}
                    disabled={!primary(selected)}
                  >
                    <Icon
                      name={selected.installed ? 'play' : 'download'}
                      size={18}
                      strokeWidth={selected.installed ? 0 : 2}
                    />
                    {selected.installed ? 'Play' : 'Install'}
                  </button>
                ) : runningOn(selected.id) ? (
                  <button className="jc-playbtn running" disabled>
                    <span className="spinner" />
                    Running
                  </button>
                ) : (
                  <button className="jc-playbtn installing" disabled>
                    <span className="spinner" />
                    {job.mode === 'launching'
                      ? 'Launching…'
                      : job.progress < 100
                        ? `Installing ${job.progress}%`
                        : 'Finishing…'}
                  </button>
                )}
                {installingOn(selected.id) && (
                  <button className="jc-cancelbtn" onClick={onCancel} title="Stop the download">
                    <Icon name="stop" size={13} strokeWidth={0} />
                    Cancel
                  </button>
                )}
              </div>

              <div className="jc-quick">
                <button onClick={onOpenMods} title="Mods and resource packs">
                  <Icon name="puzzle" size={17} />
                </button>
                <button onClick={onOpenSkins} title="Skins and profile">
                  <Icon name="user" size={17} />
                </button>
                <button onClick={onGoInstances} title="Instance details">
                  <Icon name="layers" size={17} />
                </button>
                <button onClick={onOpenSettings} title="Settings">
                  <Icon name="settings" size={17} />
                </button>
                <button
                  className="danger"
                  onClick={() => onDelete(selected)}
                  title="Delete instance"
                >
                  <Icon name="trash" size={17} />
                </button>
              </div>
            </div>
          </div>

          <div className="jc-hero-meta">
            <span className="jc-chip">
              <i />
              {loaderLabel(selected.loader)}
              {selected.loader !== 'vanilla' && selected.loaderVersion
                ? ` ${selected.loaderVersion}`
                : ''}
            </span>
            <span className="jc-mono">{selected.mcVersion}</span>
            <span className="jc-dot" />
            <span className="jc-mono">
              {selected.ramMb ? ramGb(selected.ramMb) : 'Default memory'}
            </span>
            <span className="jc-dot" />
            <span className="jc-mono">
              {selected.installed ? 'Installed' : 'Not installed'}
            </span>
            <span className="jc-dot" />
            <span className="jc-mono">Played {timeAgo(selected.lastPlayed)}</span>
          </div>
        </div>
      ) : (
        <div className="jc-hero-empty">
          <Icon name="play" size={22} />
          <span>Select an instance below to play</span>
        </div>
      )}

      {selected && (
        <InstanceDash
          inst={selected}
          overview={overview}
          loading={overviewLoading}
          profile={profile}
          onOpenMods={onOpenMods}
          onOpenSkins={onOpenSkins}
          onOpenFolder={onOpenFolder}
          onRefresh={onRefreshOverview}
        />
      )}

      <div className="jc-libhead">
        <div className="jc-lh-l">
          <h1>Library</h1>
          <span className="jc-count">
            {instances.length} {instances.length === 1 ? 'instance' : 'instances'}
          </span>
        </div>
        <div className="jc-lh-r">
          <div className="jc-search">
            <Icon name="search" size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
            />
          </div>
          <div className="jc-seg">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                className={filter === f.id ? 'on' : ''}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button className="jc-newbtn" onClick={onNew}>
            <Icon name="plus" size={15} strokeWidth={2.2} />
            New Instance
          </button>
        </div>
      </div>

      <div className="inst-grid">
        {shown.map((inst) => (
          <button
            key={inst.id}
            className={`inst-card ${selected?.id === inst.id ? 'selected' : ''}`}
            onClick={() => onSelect(inst.id)}
            onDoubleClick={() => {
              onSelect(inst.id);
              if (inst.installed) onLaunch(inst);
              else onInstall(inst);
            }}
          >
            <Aurora className="card-bg" />
            <div className="ic-top">
              <span className="ic-icon-box">
                <LoaderGlyph loader={inst.loader} />
              </span>
              {runningOn(inst.id) ? (
                <span className="ic-badge running">
                  <i /> Running
                </span>
              ) : busyOn(inst.id) ? (
                <span className="ic-badge busy">
                  <span className="spinner sm" /> {job.progress}%
                </span>
              ) : inst.installed ? (
                <span className="ic-badge ok">
                  <i /> Ready
                </span>
              ) : (
                <span className="ic-badge">Not installed</span>
              )}
            </div>
            <div className="ic-name">{inst.name}</div>
            <div className="ic-sub">
              {inst.mcVersion} · {loaderLabel(inst.loader)}
            </div>
            <div className="ic-foot">
              <span>Played {timeAgo(inst.lastPlayed)}</span>
              <span className="ic-play">
                <Icon name={inst.installed ? 'play' : 'download'} size={12} strokeWidth={inst.installed ? 0 : 2} />
              </span>
            </div>
          </button>
        ))}

        {!instances.length && (
          <div className="empty-card">
            <span className="empty-ico">
              <Icon name="cube" size={26} />
            </span>
            <b>No instances yet</b>
            <span>
              Create an instance to pick a Minecraft version and a mod loader: Vanilla,
              Fabric, Forge or NeoForge.
            </span>
            <button className="btn primary" onClick={onNew}>
              <Icon name="plus" size={15} strokeWidth={2.2} />
              New Instance
            </button>
          </div>
        )}

        {!!instances.length && !shown.length && (
          <div className="empty-card slim">
            <b>Nothing matches this filter</b>
            <span>Try another search or choose “All”.</span>
          </div>
        )}
      </div>
    </div>
  );
}
