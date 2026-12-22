import { ACCENTS, type Settings } from '../lib/types';
import { Icon } from './Icons';

interface Props {
  open: boolean;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

export function SettingsDrawer({ open, settings, onChange, onClose }: Props) {
  return (
    <>
      <div
        className={`drawer-ov ${open ? 'open' : ''}`}
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      />
      <aside className={`drawer ${open ? 'open' : ''}`} aria-hidden={!open}>
        <div className="drawer-hdr">
          <div>
            <div className="drawer-title">Settings</div>
            <div className="drawer-sub">Launcher, Java and appearance</div>
          </div>
          <button className="cm-close" onClick={onClose} title="Close settings">
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="drawer-body">
          <section className="set-sec">
            <h3>Game</h3>
            <div className="set-field">
              <div className="set-row">
                <label>Memory</label>
                <span className="set-val">{settings.ramMb} MB</span>
              </div>
              <input
                className="range"
                type="range"
                min={512}
                max={16384}
                step={256}
                value={settings.ramMb}
                onChange={(e) => onChange({ ramMb: Number(e.target.value) })}
              />
              <div className="set-hint">
                Maximum Java heap for launched instances. Leave room for your system.
              </div>
            </div>
            <div className="set-field">
              <label>Java path</label>
              <input
                className="cm-input"
                value={settings.javaPath}
                onChange={(e) => onChange({ javaPath: e.target.value })}
                placeholder="java (use JAVA_HOME / PATH)"
              />
              <div className="set-hint">Leave empty to use the java command on your PATH.</div>
            </div>
            <div className="set-field">
              <label>Game directory</label>
              <input
                className="cm-input"
                value={settings.gameDir}
                onChange={(e) => onChange({ gameDir: e.target.value })}
                placeholder="Default: launcher data folder"
              />
              <div className="set-hint">Where instances are stored in the desktop app.</div>
            </div>
          </section>

          <section className="set-sec">
            <h3>Appearance</h3>
            <div className="set-field">
              <label>Accent color</label>
              <div className="accent-row">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    className={`accent-dot ${settings.accent === a.hex ? 'on' : ''}`}
                    style={{ background: a.hex }}
                    title={a.label}
                    onClick={() => onChange({ accent: a.hex })}
                  >
                    {settings.accent === a.hex && <Icon name="check" size={13} strokeWidth={2.6} />}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="set-sec">
            <h3>About</h3>
            <div className="about-card">
              <img src="/logo.png" alt="" />
              <div>
                <b>Justice Launcher</b>
                <span>Version 0.1.0 · Tauri + React</span>
                <span>Layout and theme follow the Justice Client launcher.</span>
              </div>
            </div>
            <div className="set-hint">
              This is an independent rebuild. It uses the official Mojang version manifest
              and the public Fabric, Forge and NeoForge endpoints. Accounts are offline
              profiles in this build.
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}
