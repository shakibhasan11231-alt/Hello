import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import {
  type FieldSourceTag,
  type PublishingStatus,
  type SecurityScanStatus,
} from '../../publishingTypes';

export function SecurityStatusBadge({ status }: { status: SecurityScanStatus }) {
  if (status === 'SAFE TO REVIEW') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        <span>SAFE TO REVIEW</span>
      </span>
    );
  }
  if (status === 'WARNING') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>WARNING</span>
      </span>
    );
  }
  if (status === 'CRITICAL RISK') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        <span>CRITICAL RISK</span>
      </span>
    );
  }
  if (status === 'SCAN FAILED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
        <ShieldX className="h-3.5 w-3.5 shrink-0" />
        <span>SCAN FAILED</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>PENDING</span>
    </span>
  );
}

export function FieldSourceBadge({ source }: { source: FieldSourceTag }) {
  const styles: Record<FieldSourceTag, { label: string; cls: string }> = {
    verified: {
      label: 'Verified',
      cls: 'text-emerald-700 dark:text-emerald-400',
    },
    generated: {
      label: 'AI Draft',
      cls: 'text-sky-700 dark:text-sky-400',
    },
    manual: {
      label: 'Manual',
      cls: 'text-slate-600 dark:text-slate-300',
    },
    missing: {
      label: 'Missing',
      cls: 'text-rose-600 dark:text-rose-400',
    },
  };
  const cfg = styles[source] || styles.missing;
  return (
    <span className={`font-mono text-[10px] font-semibold uppercase tracking-wider ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function PublishingStatusText({ status }: { status: PublishingStatus }) {
  const map: Record<PublishingStatus, { label: string; cls: string }> = {
    published: { label: 'Published', cls: 'text-emerald-700 dark:text-emerald-400' },
    approved: { label: 'Approved', cls: 'text-emerald-700 dark:text-emerald-400' },
    pending: { label: 'Pending Review', cls: 'text-amber-700 dark:text-amber-400' },
    draft: { label: 'Draft / Prepared', cls: 'text-slate-600 dark:text-slate-300' },
    rejected: { label: 'Rejected', cls: 'text-rose-700 dark:text-rose-400' },
    blocked: { label: 'Blocked (Security)', cls: 'text-rose-700 dark:text-rose-400' },
  };
  const cfg = map[status] || map.draft;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${cfg.cls}`}>
      {(status === 'published' || status === 'approved') && (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      )}
      {(status === 'blocked' || status === 'rejected') && (
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      )}
      <span>{cfg.label}</span>
    </span>
  );
}
