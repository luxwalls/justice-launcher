import type { CSSProperties } from 'react';

export type IconName =
  | 'play'
  | 'layers'
  | 'user'
  | 'settings'
  | 'search'
  | 'plus'
  | 'folder'
  | 'trash'
  | 'download'
  | 'x'
  | 'minus'
  | 'square'
  | 'chevron'
  | 'check'
  | 'cube'
  | 'terminal'
  | 'spark'
  | 'clock'
  | 'refresh'
  | 'upload'
  | 'info'
  | 'puzzle'
  | 'stop'
  | 'palette'
  | 'image'
  | 'globe'
  | 'shield';

const PATHS: Record<IconName, string> = {
  play: 'M6 4.5v15l13-7.5-13-7.5z',
  layers: 'M12 3 3 8l9 5 9-5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  user: 'M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z',
  settings:
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 13.4l1.7 1.3-1.8 3.1-2-.8a7.6 7.6 0 0 1-1.7 1l-.3 2.2h-3.6l-.3-2.2a7.6 7.6 0 0 1-1.7-1l-2 .8-1.8-3.1 1.7-1.3a7.8 7.8 0 0 1 0-2l-1.7-1.3 1.8-3.1 2 .8a7.6 7.6 0 0 1 1.7-1l.3-2.2h3.6l.3 2.2a7.6 7.6 0 0 1 1.7 1l2-.8 1.8 3.1-1.7 1.3a7.8 7.8 0 0 1 0 2z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z',
  trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5',
  download: 'M12 4v11M7.5 11.5 12 16l4.5-4.5M5 20h14',
  x: 'M6 6l12 12M18 6 6 18',
  minus: 'M5 12h14',
  square: 'M5.5 5.5h13v13h-13z',
  chevron: 'M6 9l6 6 6-6',
  check: 'M5 12.5 10 17.5 19 7',
  cube: 'M12 2.8 20.5 7.5v9L12 21.2 3.5 16.5v-9L12 2.8zM3.5 7.5 12 12.2l8.5-4.7M12 12.2v9',
  terminal: 'M5 7l5 5-5 5M12 17h7',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.8 2.8M14.9 14.9l2.8 2.8M17.7 6.3l-2.8 2.8M9.1 14.9l-2.8 2.8',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.2l3.4 2',
  refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
  upload: 'M12 16V5M7.5 8.5 12 4l4.5 4.5M5 20h14',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5v.5',
  puzzle:
    'M9.5 4H4v5.5h2a1.5 1.5 0 1 1 0 3H4V18h5.5v-2a1.5 1.5 0 1 1 3 0v2H18v-5.5h-2a1.5 1.5 0 1 1 0-3h2V4h-5.5v2a1.5 1.5 0 1 1-3 0V4z',
  stop: 'M7 7h10v10H7z',
  palette:
    'M12 21a9 9 0 1 1 0-18c5 0 9 3.6 9 8 0 2.6-2.1 4-4.5 4H15a2 2 0 0 0-1.6 3.2c.4.6.1 2.8-1.4 2.8zM7.5 11.5h.01M10 8h.01M14.5 8h.01M17 11h.01',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01',
  globe:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9S14.5 18.3 12 21c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
  shield: 'M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3z',
};

const FILLED: IconName[] = ['play', 'stop'];

interface IconProps {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

export function Icon({ name, size = 16, strokeWidth = 1.8, className, style }: IconProps) {
  const filled = FILLED.includes(name);
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
