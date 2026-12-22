import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  History,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  type PublishingHistoryRecord,
  type PublishingJobRecord,
} from '../../publishingTypes';
import { formatDate } from '../../types';

interface PublishingHistoryViewProps {
  jobs: PublishingJobRecord[];
  history: PublishingHistoryRecord[];
  onRetryPipeline: (uploadId: string) => void;
}

export function PublishingHistoryView({
  jobs,
  history,
  onRetryPipeline,
}: PublishingHistoryViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Publishing History & Automation Logs
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Review background automation pipeline runs, retry failed jobs, and audit every store preparation event.
        </p>
      </div>

      {/* Automation Jobs */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Automation Jobs ({jobs.length})
          </h3>
        </div>
        {jobs.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            No automation jobs recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {jobs.map((job) => (
              <div key={job.jobId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {job.status === 'completed' && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    {(job.status === 'failed' || job.status === 'blocked') && (
                      <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
                    )}
                    {(job.status === 'running' || job.status === 'queued') && (
                      <Clock className="h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {job.jobType}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      {job.status} · {job.progressPercent}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    {job.currentStep} · {formatDate(job.updatedAt)}
                  </p>
                  {job.errorLog && (
                    <p className="mt-1 rounded bg-rose-50 px-2 py-1 font-mono text-[11px] text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                      {job.errorLog}
                    </p>
                  )}
                </div>
                {(job.status === 'failed' || job.status === 'blocked') && (
                  <button
                    type="button"
                    onClick={() => onRetryPipeline(job.uploadId)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry Scan
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit History */}
      <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <History className="h-4 w-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Audit Log ({history.length})
          </h3>
        </div>
        {history.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            No history events logged yet.
          </p>
        ) : (
          <div className="max-h-96 divide-y divide-slate-100 overflow-auto dark:divide-slate-800">
            {history.map((entry) => (
              <div key={entry.historyId} className="flex items-start justify-between gap-3 px-5 py-2.5 text-xs">
                <div className="flex min-w-0 items-start gap-2">
                  {entry.status === 'warning' && (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  )}
                  {entry.status === 'error' && (
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                  )}
                  {entry.status === 'success' && (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  )}
                  {entry.status === 'info' && (
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {entry.action}{' '}
                      <span className="font-mono text-[10px] font-normal text-slate-400">
                        ({entry.storeId})
                      </span>
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">{entry.detail}</p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {formatDate(entry.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
