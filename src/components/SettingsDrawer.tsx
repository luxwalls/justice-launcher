import {
  ACCENTS,
  PRIMARY_COLORS,
  THEMES,
  type Settings,
} from '../lib/types';
import { Icon } from './Icons';

interface Props {
  open: boolean;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

export function SettingsDrawer({ open, settings, onChange, onClose }: Props) {
  const activeTheme = THEMES.find(
    (t) =>
      t.primary.toLowerCase() === (settings.primary || '').toLowerCase() &&
      t.accent.toLowerCase() === (settings.accent || '').toLowerCase() &&
      t.bg.toLowerCase() === (settings.bg || '').toLowerCase(),
  );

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
            <div className="drawer-sub">Launcher, downloads, Java and theme</div>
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
            <h3>Downloads</h3>
            <div className="set-field">
              <div className="set-row">
                <label>Download threads</label>
                <span className="set-val">{settings.downloadThreads}</span>
              </div>
              <input
                className="range"
                type="range"
                min={4}
                max={64}
                step={2}
                value={settings.downloadThreads ?? 16}
                onChange={(e) => onChange({ downloadThreads: Number(e.target.value) })}
              />
              <div className="set-hint">
                Parallel connections for installs and mod downloads. Higher is faster and uses
                more of your line. Big files are split across extra connections. 16 is a good
                start; try 24 to 32 on a fast connection.
              </div>
            </div>
          </section>

          <section className="set-sec">
            <h3>Theme</h3>
            <div className="set-field">
              <label>Theme presets</label>
              <div className="theme-row">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    className={`theme-chip ${activeTheme?.id === t.id ? 'on' : ''}`}
                    onClick={() =>
                      onChange({ primary: t.primary, accent: t.accent, bg: t.bg })
                    }
                    title={`${t.label}: primary ${t.primary}, secondary ${t.accent}`}
                  >
                    <span
                      className="theme-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${t.primary}, ${t.accent})`,
                        boxShadow: `0 0 0 2px ${t.bg} inset`,
                      }}
                    />
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="set-field">
              <div className="set-row">
                <label>Primary color</label>
                <span className="set-val mono">{settings.primary}</span>
              </div>
              <div className="accent-row">
                {PRIMARY_COLORS.map((c) => (
                  <button
                    key={c.id}
                    className={`accent-dot ${settings.primary === c.hex ? 'on' : ''}`}
                    style={{ background: c.hex }}
                    title={c.label}
                    onClick={() => onChange({ primary: c.hex })}
                  >
                    {settings.primary === c.hex && (
                      <Icon name="check" size={13} strokeWidth={2.6} />
                    )}
                  </button>
                ))}
                <label className="color-pick" title="Custom primary color">
                  <input
                    type="color"
                    value={settings.primary || '#7c3aed'}
                    onChange={(e) => onChange({ primary: e.target.value })}
                  />
                  <span>+</span>
                </label>
              </div>
              <div className="set-hint">
                Brand color: aurora backdrop, borders, section titles and glow.
              </div>
            </div>

            <div className="set-field">
              <div className="set-row">
                <label>Secondary color</label>
                <span className="set-val mono">{settings.accent}</span>
              </div>
              <div className="accent-row">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    className={`accent-dot ${settings.accent === a.hex ? 'on' : ''}`}
                    style={{ background: a.hex }}
                    title={a.label}
                    onClick={() => onChange({ accent: a.hex })}
                  >
                    {settings.accent === a.hex && (
                      <Icon name="check" size={13} strokeWidth={2.6} />
                    )}
                  </button>
                ))}
                <label className="color-pick" title="Custom secondary color">
                  <input
                    type="color"
                    value={settings.accent || '#8b5cf6'}
                    onChange={(e) => onChange({ accent: e.target.value })}
                  />
                  <span>+</span>
                </label>
              </div>
              <div className="set-hint">
                Highlight color: play button, active tab, chips and glow.
              </div>
            </div>

            <div className="set-field">
              <div className="set-row">
                <label>Background</label>
                <span className="set-val mono">{settings.bg}</span>
              </div>
              <div className="accent-row">
                {['#070510', '#050a18', '#0d0512', '#04100c', '#120805', '#08071c', '#0a0a0c', '#101014'].map(
                  (hex) => (
                    <button
                      key={hex}
                      className={`accent-dot ${settings.bg === hex ? 'on' : ''}`}
                      style={{ background: hex, border: '1px solid rgba(255,255,255,0.18)' }}
                      title={hex}
                      onClick={() => onChange({ bg: hex })}
                    >
                      {settings.bg === hex && (
                        <Icon name="check" size={13} strokeWidth={2.6} />
                      )}
                    </button>
                  ),
                )}
                <label className="color-pick" title="Custom background color">
                  <input
                    type="color"
                    value={settings.bg || '#070510'}
                    onChange={(e) => onChange({ bg: e.target.value })}
                  />
                  <span>+</span>
                </label>
              </div>
              <div className="set-hint">Dark base color behind the aurora.</div>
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
              This is an independent rebuild. It uses the official Mojang version manifest,
              Modrinth and the public Fabric, Forge and NeoForge endpoints. Sign in with
              Microsoft (premium), Ely.by (free) or a guest name from the account menu
              (top right).
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}
