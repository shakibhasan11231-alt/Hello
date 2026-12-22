import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  type AppAssetRecord,
  type AppMetadataRecord,
  type AppPermissionsRecord,
  type DeveloperProfileExtended,
  type PublishingAppVersionRecord,
  type PublishingHistoryRecord,
  type PublishingJobRecord,
  type PublishingPackageRecord,
  type SecurityReportRecord,
  type StoreRequirementRecord,
  type StoreSubmissionRecord,
  type UploadedAppRecord,
} from '../publishingTypes';
import { clampString, sanitizeId } from '../types';

function clampJson(val: unknown, maxLen: number): string {
  const s = typeof val === 'string' ? val : JSON.stringify(val ?? {});
  return s.length <= maxLen ? s : s.slice(0, maxLen);
}

function getTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const t = new Date(val).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

function sortByFieldDesc<T>(items: T[], field: keyof T): T[] {
  return [...items].sort((a, b) => getTimeMs(b[field]) - getTimeMs(a[field]));
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`).slice(0, 120);
}

// ---- uploaded_apps ----
export async function saveUploadedApp(
  record: Omit<UploadedAppRecord, 'createdAt' | 'updatedAt'>,
  isUpdate = false
): Promise<void> {
  const ref = doc(db, 'uploaded_apps', record.uploadId);
  const payload = {
    uploadId: sanitizeId(record.uploadId),
    developerId: sanitizeId(record.developerId),
    linkedAppId: clampString(record.linkedAppId, 128),
    fileType: record.fileType === 'aab' ? 'aab' : 'apk',
    fileName: clampString(record.fileName, 240) || 'package.apk',
    fileSizeBytes: Math.max(0, Math.round(record.fileSizeBytes || 0)),
    sha256: clampString(record.sha256, 80),
    appName: clampString(record.appName, 120),
    appLabel: clampString(record.appLabel, 120),
    packageName: clampString(record.packageName, 180),
    versionName: clampString(record.versionName, 60),
    versionCode: Math.max(0, Math.round(record.versionCode || 0)),
    minSdk: Math.min(100, Math.max(0, Math.round(record.minSdk || 0))),
    targetSdk: Math.min(100, Math.max(0, Math.round(record.targetSdk || 0))),
    supportedAbis: (record.supportedAbis || []).slice(0, 16).map((a) => clampString(a, 40)),
    activitiesCount: Math.max(0, Math.round(record.activitiesCount || 0)),
    servicesCount: Math.max(0, Math.round(record.servicesCount || 0)),
    permissionsCount: Math.max(0, Math.round(record.permissionsCount || 0)),
    dexCount: Math.max(0, Math.round(record.dexCount || 0)),
    entryCount: Math.max(0, Math.round(record.entryCount || 0)),
    signatureDetected: Boolean(record.signatureDetected),
    signatureSchemes: (record.signatureSchemes || []).slice(0, 8).map((s) => clampString(s, 30)),
    certSummary: clampString(record.certSummary, 600),
    iconDataUrl: (record.iconDataUrl || '').slice(0, 140000),
    securityStatus: record.securityStatus,
    analysisStatus: record.analysisStatus,
    workflowStage: clampString(record.workflowStage, 80),
    sdkInfo: (record.sdkInfo || []).slice(0, 40).map((s) => clampString(s, 60)),
    fieldSourcesJson: clampJson(record.fieldSourcesJson, 6000),
    analysisDetailsJson: clampJson(record.analysisDetailsJson, 200000),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isUpdate) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `uploaded_apps/${record.uploadId}`);
  }
}

export function subscribeUploadedApps(
  developerId: string,
  isAdminMode: boolean,
  onData: (apps: UploadedAppRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'uploaded_apps'))
    : query(collection(db, 'uploaded_apps'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as UploadedAppRecord);
      onData(sortByFieldDesc(list, 'updatedAt'));
    },
    (err) => {
      console.error('subscribeUploadedApps error:', err);
      onError?.(err);
    }
  );
}

export async function deleteUploadedApp(uploadId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'uploaded_apps', uploadId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `uploaded_apps/${uploadId}`);
  }
}

// ---- app_versions ----
export async function createPublishingVersion(
  record: Omit<PublishingAppVersionRecord, 'createdAt'>
): Promise<void> {
  const id = sanitizeId(record.versionRecordId);
  try {
    await setDoc(doc(db, 'app_versions', id), {
      versionRecordId: id,
      uploadId: sanitizeId(record.uploadId),
      developerId: sanitizeId(record.developerId),
      packageName: clampString(record.packageName, 180),
      fileType: record.fileType === 'aab' ? 'aab' : 'apk',
      fileName: clampString(record.fileName, 240),
      fileSizeBytes: Math.max(0, Math.round(record.fileSizeBytes || 0)),
      sha256: clampString(record.sha256, 80),
      versionName: clampString(record.versionName, 60),
      versionCode: Math.max(0, Math.round(record.versionCode || 0)),
      releaseNotes: clampString(record.releaseNotes, 2000),
      whatsNew: clampString(record.whatsNew, 2000),
      securityStatus: record.securityStatus,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `app_versions/${id}`);
  }
}

// ---- app_metadata ----
export async function saveAppMetadata(
  record: Omit<AppMetadataRecord, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(record.uploadId);
  const ref = doc(db, 'app_metadata', id);
  const base = {
    uploadId: id,
    developerId: sanitizeId(record.developerId),
    appTitle: clampString(record.appTitle, 120),
    shortDescription: clampString(record.shortDescription, 200),
    fullDescription: clampString(record.fullDescription, 5000),
    category: clampString(record.category, 60),
    developerName: clampString(record.developerName, 100),
    developerEmail: clampString(record.developerEmail, 160),
    officialWebsite: clampString(record.officialWebsite, 400),
    supportUrl: clampString(record.supportUrl, 400),
    privacyPolicyUrl: clampString(record.privacyPolicyUrl, 400),
    appLanguage: clampString(record.appLanguage, 60),
    countryAvailability: clampString(record.countryAvailability, 400),
    releaseNotes: clampString(record.releaseNotes, 2000),
    whatsNew: clampString(record.whatsNew, 2000),
    contentRating: clampString(record.contentRating, 60),
    adsDeclaration: record.adsDeclaration,
    dataSafetyJson: clampJson(record.dataSafetyJson, 8000),
    privacyInfo: clampString(record.privacyInfo, 2000),
    permissionsExplanation: clampString(record.permissionsExplanation, 3000),
    targetAudience: clampString(record.targetAudience, 160),
    ageRestrictions: clampString(record.ageRestrictions, 120),
    appAccessInstructions: clampString(record.appAccessInstructions, 1500),
    copyrightInfo: clampString(record.copyrightInfo, 300),
    fieldSourcesJson: clampJson(record.fieldSourcesJson, 8000),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `app_metadata/${id}`);
  }
}

export function subscribeAppMetadataByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (map: Record<string, AppMetadataRecord>) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'app_metadata'))
    : query(collection(db, 'app_metadata'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, AppMetadataRecord> = {};
      snap.docs.forEach((d) => {
        const item = d.data() as AppMetadataRecord;
        map[item.uploadId] = item;
      });
      onData(map);
    },
    (err) => console.error('subscribeAppMetadata error:', err)
  );
}

// ---- app_permissions ----
export async function saveAppPermissions(
  record: Omit<AppPermissionsRecord, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(record.uploadId);
  const ref = doc(db, 'app_permissions', id);
  const base = {
    uploadId: id,
    developerId: sanitizeId(record.developerId),
    permissionsJson: clampJson(record.permissionsJson, 80000),
    totalCount: Math.max(0, Math.round(record.totalCount || 0)),
    highRiskCount: Math.max(0, Math.round(record.highRiskCount || 0)),
    moderateRiskCount: Math.max(0, Math.round(record.moderateRiskCount || 0)),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `app_permissions/${id}`);
  }
}

export async function fetchAppPermissions(uploadId: string): Promise<AppPermissionsRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'app_permissions', sanitizeId(uploadId)));
    return snap.exists() ? (snap.data() as AppPermissionsRecord) : null;
  } catch {
    return null;
  }
}

// ---- app_assets ----
export async function saveAppAsset(
  record: Omit<AppAssetRecord, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(record.assetId);
  const ref = doc(db, 'app_assets', id);
  const base = {
    assetId: id,
    uploadId: sanitizeId(record.uploadId),
    developerId: sanitizeId(record.developerId),
    assetType: record.assetType,
    storeId: clampString(record.storeId, 40) || 'all',
    label: clampString(record.label, 120),
    width: Math.min(8192, Math.max(1, Math.round(record.width || 1))),
    height: Math.min(8192, Math.max(1, Math.round(record.height || 1))),
    mimeType: clampString(record.mimeType, 40) || 'image/png',
    source: record.source,
    imageDataUrl: (record.imageDataUrl || '').slice(0, 260000),
    sizeBytes: Math.max(0, Math.round(record.sizeBytes || 0)),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `app_assets/${id}`);
  }
}

export function subscribeAppAssetsByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (assets: AppAssetRecord[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'app_assets'))
    : query(collection(db, 'app_assets'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as AppAssetRecord);
      onData(sortByFieldDesc(list, 'updatedAt'));
    },
    (err) => console.error('subscribeAppAssets error:', err)
  );
}

export async function deleteAppAsset(assetId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'app_assets', assetId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `app_assets/${assetId}`);
  }
}

// ---- security_reports ----
export async function saveSecurityReport(
  record: Omit<SecurityReportRecord, 'scannedAt'>
): Promise<void> {
  const id = sanitizeId(record.reportId);
  try {
    await setDoc(doc(db, 'security_reports', id), {
      reportId: id,
      uploadId: sanitizeId(record.uploadId),
      developerId: sanitizeId(record.developerId),
      status: record.status,
      riskScore: Math.min(100, Math.max(0, Math.round(record.riskScore || 0))),
      blockedFromPublishing: Boolean(record.blockedFromPublishing),
      summary: clampString(record.summary, 1000),
      checksJson: clampJson(record.checksJson, 80000),
      suspiciousUrlsJson: clampJson(record.suspiciousUrlsJson, 25000),
      codePatternsJson: clampJson(record.codePatternsJson, 35000),
      certificateInfoJson: clampJson(record.certificateInfoJson, 12000),
      duplicateConflictJson: clampJson(record.duplicateConflictJson, 6000),
      scannedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `security_reports/${id}`);
  }
}

export function subscribeSecurityReportsByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (reports: SecurityReportRecord[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'security_reports'))
    : query(collection(db, 'security_reports'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SecurityReportRecord);
      onData(sortByFieldDesc(list, 'scannedAt'));
    },
    (err) => console.error('subscribeSecurityReports error:', err)
  );
}

// ---- store_requirements ----
export async function saveStoreRequirement(
  record: Omit<StoreRequirementRecord, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(record.reqId);
  const ref = doc(db, 'store_requirements', id);
  const base = {
    reqId: id,
    uploadId: sanitizeId(record.uploadId),
    developerId: sanitizeId(record.developerId),
    storeId: clampString(record.storeId, 40),
    storeName: clampString(record.storeName, 80),
    readinessPercent: Math.min(100, Math.max(0, Math.round(record.readinessPercent || 0))),
    acceptedFormats: (record.acceptedFormats || []).slice(0, 5),
    fileCompatible: Boolean(record.fileCompatible),
    metCount: Math.max(0, Math.round(record.metCount || 0)),
    missingCount: Math.max(0, Math.round(record.missingCount || 0)),
    incompatibleCount: Math.max(0, Math.round(record.incompatibleCount || 0)),
    checklistJson: clampJson(record.checklistJson, 50000),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `store_requirements/${id}`);
  }
}

// ---- publishing_packages ----
export async function savePublishingPackage(
  record: Omit<PublishingPackageRecord, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(record.packageId);
  const ref = doc(db, 'publishing_packages', id);
  const base = {
    packageId: id,
    uploadId: sanitizeId(record.uploadId),
    developerId: sanitizeId(record.developerId),
    storeId: clampString(record.storeId, 40),
    storeName: clampString(record.storeName, 80),
    fileType: record.fileType === 'aab' ? 'aab' : 'apk',
    readinessPercent: Math.min(100, Math.max(0, Math.round(record.readinessPercent || 0))),
    missingCount: Math.max(0, Math.round(record.missingCount || 0)),
    securityStatus: record.securityStatus,
    packageStatus: record.packageStatus,
    officialPortalUrl: clampString(record.officialPortalUrl, 400),
    manifestSummaryJson: clampJson(record.manifestSummaryJson, 25000),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `publishing_packages/${id}`);
  }
}

export function subscribePublishingPackagesByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (pkgs: PublishingPackageRecord[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publishing_packages'))
    : query(collection(db, 'publishing_packages'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as PublishingPackageRecord);
      onData(sortByFieldDesc(list, 'updatedAt'));
    },
    (err) => console.error('subscribePublishingPackages error:', err)
  );
}

// ---- publishing_jobs ----
export async function savePublishingJob(
  record: Omit<PublishingJobRecord, 'createdAt' | 'updatedAt'>,
  isUpdate = false
): Promise<void> {
  const id = sanitizeId(record.jobId);
  const ref = doc(db, 'publishing_jobs', id);
  const base = {
    jobId: id,
    uploadId: sanitizeId(record.uploadId),
    developerId: sanitizeId(record.developerId),
    jobType: clampString(record.jobType, 60),
    status: record.status,
    progressPercent: Math.min(100, Math.max(0, Math.round(record.progressPercent || 0))),
    currentStep: clampString(record.currentStep, 160),
    stepsJson: clampJson(record.stepsJson, 40000),
    errorLog: clampString(record.errorLog, 4000),
    retryCount: Math.max(0, Math.round(record.retryCount || 0)),
    updatedAt: serverTimestamp(),
  };
  try {
    if (isUpdate) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, `publishing_jobs/${id}`);
  }
}

export function subscribePublishingJobsByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (jobs: PublishingJobRecord[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publishing_jobs'))
    : query(collection(db, 'publishing_jobs'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as PublishingJobRecord);
      onData(sortByFieldDesc(list, 'updatedAt'));
    },
    (err) => console.error('subscribePublishingJobs error:', err)
  );
}

// ---- store_submissions ----
export async function saveStoreSubmission(
  record: Omit<StoreSubmissionRecord, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(record.submissionId);
  const ref = doc(db, 'store_submissions', id);
  const base = {
    submissionId: id,
    uploadId: sanitizeId(record.uploadId),
    developerId: sanitizeId(record.developerId),
    storeId: clampString(record.storeId, 40),
    storeName: clampString(record.storeName, 80),
    appName: clampString(record.appName, 120),
    packageName: clampString(record.packageName, 180),
    fileType: record.fileType === 'aab' ? 'aab' : 'apk',
    securityStatus: record.securityStatus,
    readinessPercent: Math.min(100, Math.max(0, Math.round(record.readinessPercent || 0))),
    requirementsStatus: record.requirementsStatus,
    submissionMode: record.submissionMode,
    publishingStatus: record.publishingStatus,
    publishedUrl: clampString(record.publishedUrl, 500),
    reviewNotes: clampString(record.reviewNotes, 2000),
    submittedAt: clampString(record.submittedAt, 60),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `store_submissions/${id}`);
  }
}

export function subscribeStoreSubmissionsByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (subs: StoreSubmissionRecord[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'store_submissions'))
    : query(collection(db, 'store_submissions'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoreSubmissionRecord);
      onData(sortByFieldDesc(list, 'updatedAt'));
    },
    (err) => console.error('subscribeStoreSubmissions error:', err)
  );
}

// ---- publishing_history ----
export async function logPublishingHistory(
  record: Omit<PublishingHistoryRecord, 'historyId' | 'createdAt'>
): Promise<void> {
  const id = makeId('hist');
  try {
    await setDoc(doc(db, 'publishing_history', id), {
      historyId: id,
      uploadId: sanitizeId(record.uploadId),
      developerId: sanitizeId(record.developerId),
      storeId: clampString(record.storeId, 40) || 'all',
      action: clampString(record.action, 120),
      actorEmail: clampString(record.actorEmail, 160),
      status: record.status,
      detail: clampString(record.detail, 1200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `publishing_history/${id}`);
  }
}

export function subscribePublishingHistoryByOwner(
  developerId: string,
  isAdminMode: boolean,
  onData: (entries: PublishingHistoryRecord[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publishing_history'))
    : query(collection(db, 'publishing_history'), where('developerId', '==', developerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as PublishingHistoryRecord);
      onData(sortByFieldDesc(list, 'createdAt'));
    },
    (err) => console.error('subscribePublishingHistory error:', err)
  );
}

// ---- developer_profiles ----
export async function fetchDeveloperProfileExt(uid: string): Promise<DeveloperProfileExtended | null> {
  try {
    const snap = await getDoc(doc(db, 'developer_profiles', sanitizeId(uid)));
    return snap.exists() ? (snap.data() as DeveloperProfileExtended) : null;
  } catch {
    return null;
  }
}

export async function saveDeveloperProfileExt(
  profile: Omit<DeveloperProfileExtended, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = sanitizeId(profile.uid);
  const ref = doc(db, 'developer_profiles', id);
  const base = {
    uid: id,
    developerName: clampString(profile.developerName, 100),
    developerEmail: clampString(profile.developerEmail, 160),
    companyName: clampString(profile.companyName, 120),
    officialWebsite: clampString(profile.officialWebsite, 400),
    supportUrl: clampString(profile.supportUrl, 400),
    privacyPolicyUrl: clampString(profile.privacyPolicyUrl, 400),
    defaultLanguage: clampString(profile.defaultLanguage, 60) || 'English',
    defaultCountries: clampString(profile.defaultCountries, 400) || 'Global',
    copyrightNotice: clampString(profile.copyrightNotice, 300),
    updatedAt: serverTimestamp(),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, base);
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `developer_profiles/${id}`);
  }
}

// Helper for fetching all developer's existing uploaded apps for duplicate check
export async function fetchAllExistingPackagesForDeveloper(
  developerId: string
): Promise<UploadedAppRecord[]> {
  try {
    const q = query(collection(db, 'uploaded_apps'), where('developerId', '==', developerId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UploadedAppRecord);
  } catch {
    return [];
  }
}
