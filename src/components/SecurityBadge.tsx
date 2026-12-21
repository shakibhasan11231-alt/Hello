import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import { analyzeAppSecurity, type SecurityReport } from '../lib/securityAnalyzer';
import type { PublishedApp } from '../types';

interface SecurityBadgeProps {
  app: Pick<PublishedApp, 'permissions' | 'apkSha256' | 'targetSdk' | 'minSdk' | 'supportedAbis'>;
  compact?: boolean;
}

function getVerdictStyles(verdict: SecurityReport['verdict']) {
  switch (verdict) {
    case 'verified':
      return {
        text: 'text-emerald-700 dark:text-emerald-300',
        surface: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-700/70',
        Icon: ShieldCheck,
      };
    case 'low-risk':
      return {
        text: 'text-sky-700 dark:text-sky-300',
        surface: 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-700/70',
        Icon: ShieldCheck,
      };
    case 'caution':
      return {
        text: 'text-amber-800 dark:text-amber-300',
        surface: 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-700/70',
        Icon: AlertTriangle,
      };
    case 'high-risk':
      return {
        text: 'text-red-700 dark:text-red-300',
        surface: 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-700/70',
        Icon: ShieldAlert,
      };
    default:
      return {
        text: 'text-slate-700 dark:text-slate-300',
        surface: 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
        Icon: ShieldQuestion,
      };
  }
}

export function SecurityBadge({ app, compact = false }: SecurityBadgeProps) {
  const report = analyzeAppSecurity(app);
  const { text, Icon } = getVerdictStyles(report.verdict);

  if (compact) {
    return (
      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${text}`}>
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span>{report.label}</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${text}`}>
      <Icon className="w-4 h-4 shrink-0" />
      <span>{report.label}</span>
    </span>
  );
}

interface SecurityInspectionPanelProps extends SecurityBadgeProps {
  defaultExpanded?: boolean;
  title?: string;
}

export function SecurityInspectionPanel({
  app,
  defaultExpanded = false,
  title = 'Security analysis',
}: SecurityInspectionPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [levelFilter, setLevelFilter] = useState<'all' | 'high' | 'moderate' | 'normal'>('all');
  const report = analyzeAppSecurity(app);
  const { text, surface, Icon } = getVerdictStyles(report.verdict);
  const totalPerms = Math.max(1, report.highRiskCount + report.moderateRiskCount + report.normalCount);
  const hasPerms = report.findings.length > 0;
  const filteredFindings =
    levelFilter === 'all'
      ? report.findings
      : report.findings.filter((f) => f.level === levelFilter);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
      <div className={`p-4 border-b border-slate-200 dark:border-slate-700/80 ${surface}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${text}`} />
            <div className="space-y-0.5 min-w-0">
              <div className={`font-display text-sm font-bold ${text}`}>
                {title} · {report.label}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                {report.summary}
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
            Risk {report.riskScore}/100
          </span>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {report.checks.map((chk) => (
            <div
              key={chk.label}
              className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-700/60"
            >
              {chk.passed ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {chk.label}
                </div>
                <div className="text-slate-600 dark:text-slate-300 leading-snug">
                  {chk.detail}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Visual Permission Risk Breakdown Bar */}
        {hasPerms && (
          <div className="space-y-2 pt-1">
            <div className="flex h-2 w-full rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800">
              {report.highRiskCount > 0 && (
                <div
                  className="bg-red-500 h-full"
                  style={{ width: `${(report.highRiskCount / totalPerms) * 100}%` }}
                  title={`${report.highRiskCount} high-risk permissions`}
                />
              )}
              {report.moderateRiskCount > 0 && (
                <div
                  className="bg-amber-500 h-full"
                  style={{ width: `${(report.moderateRiskCount / totalPerms) * 100}%` }}
                  title={`${report.moderateRiskCount} moderate permissions`}
                />
              )}
              {report.normalCount > 0 && (
                <div
                  className="bg-emerald-500 h-full"
                  style={{ width: `${(report.normalCount / totalPerms) * 100}%` }}
                  title={`${report.normalCount} normal permissions`}
                />
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-slate-600 dark:text-slate-300 tabular-nums">
            <span className={report.highRiskCount > 0 ? 'font-semibold text-red-700 dark:text-red-300' : ''}>
              {report.highRiskCount} high
            </span>
            <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
            <span className={report.moderateRiskCount > 0 ? 'font-semibold text-amber-700 dark:text-amber-300' : ''}>
              {report.moderateRiskCount} moderate
            </span>
            <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
            <span>{report.normalCount} normal</span>
          </div>
          {hasPerms && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              {expanded ? 'Hide permission breakdown' : 'Inspect permission breakdown'}
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {expanded && hasPerms && (
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-700/70 pt-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-transparent dark:border-slate-700/80">
              {(
                [
                  { id: 'all', label: `All (${report.findings.length})` },
                  { id: 'high', label: `High (${report.highRiskCount})` },
                  { id: 'moderate', label: `Moderate (${report.moderateRiskCount})` },
                  { id: 'normal', label: `Normal (${report.normalCount})` },
                ] as { id: 'all' | 'high' | 'moderate' | 'normal'; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLevelFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    levelFilter === opt.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filteredFindings.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                No {levelFilter}-risk permissions detected in this APK.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-700/70 max-h-64 overflow-y-auto">
                {filteredFindings.map((f) => {
                  const color =
                    f.level === 'high'
                      ? 'text-red-700 dark:text-red-300'
                      : f.level === 'moderate'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-300';
                  return (
                    <li key={f.raw} className="py-2 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className={`font-mono font-semibold truncate ${color}`}>
                          {f.shortName}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">{f.reason}</div>
                      </div>
                      <span className={`font-semibold text-[10px] uppercase tracking-wide shrink-0 ${color}`}>
                        {f.level}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
