import { useState } from 'react';

const PALETTES = [
  'from-emerald-600 to-teal-700',
  'from-slate-700 to-slate-900',
  'from-sky-600 to-blue-700',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-red-700',
  'from-teal-600 to-cyan-700',
];

function getPaletteIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % PALETTES.length;
}

function getMonogram(name: string): string {
  const words = (name || 'A').trim().split(/\s+/);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return (words[0].slice(0, 2) || 'AP').toUpperCase();
}

interface AppIconProps {
  src?: string;
  name: string;
  packageName?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AppIconProps['size']>, string> = {
  sm: 'w-10 h-10 rounded-lg text-xs',
  md: 'w-14 h-14 rounded-xl text-sm',
  lg: 'w-16 h-16 rounded-2xl text-base',
  xl: 'w-24 h-24 rounded-2xl text-2xl',
};

export function AppIcon({
  src,
  name,
  packageName = '',
  size = 'md',
  className = '',
}: AppIconProps) {
  const [failed, setFailed] = useState(false);
  const sizeCls = SIZE_CLASSES[size];

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={`${name} app icon`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeCls} object-cover bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shrink-0 ${className}`}
      />
    );
  }

  const palette = PALETTES[getPaletteIndex(packageName || name)];
  return (
    <div
      aria-label={`${name} icon`}
      className={`${sizeCls} bg-gradient-to-br ${palette} text-white font-display font-bold flex items-center justify-center shrink-0 select-none ${className}`}
    >
      {getMonogram(name)}
    </div>
  );
}
