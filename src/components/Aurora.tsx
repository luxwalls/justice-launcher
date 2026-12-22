/**
 * Procedural aurora night-sky backdrop. Pure CSS layers: no image assets.
 * Used for the window frame, the hero card and the instance cards.
 */
export function Aurora({ className = '' }: { className?: string }) {
  return (
    <div className={`aurora ${className}`} aria-hidden="true">
      <span className="aurora-band b1" />
      <span className="aurora-band b2" />
      <span className="aurora-band b3" />
      <span className="aurora-glow" />
      <span className="aurora-stars" />
      <span className="aurora-beam" />
      <span className="aurora-ground" />
    </div>
  );
}
