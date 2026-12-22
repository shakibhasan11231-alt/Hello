import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  Loader2,
  ShieldAlert,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {
  type PipelineStepState,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { formatBytes } from '../../types';
import { SecurityStatusBadge } from './SecurityBadgeInline';

interface UploadAnalyzePanelProps {
  isRunning: boolean;
  progressPercent: number;
  pipelineSteps: PipelineStepState[];
  errorMessage: string | null;
  uploadedApps: UploadedAppRecord[];
  activeUploadId: string;
  onSelectFile: (file: File) => void;
  onSelectApp: (uploadId: string) => void;
  onOpenSection: (section: 'analyzer' | 'security' | 'metadata' | 'dashboard') => void;
}

export function UploadAnalyzePanel({
  isRunning,
  progressPercent,
  pipelineSteps,
  errorMessage,
  uploadedApps,
  activeUploadId,
  onSelectFile,
  onSelectApp,
  onOpenSection,
}: UploadAnalyzePanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    onSelectFile(file);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Upload APK or AAB
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Upload an Android package once. Play Nova automatically extracts manifest details, scans security, evaluates 9 marketplace checklists, and prepares submission packages.
        </p>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFilePicked(e.dataTransfer.files?.[0]);
        }}
        onClick={() => !isRunning && inputRef.current?.click()}
        className={`cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition ${
          dragging
            ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/20'
            : 'border-slate-300 bg-slate-50/60 hover:border-emerald-500/70 dark:border-slate-700 dark:bg-slate-900/40'
        } ${isRunning ? 'pointer-events-none opacity-75' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".apk,.aab,application/vnd.android.package-archive,application/octet-stream"
          className="hidden"
          onChange={(e) => {
            handleFilePicked(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-slate-200 bg-white text-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-400">
          {isRunning ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            <UploadCloud className="h-6 w-6" />
          )}
        </div>
        <p className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
          {isRunning
            ? `Running automated analysis pipeline (${progressPercent}%)…`
            : 'Drop an .apk or .aab file here, or click to browse'}
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Supports large APK & AAB binaries · SHA-256 checksum & static archive scan run locally in your browser before saving metadata
        </p>
      </div>

      {errorMessage && (
        <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Automation Pipeline Progress */}
      {pipelineSteps.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Automation Center Workflow
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                14-step intake, validation, security scan, and multi-store package preparation
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {progressPercent}%
            </span>
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
            />
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {pipelineSteps.map((st) => (
              <div
                key={st.step}
                className="flex items-start gap-2.5 rounded border border-slate-100 px-3 py-2 dark:border-slate-800"
              >
                <span className="mt-0.5 shrink-0">
                  {st.status === 'completed' && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {st.status === 'running' && (
                    <Loader2 className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />
                  )}
                  {st.status === 'warning' && (
                    <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  )}
                  {(st.status === 'blocked' || st.status === 'failed') && (
                    <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  )}
                  {(st.status === 'pending' || st.status === 'manual') && (
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 font-mono text-[9px] text-slate-500 dark:border-slate-600">
                      {st.step}
                    </span>
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {st.step}. {st.label}
                  </p>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {st.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {!isRunning && activeUploadId && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onOpenSection('analyzer')}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                Open Analyzer
              </button>
              <button
                type="button"
                onClick={() => onOpenSection('security')}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Review Security Report
              </button>
              <button
                type="button"
                onClick={() => onOpenSection('metadata')}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Generate Metadata
              </button>
              <button
                type="button"
                onClick={() => onOpenSection('dashboard')}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Publishing Dashboard
              </button>
            </div>
          )}
        </div>
      )}

      {/* Existing Uploaded Packages */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Analyzed Packages ({uploadedApps.length})
          </h3>
        </div>
        {uploadedApps.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No APK or AAB packages uploaded yet. Drop a file above to begin.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {uploadedApps.map((app) => {
              const selected = app.uploadId === activeUploadId;
              return (
                <button
                  key={app.uploadId}
                  type="button"
                  onClick={() => onSelectApp(app.uploadId)}
                  className={`flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition ${
                    selected
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/20'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {app.iconDataUrl ? (
                      <img
                        src={app.iconDataUrl}
                        alt={app.appName}
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800">
                        <FileArchive className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {app.appName}
                      </p>
                      <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {app.packageName || 'missing package'} · {app.fileType.toUpperCase()} · v{app.versionName || '—'} ({app.versionCode}) · {formatBytes(app.fileSizeBytes)}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <SecurityStatusBadge status={app.securityStatus} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
