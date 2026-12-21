import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RefreshCw,
  Star,
  Upload,
} from 'lucide-react';
import {
  formatBytes,
  getAverageRating,
  hasAppUpdate,
  type InstalledApp,
  type PublishedApp,
} from '../types';
import { AppIcon } from './AppIcon';
import { SecurityBadge } from './SecurityBadge';

interface FeaturedCarouselProps {
  apps: PublishedApp[];
  installs: Record<string, InstalledApp>;
  onSelectApp: (app: PublishedApp) => void;
  onInstallApp: (app: PublishedApp) => Promise<void>;
  onUpdateApp: (app: PublishedApp) => Promise<void>;
  onOpenDeveloperConsole: () => void;
}

const SLIDE_DURATION_MS = 6000;

const SLIDE_PALETTES = [
  'from-slate-900 via-emerald-950 to-slate-900',
  'from-slate-900 via-slate-800 to-teal-950',
  'from-zinc-900 via-slate-900 to-emerald-950',
  'from-slate-950 via-sky-950 to-slate-900',
];

export function FeaturedCarousel({
  apps,
  installs,
  onSelectApp,
  onInstallApp,
  onUpdateApp,
  onOpenDeveloperConsole,
}: FeaturedCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoplay, setAutoplay] = useState(true);
  const [hovered, setHovered] = useState(false);

  // Pick top publisher releases dynamically from real Firestore data (no fake apps!)
  const featured = [...apps]
    .sort((a, b) => {
      if (b.installCount !== a.installCount) return b.installCount - a.installCount;
      const ra = a.ratingCount > 0 ? a.ratingSum / a.ratingCount : 0;
      const rb = b.ratingCount > 0 ? b.ratingSum / b.ratingCount : 0;
      return rb - ra;
    })
    .slice(0, 5);

  const count = featured.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;
  const isPlaying = count > 1 && autoplay && !hovered;

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(id);
  }, [isPlaying, count, safeIndex]);

  if (count === 0) {
    return (
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 border border-slate-700/80 p-6 sm:p-10 text-white">
        <div className="max-w-2xl space-y-4">
          <div className="text-xs font-medium text-emerald-300">
            Featured releases
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
            Real apps from verified publishers will be spotlighted here
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
            Every app uploaded to PlayNova goes through automated APK metadata capture and permission security analysis before appearing live across the carousel and catalog.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenDeveloperConsole}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Publish the first release
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-roledescription="carousel"
      aria-label="Featured publisher releases"
      className="relative overflow-hidden rounded-2xl border border-slate-300/20 dark:border-slate-600/90 bg-slate-950 text-white shadow-sm dark:shadow-xl dark:shadow-black/40"
    >
      {/* Smooth sliding track using compositor-only transform */}
      <div
        className="flex transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {featured.map((app, idx) => {
          const installed = installs[app.appId];
          const needsUpdate = hasAppUpdate(app, installed);
          const bgGradient = SLIDE_PALETTES[idx % SLIDE_PALETTES.length];
          return (
            <div
              key={app.appId}
              className={`w-full shrink-0 bg-gradient-to-br ${bgGradient}`}
              aria-hidden={idx !== safeIndex}
            >
              <div className="p-6 sm:p-9 lg:p-10 flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-10">
                {/* Left Info */}
                <div className="flex-1 min-w-0 space-y-4">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-emerald-300">
                    <span className="font-semibold">Top release</span>
                    <span aria-hidden="true" className="text-white/30">·</span>
                    <span className="text-slate-200">{app.developerName}</span>
                    <span aria-hidden="true" className="text-white/30">·</span>
                    <span className="text-slate-300">{app.distributionTrack}</span>
                  </div>

                  <div className="flex items-start gap-4 sm:gap-5">
                    <AppIcon
                      src={app.iconDataUrl}
                      name={app.appName}
                      packageName={app.packageName}
                      size="xl"
                      className="border-white/20 shadow-lg"
                    />
                    <div className="min-w-0 space-y-2 flex-1">
                      <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white truncate">
                        {app.appName}
                      </h2>
                      <p className="text-sm text-slate-200 line-clamp-2 max-w-xl leading-relaxed">
                        {app.shortDescription || app.fullDescription || `Latest release v${app.versionName} published directly by ${app.developerName}.`}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 tabular-nums pt-0.5">
                        <span className="inline-flex items-center gap-1">
                          {getAverageRating(app)}
                          {app.ratingCount > 0 && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />}
                        </span>
                        <span aria-hidden="true" className="text-white/25">·</span>
                        <span>{app.installCount.toLocaleString()} installs</span>
                        <span aria-hidden="true" className="text-white/25">·</span>
                        <span>v{app.versionName}</span>
                        <span aria-hidden="true" className="text-white/25">·</span>
                        <span>{formatBytes(app.apkSizeBytes)}</span>
                      </div>
                      <div className="pt-0.5">
                        <SecurityBadge app={app} compact />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {needsUpdate ? (
                      <button
                        type="button"
                        onClick={() => void onUpdateApp(app)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Update to v{app.versionName}
                      </button>
                    ) : installed ? (
                      <button
                        type="button"
                        onClick={() => onSelectApp(app)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        View details
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onInstallApp(app)}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        Install
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectApp(app)}
                      className="px-4 py-2.5 rounded-lg border border-white/25 hover:bg-white/10 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Inspect APK &amp; security
                    </button>
                  </div>
                </div>

                {/* Right Package Summary Card (desktop visual anchor) */}
                <div className="hidden lg:block w-72 shrink-0 rounded-xl bg-black/30 backdrop-blur border border-white/20 p-5 space-y-3 text-xs">
                  <div className="font-display font-semibold text-white text-sm">
                    Release snapshot
                  </div>
                  <div className="space-y-2 text-slate-200">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-400">Package</span>
                      <span className="font-mono truncate">{app.packageName}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-400">Android SDK</span>
                      <span className="font-mono tabular-nums">API {app.minSdk}–{app.targetSdk}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-400">Permissions</span>
                      <span className="font-mono tabular-nums">{app.permissions.length}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-400">Category</span>
                      <span>{app.category}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Controls Bar */}
      {count > 1 && (
        <div className="px-6 sm:px-9 lg:px-10 py-3.5 bg-black/45 border-t border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2" role="tablist" aria-label="Choose featured slide">
            {featured.map((item, idx) => (
              <button
                key={item.appId}
                type="button"
                role="tab"
                aria-selected={idx === safeIndex}
                aria-label={`Slide ${idx + 1}: ${item.appName}`}
                onClick={() => setActiveIndex(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                  idx === safeIndex ? 'w-7 bg-emerald-400' : 'w-2 bg-white/30 hover:bg-white/60'
                }`}
              />
            ))}
            <span className="ml-2 text-[11px] font-mono text-slate-300 tabular-nums">
              {safeIndex + 1}/{count}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoplay((v) => !v)}
              aria-label={autoplay ? 'Pause autoplay' : 'Resume autoplay'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/20 hover:bg-white/10 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              {autoplay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{autoplay ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev - 1 + count) % count)}
              aria-label="Previous featured release"
              className="p-1.5 rounded-lg border border-white/20 hover:bg-white/10 text-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev + 1) % count)}
              aria-label="Next featured release"
              className="p-1.5 rounded-lg border border-white/20 hover:bg-white/10 text-white transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
