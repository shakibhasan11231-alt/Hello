import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Wand2,
  Wrench,
} from 'lucide-react';
import type { ContentRating, DistributionTrack } from '../types';

export type AiIssueSeverity = 'critical' | 'warning' | 'info';

export interface AiPrePublishIssue {
  field: string;
  severity: AiIssueSeverity;
  problem: string;
  fixApplied: string;
  autoFixable: boolean;
}

export interface AiFixedFields {
  appName: string;
  packageName: string;
  versionName: string;
  shortDescription: string;
  fullDescription: string;
  category: string;
  contentRating: ContentRating;
  distributionTrack: DistributionTrack;
  distributionRegions: string;
  releaseNotes: string;
  isKidsFriendly: boolean;
}

export interface AiPrePublishReviewResponse {
  readinessScore: number;
  summary: string;
  issues: AiPrePublishIssue[];
  fixedFields: AiFixedFields;
}

export interface PrePublishDraftInput extends AiFixedFields {
  mode: 'create' | 'edit';
  focusUpdate: boolean;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  apkFileName: string;
  apkSizeBytes: number;
  apkSha256: string;
  apkDownloadUrl: string;
  supportedAbis: string[];
  permissions: string[];
  developerName: string;
  screenshotCount: number;
  hasIcon: boolean;
}

interface FieldDiff {
  key: keyof AiFixedFields;
  label: string;
  before: string;
  after: string;
}

interface AiPrePublishDoctorProps {
  draft: PrePublishDraftInput;
  disabled?: boolean;
  onApplyFixes: (fixed: AiFixedFields, appliedCount: number) => void;
}

const FIELD_LABELS: Record<keyof AiFixedFields, string> = {
  appName: 'App name',
  packageName: 'Package ID',
  versionName: 'Version name',
  shortDescription: 'Short description',
  fullDescription: 'Full description',
  category: 'Category',
  contentRating: 'Content rating',
  distributionTrack: 'Distribution track',
  distributionRegions: 'Distribution regions',
  releaseNotes: 'Release notes',
  isKidsFriendly: 'Kids & Family',
};

function formatFieldVal(val: string | boolean): string {
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  return val.trim() ? val.trim() : '(empty)';
}

function computeDiffs(before: AiFixedFields, after: AiFixedFields): FieldDiff[] {
  const keys = Object.keys(FIELD_LABELS) as Array<keyof AiFixedFields>;
  const diffs: FieldDiff[] = [];
  for (const key of keys) {
    const b = before[key];
    const a = after[key];
    if (typeof b === 'boolean' || typeof a === 'boolean') {
      if (Boolean(b) !== Boolean(a)) {
        diffs.push({
          key,
          label: FIELD_LABELS[key],
          before: formatFieldVal(Boolean(b)),
          after: formatFieldVal(Boolean(a)),
        });
      }
    } else if (String(b ?? '').trim() !== String(a ?? '').trim()) {
      diffs.push({
        key,
        label: FIELD_LABELS[key],
        before: formatFieldVal(String(b ?? '')),
        after: formatFieldVal(String(a ?? '')),
      });
    }
  }
  return diffs;
}

function extractSnapshot(draft: PrePublishDraftInput): AiFixedFields {
  return {
    appName: draft.appName,
    packageName: draft.packageName,
    versionName: draft.versionName,
    shortDescription: draft.shortDescription,
    fullDescription: draft.fullDescription,
    category: draft.category,
    contentRating: draft.contentRating,
    distributionTrack: draft.distributionTrack,
    distributionRegions: draft.distributionRegions,
    releaseNotes: draft.releaseNotes,
    isKidsFriendly: draft.isKidsFriendly,
  };
}

