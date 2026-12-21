import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Edit3,
  History,
  LayoutDashboard,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  Settings,
  Star,
  Trash2,
} from 'lucide-react';
import {
  deletePublishedApp,
  fetchInstallEventsForApps,
  replyToAppReview,
  subscribeAppReviews,
  subscribeAppVersions,
  updateUserProfile,
} from '../services/firestoreService';
import {
  type AppReview,
  type AppVersion,
  formatBytes,
  formatDate,
  getAverageRating,
  type InstallEvent,
  type PublishedApp,
  type UserProfile,
} from '../types';
import { AppIcon } from './AppIcon';
import { AppPublishEditor } from './AppPublishEditor';
import { DownloadTrendChart } from './DownloadTrendChart';
import { SecurityBadge } from './SecurityBadge';
import { VersionChangelogModal } from './VersionChangelogModal';

type ConsoleTab = 'overview' | 'apps' | 'analytics' | 'publish' | 'reviews' | 'settings';

interface DeveloperConsoleProps {
  profile: UserProfile;
  developerApps: PublishedApp[];
  onSwitchToStore: () => void;
  onViewPublicApp: (app: PublishedApp) => void;
  onOpenAccountSettings: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function DeveloperConsole({
  profile,
  developerApps,
  onSwitchToStore,
  onViewPublicApp,
  onOpenAccountSettings,
  onToast,
}: DeveloperConsoleProps) {
  const [tab, setTab] = useState<ConsoleTab>('overview');
  const [editingApp, setEditingApp] = useState<PublishedApp | null>(null);
  const [focusUpdate, setFocusUpdate] = useState(false);
  const [selectedReviewAppId, setSelectedReviewAppId] = useState<string>('');
  const [reviews, setReviews] = useState<AppReview[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [historyApp, setHistoryApp] = useState<PublishedApp | null>(null);
  const [historyVersions, setHistoryVersions] = useState<AppVersion[]>([]);
  const [installEvents, setInstallEvents] = useState<InstallEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [analyticsAppId, setAnalyticsAppId] = useState<string>('all');

  // Studio profile form
  const [studioName, setStudioName] = useState(profile.studioName || profile.displayName || '');
  const [website, setWebsite] = useState(profile.website || '');
  const [supportEmail, setSupportEmail] = useState(profile.supportEmail || profile.email || '');
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setStudioName(profile.studioName || profile.displayName || '');
    setWebsite(profile.website || '');
    setSupportEmail(profile.supportEmail || profile.email || '');
  }, [profile]);

  useEffect(() => {
    if (!selectedReviewAppId && developerApps.length > 0) {
      setSelectedReviewAppId(developerApps[0].appId);
    }
  }, [developerApps, selectedReviewAppId]);

  useEffect(() => {
    if (tab !== 'reviews' || !selectedReviewAppId) return;
    const unsub = subscribeAppReviews(selectedReviewAppId, setReviews);
    return unsub;
  }, [tab, selectedReviewAppId]);

  useEffect(() => {
    if (!historyApp) {
      setHistoryVersions([]);
      return;
    }
    const unsub = subscribeAppVersions(historyApp.appId, setHistoryVersions);
    return unsub;
  }, [historyApp]);

  const loadAnalyticsEvents = async () => {
    if (developerApps.length === 0) {
      setInstallEvents([]);
      return;
    }
    setLoadingEvents(true);
    try {
      const list = await fetchInstallEventsForApps(developerApps.map((a) => a.appId));
      setInstallEvents(list);
    } finally {
      setLoadingEvents(false);
    }
  };

  useEffect(() => {
    if (tab !== 'analytics') return;
    void loadAnalyticsEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, developerApps.length]);

  const totalInstalls = developerApps.reduce((sum, a) => sum + a.installCount, 0);
  const totalRatingSum = developerApps.reduce((sum, a) => sum + a.ratingSum, 0);
  const totalRatingCount = developerApps.reduce((sum, a) => sum + a.ratingCount, 0);
  const liveCount = developerApps.filter((a) => a.status === 'published').length;
  const avgStoreRating =
    totalRatingCount > 0 ? (totalRatingSum / totalRatingCount).toFixed(1) : '—';

  const startPublish = () => {
    setEditingApp(null);
    setFocusUpdate(false);
    setTab('publish');
  };

  const startEdit = (app: PublishedApp, isUpdate: boolean) => {
    setEditingApp(app);
    setFocusUpdate(isUpdate);
    setTab('publish');
  };

  const handleDelete = async (app: PublishedApp) => {
    try {
      await deletePublishedApp(app.appId);
      setConfirmDeleteId(null);
      onToast('success', `${app.appName} removed.`);
    } catch {
      onToast('error', 'Could not delete app.');
    }
  };

