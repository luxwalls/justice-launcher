import { useMemo, useState } from 'react';
import { Aurora } from '../components/Aurora';
import { Icon } from '../components/Icons';
import type { JobState } from './PlayPage';
import { formatDate, loaderLabel, timeAgo } from '../lib/format';
import type { Instance } from '../lib/types';

interface Props {
  instances: Instance[];
  job: JobState;
  onSelect: (id: string) => void;
  onNew: () => void;
  onInstall: (inst: Instance) => void;
  onLaunch: (inst: Instance) => void;
  onDelete: (inst: Instance) => void;
  onPlay: (id: string) => void;
}

export function InstancesPage({
  instances,
  job,
  onSelect,
  onNew,
  onInstall,
  onLaunch,
  onDelete,
  onPlay,
}: Props) {
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return instances
      .filter((i) => !q || `${i.name} ${i.mcVersion} ${i.loader}`.toLowerCase().includes(q))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [instances, query]);

  const busyOn = (id: string) =>
    job.instanceId === id && (job.mode === 'installing' || job.mode === 'launching');
  const runningOn = (id: string) => job.instanceId === id && job.mode === 'running';

  return (
    <div className="page-scroll">
      <div className="page-hdr">
        <div>
          <div className="page-title">
            My <span>Instances</span>
          </div>
          <div className="page-sub">
            Each instance has its own game folder, mods, worlds and settings
          </div>
        </div>
        <div className="page-hdr-r">
          <div className="jc-search">
            <Icon name="search" size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search instances"
            />
          </div>
          <button className="btn primary" onClick={onNew}>
            <Icon name="plus" size={15} strokeWidth={2.2} />
            New Instance
          </button>
        </div>
      </div>

      {!instances.length && (
        <div className="empty-card wide">
          <span className="empty-ico">
            <Icon name="cube" size={26} />
          </span>
          <b>No instances yet</b>
          <span>Create one to install a Minecraft version and a loader.</span>
          <button className="btn primary" onClick={onNew}>
            <Icon name="plus" size={15} strokeWidth={2.2} />
            New Instance
          </button>
        </div>
      )}

      <div className="inst-list">
        {shown.map((inst) => (
          <div className="inst-row" key={inst.id} onClick={() => onSelect(inst.id)}>
            <Aurora className="row-bg" />
            <div className="ir-ico">
              <span className={`loader-glyph lg-${inst.loader}`}>
                {{ vanilla: 'V', fabric: 'F', forge: 'G', neoforge: 'N' }[inst.loader]}
              </span>
            </div>
            <div className="ir-main">
              <div className="ir-name">
                {inst.name}
                {runningOn(inst.id) && (
                  <span className="ic-badge running">
                    <i /> Running
                  </span>
                )}
                {busyOn(inst.id) && (
                  <span className="ic-badge busy">
                    <span className="spinner sm" /> {job.progress}%
                  </span>
                )}
              </div>
              <div className="ir-meta">
                <span className="jc-chip">
                  <i />
                  {loaderLabel(inst.loader)}
                  {inst.loader !== 'vanilla' && inst.loaderVersion
                    ? ` ${inst.loaderVersion}`
                    : ''}
                </span>
                <span className="jc-mono">Minecraft {inst.mcVersion}</span>
                <span className="jc-dot" />
                <span className="jc-mono">
                  {inst.installed ? 'Installed' : 'Not installed'}
                </span>
              </div>
              <div className="ir-sub">
                Created {formatDate(inst.createdAt)} · Last played {timeAgo(inst.lastPlayed)}
              </div>
            </div>
            <div className="ir-actions">
              {runningOn(inst.id) ? (
                <button className="btn" disabled>
                  Running
                </button>
              ) : busyOn(inst.id) ? (
                <button className="btn" disabled>
                  <span className="spinner sm" />
                  {job.mode === 'launching' ? 'Launching…' : `${job.progress}%`}
                </button>
              ) : inst.installed ? (
                <>
                  <button
                    className="btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay(inst.id);
                    }}
                  >
                    <Icon name="play" size={12} />
                    Play
                  </button>
                  <button
                    className="btn primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLaunch(inst);
                    }}
                  >
                    <Icon name="spark" size={14} />
                    Launch
                  </button>
                </>
              ) : (
                <button
                  className="btn primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInstall(inst);
                  }}
                >
                  <Icon name="download" size={14} />
                  Install
                </button>
              )}
              <button
                className="icon-btn danger"
                title="Delete instance"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(inst);
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
