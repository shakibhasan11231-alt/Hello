import { ExternalLink, ShieldCheck } from 'lucide-react';
import {
  isPublishingBlocked,
  type StoreEvaluation,
  type StoreProfileId,
  type StoreSubmissionRecord,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { PublishingStatusText, SecurityStatusBadge } from './SecurityBadgeInline';

interface PublishingDashboardViewProps {
  uploadedApps: UploadedAppRecord[];
  activeApp: UploadedAppRecord | null;
  evaluations: StoreEvaluation[];
  submissions: StoreSubmissionRecord[];
  onSelectApp: (uploadId: string) => void;
  onAction: (
    action:
      | 'view'
      | 'edit'
      | 'metadata'
      | 'rescan'
      | 'download_zip'
      | 'apkpure'
      | 'google_play'
      | 'other_stores'
      | 'logs',
    storeId?: StoreProfileId,
    uploadId?: string
  ) => void;
}

export function PublishingDashboardView({
  uploadedApps,
  activeApp,
  evaluations,
  submissions,
  onSelectApp,
  onAction,
}: PublishingDashboardViewProps) {
  const uploadedCount = uploadedApps.length;
  const analyzedCount = uploadedApps.filter((a) => a.analysisStatus === 'analyzed').length;
  const safeCount = uploadedApps.filter((a) => a.securityStatus === 'SAFE TO REVIEW').length;
  const blockedCount = uploadedApps.filter((a) => isPublishingBlocked(a.securityStatus)).length;
  const readyStores = evaluations.filter(
    (e) => e.fileCompatible && e.missingCount === 0 && !isPublishingBlocked(activeApp?.securityStatus)
  ).length;
  const missingReqStores = evaluations.filter((e) => e.missingCount > 0 || !e.fileCompatible).length;
  const pendingSubs = submissions.filter((s) => s.publishingStatus === 'pending').length;
  const approvedSubs = submissions.filter((s) => s.publishingStatus === 'approved').length;
  const rejectedSubs = submissions.filter((s) => s.publishingStatus === 'rejected').length;
  const publishedSubs = submissions.filter((s) => s.publishingStatus === 'published').length;

  const kpis = [
    { label: 'Uploaded Apps', value: uploadedCount },
    { label: 'Analyzed Apps', value: analyzedCount },
    { label: 'Safe to Review', value: safeCount },
    { label: 'Blocked (Risk)', value: blockedCount },
    { label: 'Ready Stores', value: readyStores },
    { label: 'Missing Reqs', value: missingReqStores },
    { label: 'Pending Subs', value: pendingSubs },
    { label: 'Approved', value: approvedSubs },
    { label: 'Rejected', value: rejectedSubs },
    { label: 'Published', value: publishedSubs },
  ];

  // Combine active app's 9 store evaluations with saved submissions for the store-wise table
  const rows = activeApp
    ? evaluations.map((ev) => {
        const sub = submissions.find(
          (s) => s.uploadId === activeApp.uploadId && s.storeId === ev.storeId
        );
        return {
          key: `${activeApp.uploadId}-${ev.storeId}`,
          uploadId: activeApp.uploadId,
          appName: activeApp.appName,
          storeId: ev.storeId,
          storeName: ev.shortName,
          file: `${activeApp.fileType.toUpperCase()} (${ev.fileCompatible ? 'OK' : 'Mismatch'})`,
          requirements: `${ev.readinessPercent}% (${ev.missingCount} missing)`,
          security: activeApp.securityStatus,
          publishingStatus: sub?.publishingStatus || (isPublishingBlocked(activeApp.securityStatus) ? 'blocked' : 'draft'),
          publishedUrl: sub?.publishedUrl || '',
        };
      })
    : submissions.map((s) => ({
        key: s.submissionId,
        uploadId: s.uploadId,
        appName: s.appName,
        storeId: s.storeId,
        storeName: s.storeName,
        file: s.fileType.toUpperCase(),
        requirements: `${s.readinessPercent}%`,
        security: s.securityStatus,
        publishingStatus: s.publishingStatus,
        publishedUrl: s.publishedUrl,
      }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Publishing Dashboard
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Central readiness overview across uploaded packages, security verdicts, and all 9 Android marketplaces.
          </p>
        </div>

        {uploadedApps.length > 0 && (
          <select
            value={activeApp?.uploadId || ''}
            onChange={(e) => onSelectApp(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            {uploadedApps.map((a) => (
              <option key={a.uploadId} value={a.uploadId}>
                {a.appName} ({a.fileType.toUpperCase()} v{a.versionName || '—'})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{k.label}</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {k.value}
            </p>
          </div>
        ))}
      </div>

      {/* Quick Actions */}
      {activeApp && (
        <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => onAction('view')}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            View App
          </button>
          <button
            type="button"
            onClick={() => onAction('edit')}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            Edit Details
          </button>
          <button
            type="button"
            onClick={() => onAction('metadata')}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            Generate Metadata
          </button>
          <button
            type="button"
            onClick={() => onAction('rescan')}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            Scan Again
          </button>
          <button
            type="button"
            onClick={() => onAction('apkpure', 'apkpure')}
            className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Prepare for APKPure
          </button>
          <button
            type="button"
            onClick={() => onAction('google_play', 'google_play')}
            className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
          >
            Prepare for Google Play
          </button>
          <button
            type="button"
            onClick={() => onAction('other_stores')}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            Other Stores
          </button>
          <button
            type="button"
            onClick={() => onAction('logs')}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            View Logs
          </button>
        </div>
      )}

      {/* Store-wise Status Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Store-Wise Publishing Status
          </h3>
        </div>
        {rows.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            <ShieldCheck className="mx-auto mb-2 h-6 w-6 text-slate-400" />
            Upload an APK or AAB file to populate marketplace readiness rows.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60">
                <tr>
                  <th className="px-4 py-2.5">App Name</th>
                  <th className="px-4 py-2.5">Store</th>
                  <th className="px-4 py-2.5">File</th>
                  <th className="px-4 py-2.5">Requirements</th>
                  <th className="px-4 py-2.5">Security</th>
                  <th className="px-4 py-2.5">Publishing Status</th>
                  <th className="px-4 py-2.5">Published URL</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {r.appName}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.storeName}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {r.file}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                      {r.requirements}
                    </td>
                    <td className="px-4 py-3">
                      <SecurityStatusBadge status={r.security} />
                    </td>
                    <td className="px-4 py-3">
                      <PublishingStatusText status={r.publishingStatus} />
                    </td>
                    <td className="px-4 py-3">
                      {r.publishedUrl ? (
                        <a
                          href={r.publishedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          <span>Listing</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onAction(
                            r.storeId === 'apkpure'
                              ? 'apkpure'
                              : r.storeId === 'google_play'
                                ? 'google_play'
                                : 'other_stores',
                            r.storeId,
                            r.uploadId
                          )
                        }
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Prepare / Track
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
