import { Download, RefreshCw, Trash2 } from 'lucide-react';
import {
  formatBytes,
  formatDate,
  hasAppUpdate,
  type InstalledApp,
  type PublishedApp,
} from '../types';
import { AppIcon } from './AppIcon';

interface MyAppsViewProps {
  apps: PublishedApp[];
  installs: Record<string, InstalledApp>;
  wishlistIds: Set<string>;
  onSelectApp: (app: PublishedApp) => void;
  onUpdateApp: (app: PublishedApp) => Promise<void>;
  onUpdateAll: (appsToUpdate: PublishedApp[]) => Promise<void>;
  onUninstallApp: (app: PublishedApp) => Promise<void>;
  onBrowseStore: () => void;
}

export function MyAppsView({
  apps,
  installs,
  wishlistIds,
  onSelectApp,
  onUpdateApp,
  onUpdateAll,
  onUninstallApp,
  onBrowseStore,
}: MyAppsViewProps) {
  const installedList = Object.values(installs)
    .map((inst) => ({
      install: inst,
      liveApp: apps.find((a) => a.appId === inst.appId),
    }))
    .sort((a, b) => {
      const aUp = a.liveApp && hasAppUpdate(a.liveApp, a.install) ? 1 : 0;
      const bUp = b.liveApp && hasAppUpdate(b.liveApp, b.install) ? 1 : 0;
      return bUp - aUp;
    });

  const updatesAvailable = installedList
    .filter((entry) => entry.liveApp && hasAppUpdate(entry.liveApp, entry.install))
    .map((entry) => ({ install: entry.install, app: entry.liveApp as PublishedApp }));

  const wishlistApps = apps.filter((a) => wishlistIds.has(a.appId));

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          My Apps &amp; Updates
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Real-time update checks compare your installed versions directly against the latest developer releases.
        </p>
      </div>

      {/* Automatic Updates Available Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              Updates available ({updatesAvailable.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              New versions pushed by developers appear here automatically.
            </p>
          </div>
          {updatesAvailable.length > 1 && (
            <button
              type="button"
              onClick={() => onUpdateAll(updatesAvailable.map((u) => u.app))}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Update all ({updatesAvailable.length})
            </button>
          )}
        </div>

        {updatesAvailable.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600/80 p-6 text-sm text-slate-600 dark:text-slate-300">
            All installed apps are up to date right now.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl">
            {updatesAvailable.map(({ app, install }) => (
              <div
                key={app.appId}
                className="p-4 flex flex-col sm:flex-row sm:items-center gap-4"
              >
                <button
                  type="button"
                  onClick={() => onSelectApp(app)}
                  className="flex items-center gap-4 flex-1 min-w-0 text-left cursor-pointer"
                >
                  <AppIcon src={app.iconDataUrl} name={app.appName} packageName={app.packageName} size="md" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {app.appName}
                    </div>
                    <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                      v{install.installedVersionName} → v{app.versionName} · {formatBytes(app.apkSizeBytes)}
                    </div>
                    {app.releaseNotes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {app.releaseNotes}
                      </p>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateApp(app)}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-4 h-4" />
                  Update
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Installed Apps Section */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums pb-2 border-b border-slate-200 dark:border-slate-800">
          Installed apps ({installedList.length})
        </h2>

        {installedList.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
            <Download className="w-6 h-6 mx-auto text-slate-400" />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              You have not installed any apps yet. Install an app to track automatic live updates here.
            </p>
            <button
              type="button"
              onClick={onBrowseStore}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Browse apps
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl">
            {installedList.map(({ install, liveApp }) => {
              const needsUpdate = liveApp ? hasAppUpdate(liveApp, install) : false;
              return (
                <div
                  key={install.appId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center gap-4"
                >
                  <button
                    type="button"
                    onClick={() => liveApp && onSelectApp(liveApp)}
                    disabled={!liveApp}
                    className="flex items-center gap-4 flex-1 min-w-0 text-left cursor-pointer disabled:cursor-default"
                  >
                    <AppIcon
                      src={liveApp?.iconDataUrl}
                      name={liveApp?.appName || install.appName}
                      packageName={install.packageName}
                      size="md"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {liveApp?.appName || install.appName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        Installed v{install.installedVersionName} · {formatDate(install.updatedAt)}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {needsUpdate && liveApp ? (
                      <button
                        type="button"
                        onClick={() => onUpdateApp(liveApp)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Update to v{liveApp.versionName}
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400 px-2">
                        {liveApp ? 'Up to date' : 'Removed by developer'}
                      </span>
                    )}
                    {liveApp && (
                      <button
                        type="button"
                        onClick={() => onUninstallApp(liveApp)}
                        aria-label={`Uninstall ${liveApp.appName}`}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Wishlist Section */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums pb-2 border-b border-slate-200 dark:border-slate-800">
          Wishlist ({wishlistApps.length})
        </h2>

        {wishlistApps.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No saved apps yet. Bookmark apps from the store to keep them here.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {wishlistApps.map((app) => (
              <button
                key={app.appId}
                type="button"
                onClick={() => onSelectApp(app)}
                className="flex items-center gap-3.5 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:border-emerald-500/70 transition-colors text-left cursor-pointer"
              >
                <AppIcon src={app.iconDataUrl} name={app.appName} packageName={app.packageName} size="md" />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {app.appName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {app.category} · v{app.versionName}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
