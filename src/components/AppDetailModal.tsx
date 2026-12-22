import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Download,
  History,
  Loader2,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  subscribeAppReviews,
  subscribeAppScreenshots,
  subscribeAppVersions,
  submitAppReview,
} from '../services/firestoreService';
import {
  type AppReview,
  type AppScreenshot,
  type AppVersion,
  formatBytes,
  formatDate,
  getAverageRating,
  hasAppUpdate,
  type InstalledApp,
  type PublishedApp,
  VALIDATION_LIMITS,
} from '../types';
import { triggerApkDownload } from '../lib/apkStorage';
import { AppIcon } from './AppIcon';
import { QrDownloadModal } from './QrDownloadModal';
import { SecurityBadge, SecurityInspectionPanel } from './SecurityBadge';
import { VersionChangelogModal } from './VersionChangelogModal';

interface AppDetailViewProps {
  app: PublishedApp;
  installed?: InstalledApp;
  isSaved: boolean;
  currentUserId: string | null;
  currentUserName: string;
  isCloudUser: boolean;
  onBack: () => void;
  onInstall: (app: PublishedApp) => Promise<void>;
  onUpdate: (app: PublishedApp) => Promise<void>;
  onUninstall: (app: PublishedApp) => Promise<void>;
  onToggleWishlist: (app: PublishedApp) => Promise<void>;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function AppDetailView({
  app,
  installed,
  isSaved,
  currentUserId,
  currentUserName,
  isCloudUser,
  onBack,
  onInstall,
  onUpdate,
  onUninstall,
  onToggleWishlist,
  onToast,
}: AppDetailViewProps) {
  const [screenshots, setScreenshots] = useState<AppScreenshot[]>([]);
  const [versions, setVersions] = useState<AppVersion[]>([]);
  const [reviews, setReviews] = useState<AppReview[]>([]);
  const [lightboxShot, setLightboxShot] = useState<AppScreenshot | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [copiedSha, setCopiedSha] = useState(false);
  const [showAllPerms, setShowAllPerms] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);

  // Review composer state
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const updateAvailable = hasAppUpdate(app, installed);

  useEffect(() => {
    const unsubShots = subscribeAppScreenshots(app.appId, setScreenshots);
    const unsubVersions = subscribeAppVersions(app.appId, setVersions);
    const unsubReviews = subscribeAppReviews(app.appId, setReviews);
    return () => {
      unsubShots();
      unsubVersions();
      unsubReviews();
    };
  }, [app.appId]);

  useEffect(() => {
    if (!currentUserId) return;
    const mine = reviews.find((r) => r.userId === currentUserId);
    if (mine) {
      setRating(mine.rating);
      setComment(mine.comment);
    }
  }, [reviews, currentUserId]);

