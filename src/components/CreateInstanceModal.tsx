import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getLoaderVersions,
  getMinecraftVersions,
} from '../lib/api';
import {
  LOADERS,
  type CreateInstanceInput,
  type Loader,
  type LoaderVersion,
  type McVersion,
} from '../lib/types';
import { Icon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreate: (input: CreateInstanceInput) => Promise<void>;
  existingNames: string[];
}

type Edition = 'java' | 'bedrock';

export function CreateInstanceModal({ open, onClose, onCreate, existingNames }: Props) {
  const [edition, setEdition] = useState<Edition>('java');
  const [loader, setLoader] = useState<Loader>('vanilla');
  const [versions, setVersions] = useState<McVersion[]>([]);
  const [live, setLive] = useState(true);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [mcQuery, setMcQuery] = useState('');
  const [mcVersion, setMcVersion] = useState('');

  const [loaderVersions, setLoaderVersions] = useState<LoaderVersion[]>([]);
  const [loaderVersion, setLoaderVersion] = useState('');
  const [loadersLoading, setLoadersLoading] = useState(false);

  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  // Reset on open and load the real Mojang manifest.
  useEffect(() => {
    if (!open) return;
    setEdition('java');
    setLoader('vanilla');
    setMcQuery('');
    setName('');
    setNameTouched(false);
    setError('');
    setCreating(false);
    setShowSnapshots(false);
    setVersionsLoading(true);
    getMinecraftVersions().then(({ versions: list, live: isLive }) => {
      setVersions(list);
      setLive(isLive);
      setVersionsLoading(false);
      const firstRelease = list.find((v) => v.type === 'release');
      if (firstRelease) setMcVersion(firstRelease.id);
    });
  }, [open]);

  // Reset selected version if it gets hidden by the filter.
  const visible = useMemo(() => {
    const q = mcQuery.trim().toLowerCase();
    return versions.filter((v) => {
      if (!showSnapshots && v.type !== 'release') return false;
      if (q && !v.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [versions, showSnapshots, mcQuery]);

  useEffect(() => {
    if (!open || !visible.length) return;
    if (!visible.some((v) => v.id === mcVersion)) {
      setMcVersion(visible[0].id);
    }
  }, [visible, mcVersion, open]);

  // Load loader builds for the chosen game version.
  useEffect(() => {
    if (!open || !mcVersion || loader === 'vanilla') {
      setLoaderVersions([]);
      setLoaderVersion('');
      return;
    }
    let cancelled = false;
    setLoadersLoading(true);
    setLoaderVersions([]);
    setLoaderVersion('');
    getLoaderVersions(loader, mcVersion).then((list) => {
      if (cancelled) return;
      setLoaderVersions(list);
      setLoadersLoading(false);
      const stable = list.find((l) => l.stable) ?? list[0];
      setLoaderVersion(stable?.version ?? '');
    });
    return () => {
      cancelled = true;
    };
  }, [open, loader, mcVersion]);

  const loaderLabel = LOADERS.find((l) => l.id === loader)?.label ?? 'Vanilla';

  // Suggested name, kept unique.
  const suggestedName = useMemo(() => {
    const base = `${mcVersion} ${loaderLabel}`;
    let candidate = base;
    let n = 2;
    while (existingNames.includes(candidate)) candidate = `${base} (${n++})`;
    return candidate;
  }, [mcVersion, loaderLabel, existingNames]);

  useEffect(() => {
    if (!nameTouched) setName(suggestedName);
  }, [suggestedName, nameTouched]);

  const loaderBlocked = loader !== 'vanilla' && !loadersLoading && loaderVersions.length === 0;
  const canCreate =
    edition === 'java' &&
    !!mcVersion &&
    !creating &&
    (loader === 'vanilla' || (!!loaderVersion && !loadersLoading && !loaderBlocked));

  const submit = async () => {
    if (!canCreate) return;
    setCreating(true);
    setError('');
    try {
      await onCreate({
        name: name.trim() || suggestedName,
        mcVersion,
        loader,
        loaderVersion: loader === 'vanilla' ? null : loaderVersion,
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  if (!open) return null;

  return (
    <div className="modal-ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cm-box" role="dialog" aria-modal="true" aria-label="New Instance">
        <div className="cm-hdr">
          <div>
            <div className="cm-title">New Instance</div>
            <div className="cm-subtitle">Choose a Minecraft version and loader</div>
          </div>
          <button className="cm-close" onClick={onClose} title="Close">
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="cm-body">
          <div className="cm-field">
            <div className="cm-label">Edition</div>
            <div className="cm-loader-tabs">
              <button
                className={`cm-ltab ${edition === 'java' ? 'active' : ''}`}
                onClick={() => setEdition('java')}
              >
                <Icon name="cube" size={14} />
                Java Edition
              </button>
              <button
                className={`cm-ltab ${edition === 'bedrock' ? 'active' : ''}`}
                onClick={() => setEdition('bedrock')}
              >
                <Icon name="layers" size={14} />
                Bedrock Edition
              </button>
            </div>
            {edition === 'bedrock' && (
              <div className="cm-notice amber">
                Bedrock Edition is not supported in this build. Choose Java Edition to
                download and play.
              </div>
            )}
          </div>

          {edition === 'java' && (
            <>
              <div className="cm-field">
                <div className="cm-label">Loader</div>
                <div className="cm-loader-tabs">
                  {LOADERS.map((l) => (
                    <button
                      key={l.id}
                      className={`cm-ltab ${loader === l.id ? 'active' : ''}`}
                      onClick={() => setLoader(l.id)}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                <div className="cm-hint">{LOADERS.find((l) => l.id === loader)?.blurb}</div>
              </div>

              <div className="cm-cols">
                <div className="cm-field cm-col">
                  <div className="cm-label-row">
                    <span className="cm-label">Minecraft version</span>
                    <label className="cm-check">
                      <input
                        type="checkbox"
                        checked={showSnapshots}
                        onChange={(e) => setShowSnapshots(e.target.checked)}
                      />
                      Snapshots
                    </label>
                  </div>
                  <div className="cm-search">
                    <Icon name="search" size={13} />
                    <input
                      value={mcQuery}
                      onChange={(e) => setMcQuery(e.target.value)}
                      placeholder="Filter versions"
                    />
                  </div>
                  <div className="cm-list" ref={listRef}>
                    {versionsLoading && <div className="cm-empty">Loading versions…</div>}
                    {!versionsLoading && !visible.length && (
                      <div className="cm-empty">No versions match.</div>
                    )}
                    {visible.map((v) => (
                      <button
                        key={v.id}
                        className={`cm-item ${mcVersion === v.id ? 'on' : ''}`}
                        onClick={() => setMcVersion(v.id)}
                      >
                        <span className="cm-item-name">{v.id}</span>
                        <span className={`cm-tag ${v.type}`}>
                          {v.type === 'release' ? 'Release' : v.type === 'snapshot' ? 'Snapshot' : 'Old'}
                        </span>
                      </button>
                    ))}
                  </div>
                  {!live && !versionsLoading && (
                    <div className="cm-hint warn">Offline list: could not reach Mojang.</div>
                  )}
                </div>

                <div className="cm-field cm-col cm-col-right">
                  <div className="cm-label-row">
                    <span className="cm-label">
                      {loader === 'vanilla' ? 'Instance name' : `${loaderLabel} version`}
                    </span>
                  </div>
                  <input
                    className="cm-input"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameTouched(true);
                    }}
                    placeholder={suggestedName}
                    maxLength={40}
                  />

                  {loader !== 'vanilla' && (
                    <>
                      <div className="cm-list cm-list-short">
                        {loadersLoading && <div className="cm-empty">Loading builds…</div>}
                        {loaderBlocked && (
                          <div className="cm-empty">
                            No {loaderLabel} build for {mcVersion}. Pick another version.
                          </div>
                        )}
                        {loaderVersions.map((l) => (
                          <button
                            key={l.version}
                            className={`cm-item ${loaderVersion === l.version ? 'on' : ''}`}
                            onClick={() => setLoaderVersion(l.version)}
                          >
                            <span className="cm-item-name">{l.version}</span>
                            {l.stable && <span className="cm-tag release">Stable</span>}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="cm-summary">
                    <div className="cm-sum-row">
                      <span>Game</span>
                      <b>{mcVersion || '—'}</b>
                    </div>
                    <div className="cm-sum-row">
                      <span>Loader</span>
                      <b>
                        {loaderLabel}
                        {loader !== 'vanilla' && loaderVersion ? ` ${loaderVersion}` : ''}
                      </b>
                    </div>
                    <div className="cm-sum-row">
                      <span>Name</span>
                      <b>{name.trim() || suggestedName}</b>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {error && <div className="cm-notice red">{error}</div>}
        </div>

        <div className="cm-foot">
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={!canCreate}>
            <Icon name="plus" size={15} />
            {creating ? 'Creating…' : 'Create Instance'}
          </button>
        </div>
      </div>
    </div>
  );
}
