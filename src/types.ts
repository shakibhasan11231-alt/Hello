export type UserRole = 'visitor' | 'developer';

export type ContentRating = 'Everyone' | 'Everyone 10+' | 'Teen' | 'Mature 17+';

export type DistributionTrack = 'Production' | 'Open Beta' | 'Alpha' | 'Internal';

export type AppStatus = 'published' | 'draft';

export const APP_CATEGORIES = [
  'All',
  'Productivity',
  'Tools',
  'Games',
  'Social',
  'Entertainment',
  'Education',
  'Finance',
  'Health & Fitness',
  'Photography',
  'Music & Audio',
  'Shopping',
  'Travel',
  'Communication',
  'Utilities',
  'Kids',
] as const;

export const CONTENT_RATINGS: ContentRating[] = [
  'Everyone',
  'Everyone 10+',
  'Teen',
  'Mature 17+',
];

export const DISTRIBUTION_TRACKS: DistributionTrack[] = [
  'Production',
  'Open Beta',
  'Alpha',
  'Internal',
];

export const VALIDATION_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  PACKAGE_REGEX: /^[a-zA-Z0-9._-]+$/,
  DISPLAY_NAME_MAX: 80,
  EMAIL_MAX: 160,
  URL_MAX: 500,
  STUDIO_NAME_MAX: 80,
  WEBSITE_MAX: 300,
  APP_NAME_MAX: 100,
  PACKAGE_NAME_MAX: 160,
  SHORT_DESC_MAX: 200,
  FULL_DESC_MAX: 4000,
  CATEGORY_MAX: 50,
  REGIONS_MAX: 200,
  RELEASE_NOTES_MAX: 1500,
  APK_FILENAME_MAX: 200,
  SHA256_MAX: 80,
  VERSION_NAME_MAX: 40,
  ABIS_MAX: 10,
  PERMISSIONS_MAX: 40,
  ICON_DATA_URL_MAX: 140000,
  SCREENSHOT_DATA_URL_MAX: 240000,
  SCREENSHOT_CAPTION_MAX: 120,
  SCREENSHOT_COUNT_MAX: 12,
  REVIEW_COMMENT_MAX: 1000,
  DEV_REPLY_MAX: 1000,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  role: UserRole;
  studioName: string;
  website: string;
  supportEmail: string;
  isGuest: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminMember {
  uid: string;
  email: string;
  grantedByUid: string;
  createdAt?: unknown;
}

export interface DeletedUserRecord {
  uid: string;
  deletedByUid: string;
  reason: string;
  deletedAt?: unknown;
}

export interface PublishedApp {
  appId: string;
  developerId: string;
  developerName: string;
  packageName: string;
  appName: string;
  shortDescription: string;
  fullDescription: string;
  category: string;
  contentRating: ContentRating;
  distributionTrack: DistributionTrack;
  distributionRegions: string;
  releaseNotes: string;
  apkFileName: string;
  apkSizeBytes: number;
  apkDownloadUrl: string;
  apkSha256: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  supportedAbis: string[];
  permissions: string[];
  iconDataUrl: string;
  screenshotCount: number;
  installCount: number;
  ratingSum: number;
  ratingCount: number;
  isKidsFriendly: boolean;
  status: AppStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppScreenshot {
  screenshotId: string;
  appId: string;
  developerId: string;
  imageDataUrl: string;
  caption: string;
  orderIndex: number;
  createdAt?: unknown;
}

export interface AppVersion {
  versionId: string;
  appId: string;
  developerId: string;
  versionName: string;
  versionCode: number;
  apkFileName: string;
  apkSizeBytes: number;
  apkSha256: string;
  apkDownloadUrl: string;
  distributionTrack: DistributionTrack;
  releaseNotes: string;
  createdAt?: unknown;
}

export interface AppReview {
  appId: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  developerReply: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InstalledApp {
  appId: string;
  userId: string;
  appName: string;
  packageName: string;
  installedVersionCode: number;
  installedVersionName: string;
  installedAt?: unknown;
  updatedAt?: unknown;
}

export interface WishlistItem {
  appId: string;
  userId: string;
  addedAt?: unknown;
}

export interface InstallEvent {
  eventId: string;
  appId: string;
  userId: string;
  kind: 'install' | 'update';
  dayKey: string;
  versionCode: number;
  createdAt?: unknown;
}

export interface ParsedApkMetadata {
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  apkFileName: string;
  apkSizeBytes: number;
  apkSha256: string;
  supportedAbis: string[];
  permissions: string[];
  iconDataUrl: string;
  signatureDetected: boolean;
  dexCount: number;
  entryCount: number;
  extractedFromManifest: boolean;
  extractionNotes: string[];
}

export function clampString(value: string, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

export function sanitizeId(input: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return (cleaned || `id_${Date.now()}`).slice(0, 100);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatDate(value: unknown): string {
  if (!value) return 'Just now';
  try {
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });
      }
    }
  } catch {
    return 'Recently';
  }
  return 'Recently';
}

export function hasAppUpdate(app: PublishedApp, install: InstalledApp | undefined): boolean {
  if (!install) return false;
  if (app.versionCode > install.installedVersionCode) return true;
  if (app.versionCode === install.installedVersionCode && app.versionName !== install.installedVersionName) {
    return true;
  }
  return false;
}

export function getAverageRating(app: Pick<PublishedApp, 'ratingSum' | 'ratingCount'>): string {
  if (!app.ratingCount || app.ratingCount <= 0) return 'New';
  return (app.ratingSum / app.ratingCount).toFixed(1);
}