  const handleInstallClick = async () => {
    setBusyAction(true);
    try {
      await onInstall(app);
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateClick = async () => {
    setBusyAction(true);
    try {
      await onUpdate(app);
    } finally {
      setBusyAction(false);
    }
  };

  const handleDownloadApk = async (versionCode?: number, fileName?: string, externalUrl?: string) => {
    if (downloadingApk) return;
    const targetVersion = versionCode ?? app.versionCode;
    setDownloadingApk(true);
    try {
      const result = await triggerApkDownload(
        app.appId,
        targetVersion,
        fileName || app.apkFileName,
        externalUrl ?? app.apkDownloadUrl
      );
      if (result === 'cloud' || result === 'local') {
        onToast('success', `Downloading ${fileName || app.apkFileName}`);
      } else if (result === 'external') {
        onToast('info', 'Opening APK download link');
      } else {
        onToast(
          'info',
          'APK binary has not been synced to cloud yet. Ask the developer to open Developer Console to upload or sync the APK file.'
        );
      }
    } finally {
      setDownloadingApk(false);
    }
  };

  const handleShare = async () => {
    const url = `${window.location.origin}${window.location.pathname}#app/${app.appId}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('success', 'App link copied to clipboard');
    } catch {
      onToast('info', url);
    }
  };

  const handleCopySha = async () => {
    if (!app.apkSha256) return;
    try {
      await navigator.clipboard.writeText(app.apkSha256);
      setCopiedSha(true);
      setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId || !isCloudUser) {
      return;
    }
    setSubmittingReview(true);
    try {
      await submitAppReview(app.appId, currentUserId, currentUserName, rating, comment);
      onToast('success', 'Review submitted');
    } catch {
      onToast('error', 'Could not save review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const avgRating = getAverageRating(app);
  const myExistingReview = currentUserId ? reviews.find((r) => r.userId === currentUserId) : undefined;
  const visiblePermissions = showAllPerms ? app.permissions : app.permissions.slice(0, 8);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      {/* Back button */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to store
      </button>

      {/* Hero App Header */}
      <section className="flex flex-col md:flex-row md:items-start gap-6 pb-8 border-b border-slate-200 dark:border-slate-800">
        <AppIcon src={app.iconDataUrl} name={app.appName} packageName={app.packageName} size="xl" />

        <div className="flex-1 min-w-0 space-y-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
              {app.appName}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-emerald-700 dark:text-emerald-400 font-medium">
              <span>{app.developerName}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-600 dark:text-slate-400 font-normal">{app.category}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-600 dark:text-slate-400 font-normal">{app.distributionTrack}</span>
            </div>
            {app.shortDescription && (
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl pt-1">
                {app.shortDescription}
              </p>
            )}
            <div className="pt-1">
              <SecurityBadge app={app} />
            </div>
          </div>

          {/* Metrics Row (clean unboxed hairline layout) */}
          <div className="flex flex-wrap items-center gap-6 pt-1 text-sm">
            <div>
              <div className="flex items-center gap-1 font-display font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                <span>{avgRating}</span>
                {app.ratingCount > 0 && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {app.ratingCount} {app.ratingCount === 1 ? 'review' : 'reviews'}
              </div>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
            <div>
              <div className="font-display font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {app.installCount.toLocaleString()}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Installs</div>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
            <div>
              <div className="font-display font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatBytes(app.apkSizeBytes)}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">APK size</div>
            </div>
            <div className="h-7 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
            <div>
              <div className="font-display font-bold text-slate-900 dark:text-slate-100">
                {app.contentRating}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Rated</div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {updateAvailable ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={handleUpdateClick}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 ${busyAction ? 'animate-spin' : ''}`} />
                Update to v{app.versionName}
              </button>
            ) : installed ? (
              <button
                type="button"
                disabled={downloadingApk}
                onClick={() => handleDownloadApk()}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {downloadingApk ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {downloadingApk ? 'Preparing APK...' : `Download APK v${app.versionName}`}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleInstallClick}
                  className="inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  {busyAction ? 'Installing...' : 'Install'}
                </button>
                <button
                  type="button"
                  disabled={downloadingApk}
                  onClick={() => handleDownloadApk()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  {downloadingApk ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {downloadingApk ? 'Preparing APK...' : 'Download APK'}
                </button>
              </>
            )}

            {installed && (
              <button
                type="button"
                onClick={() => onUninstall(app)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                Uninstall
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleWishlist(app)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              {isSaved ? <BookmarkCheck className="w-4 h-4 text-emerald-600" /> : <Bookmark className="w-4 h-4" />}
              {isSaved ? 'Saved' : 'Wishlist'}
            </button>

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" />
              QR code
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              Share
            </button>
          </div>

          {updateAvailable && installed && (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Update available live: installed v{installed.installedVersionName} (code {installed.installedVersionCode}) → latest v{app.versionName} (code {app.versionCode})
            </p>
          )}
        </div>
      </section>

      {/* Screenshots Gallery */}
      {screenshots.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Screenshots
          </h2>
          <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
            {screenshots.map((shot) => (
              <button
                key={shot.screenshotId}
                type="button"
                onClick={() => setLightboxShot(shot)}
                className="shrink-0 snap-start group focus-visible:outline-2 focus-visible:outline-emerald-600 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 cursor-pointer"
              >
                <img
                  src={shot.imageDataUrl}
                  alt={shot.caption || `${app.appName} screenshot`}
                  referrerPolicy="no-referrer"
                  className="h-64 sm:h-72 w-auto object-cover group-hover:scale-[1.02] transition-transform"
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: Security Inspection, Description, Release Notes, Reviews */}
        <div className="lg:col-span-2 space-y-8">
          {/* Automated Security & Permission Inspection */}
          <SecurityInspectionPanel app={app} />

          {/* What's New */}
          {app.releaseNotes && (
            <section className="space-y-2 pb-6 border-b border-slate-200 dark:border-slate-600/90">
              <div className="flex items-center justify-between gap-4">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  What&apos;s new
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-300 tabular-nums">
                  v{app.versionName} · {formatDate(app.updatedAt)}
                </span>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {app.releaseNotes}
              </p>
            </section>
          )}

          {/* About this app */}
          <section className="space-y-2 pb-6 border-b border-slate-200 dark:border-slate-600/90">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              About this app
            </h2>
            <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
              {app.fullDescription || app.shortDescription || 'No detailed description provided by the developer yet.'}
            </p>
          </section>

          {/* Ratings & Reviews */}
          <section className="space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Ratings and reviews
            </h2>

            {/* Review Form (visible for signed-in accounts; visitors browse and download without login) */}
            {isCloudUser && currentUserId && (
              <form
                onSubmit={handleReviewSubmit}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 rounded-xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {myExistingReview ? 'Update your review' : 'Rate this app'}
                  </span>
                  <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        aria-label={`Rate ${star} out of 5`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`w-5 h-5 transition-colors ${
                            star <= rating
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-300 dark:text-slate-700'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={VALIDATION_LIMITS.REVIEW_COMMENT_MAX}
                  rows={2}
                  placeholder="Share your experience with this release (optional)..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 resize-none"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {comment.length}/{VALIDATION_LIMITS.REVIEW_COMMENT_MAX}
                  </span>
                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {submittingReview
                      ? 'Posting...'
                      : myExistingReview
                        ? 'Save review'
                        : 'Post review'}
                  </button>
                </div>
              </form>
            )}

            {/* Reviews List */}
            {reviews.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
                No reviews yet. Be the first to review {app.appName}.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {reviews.map((rev) => (
                  <article key={rev.userId} className="py-4 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {rev.userName}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {formatDate(rev.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5" aria-label={`${rev.rating} out of 5 stars`}>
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
                    {rev.comment && (
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {rev.comment}
                      </p>
                    )}
                    {rev.developerReply && (
                      <div className="mt-2 rounded-lg bg-slate-100 dark:bg-slate-800/70 p-3 space-y-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {app.developerName} · Developer reply
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                          {rev.developerReply}
                        </p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: APK Technical Details & Version History */}
        <aside className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              APK & distribution info
            </div>

            <dl className="space-y-3 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Package ID</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 text-right break-all">
                  {app.packageName}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Version</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums text-right">
                  {app.versionName} ({app.versionCode})
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">File size</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums text-right">
                  {formatBytes(app.apkSizeBytes)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Android SDK</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums text-right">
                  min {app.minSdk} · target {app.targetSdk}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Distribution</dt>
                <dd className="text-slate-900 dark:text-slate-100 text-right">
                  {app.distributionTrack}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Regions</dt>
                <dd className="text-slate-900 dark:text-slate-100 text-right">
                  {app.distributionRegions || 'Global'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Architectures</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 text-right">
                  {app.supportedAbis.join(', ') || 'universal'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                <dd className="text-slate-900 dark:text-slate-100 text-right">
                  {formatDate(app.updatedAt)}
                </dd>
              </div>
              {app.apkSha256 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">SHA-256</dt>
                    <button
                      type="button"
                      onClick={handleCopySha}
                      className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      {copiedSha ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedSha ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <dd className="font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
                    {app.apkSha256}
                  </dd>
                </div>
              )}
            </dl>

            {app.permissions.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Permissions ({app.permissions.length})
                </div>
                <ul className="space-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  {visiblePermissions.map((perm) => (
                    <li key={perm} className="truncate" title={perm}>
                      {perm.replace(/^android\.permission\./, '')}
                    </li>
                  ))}
                </ul>
                {app.permissions.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllPerms((v) => !v)}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    {showAllPerms ? 'Show fewer' : `Show all ${app.permissions.length}`}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Version History */}
          {versions.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Version history
                </h3>
                <button
                  type="button"
                  onClick={() => setChangelogOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  Changelog
                </button>
              </div>
              <ul className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {versions.slice(0, 4).map((ver) => (
                  <li key={ver.versionId} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                        v{ver.versionName} ({ver.versionCode})
                      </div>
                      <div className="text-slate-500 dark:text-slate-300">
                        {formatDate(ver.createdAt)} · {formatBytes(ver.apkSizeBytes)} · {ver.distributionTrack}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadApk(ver.versionCode, ver.apkFileName, ver.apkDownloadUrl)
                      }
                      className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium shrink-0 cursor-pointer"
                    >
                      APK
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setChangelogOpen(true)}
                className="w-full py-2 rounded-lg border border-slate-300 dark:border-slate-600/90 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                View all versions ({versions.length})
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* QR Download Modal */}
      <QrDownloadModal
        open={qrOpen}
        app={app}
        onClose={() => setQrOpen(false)}
        onToast={onToast}
      />

      {/* Version History & Changelog Modal */}
      <VersionChangelogModal
        open={changelogOpen}
        app={app}
        versions={versions}
        canRollback={Boolean(isCloudUser && currentUserId === app.developerId)}
        onClose={() => setChangelogOpen(false)}
        onToast={onToast}
      />

      {/* Fullscreen Lightbox */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxShot(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setLightboxShot(null)}
            aria-label="Close preview"
            className="absolute top-4 right-4 p-2 rounded-lg border border-white/25 bg-slate-900/80 text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxShot.imageDataUrl}
            alt={lightboxShot.caption || 'Screenshot preview'}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[92vw] object-contain rounded-lg border border-slate-700"
          />
        </div>
      )}
    </div>
  );
}
