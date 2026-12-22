import { useEffect, useState } from 'react';

const STEPS: [number, string][] = [
  [700, 'Waking the aurora'],
  [1300, 'Polishing the pixels'],
  [1950, 'Almost there'],
];

/**
 * Intro splash. It covers the window while the launcher loads, then fades out.
 * All motion is pure CSS so it starts before any data is ready.
 */
export function SplashScreen({ leaving }: { leaving: boolean }) {
  const [status, setStatus] = useState('Igniting the experience');

  useEffect(() => {
    const timers = STEPS.map(([ms, text]) => window.setTimeout(() => setStatus(text), ms));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  return (
    <div className={`splash-screen ${leaving ? 'leaving' : ''}`} aria-hidden={leaving}>
      <div className="ss-bg">
        <span className="ss-band sb1" />
        <span className="ss-band sb2" />
        <span className="ss-band sb3" />
        <span className="ss-stars" />
        <span className="ss-beam" />
        <span className="ss-floor" />
      </div>

      <div className="ss-core">
        <span className="ss-halo" />
        <span className="ss-ring" />
        <span className="ss-ring r2" />
        <span className="ss-flare" />
        <div className="ss-logo">
          <img src="/logo.png" alt="" />
          <span className="ss-logo-shine" />
        </div>
      </div>

      <div className="ss-word">JUSTICE</div>
      <div className="ss-tag">Client · Reimagined</div>

      <div className="ss-bar">
        <span />
      </div>
      <div className="ss-status">
        <i className="ss-dot" />
        {status}
      </div>

      <div className="ss-foot">
        <span>v0.1.0</span>
        <span>Premium Edition</span>
      </div>
    </div>
  );
}
