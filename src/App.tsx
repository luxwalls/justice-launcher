import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Aurora } from './components/Aurora';
import { CreateInstanceModal } from './components/CreateInstanceModal';
import { Icon } from './components/Icons';
import { Particles } from './components/Particles';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SplashScreen } from './components/SplashScreen';
import { TitleBar } from './components/TitleBar';
import { TopNav } from './components/TopNav';
import {
  createInstance,
  deleteInstance,
  installInstance,
  isTauri,
  launchInstance,
  listInstances,
  loadProfile,
  loadSettings,
  saveProfile,
  saveSettings,
  subscribeJob,
  updateInstance,
} from './lib/api';
import { hexToRgb, loaderLabel, ramGb, shade } from './lib/format';
import { sfxClick, sfxError, sfxPrimary, sfxSuccess, sfxTab } from './lib/sfx';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  type CreateInstanceInput,
  type Instance,
  type Page,
  type Profile,
  type Settings,
} from './lib/types';
import { InstancesPage } from './pages/InstancesPage';
import { PlayPage, type JobState } from './pages/PlayPage';
import { SkinsPage } from './pages/SkinsPage';

const IDLE_JOB: JobState = {
  instanceId: null,
  mode: 'idle',
  label: 'Ready',
  detail: '',
  progress: 0,
  error: null,
  log: [],
};

