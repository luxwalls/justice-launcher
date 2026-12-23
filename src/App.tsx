import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { Aurora } from './components/Aurora';
import { CreateInstanceModal } from './components/CreateInstanceModal';
import { Icon } from './components/Icons';
import { Particles } from './components/Particles';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SplashScreen } from './components/SplashScreen';
import { TitleBar } from './components/TitleBar';
import { TopNav } from './components/TopNav';
import {
  cancelInstall,
  createInstance,
  deleteInstance,
  getAccounts,
  getInstanceOverview,
  installInstance,
  isTauri,
  launchInstance,
  listInstances,
  loadProfile,
  loadSettings,
  openInstanceFolder,
  removeAccount,
  saveProfile,
  saveSettings,
  setActiveAccount,
  subscribeJob,
  syncWardrobe,
  updateInstance,
} from './lib/api';
import { loaderLabel, ramGb } from './lib/format';
import { sfxClick, sfxError, sfxPrimary, sfxSuccess, sfxTab } from './lib/sfx';
import { applyTheme } from './lib/theme';
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  type Account,
  type AccountStore,
  type CreateInstanceInput,
  type Instance,
  type InstanceOverview,
  type Page,
  type Profile,
  type Settings,
} from './lib/types';
import { InstancesPage } from './pages/InstancesPage';
import { ModsPage } from './pages/ModsPage';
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

