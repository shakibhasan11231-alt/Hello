import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { compressAppIcon, compressGalleryImage, parseApkFile } from '../lib/apkParser';
import { saveLocalApkBlob } from '../lib/apkStorage';
import {
  MAX_CLOUD_APK_BYTES,
  publishNewApp,
  subscribeAppScreenshots,
  updateAppDetailsAndRelease,
} from '../services/firestoreService';
import {
  APP_CATEGORIES,
  type AppScreenshot,
  type AppStatus,
  type ContentRating,
  CONTENT_RATINGS,
  type DistributionTrack,
  DISTRIBUTION_TRACKS,
  formatBytes,
  type PublishedApp,
  VALIDATION_LIMITS,
} from '../types';
import { AppIcon } from './AppIcon';
import { SecurityInspectionPanel } from './SecurityBadge';
import { AiPrePublishDoctor, type AiFixedFields } from './AiPrePublishDoctor';

interface PendingScreenshot {
  tempId: string;
  imageDataUrl: string;
  caption: string;
}

interface AppPublishEditorProps {
  mode: 'create' | 'edit';
  developerId: string;
  defaultDeveloperName: string;
  editingApp?: PublishedApp | null;
  focusUpdate?: boolean;
  onCancel: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export function AppPublishEditor({
  mode,
  developerId,
  defaultDeveloperName,
  editingApp,
  focusUpdate = false,
  onCancel,
  onSuccess,
  onError,
}: AppPublishEditorProps) {
  const apkInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);

  const [parsingApk, setParsingApk] = useState(false);
  const [compressingShots, setCompressingShots] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [draggingApk, setDraggingApk] = useState(false);
  const [showOptional, setShowOptional] = useState(mode === 'edit' || focusUpdate);
  const [extractionNotes, setExtractionNotes] = useState<string[]>([]);
  const [selectedApkFile, setSelectedApkFile] = useState<File | null>(null);
  const [newApkUploaded, setNewApkUploaded] = useState(false);

  // Core metadata (auto-filled from APK!)
  const [appName, setAppName] = useState(editingApp?.appName || '');
  const [packageName, setPackageName] = useState(editingApp?.packageName || '');
  const [versionName, setVersionName] = useState(editingApp?.versionName || '1.0.0');
  const [versionCode, setVersionCode] = useState<number>(
    focusUpdate && editingApp ? editingApp.versionCode + 1 : editingApp?.versionCode || 1
  );
  const [apkFileName, setApkFileName] = useState(editingApp?.apkFileName || '');
  const [apkSizeBytes, setApkSizeBytes] = useState(editingApp?.apkSizeBytes || 0);
  const [apkSha256, setApkSha256] = useState(editingApp?.apkSha256 || '');
  const [minSdk, setMinSdk] = useState(editingApp?.minSdk || 24);
  const [targetSdk, setTargetSdk] = useState(editingApp?.targetSdk || 34);
  const [supportedAbis, setSupportedAbis] = useState<string[]>(
    editingApp?.supportedAbis || ['universal']
  );
  const [permissions, setPermissions] = useState<string[]>(editingApp?.permissions || []);
  const [iconDataUrl, setIconDataUrl] = useState(editingApp?.iconDataUrl || '');

  // Optional fields requested by user (short description, distribution, gallery screenshots, etc.)
  const [developerName, setDeveloperName] = useState(
    editingApp?.developerName || defaultDeveloperName || 'Developer'
  );
  const [shortDescription, setShortDescription] = useState(editingApp?.shortDescription || '');
  const [fullDescription, setFullDescription] = useState(editingApp?.fullDescription || '');
  const [category, setCategory] = useState(editingApp?.category || 'Tools');
  const [contentRating, setContentRating] = useState<ContentRating>(
    editingApp?.contentRating || 'Everyone'
  );
  const [distributionTrack, setDistributionTrack] = useState<DistributionTrack>(
    editingApp?.distributionTrack || 'Production'
  );
  const [distributionRegions, setDistributionRegions] = useState(
    editingApp?.distributionRegions || 'Global'
  );
  const [releaseNotes, setReleaseNotes] = useState(
    focusUpdate ? '' : editingApp?.releaseNotes || ''
  );
  const [apkDownloadUrl, setApkDownloadUrl] = useState(editingApp?.apkDownloadUrl || '');
  const [isKidsFriendly, setIsKidsFriendly] = useState(editingApp?.isKidsFriendly || false);
  const [status, setStatus] = useState<AppStatus>(editingApp?.status || 'published');

