import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FileArchive,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  safeJsonParse,
  type AppAnalysisDetails,
  type FieldSourceTag,
  type PermissionEntry,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { formatBytes } from '../../types';
import { FieldSourceBadge, SecurityStatusBadge } from './SecurityBadgeInline';

interface AnalyzerViewProps {
  app: UploadedAppRecord | null;
  permissions: PermissionEntry[];
  onSaveEdits: (patch: {
    appName: string;
    appLabel: string;
    packageName: string;
    versionName: string;
    versionCode: number;
    minSdk: number;
    targetSdk: number;
  }) => Promise<void>;
  onOpenUpload: () => void;
}

export function AnalyzerView({
  app,
  permissions,
  onSaveEdits,
  onOpenUpload,
}: AnalyzerViewProps) {
  const [appName, setAppName] = useState('');
  const [appLabel, setAppLabel] = useState('');
  const [packageName, setPackageName] = useState('');
  const [versionName, setVersionName] = useState('');
  const [versionCode, setVersionCode] = useState(1);
  const [minSdk, setMinSdk] = useState(0);
  const [targetSdk, setTargetSdk] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedSha, setCopiedSha] = useState(false);

  useEffect(() => {
    if (!app) return;
    setAppName(app.appName);
    setAppLabel(app.appLabel);
    setPackageName(app.packageName);
    setVersionName(app.versionName);
    setVersionCode(app.versionCode);
    setMinSdk(app.minSdk);
    setTargetSdk(app.targetSdk);
  }, [app]);

  if (!app) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <FileArchive className="mx-auto h-8 w-8 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
          No Package Selected
        </h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Upload an APK or AAB file to inspect its extracted manifest, permissions, components, SDKs, and signature.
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

  const details = safeJsonParse<AppAnalysisDetails>(app.analysisDetailsJson, {
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    applicationMetadata: [],
    sdkInfo: [],
    certificate: {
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
    },
    nativeLibraries: [],
    embeddedAssets: [],
    extractionNotes: [],
    manifestFormat: 'unavailable',
    bundleConfigPresent: false,
    uncompressedTotalBytes: 0,
    compressionRatio: 0,
    suspiciousUrls: [],
    codePatterns: [],
    nestedExecutables: [],
  });
  const sources = safeJsonParse<Record<string, FieldSourceTag>>(app.fieldSourcesJson, {});

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveEdits({
        appName: appName.trim() || app.appName,
        appLabel: appLabel.trim(),
        packageName: packageName.trim(),
        versionName: versionName.trim(),
        versionCode: Math.max(1, Number(versionCode) || 1),
        minSdk: Math.max(0, Math.min(100, Number(minSdk) || 0)),
        targetSdk: Math.max(0, Math.min(100, Number(targetSdk) || 0)),
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4 min-w-0">
          {app.iconDataUrl ? (
            <img
              src={app.iconDataUrl}
              alt={app.appName}
              className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 font-display text-xl font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800">
              {app.appName.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-bold text-slate-900 dark:text-white">
              {app.appName}
            </h2>
            <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
              {app.fileType.toUpperCase()} · {app.fileName} · {formatBytes(app.fileSizeBytes)} · {app.dexCount} DEX · {app.entryCount} entries
            </p>
          </div>
        </div>
        <SecurityStatusBadge status={app.securityStatus} />
      </div>

      {/* Editable Manifest Fields */}
      <form
        onSubmit={handleSave}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Extracted Application Identity
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manifest format: <span className="font-mono uppercase">{details.manifestFormat}</span> · Review or adjust any field that could not be read automatically.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {savedToast ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            <span>{savedToast ? 'Saved' : saving ? 'Saving…' : 'Save Changes'}</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>App Name</span>
              <FieldSourceBadge source={sources.appName || 'manual'} />
            </span>
            <input
              type="text"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>App Label (manifest)</span>
              <FieldSourceBadge source={sources.appLabel || 'missing'} />
            </span>
            <input
              type="text"
              value={appLabel}
              onChange={(e) => setAppLabel(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Package Name</span>
              <FieldSourceBadge source={sources.packageName || 'missing'} />
            </span>
            <input
              type="text"
              value={packageName}
              onChange={(e) => setPackageName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Version Name</span>
              <FieldSourceBadge source={sources.versionName || 'missing'} />
            </span>
            <input
              type="text"
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Version Code</span>
              <FieldSourceBadge source={sources.versionCode || 'missing'} />
            </span>
            <input
              type="number"
              min={1}
              value={versionCode}
              onChange={(e) => setVersionCode(Number(e.target.value))}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Min SDK</span>
              <input
                type="number"
                min={0}
                max={100}
                value={minSdk}
                onChange={(e) => setMinSdk(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Target SDK</span>
              <input
                type="number"
                min={0}
                max={100}
                value={targetSdk}
                onChange={(e) => setTargetSdk(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
          </div>
        </div>

        {/* SHA-256 Digest */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              SHA-256 Hash
            </span>
            <span className="block truncate font-mono text-xs text-slate-800 dark:text-slate-200">
              {app.sha256 || 'Not computed'}
            </span>
          </div>
          {app.sha256 && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(app.sha256);
                setCopiedSha(true);
                setTimeout(() => setCopiedSha(false), 1800);
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedSha ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copiedSha ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>
      </form>

      {/* Signature & Certificate + Architectures / SDKs */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Signature & Certificate Info
            </h3>
          </div>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Signed</dt>
              <dd className="font-semibold text-slate-800 dark:text-slate-100">
                {details.certificate.signatureDetected ? 'Yes' : 'Not detected'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Schemes</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-100">
                {details.certificate.signatureSchemes.join(', ') || 'None'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Algorithm</dt>
              <dd className="font-mono text-slate-800 dark:text-slate-100">
                {details.certificate.certAlgorithm || 'Unknown'}
              </dd>
            </div>
            {details.certificate.issuer && (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Certificate Hint</dt>
                <dd className="truncate text-right text-slate-800 dark:text-slate-100">
                  {details.certificate.issuer}
                </dd>
              </div>
            )}
            {details.certificate.certFingerprintSha256 && (
              <div>
                <dt className="text-slate-500">Cert SHA-256</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {details.certificate.certFingerprintSha256}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Architectures & Detected SDKs
          </h3>
          <div className="mt-3 space-y-3 text-xs">
            <div>
              <p className="text-slate-500">Supported ABIs</p>
              <p className="mt-0.5 font-mono text-slate-900 dark:text-slate-100">
                {app.supportedAbis.join(' · ') || 'universal'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Detected SDKs / Libraries ({app.sdkInfo.length})</p>
              <p className="mt-0.5 text-slate-900 dark:text-slate-100">
                {app.sdkInfo.length > 0 ? app.sdkInfo.join(' · ') : 'No common SDK signatures identified'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Archive Stats</p>
              <p className="mt-0.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                Native libs: {details.nativeLibraries.length} · Assets: {details.embeddedAssets.length} · Ratio: {details.compressionRatio || 0}x
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Permissions */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Android Permissions ({permissions.length})
          </h3>
        </div>
        {permissions.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-500">No uses-permission entries extracted from manifest.</p>
        ) : (
          <div className="max-h-80 overflow-auto divide-y divide-slate-100 dark:divide-slate-800">
            {permissions.map((p) => (
              <div key={p.raw} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-slate-900 dark:text-white">{p.shortName}</p>
                  <p className="text-slate-500 dark:text-slate-400">{p.reason}</p>
                </div>
                <span
                  className={`font-mono text-[10px] font-bold uppercase ${
                    p.level === 'high'
                      ? 'text-rose-600 dark:text-rose-400'
                      : p.level === 'moderate'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {p.level}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Components & Application Metadata */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Activities ({details.activities.length}) & Services ({details.services.length})
          </h3>
          <div className="mt-3 max-h-56 space-y-1.5 overflow-auto font-mono text-[11px] text-slate-700 dark:text-slate-300">
            {details.activities.map((a) => (
              <div key={`a-${a}`} className="truncate">
                <span className="mr-2 text-emerald-600 dark:text-emerald-400">ACT</span>
                {a}
              </div>
            ))}
            {details.services.map((s) => (
              <div key={`s-${s}`} className="truncate">
                <span className="mr-2 text-sky-600 dark:text-sky-400">SVC</span>
                {s}
              </div>
            ))}
            {details.activities.length === 0 && details.services.length === 0 && (
              <p className="font-sans text-xs text-slate-500">
                No activity or service declarations extracted.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Application Meta-Data ({details.applicationMetadata.length})
          </h3>
          <div className="mt-3 max-h-56 space-y-1.5 overflow-auto font-mono text-[11px] text-slate-700 dark:text-slate-300">
            {details.applicationMetadata.map((m, idx) => (
              <div key={`${m.name}-${idx}`} className="truncate">
                <span className="font-semibold text-slate-900 dark:text-white">{m.name}</span>
                {m.value ? ` = ${m.value}` : ''}
              </div>
            ))}
            {details.applicationMetadata.length === 0 && (
              <p className="font-sans text-xs text-slate-500">
                No &lt;meta-data&gt; entries extracted from manifest.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