  const handleSaveReply = async (reviewUserId: string) => {
    const text = (replyDrafts[reviewUserId] || '').trim();
    if (!text || !selectedReviewAppId) return;
    try {
      await replyToAppReview(selectedReviewAppId, reviewUserId, text);
      onToast('success', 'Reply published live.');
      setReplyDrafts((prev) => ({ ...prev, [reviewUserId]: '' }));
    } catch {
      onToast('error', 'Could not post developer reply.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await updateUserProfile(profile.uid, {
        studioName,
        website,
        supportEmail,
      });
      onToast('success', 'Developer studio profile saved.');
    } catch {
      onToast('error', 'Could not update profile.');
    } finally {
      setSavingSettings(false);
    }
  };

  const navItems: { id: ConsoleTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'apps', label: 'Published Apps', icon: Package },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'publish', label: 'Publish APK', icon: Plus },
    { id: 'reviews', label: 'Reviews', icon: MessageSquare },
    { id: 'settings', label: 'Studio Settings', icon: Settings },
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950">
      {/* Developer Console Sidebar */}
      <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-4 flex flex-col gap-4">
        <div className="px-2 space-y-0.5">
          <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {profile.studioName || profile.displayName}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Developer Console
          </div>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'publish') {
                    startPublish();
                  } else {
                    setEditingApp(null);
                    setTab(item.id);
                  }
                }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block mt-auto pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onSwitchToStore}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span>Open visitor store</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>

      {/* Main Console Viewport */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
        {tab === 'publish' ? (
          <AppPublishEditor
            mode={editingApp ? 'edit' : 'create'}
            developerId={profile.uid}
            defaultDeveloperName={profile.studioName || profile.displayName}
            editingApp={editingApp}
            focusUpdate={focusUpdate}
            onCancel={() => {
              setEditingApp(null);
              setTab('apps');
            }}
            onSuccess={(msg) => {
              onToast('success', msg);
              setEditingApp(null);
              setTab('apps');
            }}
            onError={(msg) => onToast('error', msg)}
          />
        ) : tab === 'overview' ? (
          <div className="max-w-5xl space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Developer overview
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Live release metrics synced directly from Firestore.
                </p>
              </div>
              <button
                type="button"
                onClick={startPublish}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Publish APK
              </button>
            </div>

            {/* Real KPI Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Published apps', value: liveCount.toString() },
                { label: 'Total installs', value: totalInstalls.toLocaleString() },
                { label: 'Average rating', value: avgStoreRating },
                { label: 'User reviews', value: totalRatingCount.toLocaleString() },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-1"
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
                  <div className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Quick Apps List */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Your apps
                </h2>
                {developerApps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab('apps')}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Manage all
                  </button>
                )}
              </div>

              {developerApps.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-3">
                  <Package className="w-8 h-8 mx-auto text-slate-400" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    No apps published yet
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Upload your first APK file. PlayNova automatically captures its package ID, version, permissions, SHA-256, and icon.
                  </p>
                  <button
                    type="button"
                    onClick={startPublish}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Publish first app
                  </button>
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                  {developerApps.slice(0, 5).map((app) => (
                    <div
                      key={app.appId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center gap-4"
                    >
                      <div className="flex items-center gap-3.5 flex-1 min-w-0">
                        <AppIcon src={app.iconDataUrl} name={app.appName} packageName={app.packageName} size="md" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {app.appName}
                          </div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            {app.packageName} · v{app.versionName} ({app.versionCode}) · {app.distributionTrack}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(app, true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Update APK
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(app, false)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : tab === 'apps' ? (
          <div className="max-w-5xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Published apps ({developerApps.length})
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Edit short descriptions, distribution tracks, gallery screenshots, or push a newer APK to notify visitors in real time.
                </p>
              </div>
              <button
                type="button"
                onClick={startPublish}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Publish APK
              </button>
            </div>

            {developerApps.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No apps published yet. Click Publish APK to upload your first Android app.
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-300">
                      <th className="py-3 px-4 font-medium">App</th>
                      <th className="py-3 px-4 font-medium">Version</th>
                      <th className="py-3 px-4 font-medium">Security</th>
                      <th className="py-3 px-4 font-medium">Distribution</th>
                      <th className="py-3 px-4 font-medium text-right">Installs</th>
                      <th className="py-3 px-4 font-medium text-right">Rating</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                    {developerApps.map((app) => (
                      <tr key={app.appId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <AppIcon src={app.iconDataUrl} name={app.appName} packageName={app.packageName} size="sm" />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onViewPublicApp(app)}
                                className="font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 truncate block cursor-pointer"
                              >
                                {app.appName}
                              </button>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-300 truncate">
                                {app.packageName} · {formatBytes(app.apkSizeBytes)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                          <div>v{app.versionName}</div>
                          <div className="text-slate-500 dark:text-slate-300">code {app.versionCode}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <SecurityBadge app={app} compact />
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <div className="text-slate-900 dark:text-slate-100">{app.distributionTrack}</div>
                          <div className="text-slate-500 dark:text-slate-300">
                            {app.status === 'published' ? 'Live' : 'Draft'} · {formatDate(app.updatedAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                          {app.installCount.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                          {getAverageRating(app)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEdit(app, true)}
                              title="Push new APK update"
                              className="px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                            >
                              Update
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryApp(app)}
                              title="View version history and roll back"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                            >
                              <History className="w-3.5 h-3.5" />
                              History
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(app, false)}
                              title="Edit details, distribution, and screenshots"
                              className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                            >
                              Edit
                            </button>
                            {confirmDeleteId === app.appId ? (
                              <button
                                type="button"
                                onClick={() => void handleDelete(app)}
                                className="px-2.5 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(app.appId)}
                                aria-label={`Delete ${app.appName}`}
                                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : tab === 'analytics' ? (
          <div className="max-w-5xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Install analytics
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Real-time daily and weekly APK installs and updates across your published releases.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAnalyticsEvents()}
                disabled={loadingEvents}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingEvents ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-300">All-time installs</div>
                <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {totalInstalls.toLocaleString()}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-300">Tracked events</div>
                <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {installEvents.length.toLocaleString()}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-1 col-span-2 lg:col-span-1">
                <div className="text-xs text-slate-500 dark:text-slate-300">Average rating</div>
                <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {avgStoreRating}
                </div>
              </div>
            </div>

            <DownloadTrendChart
              events={installEvents}
              apps={developerApps}
              selectedAppId={analyticsAppId}
              onSelectAppId={setAnalyticsAppId}
              loading={loadingEvents}
            />
          </div>
        ) : tab === 'reviews' ? (
          <div className="max-w-4xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Reviews &amp; replies
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Respond directly to real visitor reviews.
                </p>
              </div>
              {developerApps.length > 0 && (
                <select
                  value={selectedReviewAppId}
                  onChange={(e) => setSelectedReviewAppId(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
                >
                  {developerApps.map((a) => (
                    <option key={a.appId} value={a.appId}>
                      {a.appName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {developerApps.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Publish an app first to receive visitor reviews.
              </p>
            ) : reviews.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No reviews for this app yet.
              </div>
            ) : (
              <div className="space-y-4">
                {reviews.map((rev) => (
                  <div
                    key={rev.userId}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {rev.userName}
                        </span>
                        <span className="text-slate-400 mx-2">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {formatDate(rev.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`w-3.5 h-3.5 ${
                              s <= rev.rating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300 dark:text-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      {rev.comment || 'No comment text provided.'}
                    </p>
                    {rev.developerReply && (
                      <div className="rounded-lg bg-slate-100 dark:bg-slate-800 p-3 text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-semibold block mb-0.5">Your reply</span>
                        {rev.developerReply}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={replyDrafts[rev.userId] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [rev.userId]: e.target.value }))
                        }
                        placeholder={rev.developerReply ? 'Update your reply...' : 'Write a reply...'}
                        className="flex-1 h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveReply(rev.userId)}
                        className="px-4 h-9 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Send reply
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-xl space-y-6">
            <form onSubmit={handleSaveSettings} className="space-y-5">
              <div className="space-y-1">
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Studio settings
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Configure your developer display name and private contact metadata.
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-4">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Studio / publisher name
                  </span>
                  <input
                    type="text"
                    value={studioName}
                    onChange={(e) => setStudioName(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Website (optional)
                  </span>
                  <input
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://yourstudio.com"
                    className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Support email (private)
                  </span>
                  <input
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingSettings ? 'Saving...' : 'Save profile'}
                </button>
              </div>
            </form>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-3">
              <div className="space-y-1">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Account &amp; saved data
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Your account and published apps stay saved even when you log out. You can rename your account or manually delete it permanently below.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAccountSettings}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 dark:border-red-700/80 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Manage or delete account
              </button>
            </div>
          </div>
        )}
      </main>

      {historyApp && (
        <VersionChangelogModal
          open={Boolean(historyApp)}
          app={developerApps.find((a) => a.appId === historyApp.appId) || historyApp}
          versions={historyVersions}
          canRollback={true}
          onClose={() => setHistoryApp(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
}
