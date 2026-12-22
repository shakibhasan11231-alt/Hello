import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  ShieldX,
} from 'lucide-react';
import {
  safeJsonParse,
  type CodePatternFinding,
  type DuplicateConflictInfo,
  type SecurityCheckResult,
  type SecurityReportRecord,
  type SuspiciousUrlFinding,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { SecurityStatusBadge } from './SecurityBadgeInline';

interface SecurityScannerViewProps {
  app: UploadedAppRecord | null;
  report: SecurityReportRecord | null;
  onRescan: () => Promise<void>;
  scanning: boolean;
  onOpenUpload: () => void;
}

export function SecurityScannerView({
  app,
  report,
  onRescan,
  scanning,
  onOpenUpload,
}: SecurityScannerViewProps) {
  if (!app) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <ShieldAlert className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
          Select or upload an APK/AAB to view its security scan report.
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

  const checks = safeJsonParse<SecurityCheckResult[]>(report?.checksJson, []);
  const urls = safeJsonParse<SuspiciousUrlFinding[]>(report?.suspiciousUrlsJson, []);
  const patterns = safeJsonParse<CodePatternFinding[]>(report?.codePatternsJson, []);
  const dup = safeJsonParse<DuplicateConflictInfo>(report?.duplicateConflictJson, {
    hasPackageConflict: false,
    hasDuplicateVersion: false,
    conflictDetails: [],
  });

  const blocked = Boolean(report?.blockedFromPublishing || app.securityStatus === 'CRITICAL RISK' || app.securityStatus === 'SCAN FAILED');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Security Scanner
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Real static inspection of archive integrity, signatures, permissions, code patterns, URLs, conflicts, and Android compatibility.
          </p>
        </div>
        <button
          type="button"
          disabled={scanning}
          onClick={() => void onRescan()}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>{scanning ? 'Scanning…' : 'Scan Again'}</span>
        </button>
      </div>

      {!report ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          No completed security scan report is recorded yet. Play Nova never marks files safe without an actual scan result — click <strong>Scan Again</strong> to inspect this package.
        </div>
      ) : (
        <>
          {/* Summary Card */}
          <div
            className={`rounded-lg border p-5 ${
              blocked
                ? 'border-rose-300 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/25'
                : report.status === 'WARNING'
                  ? 'border-amber-300 bg-amber-50/70 dark:border-amber-900/70 dark:bg-amber-950/25'
                  : 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/70 dark:bg-emerald-950/25'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <SecurityStatusBadge status={report.status} />
                <p className="mt-2 text-sm text-slate-800 dark:text-slate-100">{report.summary}</p>
                {blocked && (
                  <p className="mt-1 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    Publishing and submission approval are blocked until critical findings are resolved and re-scanned.
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Risk Score
                </p>
                <p className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {report.riskScore}
                  <span className="text-sm font-normal text-slate-500">/100</span>
                </p>
              </div>
            </div>
          </div>

          {/* Checks Table */}
          <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Security Check Breakdown ({checks.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {checks.map((c) => (
                <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-xs">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {c.status === 'pass' && (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    {c.status === 'warning' && (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    {c.status === 'critical' && (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    )}
                    {c.status === 'failed' && (
                      <ShieldX className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {c.category} · {c.label}
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400">{c.detail}</p>
                      {c.evidence && (
                        <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                          {c.evidence}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-bold uppercase ${
                      c.status === 'pass'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : c.status === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Code Patterns & Suspicious URLs */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Suspicious Code Patterns ({patterns.length})
              </h3>
              {patterns.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">None detected in scanned DEX/asset entries.</p>
              ) : (
                <div className="mt-3 max-h-60 space-y-2 overflow-auto text-xs">
                  {patterns.map((p, i) => (
                    <div key={`${p.pattern}-${i}`} className="border-b border-slate-100 pb-2 dark:border-slate-800">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        <span
                          className={
                            p.severity === 'critical'
                              ? 'mr-2 font-mono text-[10px] uppercase text-rose-600'
                              : 'mr-2 font-mono text-[10px] uppercase text-amber-600'
                          }
                        >
                          {p.severity}
                        </span>
                        {p.pattern}
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">{p.detail}</p>
                      <p className="font-mono text-[10px] text-slate-500">{p.sourceFile}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Embedded URLs ({urls.length})
              </h3>
              {urls.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No external URLs flagged in scanned entries.</p>
              ) : (
                <div className="mt-3 max-h-60 space-y-2 overflow-auto text-xs">
                  {urls.map((u, i) => (
                    <div key={`${u.url}-${i}`} className="border-b border-slate-100 pb-2 dark:border-slate-800">
                      <p className="break-all font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                        {u.url}
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">
                        <span
                          className={
                            u.severity === 'critical'
                              ? 'mr-1.5 font-mono text-[10px] uppercase text-rose-600'
                              : u.severity === 'warning'
                                ? 'mr-1.5 font-mono text-[10px] uppercase text-amber-600'
                                : 'mr-1.5 font-mono text-[10px] uppercase text-slate-500'
                          }
                        >
                          {u.severity}
                        </span>
                        {u.reason} · {u.sourceFile}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Duplicate & Conflict */}
          {dup.conflictDetails.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200">
              <p className="font-semibold">Package / Version Conflict Notices</p>
              <ul className="mt-1 list-disc pl-5 space-y-0.5">
                {dup.conflictDetails.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
