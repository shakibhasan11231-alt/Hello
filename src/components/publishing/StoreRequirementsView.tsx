import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  XCircle,
} from 'lucide-react';
import {
  type StoreEvaluation,
  type StoreProfileId,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { FieldSourceBadge } from './SecurityBadgeInline';

interface StoreRequirementsViewProps {
  app: UploadedAppRecord | null;
  evaluations: StoreEvaluation[];
  onPrepareStore: (storeId: StoreProfileId) => void;
  onOpenUpload: () => void;
}

export function StoreRequirementsView({
  app,
  evaluations,
  onPrepareStore,
  onOpenUpload,
}: StoreRequirementsViewProps) {
  const [selectedStoreId, setSelectedStoreId] = useState<StoreProfileId>('apkpure');

  if (!app) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <ClipboardCheck className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
          Upload an APK or AAB to inspect all 9 marketplace requirement checklists.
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

  const activeEval =
    evaluations.find((e) => e.storeId === selectedStoreId) || evaluations[0];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
          Store Requirements Matrix
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Automatic mapping of extracted APK/AAB metadata, graphics, and compliance declarations to each marketplace&apos;s exact format and policy rules.
        </p>
      </div>

      {/* Store Selector Grid */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {evaluations.map((ev) => {
          const isSelected = ev.storeId === activeEval?.storeId;
          return (
            <button
              key={ev.storeId}
              type="button"
              onClick={() => setSelectedStoreId(ev.storeId)}
              className={`rounded-lg border p-3.5 text-left transition ${
                isSelected
                  ? 'border-emerald-600 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/25'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {ev.shortName}
                </p>
                <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                  {ev.readinessPercent}%
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {ev.acceptedFormats.map((f) => f.toUpperCase()).join('/')} ·{' '}
                {ev.fileCompatible ? 'Compatible' : 'Format mismatch'}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${
                    !ev.fileCompatible
                      ? 'bg-rose-500'
                      : ev.readinessPercent >= 85
                        ? 'bg-emerald-600'
                        : 'bg-amber-500'
                  }`}
                  style={{ width: `${ev.readinessPercent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {ev.metCount} met · {ev.missingCount} missing · {ev.incompatibleCount} incompatible
              </p>
            </button>
          );
        })}
      </div>

      {/* Selected Checklist */}
      {activeEval && (
        <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {activeEval.storeName} Checklist
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Accepts {activeEval.acceptedFormats.map((f) => f.toUpperCase()).join(' or ')} · {activeEval.apiIntegrationNote}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={activeEval.officialPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>Official Portal</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => onPrepareStore(activeEval.storeId)}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Open Publishing View
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeEval.checklist.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-xs"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  {item.status === 'met' && (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {item.status === 'missing' && (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  {item.status === 'incompatible' && (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  {item.status === 'warning' && (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {item.section} · {item.label}{' '}
                      {!item.required && (
                        <span className="font-normal text-slate-400">(optional)</span>
                      )}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">{item.note}</p>
                    {item.valuePreview && (
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                        {item.valuePreview}
                      </p>
                    )}
                  </div>
                </div>
                <FieldSourceBadge source={item.source} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