export function AiPrePublishDoctor({
  draft,
  disabled = false,
  onApplyFixes,
}: AiPrePublishDoctorProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [result, setResult] = useState<AiPrePublishReviewResponse | null>(null);
  const [autoApply, setAutoApply] = useState(true);
  const [previousSnapshot, setPreviousSnapshot] = useState<AiFixedFields | null>(null);
  const [pendingDiffs, setPendingDiffs] = useState<FieldDiff[]>([]);
  const [fixesApplied, setFixesApplied] = useState(false);
  const [showDiffs, setShowDiffs] = useState(false);

  const canScan = Boolean(
    draft.appName.trim() || draft.apkFileName.trim() || draft.packageName.trim()
  );

  const handleRunCheck = async () => {
    if (!canScan) {
      setErrorMsg('Upload an APK file or enter an app name first.');
      return;
    }

    const beforeSnap = extractSnapshot(draft);
    setLoading(true);
    setErrorMsg('');
    setStatusNote('');

    try {
      const response = await fetch('/api/ai/review-and-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });

      const payload = (await response.json().catch(() => ({}))) as
        | (AiPrePublishReviewResponse & { error?: string })
        | { error?: string };

      if (!response.ok || !('fixedFields' in payload)) {
        const msg =
          'error' in payload && typeof payload.error === 'string'
            ? payload.error
            : 'Could not complete AI pre-publish check.';
        setErrorMsg(msg);
        return;
      }

      const diffs = computeDiffs(beforeSnap, payload.fixedFields);
      setResult(payload);
      setPendingDiffs(diffs);

      if (autoApply && diffs.length > 0) {
        setPreviousSnapshot(beforeSnap);
        onApplyFixes(payload.fixedFields, diffs.length);
        setFixesApplied(true);
        setShowDiffs(true);
        setStatusNote(`AI fixed ${diffs.length} listing ${diffs.length === 1 ? 'issue' : 'issues'} automatically.`);
      } else {
        setPreviousSnapshot(beforeSnap);
        setFixesApplied(false);
        setShowDiffs(diffs.length > 0);
        if (diffs.length === 0) {
          setStatusNote('AI review complete — your listing looks clean.');
        }
      }
    } catch {
      setErrorMsg('Network error reaching AI pre-publish checker. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleManualApply = () => {
    if (!result) return;
    const beforeSnap = extractSnapshot(draft);
    const diffs = computeDiffs(beforeSnap, result.fixedFields);
    if (diffs.length === 0) return;
    setPreviousSnapshot(beforeSnap);
    setPendingDiffs(diffs);
    onApplyFixes(result.fixedFields, diffs.length);
    setFixesApplied(true);
    setStatusNote(`Applied ${diffs.length} AI ${diffs.length === 1 ? 'fix' : 'fixes'}.`);
  };

  const handleUndo = () => {
    if (!previousSnapshot) return;
    onApplyFixes(previousSnapshot, 0);
    setFixesApplied(false);
    setStatusNote('Reverted AI fixes back to your previous draft.');
  };

  const autoIssues = result?.issues.filter((i) => i.autoFixable) ?? [];
  const manualIssues = result?.issues.filter((i) => !i.autoFixable) ?? [];
  const score = result?.readinessScore ?? 0;
  const scoreBarClass =
    score >= 80
      ? 'bg-emerald-600 dark:bg-emerald-500'
      : score >= 55
        ? 'bg-amber-500'
        : 'bg-red-500';
  const scoreTextClass =
    score >= 80
      ? 'text-emerald-700 dark:text-emerald-400'
      : score >= 55
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-red-700 dark:text-red-400';

  const renderSeverityIcon = (severity: AiIssueSeverity) => {
    if (severity === 'critical') {
      return <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />;
    }
    if (severity === 'warning') {
      return <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />;
    }
    return <Info className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />;
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              AI Pre-Publish Doctor &amp; Auto-Fix
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Finds missing or weak metadata, package ID errors, rating mismatches, and APK risks — then fixes listing issues automatically before you publish.
          </p>
        </div>

        <button
          type="button"
          disabled={disabled || loading || !canScan}
          onClick={() => void handleRunCheck()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Checking &amp; fixing...
            </>
          ) : (
            <>
              <Wand2 className="w-3.5 h-3.5" />
              {result ? 'Re-scan & Auto-Fix' : 'Scan & Auto-Fix with AI'}
            </>
          )}
        </button>
      </div>

      <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={autoApply}
          onChange={(e) => setAutoApply(e.target.checked)}
          className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-600"
        />
        Automatically apply safe listing fixes right after scanning
      </label>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusNote && !errorMsg && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}

      {result && (
        <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 space-y-4">
          {/* Readiness Bar & Summary */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Pre-fix readiness
                </span>
                <span className={`font-display text-lg font-bold tabular-nums ${scoreTextClass}`}>
                  {score}/100
                </span>
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                {autoIssues.length} auto-fixable · {manualIssues.length} manual APK
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${scoreBarClass}`}
                style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
              />
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {result.summary}
            </p>
          </div>

          {/* Action Bar for Apply / Undo / Toggle Diff */}
          {pendingDiffs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {fixesApplied
                    ? `Applied ${pendingDiffs.length} ${pendingDiffs.length === 1 ? 'fix' : 'fixes'} to your form below.`
                    : `${pendingDiffs.length} ${pendingDiffs.length === 1 ? 'improvement' : 'improvements'} ready to apply.`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDiffs((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:underline cursor-pointer"
                >
                  {showDiffs ? 'Hide changes' : 'View changes'}
                  {showDiffs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {fixesApplied && previousSnapshot ? (
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Undo fixes
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleManualApply}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Apply all fixes
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Field Before / After Diffs */}
          {showDiffs && pendingDiffs.length > 0 && (
            <div className="divide-y divide-slate-200 dark:divide-slate-700/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
              {pendingDiffs.map((diff) => (
                <div key={diff.key} className="p-3 bg-slate-50/70 dark:bg-slate-950/60 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    {diff.label}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] leading-snug">
                    <div className="text-slate-500 dark:text-slate-400 break-words">
                      <span className="font-medium text-slate-600 dark:text-slate-300">Before: </span>
                      <span className="line-through opacity-80">
                        {diff.before.length > 160 ? `${diff.before.slice(0, 160)}...` : diff.before}
                      </span>
                    </div>
                    <div className="text-emerald-800 dark:text-emerald-300 break-words">
                      <span className="font-medium">After: </span>
                      <span>
                        {diff.after.length > 220 ? `${diff.after.slice(0, 220)}...` : diff.after}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Issues Breakdown */}
          {result.issues.length > 0 ? (
            <div className="space-y-3">
              {autoIssues.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Listing problems {fixesApplied ? 'fixed' : 'with AI fix ready'}
                  </div>
                  <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {autoIssues.map((issue, idx) => (
                      <li key={`auto_${idx}`} className="py-2 flex items-start gap-2.5 text-xs">
                        {renderSeverityIcon(issue.severity)}
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-slate-900 dark:text-slate-100">
                            <span className="font-semibold">{issue.field}: </span>
                            <span>{issue.problem}</span>
                          </div>
                          {issue.fixApplied && (
                            <div className="text-emerald-700 dark:text-emerald-400">
                              Fix: {issue.fixApplied}
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {manualIssues.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <Wrench className="w-3 h-3" />
                    Requires APK rebuild or asset upload
                  </div>
                  <ul className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {manualIssues.map((issue, idx) => (
                      <li key={`manual_${idx}`} className="py-2 flex items-start gap-2.5 text-xs">
                        {renderSeverityIcon(issue.severity)}
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-slate-900 dark:text-slate-100">
                            <span className="font-semibold">{issue.field}: </span>
                            <span>{issue.problem}</span>
                          </div>
                          {issue.fixApplied && (
                            <div className="text-slate-600 dark:text-slate-400">
                              Recommended: {issue.fixApplied}
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>No problems detected — your app listing is ready to publish.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