export default function App() {
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<Page>('play');
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [accounts, setAccounts] = useState<AccountStore>(DEFAULT_ACCOUNTS);
  const [job, setJob] = useState<JobState>(IDLE_JOB);
  const [overview, setOverview] = useState<InstanceOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewTick, setOverviewTick] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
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
        cls.contains('cape-tile') ||
        cls.contains('theme-chip') ||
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
        const [list, s, p, acc] = await Promise.all([
          listInstances(),
          loadSettings(),
          loadProfile(),
          getAccounts().catch(() => DEFAULT_ACCOUNTS),
        ]);
        if (cancelled) return;
        const sorted = [...list].sort(
          (a, b) => (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt),
        );
        setInstances(sorted);
        setSelectedId(sorted[0]?.id ?? null);
        setSettings({ ...DEFAULT_SETTINGS, ...s });
        const store: AccountStore = {
          activeId: acc.activeId ?? null,
          accounts: acc.accounts ?? [],
        };
        setAccounts(store);
        const active = store.accounts.find((a) => a.id === store.activeId) ?? null;
        const merged = { ...DEFAULT_PROFILE, ...p };
        // A signed-in account owns the player name.
        if (active) merged.name = active.name;
        setProfile(merged);
        // Make sure the desktop wardrobe files match the saved profile.
        if (merged.capeId || merged.skinDataUrl) void syncWardrobe(merged);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------------- theme ---------------- */
  useEffect(() => {
    applyTheme(
      settings.primary || DEFAULT_SETTINGS.primary,
      settings.accent || DEFAULT_SETTINGS.accent,
      settings.bg || DEFAULT_SETTINGS.bg,
    );
  }, [settings.primary, settings.accent, settings.bg]);

  /* ---------------- job events ---------------- */
  const refreshInstances = useCallback(async () => {
    try {
      const list = await listInstances();
      setInstances(list);
    } catch {
      /* keep current list */
    }
  }, []);

  const refreshOverview = useCallback(() => setOverviewTick((t) => t + 1), []);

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
          refreshOverview();
        } else if (e.type === 'cancelled') {
          setJob({
            ...base,
            mode: 'idle',
            label: 'Ready',
            detail: e.message ?? 'Install cancelled',
            progress: 0,
            error: null,
          });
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
          refreshOverview();
        }
      }),
    [refreshInstances, refreshOverview],
  );

  /* ---------------- escape key ---------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowCreate(false);
      setShowSettings(false);
      setShowAccount(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selected = useMemo(
    () => instances.find((i) => i.id === selectedId) ?? null,
    [instances, selectedId],
  );

  const activeAccount = useMemo(
    () => accounts.accounts.find((a) => a.id === accounts.activeId) ?? null,
    [accounts],
  );

  /** Take a new account store from the backend and keep the profile name in sync. */
  const applyAccountStore = useCallback((store: AccountStore) => {
    setAccounts(store);
    const active = store.accounts.find((a) => a.id === store.activeId) ?? null;
    if (active) {
      setProfile((prev) => {
        if (prev.name === active.name) return prev;
        const next = { ...prev, name: active.name };
        void saveProfile(next).catch(() => undefined);
        return next;
      });
    }
  }, []);

  const handleSelectAccount = async (id: string) => {
    try {
      const store = await setActiveAccount(id);
      applyAccountStore(store);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSignOut = async (account: Account) => {
    const ok = window.confirm(`Sign out of "${account.name}"? The saved login is removed from this PC.`);
    if (!ok) return;
    try {
      const store = await removeAccount(account.id);
      applyAccountStore(store);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    }
  };

  /* ---------------- overview for the selected instance ---------------- */
  useEffect(() => {
    if (!selected) {
      setOverview(null);
      return;
    }
    let cancelled = false;
    setOverviewLoading(true);
    getInstanceOverview(selected.id)
      .then((o) => {
        if (!cancelled) setOverview(o);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      })
      .finally(() => {
        if (!cancelled) setOverviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected?.id, selected?.installed, overviewTick]);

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

  const handleCancel = async () => {
    if (job.mode !== 'installing' || !job.instanceId) return;
    try {
      await cancelInstall(job.instanceId);
      setJob((prev) => ({
        ...prev,
        label: 'Cancelling',
        detail: 'Stopping the download…',
      }));
    } catch {
      /* the install finishes on its own */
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

  const handleOpenFolder = async (sub?: string) => {
    if (!selected) return;
    try {
      await openInstanceFolder(selected.id, sub ?? '');
    } catch (e) {
      setJob((prev) => ({
        ...prev,
        detail: e instanceof Error ? e.message : String(e),
      }));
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
    // A signed-in account owns the player name.
    const next = activeAccount ? { ...p, name: activeAccount.name } : p;
    await saveProfile(next);
    setProfile(next);
    void syncWardrobe(next);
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
        account={activeAccount}
        accounts={accounts}
        onSettings={() => setShowSettings(true)}
        onEditProfile={() => setPage('skins')}
        onAccounts={() => setShowAccount(true)}
        onSelectAccount={(id) => void handleSelectAccount(id)}
        onSignOut={(acc) => void handleSignOut(acc)}
      />

      <main id="app">
        {!ready ? null : page === 'play' ? (
          <PlayPage
            instances={instances}
            selected={selected}
            job={job}
            profile={profile}
            overview={overview}
            overviewLoading={overviewLoading}
            onSelect={handleSelect}
            onNew={() => setShowCreate(true)}
            onInstall={handleInstall}
            onLaunch={handleLaunch}
            onDelete={handleDelete}
            onCancel={handleCancel}
            onOpenSkins={() => setPage('skins')}
            onOpenSettings={() => setShowSettings(true)}
            onOpenMods={() => setPage('mods')}
            onOpenFolder={handleOpenFolder}
            onRefreshOverview={refreshOverview}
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
        ) : page === 'mods' ? (
          <ModsPage instances={instances} defaultInstanceId={selectedId} />
        ) : (
          <SkinsPage
            profile={profile}
            onSave={handleSaveProfile}
            lockedName={activeAccount?.name ?? null}
            onManageAccount={() => setShowAccount(true)}
          />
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

          {job.mode === 'installing' && job.instanceId && (
            <button className="bb-cancel" onClick={handleCancel} title="Stop the download">
              <Icon name="stop" size={11} strokeWidth={0} />
              Cancel
            </button>
          )}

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
      <AccountModal
        open={showAccount}
        onClose={() => setShowAccount(false)}
        accounts={accounts}
        onChanged={applyAccountStore}
      />
    </div>
  );
}
