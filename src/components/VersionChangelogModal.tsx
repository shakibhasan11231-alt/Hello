import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  History,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { triggerApkDownload } from '../lib/apkStorage';
import { rollbackAppToVersion } from '../services/firestoreService';
import {
  type AppVersion,
  formatBytes,
  formatDate,
  type PublishedApp,
} from '../types';

interface VersionChangelogModalProps {
  open: boolean;
  app: PublishedApp;
  versions: AppVersion[];
  canRollback: boolean;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function VersionChangelogModal({
  open,
  app,
  versions,
  canRollback,
  onClose,
  onToast,
}: VersionChangelogModalProps) {
  const [confirmVersionId, setConfirmVersionId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const handleDownload = async (ver: AppVersion) => {
    const result = await triggerApkDownload(
      `${app.appId}_${ver.versionCode}`,
      ver.apkFileName,
      ver.apkDownloadUrl
    );
    if (result === 'local') {
      onToast('success', `Downloading ${ver.apkFileName}`);
    } else if (result === 'external') {
      onToast('info', `Opening download link for v${ver.versionName}`);
    } else {
      onToast(
        'info',
        'This APK file is stored locally on the publisher browser. Add a direct APK URL for cross-device download.'
      );
    }
  };

  const handleRollback = async (ver: AppVersion) => {
    setRollingBackId(ver.versionId);
    try {
      const nextCode = await rollbackAppToVersion(app, ver);
      setConfirmVersionId(null);
      onToast(
        'success',
        `Rolled back ${app.appName} to v${ver.versionName} (new live code ${nextCode}).`
      );
      onClose();
    } catch {
      onToast('error', 'Could not roll back to this version.');
    } finally {
      setRollingBackId(null);
    }
  };

  const handleCopySha = async (ver: AppVersion) => {
    if (!ver.apkSha256) return;
    try {
      await navigator.clipboard.writeText(ver.apkSha256);
      setCopiedId(ver.versionId);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 dark:bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="changelog-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 shadow-xl dark:shadow-2xl dark:shadow-black/70 rounded-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <History className="w-4 h-4" />
              Version history &amp; changelog
            </div>
            <h2
              id="changelog-modal-title"
              className="font-display text-lg font-bold text-slate-900 dark:text-white truncate"
            >
              {app.appName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close version history"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {canRollback && (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3.5 py-2.5">
              Rolling back publishes the selected APK as a new live build so visitors with installed copies automatically receive the update.
            </p>
          )}

          {versions.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-500 dark:text-slate-300">
              No archived release records found yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-700/80 border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-950/50">
              {versions.map((ver, idx) => {
                const isCurrent =
                  idx === 0 &&
                  ver.versionCode === app.versionCode &&
                  ver.versionName === app.versionName;
                const isConfirming = confirmVersionId === ver.versionId;
                const isRolling = rollingBackId === ver.versionId;

                return (
                  <article key={ver.versionId} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                            v{ver.versionName} (code {ver.versionCode})
                          </span>
                          {isCurrent && (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              · Current live
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          {formatDate(ver.createdAt)} · {formatBytes(ver.apkSizeBytes)} · {ver.distributionTrack}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleDownload(ver)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600/90 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          APK
                        </button>

                        {canRollback && !isCurrent && (
                          isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isRolling}
                                onClick={() => void handleRollback(ver)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {isRolling && <Loader2 className="w-3 h-3 animate-spin" />}
                                Confirm rollback
                              </button>
                              <button
                                type="button"
                                disabled={isRolling}
                                onClick={() => setConfirmVersionId(null)}
                                className="px-2 py-1.5 text-xs text-slate-500 dark:text-slate-300 hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmVersionId(ver.versionId)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Roll back
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {ver.releaseNotes || 'No release notes recorded for this build.'}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="truncate max-w-full">{ver.apkFileName}</span>
                      {ver.apkSha256 && (
                        <button
                          type="button"
                          onClick={() => void handleCopySha(ver)}
                          className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                        >
                          {copiedId === ver.versionId ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedId === ver.versionId ? 'SHA-256 copied' : `SHA-256 ${ver.apkSha256.slice(0, 12)}...`}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