function applyAccent(hex: string) {
  const root = document.documentElement.style;
  const rgb = hexToRgb(hex);
  root.setProperty('--accent', shade(hex, 0.12));
  root.setProperty('--accent-rgb', rgb);
  root.setProperty('--purple', hex);
  root.setProperty('--purple-hi', shade(hex, 0.3));
  root.setProperty('--purple-dim', shade(hex, -0.22));
  root.setProperty('--border', `rgba(${rgb},0.14)`);
  root.setProperty('--border-hi', `rgba(${rgb},0.32)`);
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<Page>('play');
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [job, setJob] = useState<JobState>(IDLE_JOB);
  const [showCreate, setShowCreate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [expandedBar, setExpandedBar] = useState(false);
  const [bootDone, setBootDone] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const jobRef = useRef(job);
  jobRef.current = job;

  /* ---------------- splash timing ---------------- */
  useEffect(() => {
    const id = window.setTimeout(() => setBootDone(true), 2600);
    return () => window.clearTimeout(id);
  }, []);

  const splashLeaving = ready && bootDone;

  useEffect(() => {
    if (!splashLeaving) return;
    const id = window.setTimeout(() => setSplashGone(true), 750);
    return () => window.clearTimeout(id);
  }, [splashLeaving]);

  /* ---------------- click sounds ---------------- */
  useEffect(() => {
    const onActivate = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest<HTMLElement>('button, [role="button"], .inst-card, .inst-row');
      if (!el) return;
      if (el instanceof HTMLButtonElement && el.disabled) return;
      const cls = el.classList;
      if (
        cls.contains('jc-playbtn') ||
        cls.contains('jc-newbtn') ||
        (cls.contains('btn') && cls.contains('primary'))
      ) {
        sfxPrimary();
      } else if (
        cls.contains('tn-tab') ||
        cls.contains('accent-dot') ||
        cls.contains('cm-ltab') ||
        cls.contains('wb')
      ) {
        sfxTab();
      } else {
        sfxClick();
      }
    };
    document.addEventListener('click', onActivate, true);
    return () => document.removeEventListener('click', onActivate, true);
  }, []);

  /* ---------------- initial load ---------------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, s, p] = await Promise.all([
          listInstances(),
          loadSettings(),
          loadProfile(),
        ]);
        if (cancelled) return;
        const sorted = [...list].sort(
          (a, b) => (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt),
        );
        setInstances(sorted);
        setSelectedId(sorted[0]?.id ?? null);
        setSettings({ ...DEFAULT_SETTINGS, ...s });
        setProfile({ ...DEFAULT_PROFILE, ...p });
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------------- accent ---------------- */
  useEffect(() => {
    applyAccent(settings.accent || DEFAULT_SETTINGS.accent);
  }, [settings.accent]);

  /* ---------------- job events ---------------- */
  const refreshInstances = useCallback(async () => {
    try {
      const list = await listInstances();
      setInstances(list);
    } catch {
      /* keep current list */
    }
  }, []);

  useEffect(
    () =>
      subscribeJob((e) => {
        const prev = jobRef.current;
        const same = !!e.instanceId && prev.instanceId === e.instanceId;
        const base = same ? prev : { ...IDLE_JOB, instanceId: e.instanceId ?? null };

        if (e.type === 'stage') {
          setJob({
            ...base,
            mode: prev.mode === 'launching' && same ? 'launching' : 'installing',
            label: e.label ?? base.label,
            detail: e.detail ?? base.detail,
            progress: e.progress ?? base.progress,
            error: null,
          });
        } else if (e.type === 'log') {
          setJob({
            ...base,
            log: [...base.log, e.line ?? ''].slice(-200),
          });
        } else if (e.type === 'running') {
          setJob({ ...base, mode: 'running', label: 'Running', progress: 0, error: null });
        } else if (e.type === 'done') {
          setJob({
            ...base,
            mode: 'idle',
            label: 'Ready',
            detail: e.message ?? 'Done',
            progress: 100,
            error: null,
          });
          sfxSuccess();
          void refreshInstances();
        } else if (e.type === 'error') {
          setJob({
            ...base,
            mode: 'error',
            label: 'Error',
            error: e.message ?? 'Something went wrong',
          });
          sfxError();
        } else if (e.type === 'exit') {
          setJob({
            ...base,
            mode: 'idle',
            label: 'Ready',
            detail: `Game exited (code ${e.code ?? 0})`,
            progress: 0,
          });
          void refreshInstances();
        }
      }),
    [refreshInstances],
  );

  /* ---------------- escape key ---------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowCreate(false);
      setShowSettings(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selected = useMemo(
    () => instances.find((i) => i.id === selectedId) ?? null,
    [instances, selectedId],
  );

  /* ---------------- actions ---------------- */
  const busy = job.mode === 'installing' || job.mode === 'launching';

  const handleCreate = async (input: CreateInstanceInput) => {
    const inst = await createInstance(input);
    setInstances((prev) => [inst, ...prev]);
    setSelectedId(inst.id);
    setPage('play');
  };

  const handleInstall = async (inst: Instance) => {
    if (busy || job.mode === 'running') return;
    setJob({
      instanceId: inst.id,
      mode: 'installing',
      label: 'Preparing',
      detail: `${inst.name} · ${inst.mcVersion}`,
      progress: 0,
      error: null,
      log: [],
    });
    try {
      await installInstance(inst);
    } catch (e) {
      setJob((prev) => ({
        ...prev,
        mode: 'error',
        label: 'Error',
        error: e instanceof Error ? e.message : String(e),
      }));
    }
  };

  const handleLaunch = async (inst: Instance) => {
    if (busy || job.mode === 'running') return;
    if (!inst.installed) {
      void handleInstall(inst);
      return;
    }
    setJob({
      instanceId: inst.id,
      mode: 'launching',
      label: 'Launch',
      detail: `Starting ${inst.name}`,
      progress: 0,
      error: null,
      log: [],
    });
    try {
      await launchInstance(inst);
      const updated = await updateInstance(inst.id, { lastPlayed: Date.now() });
      setInstances((prev) => prev.map((i) => (i.id === inst.id ? updated : i)));
    } catch (e) {
      setJob((prev) => ({
        ...prev,
        mode: 'error',
        label: 'Error',
        error: e instanceof Error ? e.message : String(e),
      }));
    }
  };

  const handleDelete = async (inst: Instance) => {
    if (busy || (job.mode === 'running' && job.instanceId === inst.id)) return;
    const ok = window.confirm(
      `Delete "${inst.name}"? Its game files and worlds will be removed.`,
    );
    if (!ok) return;
    try {
      await deleteInstance(inst.id);
      setInstances((prev) => {
        const next = prev.filter((i) => i.id !== inst.id);
        if (selectedId === inst.id) setSelectedId(next[0]?.id ?? null);
        return next;
      });
      if (job.instanceId === inst.id) setJob(IDLE_JOB);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  };

  const patchSettings = (patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveSettings(next).catch(() => undefined);
      return next;
    });
  };

  const handleSaveProfile = async (p: Profile) => {
    await saveProfile(p);
    setProfile(p);
  };

  const handleSelect = (id: string) => setSelectedId(id);
  const goInstancesAndSelect = (id: string) => {
    setSelectedId(id);
    setPage('instances');
  };

  const statusText = (() => {
    if (job.mode === 'installing') return `Installing ${job.progress}%`;
    if (job.mode === 'launching') return 'Launching…';
    if (job.mode === 'running') return 'Game running';
    if (job.mode === 'error') return 'Error';
    return 'Ready';
  })();

  const miniLog = job.error ?? job.detail ?? '';
  const activeProgress =
    job.mode === 'installing' ? job.progress : job.mode === 'launching' ? 12 : 0;

  return (
    <div id="window-frame">
      <Aurora className="frame-bg" />
      <Particles accent={settings.accent || DEFAULT_SETTINGS.accent} />
      {!splashGone && <SplashScreen leaving={splashLeaving} />}
      <TitleBar />
      <TopNav
        page={page}
        onPage={setPage}
        profile={profile}
        onSettings={() => setShowSettings(true)}
        onEditProfile={() => setPage('skins')}
      />

      <main id="app">
        {!ready ? null : page === 'play' ? (
          <PlayPage
            instances={instances}
            selected={selected}
            job={job}
            onSelect={handleSelect}
            onNew={() => setShowCreate(true)}
            onInstall={handleInstall}
            onLaunch={handleLaunch}
            onDelete={handleDelete}
            onOpenSkins={() => setPage('skins')}
            onOpenSettings={() => setShowSettings(true)}
            onGoInstances={() => selected && goInstancesAndSelect(selected.id)}
          />
        ) : page === 'instances' ? (
          <InstancesPage
            instances={instances}
            job={job}
            onSelect={handleSelect}
            onNew={() => setShowCreate(true)}
            onInstall={handleInstall}
            onLaunch={handleLaunch}
            onDelete={handleDelete}
            onPlay={(id) => {
              setSelectedId(id);
              setPage('play');
            }}
          />
        ) : (
          <SkinsPage profile={profile} onSave={handleSaveProfile} />
        )}
      </main>

      {/* Bottom status bar, like the Justice launcher */}
      <div className="inst-statusbar">
        <div className="bb-row">
          <div className="stat-row">
            <span
              className={`sdot ${
                job.mode === 'running'
                  ? 'run'
                  : busy
                    ? 'busy'
                    : job.mode === 'error'
                      ? 'err'
                      : 'on'
              }`}
            />
            <span className="status-text">{statusText}</span>
          </div>

          <div className={`prog-wrap ${busy || activeProgress > 0 ? 'show' : ''}`}>
            <div className="prog-lbl">{job.label}</div>
            <div className="prog-bg">
              <div className="prog-fill" style={{ width: `${activeProgress}%` }} />
            </div>
          </div>

          <span className={`mini-log ${job.error ? 'err' : ''}`} title={miniLog}>
            {miniLog}
          </span>

          <span className="ram-label">RAM</span>
          <input
            className="range ram-range"
            type="range"
            min={512}
            max={16384}
            step={256}
            value={settings.ramMb}
            onChange={(e) => patchSettings({ ramMb: Number(e.target.value) })}
            title="Launcher memory setting"
          />
          <span className="ram-val">{ramGb(settings.ramMb)}</span>

          <button
            className={`bb-collapse-btn ${expandedBar ? 'open' : ''}`}
            onClick={() => setExpandedBar((v) => !v)}
            title="Show details"
          >
            <Icon name="chevron" size={12} strokeWidth={2.4} />
          </button>
        </div>

        {expandedBar && (
          <div className="bb-expanded">
            <div className="bb-section">
              <div className="bb-section-title">Instance details</div>
              {selected ? (
                <div className="bb-info">
                  <span>
                    <b>{selected.name}</b>
                  </span>
                  <span>Minecraft {selected.mcVersion}</span>
                  <span>
                    {loaderLabel(selected.loader)}
                    {selected.loader !== 'vanilla' && selected.loaderVersion
                      ? ` ${selected.loaderVersion}`
                      : ''}
                  </span>
                  <span>{selected.installed ? 'Installed' : 'Not installed'}</span>
                  <span>Memory {ramGb(selected.ramMb ?? settings.ramMb)}</span>
                  <span>{isTauri ? 'Desktop mode' : 'Browser preview mode'}</span>
                </div>
              ) : (
                <div className="bb-info muted">Select an instance to see its details.</div>
              )}
            </div>
            <div className="bb-section">
              <div className="bb-section-title">Recent log</div>
              <div className="bb-log">
                {job.log.length
                  ? job.log.slice(-14).join('\n')
                  : 'No log lines yet. Install or launch an instance.'}
              </div>
            </div>
          </div>
        )}
      </div>

      <CreateInstanceModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreate={handleCreate}
        existingNames={instances.map((i) => i.name)}
      />
      <SettingsDrawer
        open={showSettings}
        settings={settings}
        onChange={patchSettings}
        onClose={() => setShowSettings(false)}
      />
    </div>
  );
}
