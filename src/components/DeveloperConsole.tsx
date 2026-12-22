import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  CloudUpload,
  Edit3,
  History,
  LayoutDashboard,
  Loader2,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  Settings,
  Star,
  Trash2,
  Upload,
  Layers,
} from 'lucide-react';
import {
  getLocalApkBlob,
  hasCloudApkChunks,
  saveLocalApkBlob,
} from '../lib/apkStorage';
import {
  attachCloudApkToExistingApp,
  deleteAllDeveloperApps,
  deletePublishedApp,
  fetchInstallEventsForApps,
  MAX_CLOUD_APK_BYTES,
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

import {
  PUBLISHING_CENTER_SECTIONS,
  type PublishingCenterSection,
} from '../publishingTypes';
import { PublishingCenter } from './publishing/PublishingCenter';

type CloudApkStatus = 'checking' | 'cloud' | 'external' | 'local_ready' | 'missing';

type ConsoleTab = 'overview' | 'apps' | 'analytics' | 'publish' | 'reviews' | 'settings' | 'publishing_center';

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
  const [publishingSection, setPublishingSection] = useState<PublishingCenterSection['id']>('upload');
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

  // Cloud APK availability & backfill sync for already-published apps
  const [cloudApkStatus, setCloudApkStatus] = useState<Record<string, CloudApkStatus>>({});
  const [syncingAppId, setSyncingAppId] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<number>(0);
  const quickApkInputRef = useRef<HTMLInputElement>(null);
  const quickUploadTargetRef = useRef<PublishedApp | null>(null);
  const autoSyncedKeysRef = useRef<Set<string>>(new Set());

  // Studio profile form
  const [studioName, setStudioName] = useState(profile.studioName || profile.displayName || '');
  const [website, setWebsite] = useState(profile.website || '');
  const [supportEmail, setSupportEmail] = useState(profile.supportEmail || profile.email || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmDeleteAllApps, setConfirmDeleteAllApps] = useState(false);
  const [deletingAllApps, setDeletingAllApps] = useState(false);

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

  // Check if already-published apps have their APK hosted in cloud, and auto-sync cached local blobs
  useEffect(() => {
    if (developerApps.length === 0) {
      setCloudApkStatus({});
      return;
    }
    let cancelled = false;
    const inspectAndAutoSync = async () => {
      const nextStatus: Record<string, CloudApkStatus> = {};
      const autoSyncQueue: { app: PublishedApp; blob: Blob }[] = [];

      for (const app of developerApps) {
        if (app.apkDownloadUrl && /^https?:\/\//i.test(app.apkDownloadUrl)) {
          nextStatus[app.appId] = 'external';
          continue;
        }
        const hasCloud = await hasCloudApkChunks(app.appId, app.versionCode);
        if (hasCloud) {
          nextStatus[app.appId] = 'cloud';
          continue;
        }
        const localKey = `${app.appId}_${app.versionCode}`;
        const localBlob = await getLocalApkBlob(localKey);
        if (localBlob && localBlob.size > 0 && localBlob.size <= MAX_CLOUD_APK_BYTES) {
          nextStatus[app.appId] = 'local_ready';
          if (!autoSyncedKeysRef.current.has(localKey)) {
            autoSyncedKeysRef.current.add(localKey);
            autoSyncQueue.push({ app, blob: localBlob });
          }
        } else {
          nextStatus[app.appId] = 'missing';
        }
      }

      if (!cancelled) {
        setCloudApkStatus(nextStatus);
      }

      for (const item of autoSyncQueue) {
        if (cancelled) break;
        setSyncingAppId(item.app.appId);
        setSyncProgress(0);
        try {
          await attachCloudApkToExistingApp(item.app, item.blob, setSyncProgress);
          if (!cancelled) {
            setCloudApkStatus((prev) => ({ ...prev, [item.app.appId]: 'cloud' }));
            onToast('success', `Synced ${item.app.appName} APK to cloud for all visitors.`);
          }
        } catch {
          // Leave as local_ready so developer can retry
        } finally {
          if (!cancelled) {
            setSyncingAppId(null);
            setSyncProgress(0);
          }
        }
      }
    };

    void inspectAndAutoSync();
    return () => {
      cancelled = true;
    };
  }, [developerApps]); // eslint-disable-line react-hooks/exhaustive-deps

  const triggerQuickApkUpload = (app: PublishedApp) => {
    quickUploadTargetRef.current = app;
    quickApkInputRef.current?.click();
  };

  const handleQuickApkSelected = async (file: File | undefined) => {
    const targetApp = quickUploadTargetRef.current;
    if (quickApkInputRef.current) quickApkInputRef.current.value = '';
    if (!file || !targetApp) return;

    if (!/\.(apk|xapk|apks|zip)$/i.test(file.name)) {
      onToast('error', 'Please select a valid Android .apk file.');
      return;
    }
    if (file.size > MAX_CLOUD_APK_BYTES) {
      onToast('error', 'APK is over 50 MB. Click Edit to set an external APK download URL.');
      return;
    }

    setSyncingAppId(targetApp.appId);
    setSyncProgress(0);
    try {
      await attachCloudApkToExistingApp(targetApp, file, setSyncProgress);
      await saveLocalApkBlob(`${targetApp.appId}_${targetApp.versionCode}`, file);
      setCloudApkStatus((prev) => ({ ...prev, [targetApp.appId]: 'cloud' }));
      onToast('success', `${targetApp.appName} APK is now live for all visitors to download.`);
    } catch {
      onToast('error', `Could not upload APK for ${targetApp.appName}. Please try again.`);
    } finally {
      setSyncingAppId(null);
      setSyncProgress(0);
    }
  };

  const missingCloudApps = developerApps.filter((a) => cloudApkStatus[a.appId] === 'missing');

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

  const handleDeleteAllApps = async () => {
    setDeletingAllApps(true);
    try {
      const removed = await deleteAllDeveloperApps(profile.uid);
      setConfirmDeleteAllApps(false);
      onToast(
        'success',
        removed > 0
          ? `Deleted ${removed} ${removed === 1 ? 'app' : 'apps'} and all old versions.`
          : 'No apps found to delete.'
      );
    } catch {
      onToast('error', 'Could not delete all apps. Please try again.');
    } finally {
      setDeletingAllApps(false);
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
      <input
        ref={quickApkInputRef}
        type="file"
        accept=".apk,.xapk,.apks,.zip,application/vnd.android.package-archive"
        className="hidden"
        onChange={(e) => void handleQuickApkSelected(e.target.files?.[0])}
      />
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

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="px-2 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Play Nova Publishing Center
          </div>
          <nav className="flex lg:flex-col gap-0.5 overflow-x-auto no-scrollbar">
            {PUBLISHING_CENTER_SECTIONS.map((item) => {
              const active = tab === 'publishing_center' && publishingSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setEditingApp(null);
                    setPublishingSection(item.id);
                    setTab('publishing_center');
                  }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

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
        {tab === 'publishing_center' ? (
          <PublishingCenter
            profile={profile}
            publishedApps={developerApps}
            initialSection={publishingSection}
          />
        ) : tab === 'publish' ? (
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

            {/* Cloud Sync Status Banner for Already-Published Apps */}
            {syncingAppId && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40 px-4 py-3 flex items-center gap-3 text-xs text-emerald-900 dark:text-emerald-200">
                <Loader2 className="w-4 h-4 animate-spin shrink-0 text-emerald-600" />
                <span>
                  Uploading APK to cloud storage ({syncProgress}%) so all visitors on real devices &amp; Netlify can download it...
                </span>
              </div>
            )}
            {!syncingAppId && missingCloudApps.length > 0 && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    <strong>{missingCloudApps.length} already-published {missingCloudApps.length === 1 ? 'app needs' : 'apps need'} its APK file synced</strong> for cross-device &amp; Netlify downloads. Click <strong>Upload APK</strong> next to {missingCloudApps.length === 1 ? 'it' : 'each app'} below.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('apps')}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sync APKs
                </button>
              </div>
            )}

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
                  {developerApps.slice(0, 6).map((app) => {
                    const syncState = cloudApkStatus[app.appId] || 'checking';
                    const isSyncingThis = syncingAppId === app.appId;
                    return (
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
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isSyncingThis ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Syncing {syncProgress}%
                            </span>
                          ) : syncState === 'missing' ? (
                            <button
                              type="button"
                              onClick={() => triggerQuickApkUpload(app)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              Upload APK
                            </button>
                          ) : null}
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
                    );
                  })}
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

            {syncingAppId && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40 px-4 py-3 flex items-center gap-3 text-xs text-emerald-900 dark:text-emerald-200">
                <Loader2 className="w-4 h-4 animate-spin shrink-0 text-emerald-600" />
                <span>
                  Uploading APK to cloud storage ({syncProgress}%) so all visitors can download it...
                </span>
              </div>
            )}

            {!syncingAppId && missingCloudApps.length > 0 && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  Apps marked <strong>Needs APK sync</strong> were published before cloud APK hosting was enabled. Click <strong>Upload APK</strong> on any of them to make that release downloadable on all visitor devices and Netlify.
                </span>
              </div>
            )}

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
                      <th className="py-3 px-4 font-medium">Cloud APK</th>
                      <th className="py-3 px-4 font-medium">Security</th>
                      <th className="py-3 px-4 font-medium">Distribution</th>
                      <th className="py-3 px-4 font-medium text-right">Installs</th>
                      <th className="py-3 px-4 font-medium text-right">Rating</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                    {developerApps.map((app) => {
                      const syncState = cloudApkStatus[app.appId] || 'checking';
                      const isSyncingThis = syncingAppId === app.appId;
                      return (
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
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          {isSyncingThis ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              {syncProgress}%
                            </span>
                          ) : syncState === 'cloud' || syncState === 'external' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {syncState === 'external' ? 'External URL' : 'Cloud ready'}
                            </span>
                          ) : syncState === 'checking' ? (
                            <span className="text-slate-400">Checking...</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => triggerQuickApkUpload(app)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <CloudUpload className="w-3.5 h-3.5" />
                              Upload APK
                            </button>
                          )}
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
                    );
                    })}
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

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Account &amp; saved data
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Your account and published apps stay saved even when you log out. You can delete all your published apps or permanently delete this developer account below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {developerApps.length > 0 && (
                  confirmDeleteAllApps ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingAllApps}
                        onClick={() => void handleDeleteAllApps()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {deletingAllApps && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Confirm delete all ({developerApps.length})
                      </button>
                      <button
                        type="button"
                        disabled={deletingAllApps}
                        onClick={() => setConfirmDeleteAllApps(false)}
                        className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAllApps(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-300 dark:border-amber-700/80 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-xs font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete all apps ({developerApps.length})
                    </button>
                  )
                )}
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
