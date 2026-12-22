import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  FileSearch,
  FileText,
  History,
  Image as ImageIcon,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { runDeepSecurityScan, type ExistingPackageRef } from '../../lib/deepSecurityScanner';
import { analyzePackageFile } from '../../lib/packageAnalyzer';
import {
  DEFAULT_DATA_SAFETY,
  PUBLISHING_CENTER_SECTIONS,
  safeJsonParse,
  type AppAssetRecord,
  type AppMetadataRecord,
  type DeepPackageAnalysisResult,
  type PermissionEntry,
  type PipelineStepState,
  type PublishingCenterSection,
  type PublishingHistoryRecord,
  type PublishingJobRecord,
  type SecurityReportRecord,
  type UploadedAppRecord,
} from '../../publishingTypes';
import {
  createPublishingVersion,
  deleteAppAsset,
  fetchAllExistingPackagesForDeveloper,
  fetchAppPermissions,
  logPublishingHistory,
  makeId,
  saveAppAsset,
  saveAppMetadata,
  saveAppPermissions,
  savePublishingJob,
  saveSecurityReport,
  saveUploadedApp,
  subscribeAppAssetsByOwner,
  subscribeAppMetadataByOwner,
  subscribePublishingHistoryByOwner,
  subscribePublishingJobsByOwner,
  subscribeSecurityReportsByOwner,
  subscribeUploadedApps,
} from '../../services/publishingService';
import { type PublishedApp, type UserProfile } from '../../types';
import { AnalyzerView } from './AnalyzerView';
import { AssetGeneratorView } from './AssetGeneratorView';
import { MetadataGeneratorView } from './MetadataGeneratorView';
import { PublishingHistoryView } from './PublishingHistoryView';
import { SecurityScannerView } from './SecurityScannerView';
import { UploadAnalyzePanel } from './UploadAnalyzePanel';

interface PublishingCenterProps {
  profile: UserProfile;
  publishedApps: PublishedApp[];
  isAdminMode?: boolean;
  initialSection?: PublishingCenterSection['id'];
}

const SECTION_ICONS: Record<PublishingCenterSection['id'], typeof UploadCloud> = {
  upload: UploadCloud,
  analyzer: FileSearch,
  security: ShieldCheck,
  metadata: FileText,
  assets: ImageIcon,
  history: History,
};

function createInitialPipelineSteps(): PipelineStepState[] {
  return [
    { step: 1, label: 'Upload APK/AAB', status: 'pending', detail: 'Waiting for file' },
    { step: 2, label: 'Validate file', status: 'pending', detail: 'Extension & archive check' },
    { step: 3, label: 'Extract app metadata', status: 'pending', detail: 'Manifest & resources' },
    { step: 4, label: 'Analyze application', status: 'pending', detail: 'Components, ABIs, SDKs, certs' },
    { step: 5, label: 'Run security scan', status: 'pending', detail: 'Static malware & conflict checks' },
    { step: 6, label: 'Initialize listing metadata', status: 'pending', detail: 'Prepare editable listing record' },
    { step: 7, label: 'Prepare graphics checklist', status: 'pending', detail: 'Icon & banner verification' },
    { step: 8, label: 'Ready for PlayNova review', status: 'manual', detail: 'Review before publishing on PlayNova' },
  ];
}