  // Screenshots state
  const [existingScreenshots, setExistingScreenshots] = useState<AppScreenshot[]>([]);
  const [keptScreenshotIds, setKeptScreenshotIds] = useState<string[]>([]);
  const [newScreenshots, setNewScreenshots] = useState<PendingScreenshot[]>([]);

  useEffect(() => {
    if (mode !== 'edit' || !editingApp) return;
    const unsub = subscribeAppScreenshots(editingApp.appId, (items) => {
      setExistingScreenshots(items);
      setKeptScreenshotIds(items.map((i) => i.screenshotId));
    });
    return unsub;
  }, [mode, editingApp]);

  const handleApkSelected = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(apk|xapk|apks|zip)$/i.test(file.name)) {
      onError('Please select a valid Android .apk file.');
      return;
    }

    setParsingApk(true);
    setExtractionNotes([]);
    try {
      const parsed = await parseApkFile(file);
      setSelectedApkFile(file);
      setNewApkUploaded(true);

      // In edit/update mode, preserve custom title & package if already set unless blank
      if (mode === 'create' || !appName.trim()) setAppName(parsed.appName);
      if (mode === 'create' || !packageName.trim()) setPackageName(parsed.packageName);

      // Auto-bump versionCode if developer uploaded a newer APK for update
      if (mode === 'edit' && editingApp && parsed.versionCode <= editingApp.versionCode && focusUpdate) {
        setVersionCode(editingApp.versionCode + 1);
      } else {
        setVersionCode(parsed.versionCode);
      }
      setVersionName(parsed.versionName);
      setApkFileName(parsed.apkFileName);
      setApkSizeBytes(parsed.apkSizeBytes);
      setApkSha256(parsed.apkSha256);
      setMinSdk(parsed.minSdk);
      setTargetSdk(parsed.targetSdk);
      setSupportedAbis(parsed.supportedAbis);
      setPermissions(parsed.permissions);
      if (parsed.iconDataUrl && (mode === 'create' || !iconDataUrl)) {
        setIconDataUrl(parsed.iconDataUrl);
      }
      setExtractionNotes(parsed.extractionNotes);
    } catch {
      onError('Could not read APK file. You can still enter details manually.');
    } finally {
      setParsingApk(false);
    }
  };

  const handleGalleryUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const totalCurrent = keptScreenshotIds.length + newScreenshots.length;
    const remaining = Math.max(0, VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX - totalCurrent);
    if (remaining === 0) {
      onError(`Maximum ${VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX} screenshots allowed per app.`);
      return;
    }

    setCompressingShots(true);
    try {
      const selected = Array.from(files).slice(0, remaining);
      const processed: PendingScreenshot[] = [];
      for (let i = 0; i < selected.length; i++) {
        const f = selected[i];
        if (!f.type.startsWith('image/')) continue;
        const dataUrl = await compressGalleryImage(f);
        if (dataUrl) {
          processed.push({
            tempId: `tmp_${Date.now()}_${i}`,
            imageDataUrl: dataUrl,
            caption: '',
          });
        }
      }
      if (processed.length > 0) {
        setNewScreenshots((prev) => [...prev, ...processed]);
      } else {
        onError('No valid images could be processed.');
      }
    } finally {
      setCompressingShots(false);
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleCustomIconUpload = async (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const dataUrl = await compressAppIcon(file);
    if (dataUrl) {
      setIconDataUrl(dataUrl);
    } else {
      onError('Could not process icon image.');
    }
  };

  const handleRemoveExistingScreenshot = (id: string) => {
    setKeptScreenshotIds((prev) => prev.filter((item) => item !== id));
  };

  const handleRemoveNewScreenshot = (tempId: string) => {
    setNewScreenshots((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = appName.trim();
    const cleanPkg = packageName.trim().replace(/[^a-zA-Z0-9._-]/g, '');

    if (!cleanName) {
      onError('Please upload an APK file or enter an app name.');
      return;
    }
    if (!cleanPkg) {
      onError('Package name is required (for example, com.studio.app).');
      return;
    }
    if (!versionName.trim()) {
      onError('Version name is required.');
      return;
    }

    const safeVersionCode = Math.max(1, Math.round(Number(versionCode) || 1));

    if (mode === 'create' && status === 'published' && !selectedApkFile && !apkDownloadUrl.trim()) {
      onError('Please upload an .apk file (up to 50 MB) or add an External APK Download URL so visitors can install this app.');
      return;
    }

    if (selectedApkFile && selectedApkFile.size > MAX_CLOUD_APK_BYTES && !apkDownloadUrl.trim()) {
      onError('APK files larger than 50 MB require an external APK download URL.');
      setShowOptional(true);
      return;
    }

    const cloudApkFile =
      selectedApkFile && selectedApkFile.size <= MAX_CLOUD_APK_BYTES ? selectedApkFile : null;

    setSaving(true);
    setUploadProgress(cloudApkFile ? 0 : null);
    try {
      if (mode === 'create') {
        const appId = await publishNewApp(
          {
            developerId,
            developerName: developerName.trim() || defaultDeveloperName || 'Developer',
            packageName: cleanPkg,
            appName: cleanName,
            shortDescription,
            fullDescription,
            category,
            contentRating,
            distributionTrack,
            distributionRegions: distributionRegions.trim() || 'Global',
            releaseNotes,
            apkFileName: apkFileName || `${cleanPkg}-${versionName}.apk`,
            apkSizeBytes,
            apkDownloadUrl,
            apkSha256,
            versionName: versionName.trim(),
            versionCode: safeVersionCode,
            minSdk,
            targetSdk,
            supportedAbis,
            permissions,
            iconDataUrl,
            isKidsFriendly,
            status,
            screenshots: newScreenshots.map((s) => ({
              imageDataUrl: s.imageDataUrl,
              caption: s.caption,
            })),
          },
          {
            apkFile: cloudApkFile,
            onUploadProgress: setUploadProgress,
          }
        );
        if (selectedApkFile) {
          await saveLocalApkBlob(`${appId}_${safeVersionCode}`, selectedApkFile);
        }
        onSuccess(
          status === 'published'
            ? `${cleanName} v${versionName} is now live for all visitors to download.`
            : `${cleanName} saved as draft.`
        );
      } else if (editingApp) {
        await updateAppDetailsAndRelease(
          {
            existingApp: editingApp,
            developerName: developerName.trim() || editingApp.developerName,
            packageName: cleanPkg,
            appName: cleanName,
            shortDescription,
            fullDescription,
            category,
            contentRating,
            distributionTrack,
            distributionRegions: distributionRegions.trim() || 'Global',
            releaseNotes,
            apkFileName: apkFileName || editingApp.apkFileName,
            apkSizeBytes,
            apkDownloadUrl,
            apkSha256,
            versionName: versionName.trim(),
            versionCode: safeVersionCode,
            minSdk,
            targetSdk,
            supportedAbis,
            permissions,
            iconDataUrl,
            isKidsFriendly,
            status,
            newApkUploaded,
            keptScreenshotIds,
            existingScreenshots,
            newScreenshots: newScreenshots.map((s) => ({
              imageDataUrl: s.imageDataUrl,
              caption: s.caption,
            })),
          },
          {
            apkFile: cloudApkFile,
            onUploadProgress: setUploadProgress,
          }
        );
        if (selectedApkFile) {
          await saveLocalApkBlob(`${editingApp.appId}_${safeVersionCode}`, selectedApkFile);
        }
        const bumped =
          safeVersionCode > editingApp.versionCode || versionName.trim() !== editingApp.versionName;
        onSuccess(
          bumped
            ? `${cleanName} updated to v${versionName.trim()} — visitors with this app now see Update live.`
            : `${cleanName} details saved.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save app.';
      if (msg.toLowerCase().includes('permission')) {
        onError('Publishing requires signing in with a registered Developer account.');
      } else {
        onError('Could not save app to the database. Please check fields and try again.');
      }
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  };

  const keptShots = existingScreenshots.filter((s) => keptScreenshotIds.includes(s.screenshotId));
  const totalShots = keptShots.length + newScreenshots.length;

  const handleApplyAiFixes = (fixed: AiFixedFields, appliedCount: number) => {
    setAppName(fixed.appName);
    setPackageName(fixed.packageName);
    setVersionName(fixed.versionName);
    setShortDescription(fixed.shortDescription);
    setFullDescription(fixed.fullDescription);
    setCategory(fixed.category);
    setContentRating(fixed.contentRating);
    setDistributionTrack(fixed.distributionTrack);
    setDistributionRegions(fixed.distributionRegions);
    setReleaseNotes(fixed.releaseNotes);
    setIsKidsFriendly(fixed.isKidsFriendly);
    if (appliedCount > 0) {
      setShowOptional(true);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to console
        </button>
      </div>

      <div className="space-y-1">
        <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {mode === 'create'
            ? 'Publish new APK'
            : focusUpdate
              ? `Push update for ${editingApp?.appName}`
              : `Edit ${editingApp?.appName}`}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Drop your APK file to capture package ID, version, SDK levels, permissions, SHA-256, and icon automatically.
          Short description, distribution, and mobile gallery screenshots are optional.
        </p>
      </div>

      {/* Step 1: One-Drop APK Auto-Capture Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDraggingApk(true);
        }}
        onDragLeave={() => setDraggingApk(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDraggingApk(false);
          void handleApkSelected(e.dataTransfer.files?.[0]);
        }}
        className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
          draggingApk
            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
            : 'border-slate-300 dark:border-slate-600/90 bg-white dark:bg-slate-900'
        }`}
      >
        <input
          ref={apkInputRef}
          type="file"
          accept=".apk,.xapk,.apks,.zip,application/vnd.android.package-archive"
          className="hidden"
          onChange={(e) => void handleApkSelected(e.target.files?.[0])}
        />

        {parsingApk ? (
          <div className="py-4 space-y-2">
            <Loader2 className="w-7 h-7 animate-spin text-emerald-600 mx-auto" />
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Reading APK manifest, icon, permissions, and SHA-256...
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <Upload className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {apkFileName
                  ? `${apkFileName} (${formatBytes(apkSizeBytes)})`
                  : 'Select or drop your .apk file'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Everything is captured automatically from the APK binary on your device.
              </p>
            </div>
            <button
              type="button"
              onClick={() => apkInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              {apkFileName ? 'Replace APK file' : 'Choose APK file'}
            </button>
          </div>
        )}

        {extractionNotes.length > 0 && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-left space-y-1.5">
            {extractionNotes.map((note, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{note}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Captured Summary Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-4">
          <div className="relative group shrink-0">
            <AppIcon src={iconDataUrl} name={appName || 'App'} packageName={packageName} size="lg" />
            <input
              ref={iconInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleCustomIconUpload(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => iconInputRef.current?.click()}
              className="mt-1.5 block text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {iconDataUrl ? 'Change icon' : 'Upload icon'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                App name
              </span>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.APP_NAME_MAX}
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="Auto-captured from APK"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Package ID
              </span>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.PACKAGE_NAME_MAX}
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                placeholder="com.example.app"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Version name
              </span>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.VERSION_NAME_MAX}
                value={versionName}
                onChange={(e) => setVersionName(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Version code (triggers auto-update)
              </span>
              <input
                type="number"
                required
                min={1}
                value={versionCode}
                onChange={(e) => setVersionCode(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
          </div>
        </div>

        {(apkSha256 || permissions.length > 0) && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-600/90 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
            <span>SDK {minSdk}–{targetSdk}</span>
            <span>ABI: {supportedAbis.join(', ')}</span>
            <span>{permissions.length} permissions</span>
            {apkSha256 && <span className="truncate max-w-xs">SHA-256: {apkSha256.slice(0, 16)}...</span>}
          </div>
        )}
      </div>

      {/* Live Automated Security & Malware Inspection Preview */}
      {(apkFileName || apkSha256 || permissions.length > 0) && (
        <SecurityInspectionPanel
          app={{ permissions, apkSha256, targetSdk, minSdk, supportedAbis }}
          defaultExpanded={true}
          title="Pre-publish permission risk breakdown"
        />
      )}

      {/* AI Pre-Publish Doctor & Auto-Fix */}
      <AiPrePublishDoctor
        draft={{
          mode,
          focusUpdate,
          appName,
          packageName,
          versionName,
          versionCode: Math.max(1, Math.round(Number(versionCode) || 1)),
          minSdk,
          targetSdk,
          apkFileName,
          apkSizeBytes,
          apkSha256,
          apkDownloadUrl,
          supportedAbis,
          permissions,
          shortDescription,
          fullDescription,
          category,
          contentRating,
          distributionTrack,
          distributionRegions,
          releaseNotes,
          developerName,
          isKidsFriendly,
          screenshotCount: totalShots,
          hasIcon: Boolean(iconDataUrl),
        }}
        disabled={saving || parsingApk}
        onApplyFixes={handleApplyAiFixes}
      />

      {/* Optional Listing Details (Short Description, Distribution, Screenshots from Gallery) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Optional details &amp; distribution
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add or edit short description, distribution track/regions, release notes, and gallery screenshots anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowOptional((v) => !v)}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
          >
            {showOptional ? 'Hide optional' : 'Add optional details'}
          </button>
        </div>

        {/* Always-accessible Short Description + Distribution + Gallery Screenshots when expanded (or in edit mode) */}
        {showOptional && (
          <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  App short description (optional)
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {shortDescription.length}/{VALIDATION_LIMITS.SHORT_DESC_MAX}
                </span>
              </div>
              <input
                type="text"
                maxLength={VALIDATION_LIMITS.SHORT_DESC_MAX}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                placeholder="One-line summary shown under your app title"
                className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Full description (optional)
              </span>
              <textarea
                rows={4}
                maxLength={VALIDATION_LIMITS.FULL_DESC_MAX}
                value={fullDescription}
                onChange={(e) => setFullDescription(e.target.value)}
                placeholder="Explain key features, compatibility, and usage..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 resize-y"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Distribution track (optional)
                </span>
                <select
                  value={distributionTrack}
                  onChange={(e) => setDistributionTrack(e.target.value as DistributionTrack)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                >
                  {DISTRIBUTION_TRACKS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Distribution regions (optional)
                </span>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.REGIONS_MAX}
                  value={distributionRegions}
                  onChange={(e) => setDistributionRegions(e.target.value)}
                  placeholder="Global, or India, US, UK..."
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                >
                  {APP_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Content rating
                </span>
                <select
                  value={contentRating}
                  onChange={(e) => setContentRating(e.target.value as ContentRating)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                >
                  {CONTENT_RATINGS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Publisher / studio name
                </span>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                  value={developerName}
                  onChange={(e) => setDeveloperName(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  External APK download URL (optional)
                </span>
                <input
                  type="url"
                  maxLength={VALIDATION_LIMITS.URL_MAX}
                  value={apkDownloadUrl}
                  onChange={(e) => setApkDownloadUrl(e.target.value)}
                  placeholder="https://example.com/app-release.apk"
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                What&apos;s new / release notes (optional)
              </span>
              <textarea
                rows={2}
                maxLength={VALIDATION_LIMITS.RELEASE_NOTES_MAX}
                value={releaseNotes}
                onChange={(e) => setReleaseNotes(e.target.value)}
                placeholder="Bug fixes, new features, or update instructions..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 resize-none"
              />
            </label>

            {/* Mobile Gallery Screenshots Upload */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Screenshots from gallery (optional · {totalShots}/{VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX})
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pick multiple images directly from your mobile gallery or computer.
                  </p>
                </div>
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleGalleryUpload(e.target.files)}
                />
                <button
                  type="button"
                  disabled={compressingShots || totalShots >= VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX}
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600/90 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  {compressingShots ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                  Add from gallery
                </button>
              </div>

              {totalShots > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {keptShots.map((shot) => (
                    <div
                      key={shot.screenshotId}
                      className="relative group rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600/90 bg-slate-100 dark:bg-slate-800"
                    >
                      <img
                        src={shot.imageDataUrl}
                        alt={shot.caption || 'Uploaded screenshot'}
                        referrerPolicy="no-referrer"
                        className="w-full h-36 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveExistingScreenshot(shot.screenshotId)}
                        aria-label="Remove screenshot"
                        className="absolute top-1.5 right-1.5 p-1.5 rounded-md bg-slate-950/75 text-white hover:bg-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {newScreenshots.map((shot) => (
                    <div
                      key={shot.tempId}
                      className="relative group rounded-lg overflow-hidden border border-emerald-500/60 bg-slate-100 dark:bg-slate-800"
                    >
                      <img
                        src={shot.imageDataUrl}
                        alt="New gallery screenshot"
                        className="w-full h-36 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveNewScreenshot(shot.tempId)}
                        aria-label="Remove new screenshot"
                        className="absolute top-1.5 right-1.5 p-1.5 rounded-md bg-slate-950/75 text-white hover:bg-red-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isKidsFriendly}
                  onChange={(e) => setIsKidsFriendly(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                Include in Kids &amp; Family section
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <span>Visibility:</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AppStatus)}
                  className="h-8 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="published">Published (Live)</option>
                  <option value="draft">Draft (Private)</option>
                </select>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Submit Bar */}
      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving || parsingApk}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          {saving
            ? uploadProgress !== null
              ? `Uploading APK (${uploadProgress}%)...`
              : 'Publishing...'
            : mode === 'create'
              ? status === 'published'
                ? 'Publish live now'
                : 'Save draft'
              : focusUpdate
                ? `Push update v${versionName}`
                : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
