import { isTauri } from '../lib/api';
import { Icon } from './Icons';

export function TitleBar() {
  const win = async () => {
    if (!isTauri) return null;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow();
  };
  const minimize = async () => (await win())?.minimize();
  const toggleMax = async () => (await win())?.toggleMaximize();
  const close = async () => (await win())?.close();

  return (
    <div id="titlebar">
      <div className="tl-logo">
        <img className="tl-brand-logo" src="/logo.png" alt="Justice" />
        <span className="tl-logo-text">Justice</span>
        <span className="tl-version">v0.1.0</span>
      </div>
      <div className="win-ctrl">
        <button className="wb mn" onClick={minimize} title="Minimize">
          <Icon name="minus" size={14} />
        </button>
        <button className="wb mx" onClick={toggleMax} title="Maximize">
          <Icon name="square" size={12} strokeWidth={1.5} />
        </button>
        <button className="wb cl" onClick={close} title="Close">
          <Icon name="x" size={14} />
        </button>
      </div>
    </div>
  );
}
