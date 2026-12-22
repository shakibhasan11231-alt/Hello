import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Package,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { buildStoreSubmissionZip, triggerBlobDownload } from '../../lib/packageExporter';
import { STORE_PROFILES } from '../../lib/storeCatalog';
import {
  isPublishingBlocked,
  safeJsonParse,
  type AppAssetRecord,
  type AppMetadataRecord,
  type DeepSecurityReport,
  type PermissionEntry,
  type PublishingStatus,
  type SecurityReportRecord,
  type StoreEvaluation,
  type StoreProfileId,
  type StoreSubmissionRecord,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { SecurityStatusBadge } from './SecurityBadgeInline';

interface StorePublishingViewProps {
  mode: 'apkpure' | 'google_play' | 'other_stores';
  initialStoreId?: StoreProfileId;
  app: UploadedAppRecord | null;
  metadata: AppMetadataRecord | null;
  permissions: PermissionEntry[];
  assets: AppAssetRecord[];
  securityReport: SecurityReportRecord | null;
  evaluations: StoreEvaluation[];
  submissions: StoreSubmissionRecord[];
  binaryFile: File | null;
  onSaveSubmission: (
    storeId: StoreProfileId,
    status: PublishingStatus,
    publishedUrl: string,
    reviewNotes: string
  ) => Promise<void>;
  onRecordPackagePrepared: (ev: StoreEvaluation) => Promise<void>;
  onOpenUpload: () => void;
}

const OTHER_STORE_IDS: StoreProfileId[] = [
  'samsung_galaxy',
  'amazon_appstore',
  'huawei_appgallery',
  'xiaomi_getapps',
  'oppo_appmarket',
  'vivo_appstore',
  'other',
];

export function StorePublishingView({
  mode,
  initialStoreId,
  app,
  metadata,
  permissions,
  assets,
  securityReport,
  evaluations,
  submissions,
  binaryFile,
  onSaveSubmission,
  onRecordPackagePrepared,
  onOpenUpload,
}: StorePublishingViewProps) {
  const [selectedOtherStore, setSelectedOtherStore] = useState<StoreProfileId>(
    initialStoreId && OTHER_STORE_IDS.includes(initialStoreId)
      ? initialStoreId
      : 'samsung_galaxy'
  );
  const activeStoreId: StoreProfileId =
    mode === 'apkpure'
      ? 'apkpure'
      : mode === 'google_play'
        ? 'google_play'
        : selectedOtherStore;

  const [statusDraft, setStatusDraft] = useState<PublishingStatus>('draft');
  const [urlDraft, setUrlDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const evaluation = evaluations.find((e) => e.storeId === activeStoreId);
  const existingSub = submissions.find(
    (s) => s.uploadId === app?.uploadId && s.storeId === activeStoreId
  );

  useEffect(() => {
    setStatusDraft(existingSub?.publishingStatus || 'draft');
    setUrlDraft(existingSub?.publishedUrl || '');
    setNotesDraft(existingSub?.reviewNotes || '');
    setMessage(null);
  }, [existingSub, activeStoreId, app?.uploadId]);

  if (!app || !evaluation) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <Package className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
          Upload an APK or AAB to prepare store submission packages.
        </p>
        <button
          type="button"
          onClick={onOpenUpload}
          className="mt-4 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          Upload APK/AAB
        </button>
      </div>
    );
  }

  const blocked = isPublishingBlocked(app.securityStatus);
  const profile = STORE_PROFILES.find((s) => s.id === activeStoreId);

  const handleExportZip = async () => {
    setExporting(true);
    setMessage(null);
    try {
      const fullSecReport: DeepSecurityReport | null = securityReport
        ? {
            status: securityReport.status,
            riskScore: securityReport.riskScore,
            blockedFromPublishing: securityReport.blockedFromPublishing,
            summary: securityReport.summary,
            checks: safeJsonParse(securityReport.checksJson, []),
            suspiciousUrls: safeJsonParse(securityReport.suspiciousUrlsJson, []),
            codePatterns: safeJsonParse(securityReport.codePatternsJson, []),
            certificate: safeJsonParse(securityReport.certificateInfoJson, {
              signatureDetected: app.signatureDetected,
              signatureSchemes: app.signatureSchemes,
              metaInfFiles: [],
              issuer: '',
              subject: '',
              serialHint: '',
              certFingerprintSha256: '',
              certAlgorithm: 'Unknown',
              hasV2V3SigningBlock: false,
              notes: [],
            }),
            duplicateConflict: safeJsonParse(securityReport.duplicateConflictJson, {
              hasPackageConflict: false,
              hasDuplicateVersion: false,
              conflictDetails: [],
            }),
            scannedAtIso: new Date().toISOString(),
          }
        : null;

      const blob = await buildStoreSubmissionZip({
        app,
        metadata,
        permissions,
        assets,
        securityReport: fullSecReport,
        evaluation,
        binaryFile,
      });

      const safeSlug = (app.packageName || app.appName || 'app').replace(/[^a-zA-Z0-9._-]/g, '_');
      triggerBlobDownload(blob, `${safeSlug}-${activeStoreId}-v${app.versionCode}.zip`);
      await onRecordPackagePrepared(evaluation);
      setMessage(
        `${evaluation.storeName} ZIP package downloaded with manifest, listing copy, reports, checklist, and prepared graphics.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to generate submission ZIP.');
    } finally {
      setExporting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked && (statusDraft === 'approved' || statusDraft === 'published')) {
      setMessage('Cannot approve or mark published while security status is CRITICAL RISK or SCAN FAILED.');
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await onSaveSubmission(activeStoreId, statusDraft, urlDraft.trim(), notesDraft.trim());
      setMessage('Submission status saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            {mode === 'apkpure'
              ? 'APKPure Publishing Preparation'
              : mode === 'google_play'
                ? 'Google Play Store Publishing'
                : 'Other Android Marketplaces'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Prepares verified submission packages and tracks manual review status honestly — never fakes automatic API publication.
          </p>
        </div>
        <SecurityStatusBadge status={app.securityStatus} />
      </div>

      {/* Store picker for Other Stores mode */}
      {mode === 'other_stores' && (
        <div className="flex flex-wrap gap-2">
          {OTHER_STORE_IDS.map((id) => {
            const sp = STORE_PROFILES.find((s) => s.id === id);
            if (!sp) return null;
            const active = selectedOtherStore === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedOtherStore(id)}
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                {sp.shortName}
              </button>
            );
          })}
        </div>
      )}

      {/* Honest API Integration & Security Notice */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
        <p className="font-semibold text-slate-900 dark:text-white">
          {evaluation.storeName} Submission Channel — Manual Verified Package
        </p>
        <p className="mt-1">{evaluation.apiIntegrationNote}</p>
        {profile?.notes && <p className="mt-1 text-slate-500">{profile.notes}</p>}
      </div>

      {blocked && (
        <div className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/30 dark:text-rose-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Publishing Blocked by Security Gate</p>
            <p className="mt-0.5">
              This package has status <strong>{app.securityStatus}</strong>. Approval and published status updates are blocked in both UI and Firestore rules until issues are fixed and re-scanned.
            </p>
          </div>
        </div>
      )}

      {!evaluation.fileCompatible && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Binary Format Mismatch</p>
            <p className="mt-0.5">
              Uploaded file is <strong>.{app.fileType}</strong>, but {evaluation.storeName} requires{' '}
              <strong>{evaluation.acceptedFormats.map((f) => `.${f}`).join(' or ')}</strong>. Upload the matching build format before submitting.
            </p>
          </div>
        </div>
      )}

      {/* Package Action Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {evaluation.storeName} Readiness: <span className="font-mono tabular-nums">{evaluation.readinessPercent}%</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {evaluation.metCount} met · {evaluation.missingCount} missing required · {evaluation.incompatibleCount} incompatible
            {binaryFile ? ' · Local binary attached for ZIP export' : ' · Metadata & assets included (attach binary at portal)'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            <span>Download {evaluation.shortName} Package (.zip)</span>
          </button>
          <a
            href={evaluation.officialPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span>Open Official Portal</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Submission Tracking Form */}
      <form
        onSubmit={handleSave}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Track Official Submission Status & Published URL
        </h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Publishing Status</span>
            <select
              value={statusDraft}
              onChange={(e) => setStatusDraft(e.target.value as PublishingStatus)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="draft">Draft / Package Prepared</option>
              <option value="pending">Submitted — Pending Store Review</option>
              <option value="approved" disabled={blocked}>Approved</option>
              <option value="rejected">Rejected (Needs Changes)</option>
              <option value="published" disabled={blocked}>Published (Live URL Verified)</option>
              <option value="blocked">Blocked (Security / Policy)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Published {evaluation.shortName} URL
            </span>
            <input
              type="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder={`https://... (${evaluation.shortName} listing link)`}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Submission & Reviewer Notes
            </span>
            <textarea
              rows={2}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="Record submission ticket ID, store feedback, or rejection reason…"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          {message ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {message}
            </span>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Saving…' : 'Save Submission Status'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
