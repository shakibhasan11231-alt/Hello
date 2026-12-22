export type PackageFileType = 'apk' | 'aab';

export type SecurityScanStatus =
  | 'PENDING'
  | 'SAFE TO REVIEW'
  | 'WARNING'
  | 'CRITICAL RISK'
  | 'SCAN FAILED';

export type FieldSourceTag = 'verified' | 'generated' | 'manual' | 'missing';

export type StoreProfileId =
  | 'apkpure'
  | 'google_play'
  | 'samsung_galaxy'
  | 'amazon_appstore'
  | 'huawei_appgallery'
  | 'xiaomi_getapps'
  | 'oppo_appmarket'
  | 'vivo_appstore'
  | 'other';

export type PublishingAssetType =
  | 'icon'
  | 'feature_graphic'
  | 'phone_screenshot'
  | 'tablet_screenshot'
  | 'promo_image'
  | 'store_banner'
  | 'preview_image';

export type PublishingStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'blocked';

export interface CertificateDetails {
  signatureDetected: boolean;
  signatureSchemes: string[];
  metaInfFiles: string[];
  issuer: string;
  subject: string;
  serialHint: string;
  certFingerprintSha256: string;
  certAlgorithm: string;
  hasV2V3SigningBlock: boolean;
  notes: string[];
}

export interface ManifestMetaDataEntry {
  name: string;
  value: string;
}

export interface PermissionEntry {
  raw: string;
  shortName: string;
  level: 'high' | 'moderate' | 'normal';
  reason: string;
  explanation: string;
}

export interface AppAnalysisDetails {
  activities: string[];
  services: string[];
  receivers: string[];
  providers: string[];
  applicationMetadata: ManifestMetaDataEntry[];
  sdkInfo: string[];
  certificate: CertificateDetails;
  nativeLibraries: string[];
  embeddedAssets: string[];
  extractionNotes: string[];
  manifestFormat: 'axml' | 'xml' | 'protobuf' | 'unavailable';
  bundleConfigPresent: boolean;
  uncompressedTotalBytes: number;
  compressionRatio: number;
  suspiciousUrls: SuspiciousUrlFinding[];
  codePatterns: CodePatternFinding[];
  nestedExecutables: string[];
}

export interface SuspiciousUrlFinding {
  url: string;
  sourceFile: string;
  severity: 'info' | 'warning' | 'critical';
  reason: string;
}

export interface CodePatternFinding {
  pattern: string;
  category: string;
  sourceFile: string;
  severity: 'warning' | 'critical';
  detail: string;
}

export interface SecurityCheckResult {
  id: string;
  category:
    | 'Malware Indicators'
    | 'Suspicious Code Patterns'
    | 'Dangerous Permissions'
    | 'Signature & Certificate'
    | 'File Integrity'
    | 'Package Conflicts'
    | 'Duplicate Versions'
    | 'Suspicious URLs'
    | 'Known Indicators'
    | 'Android Compatibility';
  label: string;
  status: 'pass' | 'warning' | 'critical' | 'failed';
  detail: string;
  evidence?: string;
}

export interface DuplicateConflictInfo {
  hasPackageConflict: boolean;
  hasDuplicateVersion: boolean;
  conflictDetails: string[];
}

export interface DeepSecurityReport {
  status: Exclude<SecurityScanStatus, 'PENDING'>;
  riskScore: number;
  blockedFromPublishing: boolean;
  summary: string;
  checks: SecurityCheckResult[];
  suspiciousUrls: SuspiciousUrlFinding[];
  codePatterns: CodePatternFinding[];
  certificate: CertificateDetails;
  duplicateConflict: DuplicateConflictInfo;
  scannedAtIso: string;
}

