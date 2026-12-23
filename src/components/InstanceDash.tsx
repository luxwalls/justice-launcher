import { Icon } from './Icons';
import { formatBytes, formatPlaytime, loaderLabel, timeAgo } from '../lib/format';
import { TIPS } from '../lib/tips';
import type { Instance, InstanceOverview, Profile } from '../lib/types';
import { findDesign } from '../lib/wardrobe';

interface Props {
  inst: Instance;
  overview: InstanceOverview | null;
  loading: boolean;
  profile: Profile;
  onOpenMods: () => void;
  onOpenSkins: () => void;
  onOpenFolder: (sub?: string) => void;
  onRefresh: () => void;
}

/** Dashboard under the hero: worlds, instance stats, quick actions and a tip. */
export function InstanceDash({
  inst,
  overview,
  loading,
  profile,
  onOpenMods,
  onOpenSkins,
  onOpenFolder,
  onRefresh,
}: Props) {
  const worlds = overview?.worlds ?? [];
  const tip = TIPS[Math.floor(Date.now() / 86_400_000) % TIPS.length];
  const cape = findDesign(profile.capeId);

  return (
    <div className="jc-dash">
      <section className="dash-panel dash-worlds">
        <div className="dash-head">
          <span className="dash-title">
            <Icon name="cube" size={14} />
            Worlds
            <em>{overview ? worlds.length : '–'}</em>
          </span>
          <button
            className="dash-mini"
            onClick={onRefresh}
            title="Refresh worlds and stats"
            disabled={loading}
          >
            <Icon name="refresh" size={12} />
          </button>
        </div>
        {!inst.installed ? (
          <div className="dash-empty">
            Install this instance to start. Your worlds will show up here.
          </div>
        ) : worlds.length ? (
          <div className="dash-worldlist">
            {worlds.slice(0, 4).map((w) => (
              <button
                key={w.folder}
                className="dash-world"
                title={`Open the saves folder (${w.folder})`}
                onClick={() => onOpenFolder('saves')}
              >
                <span className="dash-world-ico">
                  <Icon name="globe" size={13} />
                </span>
                <span className="dash-world-name">{w.name}</span>
                <span className="dash-world-meta">
                  {formatBytes(w.sizeBytes)} · {timeAgo(w.modified)}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="dash-empty">
            No worlds yet. Press Play, pick Singleplayer, and create a world — it will show
            up here.
          </div>
        )}
      </section>

      <section className="dash-panel dash-stats">
        <div className="dash-head">
          <span className="dash-title">
            <Icon name="layers" size={14} />
            {inst.name}
          </span>
          <span className="dash-sub">
            {loaderLabel(inst.loader)} · {inst.mcVersion}
          </span>
        </div>
        <div className="dash-grid">
          <div className="dash-stat">
            <b>{overview ? overview.mods : '–'}</b>
            <span>Mods</span>
          </div>
          <div className="dash-stat">
            <b>{overview ? overview.resourcepacks : '–'}</b>
            <span>Packs</span>
          </div>
          <div className="dash-stat">
            <b>{overview ? overview.shaderpacks : '–'}</b>
            <span>Shaders</span>
          </div>
          <div className="dash-stat">
            <b>{overview ? overview.screenshots : '–'}</b>
            <span>Shots</span>
          </div>
          <div className="dash-stat">
            <b>{formatPlaytime(inst.playtimeSec ?? 0)}</b>
            <span>Playtime</span>
          </div>
          <div className="dash-stat">
            <b>{overview && overview.sizeBytes ? formatBytes(overview.sizeBytes) : '–'}</b>
            <span>On disk</span>
          </div>
        </div>
      </section>

      <section className="dash-panel dash-cta">
        <div className="dash-head">
          <span className="dash-title">
            <Icon name="spark" size={14} />
            Quick actions
          </span>
          {cape && (
            <span className="dash-cape" style={{ color: cape.bright }}>
              {cape.name} cape
            </span>
          )}
        </div>
        <div className="dash-actions">
          <button className="dash-act" onClick={onOpenMods}>
            <Icon name="puzzle" size={14} />
            Mods &amp; packs
          </button>
          <button className="dash-act" onClick={onOpenSkins}>
            <Icon name="palette" size={14} />
            Wardrobe
          </button>
          <button className="dash-act" onClick={() => onOpenFolder()}>
            <Icon name="folder" size={14} />
            Game folder
          </button>
        </div>
        <div className="dash-tip">
          <i>Tip</i>
          {tip}
        </div>
      </section>
    </div>
  );
}