export function PublishingCenter({
  profile,
  publishedApps,
  isAdminMode = false,
  initialSection = 'upload',
}: PublishingCenterProps) {
  const [section, setSection] = useState<PublishingCenterSection['id']>(initialSection);

  const [uploadedApps, setUploadedApps] = useState<UploadedAppRecord[]>([]);
  const [metadataMap, setMetadataMap] = useState<Record<string, AppMetadataRecord>>({});
  const [assetsList, setAssetsList] = useState<AppAssetRecord[]>([]);
  const [securityReports, setSecurityReports] = useState<SecurityReportRecord[]>([]);
  const [jobs, setJobs] = useState<PublishingJobRecord[]>([]);
  const [history, setHistory] = useState<PublishingHistoryRecord[]>([]);

  const [activeUploadId, setActiveUploadId] = useState<string>('');
  const [activePermissions, setActivePermissions] = useState<PermissionEntry[]>([]);
  const [localFilesById, setLocalFilesById] = useState<Record<string, File>>({});

  const [pipelineRunning, setPipelineRunning] = useState(false);
  const [pipelineProgress, setPipelineProgress] = useState(0);
  const [pipelineSteps, setPipelineSteps] = useState<PipelineStepState[]>([]);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Real-time Firestore subscriptions scoped to developer (or all for admin)
  useEffect(() => {
    if (!profile.uid) return;
    const unsubs = [
      subscribeUploadedApps(profile.uid, isAdminMode, (items) => {
        setUploadedApps(items);
        setActiveUploadId((prev) => prev || items[0]?.uploadId || '');
      }),
      subscribeAppMetadataByOwner(profile.uid, isAdminMode, setMetadataMap),
      subscribeAppAssetsByOwner(profile.uid, isAdminMode, setAssetsList),
      subscribeSecurityReportsByOwner(profile.uid, isAdminMode, setSecurityReports),
      subscribePublishingJobsByOwner(profile.uid, isAdminMode, setJobs),
      subscribePublishingHistoryByOwner(profile.uid, isAdminMode, setHistory),
    ];
    return () => unsubs.forEach((u) => u());
  }, [profile.uid, isAdminMode]);

  const activeApp = useMemo(
    () => uploadedApps.find((a) => a.uploadId === activeUploadId) || uploadedApps[0] || null,
    [uploadedApps, activeUploadId]
  );

  const activeMetadata = activeApp ? metadataMap[activeApp.uploadId] || null : null;
  const activeAssets = useMemo(
    () => (activeApp ? assetsList.filter((a) => a.uploadId === activeApp.uploadId) : []),
    [assetsList, activeApp]
  );
  const activeSecurityReport = useMemo(
    () => (activeApp ? securityReports.find((r) => r.uploadId === activeApp.uploadId) || null : null),
    [securityReports, activeApp]
  );

  useEffect(() => {
    if (!activeApp) {
      setActivePermissions([]);
      return;
    }
    void fetchAppPermissions(activeApp.uploadId).then((rec) => {
      if (rec) {
        setActivePermissions(safeJsonParse<PermissionEntry[]>(rec.permissionsJson, []));
      } else {
        setActivePermissions([]);
      }
    });
  }, [activeApp?.uploadId]);

  const runAutomationPipeline = async (file: File) => {
    if (!/\.(apk|aab)$/i.test(file.name)) {
      setPipelineError('Please select a valid Android .apk or .aab file.');
      return;
    }

    setPipelineError(null);
    setPipelineRunning(true);
    setPipelineProgress(5);
    const steps = createInitialPipelineSteps();
    const setStep = (
      num: number,
      status: PipelineStepState['status'],
      detail: string,
      progress?: number
    ) => {
      const idx = steps.findIndex((s) => s.step === num);
      if (idx >= 0) steps[idx] = { ...steps[idx], status, detail };
      setPipelineSteps([...steps]);
      if (progress !== undefined) setPipelineProgress(progress);
    };

    const uploadId = makeId('upl');
    const jobId = makeId('job');
    setLocalFilesById((prev) => ({ ...prev, [uploadId]: file }));

    try {
      setStep(1, 'completed', `${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`, 8);
      setStep(2, 'running', 'Validating archive format…', 14);

      await savePublishingJob({
        jobId,
        uploadId,
        developerId: profile.uid,
        jobType: 'APK/AAB Auto-Analysis Pipeline',
        status: 'running',
        progressPercent: 14,
        currentStep: 'Extracting manifest and analyzing package',
        stepsJson: JSON.stringify(steps),
        errorLog: '',
        retryCount: 0,
      });

      const analysis: DeepPackageAnalysisResult = await analyzePackageFile(file);
      if (!analysis.archiveReadable) {
        setStep(2, 'failed', analysis.parseError || 'Corrupted archive', 25);
        setStep(5, 'blocked', 'Security scan failed due to unreadable archive', 100);
      } else {
        setStep(2, 'completed', `Valid ${analysis.fileType.toUpperCase()} (${analysis.entryCount} entries)`, 22);
        setStep(3, 'completed', `${analysis.packageName || 'package missing'} · v${analysis.versionName || '—'}`, 35);
        setStep(
          4,
          'completed',
          `${analysis.details.activities.length} activities · ${analysis.permissions.length} perms · ${analysis.details.sdkInfo.length} SDKs`,
          48
        );
      }

      // Duplicate & conflict detection against existing records
      setStep(5, 'running', 'Scanning integrity, signatures, URLs & conflicts…', 56);
      const existingUploads = await fetchAllExistingPackagesForDeveloper(profile.uid);
      const existingRefs: ExistingPackageRef[] = [
        ...existingUploads.map((u) => ({
          id: u.uploadId,
          packageName: u.packageName,
          versionCode: u.versionCode,
          versionName: u.versionName,
          sha256: u.sha256,
          source: 'uploaded_apps' as const,
        })),
        ...publishedApps.map((p) => ({
          id: p.appId,
          packageName: p.packageName,
          versionCode: p.versionCode,
          versionName: p.versionName,
          sha256: p.apkSha256,
          source: 'published_apps' as const,
        })),
      ];

      const secReport = runDeepSecurityScan(analysis, existingRefs);
      setStep(
        5,
        secReport.blockedFromPublishing
          ? 'blocked'
          : secReport.status === 'WARNING'
            ? 'warning'
            : 'completed',
        `${secReport.status} (risk ${secReport.riskScore}/100)`,
        66
      );

      // Persist uploaded_apps
      const certSummary = analysis.details.certificate.signatureDetected
        ? `${analysis.details.certificate.signatureSchemes.join(', ')} · ${analysis.details.certificate.certAlgorithm}`
        : 'Unsigned package';

      const appRecord: Omit<UploadedAppRecord, 'createdAt' | 'updatedAt'> = {
        uploadId,
        developerId: profile.uid,
        linkedAppId: '',
        fileType: analysis.fileType,
        fileName: analysis.fileName,
        fileSizeBytes: analysis.fileSizeBytes,
        sha256: analysis.sha256,
        appName: analysis.appName,
        appLabel: analysis.appLabel,
        packageName: analysis.packageName,
        versionName: analysis.versionName,
        versionCode: analysis.versionCode,
        minSdk: analysis.minSdk,
        targetSdk: analysis.targetSdk,
        supportedAbis: analysis.supportedAbis,
        activitiesCount: analysis.details.activities.length,
        servicesCount: analysis.details.services.length,
        permissionsCount: analysis.permissions.length,
        dexCount: analysis.dexCount,
        entryCount: analysis.entryCount,
        signatureDetected: analysis.details.certificate.signatureDetected,
        signatureSchemes: analysis.details.certificate.signatureSchemes,
        certSummary,
        iconDataUrl: analysis.iconDataUrl,
        securityStatus: secReport.status,
        analysisStatus: analysis.archiveReadable ? 'analyzed' : 'failed',
        workflowStage: secReport.blockedFromPublishing ? 'blocked_security' : 'ready_for_review',
        sdkInfo: analysis.details.sdkInfo,
        fieldSourcesJson: JSON.stringify(analysis.fieldSources),
        analysisDetailsJson: JSON.stringify(analysis.details),
      };
      await saveUploadedApp(appRecord, false);
      setActiveUploadId(uploadId);

      await createPublishingVersion({
        versionRecordId: makeId('ver'),
        uploadId,
        developerId: profile.uid,
        packageName: analysis.packageName,
        fileType: analysis.fileType,
        fileName: analysis.fileName,
        fileSizeBytes: analysis.fileSizeBytes,
        sha256: analysis.sha256,
        versionName: analysis.versionName,
        versionCode: analysis.versionCode,
        releaseNotes: '',
        whatsNew: '',
        securityStatus: secReport.status,
      });

      await saveAppPermissions({
        uploadId,
        developerId: profile.uid,
        permissionsJson: JSON.stringify(analysis.permissions),
        totalCount: analysis.permissions.length,
        highRiskCount: analysis.permissions.filter((p) => p.level === 'high').length,
        moderateRiskCount: analysis.permissions.filter((p) => p.level === 'moderate').length,
      });
      setActivePermissions(analysis.permissions);

      await saveSecurityReport({
        reportId: makeId('sec'),
        uploadId,
        developerId: profile.uid,
        status: secReport.status,
        riskScore: secReport.riskScore,
        blockedFromPublishing: secReport.blockedFromPublishing,
        summary: secReport.summary,
        checksJson: JSON.stringify(secReport.checks),
        suspiciousUrlsJson: JSON.stringify(secReport.suspiciousUrls),
        codePatternsJson: JSON.stringify(secReport.codePatterns),
        certificateInfoJson: JSON.stringify(secReport.certificate),
        duplicateConflictJson: JSON.stringify(secReport.duplicateConflict),
      });

      // Step 6: Create baseline metadata record (never fabricating legal declarations)
      setStep(6, 'running', 'Initializing store listing metadata…', 74);
      const baseMeta: Omit<AppMetadataRecord, 'createdAt' | 'updatedAt'> = {
        uploadId,
        developerId: profile.uid,
        appTitle: analysis.appName,
        shortDescription: '',
        fullDescription: '',
        category: 'Tools',
        developerName: profile.studioName || profile.displayName || '',
        developerEmail: profile.supportEmail || profile.email || '',
        officialWebsite: profile.website || '',
        supportUrl: '',
        privacyPolicyUrl: '',
        appLanguage: 'English',
        countryAvailability: 'Global',
        releaseNotes: '',
        whatsNew: '',
        contentRating: 'Everyone',
        adsDeclaration: 'unknown',
        dataSafetyJson: JSON.stringify(DEFAULT_DATA_SAFETY),
        privacyInfo: '',
        permissionsExplanation: '',
        targetAudience: '',
        ageRestrictions: '',
        appAccessInstructions: '',
        copyrightInfo: '',
        fieldSourcesJson: JSON.stringify({
          appTitle: analysis.appLabel ? 'verified' : 'manual',
          developerName: profile.studioName || profile.displayName ? 'manual' : 'missing',
          developerEmail: profile.supportEmail || profile.email ? 'manual' : 'missing',
          officialWebsite: profile.website ? 'manual' : 'missing',
          privacyPolicyUrl: 'missing',
          shortDescription: 'missing',
          fullDescription: 'missing',
        }),
      };
      await saveAppMetadata(baseMeta);
      setStep(6, 'completed', 'Metadata record ready to edit', 82);

      // Step 7: Graphics checklist
      setStep(
        7,
        analysis.iconDataUrl ? 'completed' : 'warning',
        analysis.iconDataUrl ? 'App icon extracted; add screenshots & banner' : 'Icon missing; upload via Asset Generator',
        92
      );

      // Step 8: Ready for PlayNova review
      setStep(
        8,
        secReport.blockedFromPublishing ? 'blocked' : 'completed',
        secReport.blockedFromPublishing
          ? 'Blocked due to security scan verdict'
          : 'Ready to review and publish on PlayNova',
        100
      );

      await savePublishingJob(
        {
          jobId,
          uploadId,
          developerId: profile.uid,
          jobType: 'APK/AAB Auto-Analysis Pipeline',
          status: secReport.blockedFromPublishing ? 'blocked' : 'completed',
          progressPercent: 100,
          currentStep: secReport.blockedFromPublishing
            ? `Blocked: ${secReport.status}`
            : 'Analysis complete — ready for review',
          stepsJson: JSON.stringify(steps),
          errorLog: secReport.blockedFromPublishing ? secReport.summary : '',
          retryCount: 0,
        },
        true
      );

      await logPublishingHistory({
        uploadId,
        developerId: profile.uid,
        storeId: 'playnova',
        action: 'Package Analyzed & Scanned',
        actorEmail: profile.email || '',
        status: secReport.blockedFromPublishing ? 'error' : secReport.status === 'WARNING' ? 'warning' : 'success',
        detail: `${analysis.fileName} (${analysis.fileType.toUpperCase()}) -> ${secReport.status} (risk ${secReport.riskScore}/100)`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Automation pipeline failed.';
      setPipelineError(msg);
      await savePublishingJob(
        {
          jobId,
          uploadId,
          developerId: profile.uid,
          jobType: 'APK/AAB Auto-Analysis Pipeline',
          status: 'failed',
          progressPercent: pipelineProgress,
          currentStep: 'Pipeline failed',
          stepsJson: JSON.stringify(steps),
          errorLog: msg,
          retryCount: 0,
        },
        true
      ).catch(() => {});
    } finally {
      setPipelineRunning(false);
    }
  };

  const handleRescan = async () => {
    if (!activeApp) return;
    setScanning(true);
    try {
      const localFile = localFilesById[activeApp.uploadId];
      let analysis: DeepPackageAnalysisResult;
      if (localFile) {
        analysis = await analyzePackageFile(localFile);
      } else {
        // Re-evaluate against latest database conflicts & saved extracted details
        const details = safeJsonParse(activeApp.analysisDetailsJson, {
          activities: [],
          services: [],
          receivers: [],
          providers: [],
          applicationMetadata: [],
          sdkInfo: activeApp.sdkInfo,
          certificate: {
            signatureDetected: activeApp.signatureDetected,
            signatureSchemes: activeApp.signatureSchemes,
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
          manifestFormat: 'unavailable' as const,
          bundleConfigPresent: false,
          uncompressedTotalBytes: 0,
          compressionRatio: 0,
          suspiciousUrls: [],
          codePatterns: [],
          nestedExecutables: [],
        });
        analysis = {
          fileType: activeApp.fileType,
          fileName: activeApp.fileName,
          fileSizeBytes: activeApp.fileSizeBytes,
          sha256: activeApp.sha256,
          appName: activeApp.appName,
          appLabel: activeApp.appLabel,
          packageName: activeApp.packageName,
          versionName: activeApp.versionName,
          versionCode: activeApp.versionCode,
          minSdk: activeApp.minSdk,
          targetSdk: activeApp.targetSdk,
          supportedAbis: activeApp.supportedAbis,
          permissions: activePermissions,
          dexCount: activeApp.dexCount,
          entryCount: activeApp.entryCount,
          iconDataUrl: activeApp.iconDataUrl,
          fieldSources: safeJsonParse(activeApp.fieldSourcesJson, {}),
          details,
          archiveReadable: activeApp.analysisStatus !== 'failed',
        };
      }

      const existingUploads = await fetchAllExistingPackagesForDeveloper(activeApp.developerId);
      const refs: ExistingPackageRef[] = [
        ...existingUploads
          .filter((u) => u.uploadId !== activeApp.uploadId)
          .map((u) => ({
            id: u.uploadId,
            packageName: u.packageName,
            versionCode: u.versionCode,
            versionName: u.versionName,
            sha256: u.sha256,
            source: 'uploaded_apps' as const,
          })),
        ...publishedApps.map((p) => ({
          id: p.appId,
          packageName: p.packageName,
          versionCode: p.versionCode,
          versionName: p.versionName,
          sha256: p.apkSha256,
          source: 'published_apps' as const,
        })),
      ];

      const secReport = runDeepSecurityScan(analysis, refs);
      await saveSecurityReport({
        reportId: makeId('sec'),
        uploadId: activeApp.uploadId,
        developerId: activeApp.developerId,
        status: secReport.status,
        riskScore: secReport.riskScore,
        blockedFromPublishing: secReport.blockedFromPublishing,
        summary: secReport.summary,
        checksJson: JSON.stringify(secReport.checks),
        suspiciousUrlsJson: JSON.stringify(secReport.suspiciousUrls),
        codePatternsJson: JSON.stringify(secReport.codePatterns),
        certificateInfoJson: JSON.stringify(secReport.certificate),
        duplicateConflictJson: JSON.stringify(secReport.duplicateConflict),
      });
      await saveUploadedApp(
        {
          ...activeApp,
          securityStatus: secReport.status,
          workflowStage: secReport.blockedFromPublishing ? 'blocked_security' : 'ready_for_review',
        },
        true
      );
      await logPublishingHistory({
        uploadId: activeApp.uploadId,
        developerId: activeApp.developerId,
        storeId: 'playnova',
        action: 'Security Re-Scan',
        actorEmail: profile.email || '',
        status: secReport.blockedFromPublishing ? 'error' : secReport.status === 'WARNING' ? 'warning' : 'success',
        detail: `Re-scanned ${activeApp.fileName}: ${secReport.status} (risk ${secReport.riskScore}/100)`,
      });
    } finally {
      setScanning(false);
    }
  };

  const handleSaveAnalyzerEdits = async (patch: {
    appName: string;
    appLabel: string;
    packageName: string;
    versionName: string;
    versionCode: number;
    minSdk: number;
    targetSdk: number;
  }) => {
    if (!activeApp) return;
    await saveUploadedApp({ ...activeApp, ...patch }, true);
    await logPublishingHistory({
      uploadId: activeApp.uploadId,
      developerId: activeApp.developerId,
      storeId: 'playnova',
      action: 'Updated Analyzed App Info',
      actorEmail: profile.email || '',
      status: 'info',
      detail: `Updated ${patch.appName} (${patch.packageName} v${patch.versionName})`,
    });
  };

  const handleSaveMetadata = async (
    data: Omit<AppMetadataRecord, 'createdAt' | 'updatedAt'>
  ) => {
    await saveAppMetadata(data);
    await logPublishingHistory({
      uploadId: data.uploadId,
      developerId: data.developerId,
      storeId: 'playnova',
      action: 'Saved Listing Metadata',
      actorEmail: profile.email || '',
      status: 'success',
      detail: `Updated metadata & compliance fields for ${data.appTitle}.`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            PLAY NOVA PUBLISHING CENTER
          </p>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            APK/AAB Analyzer & Asset Tools
          </h1>
        </div>
        {pipelineRunning && (
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <Activity className="h-4 w-4 animate-pulse" />
            <span>Pipeline Running · {pipelineProgress}%</span>
          </div>
        )}
      </div>

      {/* Responsive Workspace Shell: Sidebar on desktop, scrollable nav bar on mobile/tablet */}
      <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <nav
          aria-label="Play Nova Publishing Center"
          className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {PUBLISHING_CENTER_SECTIONS.map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="min-w-0">
          {section === 'upload' && (
            <UploadAnalyzePanel
              isRunning={pipelineRunning}
              progressPercent={pipelineProgress}
              pipelineSteps={pipelineSteps}
              errorMessage={pipelineError}
              uploadedApps={uploadedApps}
              activeUploadId={activeApp?.uploadId || ''}
              onSelectFile={(file) => void runAutomationPipeline(file)}
              onSelectApp={(id) => setActiveUploadId(id)}
              onOpenSection={(target) => setSection(target)}
            />
          )}

          {section === 'analyzer' && (
            <AnalyzerView
              app={activeApp}
              permissions={activePermissions}
              onSaveEdits={handleSaveAnalyzerEdits}
              onOpenUpload={() => setSection('upload')}
            />
          )}

          {section === 'security' && (
            <SecurityScannerView
              app={activeApp}
              report={activeSecurityReport}
              onRescan={handleRescan}
              scanning={scanning}
              onOpenUpload={() => setSection('upload')}
            />
          )}

          {section === 'metadata' && (
            <MetadataGeneratorView
              app={activeApp}
              metadata={activeMetadata}
              permissions={activePermissions}
              defaultDeveloperName={profile.studioName || profile.displayName || ''}
              defaultDeveloperEmail={profile.supportEmail || profile.email || ''}
              defaultWebsite={profile.website || ''}
              onSaveMetadata={handleSaveMetadata}
              onOpenUpload={() => setSection('upload')}
            />
          )}

          {section === 'assets' && (
            <AssetGeneratorView
              app={activeApp}
              metadata={activeMetadata}
              assets={activeAssets}
              onSaveAsset={saveAppAsset}
              onDeleteAsset={deleteAppAsset}
              onOpenUpload={() => setSection('upload')}
            />
          )}

          {section === 'history' && (
            <PublishingHistoryView
              jobs={jobs}
              history={history}
              onRetryPipeline={(uploadId) => {
                setActiveUploadId(uploadId);
                setSection('security');
                void handleRescan();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