export interface UploadedAppRecord {
  uploadId: string;
  developerId: string;
  linkedAppId: string;
  fileType: PackageFileType;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  appName: string;
  appLabel: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  supportedAbis: string[];
  activitiesCount: number;
  servicesCount: number;
  permissionsCount: number;
  dexCount: number;
  entryCount: number;
  signatureDetected: boolean;
  signatureSchemes: string[];
  certSummary: string;
  iconDataUrl: string;
  securityStatus: SecurityScanStatus;
  analysisStatus: 'analyzing' | 'analyzed' | 'failed';
  workflowStage: string;
  sdkInfo: string[];
  fieldSourcesJson: string;
  analysisDetailsJson: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublishingAppVersionRecord {
  versionRecordId: string;
  uploadId: string;
  developerId: string;
  packageName: string;
  fileType: PackageFileType;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  versionName: string;
  versionCode: number;
  releaseNotes: string;
  whatsNew: string;
  securityStatus: SecurityScanStatus;
  createdAt?: unknown;
}

export interface DataSafetyInfo {
  collectsData: 'unknown' | 'yes' | 'no';
  sharesData: 'unknown' | 'yes' | 'no';
  encryptedInTransit: 'unknown' | 'yes' | 'no';
  dataDeletionUrl: string;
  dataTypesNote: string;
}

export interface AppMetadataRecord {
  uploadId: string;
  developerId: string;
  appTitle: string;
  shortDescription: string;
  fullDescription: string;
  category: string;
  developerName: string;
  developerEmail: string;
  officialWebsite: string;
  supportUrl: string;
  privacyPolicyUrl: string;
  appLanguage: string;
  countryAvailability: string;
  releaseNotes: string;
  whatsNew: string;
  contentRating: string;
  adsDeclaration: 'unknown' | 'contains_ads' | 'no_ads';
  dataSafetyJson: string;
  privacyInfo: string;
  permissionsExplanation: string;
  targetAudience: string;
  ageRestrictions: string;
  appAccessInstructions: string;
  copyrightInfo: string;
  fieldSourcesJson: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppPermissionsRecord {
  uploadId: string;
  developerId: string;
  permissionsJson: string;
  totalCount: number;
  highRiskCount: number;
  moderateRiskCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppAssetRecord {
  assetId: string;
  uploadId: string;
  developerId: string;
  assetType: PublishingAssetType;
  storeId: string;
  label: string;
  width: number;
  height: number;
  mimeType: string;
  source: 'extracted' | 'generated' | 'manual';
  imageDataUrl: string;
  sizeBytes: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SecurityReportRecord {
  reportId: string;
  uploadId: string;
  developerId: string;
  status: Exclude<SecurityScanStatus, 'PENDING'>;
  riskScore: number;
  blockedFromPublishing: boolean;
  summary: string;
  checksJson: string;
  suspiciousUrlsJson: string;
  codePatternsJson: string;
  certificateInfoJson: string;
  duplicateConflictJson: string;
  scannedAt?: unknown;
}

export interface StoreRequirementItem {
  id: string;
  section: 'Binary' | 'Basic Info' | 'Graphics' | 'Release' | 'Compliance';
  label: string;
  required: boolean;
  status: 'met' | 'missing' | 'warning' | 'incompatible';
  source: FieldSourceTag;
  valuePreview: string;
  note: string;
}

export interface StoreEvaluation {
  storeId: StoreProfileId;
  storeName: string;
  shortName: string;
  officialPortalUrl: string;
  acceptedFormats: PackageFileType[];
  preferredFormat: PackageFileType;
  fileCompatible: boolean;
  readinessPercent: number;
  metCount: number;
  missingCount: number;
  warningCount: number;
  incompatibleCount: number;
  apiAvailable: boolean;
  apiIntegrationNote: string;
  checklist: StoreRequirementItem[];
}

export interface StoreRequirementRecord {
  reqId: string;
  uploadId: string;
  developerId: string;
  storeId: StoreProfileId;
  storeName: string;
  readinessPercent: number;
  acceptedFormats: PackageFileType[];
  fileCompatible: boolean;
  metCount: number;
  missingCount: number;
  incompatibleCount: number;
  checklistJson: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublishingPackageRecord {
  packageId: string;
  uploadId: string;
  developerId: string;
  storeId: StoreProfileId;
  storeName: string;
  fileType: PackageFileType;
  readinessPercent: number;
  missingCount: number;
  securityStatus: SecurityScanStatus;
  packageStatus: 'ready' | 'incomplete' | 'blocked' | 'prepared';
  officialPortalUrl: string;
  manifestSummaryJson: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PipelineStepState {
  step: number;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'warning' | 'blocked' | 'failed' | 'manual';
  detail: string;
}

export interface PublishingJobRecord {
  jobId: string;
  uploadId: string;
  developerId: string;
  jobType: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'blocked';
  progressPercent: number;
  currentStep: string;
  stepsJson: string;
  errorLog: string;
  retryCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreSubmissionRecord {
  submissionId: string;
  uploadId: string;
  developerId: string;
  storeId: StoreProfileId;
  storeName: string;
  appName: string;
  packageName: string;
  fileType: PackageFileType;
  securityStatus: SecurityScanStatus;
  readinessPercent: number;
  requirementsStatus: 'ready' | 'missing' | 'incompatible';
  submissionMode: 'manual_package' | 'playnova_internal' | 'api_integration';
  publishingStatus: PublishingStatus;
  publishedUrl: string;
  reviewNotes: string;
  submittedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublishingHistoryRecord {
  historyId: string;
  uploadId: string;
  developerId: string;
  storeId: string;
  action: string;
  actorEmail: string;
  status: 'info' | 'success' | 'warning' | 'error';
  detail: string;
  createdAt?: unknown;
}

export interface DeveloperProfileExtended {
  uid: string;
  developerName: string;
  developerEmail: string;
  companyName: string;
  officialWebsite: string;
  supportUrl: string;
  privacyPolicyUrl: string;
  defaultLanguage: string;
  defaultCountries: string;
  copyrightNotice: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DeepPackageAnalysisResult {
  fileType: PackageFileType;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  appName: string;
  appLabel: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  supportedAbis: string[];
  permissions: PermissionEntry[];
  dexCount: number;
  entryCount: number;
  iconDataUrl: string;
  fieldSources: Record<string, FieldSourceTag>;
  details: AppAnalysisDetails;
  archiveReadable: boolean;
  parseError?: string;
}

export interface PublishingCenterSection {
  id:
    | 'upload'
    | 'analyzer'
    | 'security'
    | 'metadata'
    | 'assets'
    | 'requirements'
    | 'apkpure'
    | 'google_play'
    | 'other_stores'
    | 'dashboard'
    | 'history';
  label: string;
  shortLabel: string;
}

export const PUBLISHING_CENTER_SECTIONS: PublishingCenterSection[] = [
  { id: 'upload', label: 'Upload APK/AAB', shortLabel: 'Upload' },
  { id: 'analyzer', label: 'APK Analyzer', shortLabel: 'Analyzer' },
  { id: 'security', label: 'Security Scanner', shortLabel: 'Security' },
  { id: 'metadata', label: 'Metadata Generator', shortLabel: 'Metadata' },
  { id: 'assets', label: 'Asset Generator', shortLabel: 'Assets' },
  { id: 'requirements', label: 'Store Requirements', shortLabel: 'Requirements' },
  { id: 'apkpure', label: 'APKPure Publishing', shortLabel: 'APKPure' },
  { id: 'google_play', label: 'Google Play Publishing', shortLabel: 'Google Play' },
  { id: 'other_stores', label: 'Other Store Publishing', shortLabel: 'Other Stores' },
  { id: 'dashboard', label: 'Publishing Dashboard', shortLabel: 'Dashboard' },
  { id: 'history', label: 'Publishing History', shortLabel: 'History' },
];

export function safeJsonParse<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function isPublishingBlocked(status: SecurityScanStatus | undefined): boolean {
  return status === 'CRITICAL RISK' || status === 'SCAN FAILED';
}

export const DEFAULT_DATA_SAFETY: DataSafetyInfo = {
  collectsData: 'unknown',
  sharesData: 'unknown',
  encryptedInTransit: 'unknown',
  dataDeletionUrl: '',
  dataTypesNote: '',
};
