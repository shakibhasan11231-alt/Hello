import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  type AdminMember,
  type AppReview,
  type AppScreenshot,
  type AppStatus,
  type AppVersion,
  clampString,
  type ContentRating,
  type DeletedUserRecord,
  type DistributionTrack,
  type InstalledApp,
  type InstallEvent,
  type PublishedApp,
  sanitizeId,
  type UserProfile,
  type UserRole,
  VALIDATION_LIMITS,
  type WishlistItem,
} from '../types';

export const MAX_CLOUD_APK_BYTES = 50 * 1024 * 1024; // 50 MiB (100 chunks x 512 KiB)
const APK_CHUNK_BYTES = 512 * 1024;

function uint8ToBase64(bytes: Uint8Array): string {
  const sliceSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const sub = bytes.subarray(i, i + sliceSize);
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

export async function uploadApkChunksToCloud(
  appId: string,
  developerId: string,
  versionCode: number,
  file: File | Blob,
  onProgress?: (percent: number) => void
): Promise<void> {
  if (file.size <= 0) return;
  if (file.size > MAX_CLOUD_APK_BYTES) {
    throw new Error('APK exceeds 50 MB cloud hosting limit. Add an External APK Download URL instead.');
  }

  const safeVersion = Math.max(1, Math.round(versionCode));
  const totalChunks = Math.ceil(file.size / APK_CHUNK_BYTES);
  const path = `apps/${appId}/apkChunks`;

  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * APK_CHUNK_BYTES;
      const end = Math.min(file.size, start + APK_CHUNK_BYTES);
      const buf = await file.slice(start, end).arrayBuffer();
      const dataBase64 = uint8ToBase64(new Uint8Array(buf));
      const chunkId = sanitizeId(`v${safeVersion}_c${String(i).padStart(4, '0')}`);

      await setDoc(doc(db, 'apps', appId, 'apkChunks', chunkId), {
        chunkId,
        appId,
        developerId,
        versionCode: safeVersion,
        chunkIndex: i,
        totalChunks,
        dataBase64,
        createdAt: serverTimestamp(),
      });

      onProgress?.(Math.round(((i + 1) / totalChunks) * 100));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function attachCloudApkToExistingApp(
  app: PublishedApp,
  file: File | Blob,
  onProgress?: (percent: number) => void
): Promise<void> {
  await uploadApkChunksToCloud(app.appId, app.developerId, app.versionCode, file, onProgress);

  const fileName =
    typeof File !== 'undefined' && file instanceof File && file.name
      ? clampString(file.name, VALIDATION_LIMITS.APK_FILENAME_MAX)
      : app.apkFileName;

  if (file.size !== app.apkSizeBytes || fileName !== app.apkFileName) {
    try {
      await updateDoc(doc(db, 'apps', app.appId), {
        apkSizeBytes: Math.max(0, Math.round(file.size)),
        apkFileName: fileName,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `apps/${app.appId}`);
    }
  }
}

export interface PublishAppPayload {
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
  isKidsFriendly: boolean;
  status: AppStatus;
  screenshots: { imageDataUrl: string; caption: string }[];
}

export interface UpdateAppPayload {
  existingApp: PublishedApp;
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
  isKidsFriendly: boolean;
  status: AppStatus;
  newApkUploaded: boolean;
  keptScreenshotIds: string[];
  existingScreenshots: AppScreenshot[];
  newScreenshots: { imageDataUrl: string; caption: string }[];
}

const userProfileLocks = new Map<string, Promise<unknown>>();

function withUserProfileLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const prev = userProfileLocks.get(uid) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const cleanup = next.then(
    () => undefined,
    () => undefined
  );
  userProfileLocks.set(uid, cleanup);
  cleanup.finally(() => {
    if (userProfileLocks.get(uid) === cleanup) {
      userProfileLocks.delete(uid);
    }
  });
  return next;
}

export async function ensureUserProfile(
  uid: string,
  defaults: {
    displayName: string;
    email: string;
    photoURL: string;
    isGuest: boolean;
    role?: UserRole;
    overwriteDisplayName?: boolean;
  }
): Promise<UserProfile> {
  return withUserProfileLock(uid, async () => {
    const path = `users/${uid}`;
    try {
      const ref = doc(db, 'users', uid);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const existing = snap.data() as UserProfile;
        const cleanName = clampString(
          (defaults.displayName || existing.displayName || 'Developer').trim(),
          VALIDATION_LIMITS.DISPLAY_NAME_MAX
        );
        const needsDisplayUpdate =
          Boolean(defaults.overwriteDisplayName) &&
          Boolean(defaults.displayName.trim()) &&
          existing.displayName !== cleanName;
        const missingFields: Record<string, unknown> = {};
        if (typeof existing.photoURL !== 'string') {
          missingFields.photoURL = clampString(defaults.photoURL || '', VALIDATION_LIMITS.URL_MAX);
        }
        if (typeof existing.studioName !== 'string') {
          missingFields.studioName = clampString(cleanName, VALIDATION_LIMITS.STUDIO_NAME_MAX);
        }
        if (typeof existing.website !== 'string') missingFields.website = '';
        if (typeof existing.supportEmail !== 'string') missingFields.supportEmail = '';

        if (needsDisplayUpdate || Object.keys(missingFields).length > 0) {
          const patch: Record<string, unknown> = {
            ...missingFields,
            updatedAt: serverTimestamp(),
          };
          if (needsDisplayUpdate) {
            patch.displayName = cleanName;
            patch.studioName = existing.studioName || clampString(cleanName, VALIDATION_LIMITS.STUDIO_NAME_MAX);
          }
          await updateDoc(ref, patch);
          return {
            ...existing,
            ...(missingFields as Partial<UserProfile>),
            ...(needsDisplayUpdate
              ? {
                  displayName: cleanName,
                  studioName:
                    existing.studioName || clampString(cleanName, VALIDATION_LIMITS.STUDIO_NAME_MAX),
                }
              : {}),
          };
        }
        return existing;
      }
      const resolvedRole: UserRole = defaults.role || 'visitor';
      const profile: UserProfile = {
        uid,
        displayName: clampString(defaults.displayName || 'Guest User', VALIDATION_LIMITS.DISPLAY_NAME_MAX),
        email: clampString(defaults.email || '', VALIDATION_LIMITS.EMAIL_MAX),
        photoURL: clampString(defaults.photoURL || '', VALIDATION_LIMITS.URL_MAX),
        role: resolvedRole,
        studioName: resolvedRole === 'developer'
          ? clampString(defaults.displayName || '', VALIDATION_LIMITS.STUDIO_NAME_MAX)
          : '',
        website: '',
        supportEmail: '',
        isGuest: defaults.isGuest,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, profile);
      return profile;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function updateUserProfile(
  uid: string,
  patch: Partial<Pick<UserProfile, 'displayName' | 'role' | 'studioName' | 'website' | 'supportEmail'>>
): Promise<void> {
  return withUserProfileLock(uid, async () => {
    const path = `users/${uid}`;
    try {
      const ref = doc(db, 'users', uid);
      const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (patch.displayName !== undefined) {
        data.displayName = clampString(patch.displayName, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
      }
      if (patch.role !== undefined) {
        data.role = patch.role;
      }
      if (patch.studioName !== undefined) {
        data.studioName = clampString(patch.studioName, VALIDATION_LIMITS.STUDIO_NAME_MAX);
      }
      if (patch.website !== undefined) {
        data.website = clampString(patch.website, VALIDATION_LIMITS.WEBSITE_MAX);
      }
      if (patch.supportEmail !== undefined) {
        data.supportEmail = clampString(patch.supportEmail, VALIDATION_LIMITS.EMAIL_MAX);
      }
      await updateDoc(ref, data);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  });
}

export function subscribePublishedApps(
  onData: (apps: PublishedApp[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'apps';
  const q = query(
    collection(db, path),
    where('status', '==', 'published'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as PublishedApp);
      list.sort((a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt));
      onData(list);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // surfaced via onError callback without crashing React tree
      }
    }
  );
}

export function subscribeDeveloperApps(
  developerId: string,
  onData: (apps: PublishedApp[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'apps';
  const q = query(
    collection(db, path),
    where('developerId', '==', developerId),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as PublishedApp);
      list.sort((a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt));
      onData(list);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // surfaced via onError
      }
    }
  );
}

export function subscribeUserInstalls(
  userId: string,
  onData: (installs: Record<string, InstalledApp>) => void
): Unsubscribe {
  const path = `users/${userId}/installs`;
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, InstalledApp> = {};
      snapshot.docs.forEach((d) => {
        const data = d.data() as InstalledApp;
        map[data.appId] = data;
      });
      onData(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled silently
      }
    }
  );
}

export function subscribeUserWishlist(
  userId: string,
  onData: (wishlist: Record<string, WishlistItem>) => void
): Unsubscribe {
  const path = `users/${userId}/wishlist`;
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, WishlistItem> = {};
      snapshot.docs.forEach((d) => {
        const data = d.data() as WishlistItem;
        map[data.appId] = data;
      });
      onData(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled silently
      }
    }
  );
}

export function subscribeAppScreenshots(
  appId: string,
  onData: (screenshots: AppScreenshot[]) => void
): Unsubscribe {
  const path = `apps/${appId}/screenshots`;
  const q = query(collection(db, path), limit(VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as AppScreenshot);
      items.sort((a, b) => a.orderIndex - b.orderIndex);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // ignore
      }
    }
  );
}

export function subscribeAppVersions(
  appId: string,
  onData: (versions: AppVersion[]) => void
): Unsubscribe {
  const path = `apps/${appId}/versions`;
  const q = query(collection(db, path), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as AppVersion);
      items.sort((a, b) => b.versionCode - a.versionCode || getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // ignore
      }
    }
  );
}

export function subscribeAppReviews(
  appId: string,
  onData: (reviews: AppReview[]) => void
): Unsubscribe {
  const path = `apps/${appId}/reviews`;
  const q = query(collection(db, path), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as AppReview);
      items.sort((a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // ignore
      }
    }
  );
}

export async function publishNewApp(
  payload: PublishAppPayload,
  options?: {
    apkFile?: File | null;
    onUploadProgress?: (percent: number) => void;
  }
): Promise<string> {
  const appId = sanitizeId(`${payload.packageName.replace(/\./g, '_')}_${Date.now().toString(36)}`);
  const path = `apps/${appId}`;
  const screenshots = payload.screenshots.slice(0, VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX);
  const hasCloudApkToUpload = Boolean(options?.apkFile && options.apkFile.size > 0);

  try {
    const appDoc: PublishedApp = {
      appId,
      developerId: payload.developerId,
      developerName: clampString(payload.developerName || 'Developer', VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      packageName: clampString(payload.packageName, VALIDATION_LIMITS.PACKAGE_NAME_MAX).replace(/[^a-zA-Z0-9._-]/g, ''),
      appName: clampString(payload.appName, VALIDATION_LIMITS.APP_NAME_MAX),
      shortDescription: clampString(payload.shortDescription, VALIDATION_LIMITS.SHORT_DESC_MAX),
      fullDescription: clampString(payload.fullDescription, VALIDATION_LIMITS.FULL_DESC_MAX),
      category: clampString(payload.category || 'Tools', VALIDATION_LIMITS.CATEGORY_MAX),
      contentRating: payload.contentRating,
      distributionTrack: payload.distributionTrack,
      distributionRegions: clampString(payload.distributionRegions || 'Global', VALIDATION_LIMITS.REGIONS_MAX),
      releaseNotes: clampString(payload.releaseNotes, VALIDATION_LIMITS.RELEASE_NOTES_MAX),
      apkFileName: clampString(payload.apkFileName, VALIDATION_LIMITS.APK_FILENAME_MAX),
      apkSizeBytes: Math.max(0, Math.round(payload.apkSizeBytes)),
      apkDownloadUrl: clampString(payload.apkDownloadUrl, VALIDATION_LIMITS.URL_MAX),
      apkSha256: clampString(payload.apkSha256, VALIDATION_LIMITS.SHA256_MAX),
      versionName: clampString(payload.versionName || '1.0.0', VALIDATION_LIMITS.VERSION_NAME_MAX),
      versionCode: Math.max(1, Math.round(payload.versionCode || 1)),
      minSdk: Math.min(100, Math.max(1, Math.round(payload.minSdk || 24))),
      targetSdk: Math.min(100, Math.max(1, Math.round(payload.targetSdk || 34))),
      supportedAbis: payload.supportedAbis.slice(0, VALIDATION_LIMITS.ABIS_MAX).map((s) => String(s).slice(0, 32)),
      permissions: payload.permissions.slice(0, VALIDATION_LIMITS.PERMISSIONS_MAX).map((s) => String(s).slice(0, 100)),
      iconDataUrl: payload.iconDataUrl.slice(0, VALIDATION_LIMITS.ICON_DATA_URL_MAX),
      screenshotCount: screenshots.length,
      installCount: 0,
      ratingSum: 0,
      ratingCount: 0,
      isKidsFriendly: payload.isKidsFriendly || payload.category === 'Kids',
      // Publish as draft until APK binary chunks finish uploading so visitors never hit an incomplete build
      status: hasCloudApkToUpload ? 'draft' : payload.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    // Write parent app first so Master Gate exists() passes for subcollections
    await setDoc(doc(db, 'apps', appId), appDoc);

    const versionId = sanitizeId(`v${appDoc.versionCode}_${Date.now().toString(36)}`);
    const versionDoc: AppVersion = {
      versionId,
      appId,
      developerId: payload.developerId,
      versionName: appDoc.versionName,
      versionCode: appDoc.versionCode,
      apkFileName: appDoc.apkFileName,
      apkSizeBytes: appDoc.apkSizeBytes,
      apkSha256: appDoc.apkSha256,
      apkDownloadUrl: appDoc.apkDownloadUrl,
      distributionTrack: appDoc.distributionTrack,
      releaseNotes: appDoc.releaseNotes,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'apps', appId, 'versions', versionId), versionDoc);

    if (screenshots.length > 0) {
      const batch = writeBatch(db);
      screenshots.forEach((shot, index) => {
        const screenshotId = sanitizeId(`shot_${Date.now().toString(36)}_${index}`);
        const shotDoc: AppScreenshot = {
          screenshotId,
          appId,
          developerId: payload.developerId,
          imageDataUrl: shot.imageDataUrl.slice(0, VALIDATION_LIMITS.SCREENSHOT_DATA_URL_MAX),
          caption: clampString(shot.caption, VALIDATION_LIMITS.SCREENSHOT_CAPTION_MAX),
          orderIndex: index,
          createdAt: serverTimestamp(),
        };
        batch.set(doc(db, 'apps', appId, 'screenshots', screenshotId), shotDoc);
      });
      await batch.commit();
    }

    if (hasCloudApkToUpload && options?.apkFile) {
      await uploadApkChunksToCloud(
        appId,
        payload.developerId,
        appDoc.versionCode,
        options.apkFile,
        options.onUploadProgress
      );
      if (payload.status === 'published') {
        await updateDoc(doc(db, 'apps', appId), {
          status: 'published',
          updatedAt: serverTimestamp(),
        });
      }
    }

    return appId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAppDetailsAndRelease(
  payload: UpdateAppPayload,
  options?: {
    apkFile?: File | null;
    onUploadProgress?: (percent: number) => void;
  }
): Promise<void> {
  const { existingApp } = payload;
  const appId = existingApp.appId;
  const path = `apps/${appId}`;

  try {
    const safeVersionCode = Math.max(1, Math.round(payload.versionCode));
    if (options?.apkFile && options.apkFile.size > 0) {
      await uploadApkChunksToCloud(
        appId,
        existingApp.developerId,
        safeVersionCode,
        options.apkFile,
        options.onUploadProgress
      );
    }

    const keptSet = new Set(payload.keptScreenshotIds);
    const toDelete = payload.existingScreenshots.filter((s) => !keptSet.has(s.screenshotId));
    const totalScreenshots = Math.min(
      VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX,
      payload.keptScreenshotIds.length + payload.newScreenshots.length
    );

    const updatedFields = {
      developerName: clampString(payload.developerName || existingApp.developerName, VALIDATION_LIMITS.DISPLAY_NAME_MAX),
      packageName: clampString(payload.packageName, VALIDATION_LIMITS.PACKAGE_NAME_MAX).replace(/[^a-zA-Z0-9._-]/g, ''),
      appName: clampString(payload.appName, VALIDATION_LIMITS.APP_NAME_MAX),
      shortDescription: clampString(payload.shortDescription, VALIDATION_LIMITS.SHORT_DESC_MAX),
      fullDescription: clampString(payload.fullDescription, VALIDATION_LIMITS.FULL_DESC_MAX),
      category: clampString(payload.category || 'Tools', VALIDATION_LIMITS.CATEGORY_MAX),
      contentRating: payload.contentRating,
      distributionTrack: payload.distributionTrack,
      distributionRegions: clampString(payload.distributionRegions || 'Global', VALIDATION_LIMITS.REGIONS_MAX),
      releaseNotes: clampString(payload.releaseNotes, VALIDATION_LIMITS.RELEASE_NOTES_MAX),
      apkFileName: clampString(payload.apkFileName, VALIDATION_LIMITS.APK_FILENAME_MAX),
      apkSizeBytes: Math.max(0, Math.round(payload.apkSizeBytes)),
      apkDownloadUrl: clampString(payload.apkDownloadUrl, VALIDATION_LIMITS.URL_MAX),
      apkSha256: clampString(payload.apkSha256, VALIDATION_LIMITS.SHA256_MAX),
      versionName: clampString(payload.versionName, VALIDATION_LIMITS.VERSION_NAME_MAX),
      versionCode: safeVersionCode,
      minSdk: Math.min(100, Math.max(1, Math.round(payload.minSdk || 24))),
      targetSdk: Math.min(100, Math.max(1, Math.round(payload.targetSdk || 34))),
      supportedAbis: payload.supportedAbis.slice(0, VALIDATION_LIMITS.ABIS_MAX).map((s) => String(s).slice(0, 32)),
      permissions: payload.permissions.slice(0, VALIDATION_LIMITS.PERMISSIONS_MAX).map((s) => String(s).slice(0, 100)),
      iconDataUrl: payload.iconDataUrl.slice(0, VALIDATION_LIMITS.ICON_DATA_URL_MAX),
      screenshotCount: totalScreenshots,
      isKidsFriendly: payload.isKidsFriendly || payload.category === 'Kids',
      status: payload.status,
      updatedAt: serverTimestamp(),
    };

    await updateDoc(doc(db, 'apps', appId), updatedFields);

    const versionChanged =
      payload.newApkUploaded ||
      updatedFields.versionCode !== existingApp.versionCode ||
      updatedFields.versionName !== existingApp.versionName;

    if (versionChanged) {
      const versionId = sanitizeId(`v${updatedFields.versionCode}_${Date.now().toString(36)}`);
      const versionDoc: AppVersion = {
        versionId,
        appId,
        developerId: existingApp.developerId,
        versionName: updatedFields.versionName,
        versionCode: updatedFields.versionCode,
        apkFileName: updatedFields.apkFileName,
        apkSizeBytes: updatedFields.apkSizeBytes,
        apkSha256: updatedFields.apkSha256,
        apkDownloadUrl: updatedFields.apkDownloadUrl,
        distributionTrack: updatedFields.distributionTrack,
        releaseNotes: updatedFields.releaseNotes,
        createdAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'apps', appId, 'versions', versionId), versionDoc);
    }

    if (toDelete.length > 0 || payload.newScreenshots.length > 0) {
      const batch = writeBatch(db);
      toDelete.forEach((shot) => {
        batch.delete(doc(db, 'apps', appId, 'screenshots', shot.screenshotId));
      });
      const baseIndex = payload.keptScreenshotIds.length;
      const room = Math.max(0, VALIDATION_LIMITS.SCREENSHOT_COUNT_MAX - baseIndex);
      payload.newScreenshots.slice(0, room).forEach((shot, i) => {
        const screenshotId = sanitizeId(`shot_${Date.now().toString(36)}_${i}`);
        const shotDoc: AppScreenshot = {
          screenshotId,
          appId,
          developerId: existingApp.developerId,
          imageDataUrl: shot.imageDataUrl.slice(0, VALIDATION_LIMITS.SCREENSHOT_DATA_URL_MAX),
          caption: clampString(shot.caption, VALIDATION_LIMITS.SCREENSHOT_CAPTION_MAX),
          orderIndex: baseIndex + i,
          createdAt: serverTimestamp(),
        };
        batch.set(doc(db, 'apps', appId, 'screenshots', screenshotId), shotDoc);
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePublishedApp(appId: string): Promise<void> {
  const path = `apps/${appId}`;
  try {
    // Clean up subcollections first while parent exists for Master Gate rules
    const [shotsSnap, versionsSnap, reviewsSnap, eventsSnap, chunksSnap] = await Promise.all([
      getDocs(query(collection(db, 'apps', appId, 'screenshots'), limit(50))),
      getDocs(query(collection(db, 'apps', appId, 'versions'), limit(50))),
      getDocs(query(collection(db, 'apps', appId, 'reviews'), limit(100))),
      getDocs(query(collection(db, 'apps', appId, 'installEvents'), limit(200))),
      getDocs(query(collection(db, 'apps', appId, 'apkChunks'), limit(500))),
    ]);
    const allRefs = [
      ...shotsSnap.docs.map((d) => d.ref),
      ...versionsSnap.docs.map((d) => d.ref),
      ...reviewsSnap.docs.map((d) => d.ref),
      ...eventsSnap.docs.map((d) => d.ref),
      ...chunksSnap.docs.map((d) => d.ref),
    ];
    for (let i = 0; i < allRefs.length; i += 400) {
      const batch = writeBatch(db);
      allRefs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'apps', appId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function installOrUpdateAppInCloud(
  userId: string,
  app: PublishedApp,
  isFirstInstall: boolean
): Promise<void> {
  const path = `users/${userId}/installs/${app.appId}`;
  try {
    const installRef = doc(db, 'users', userId, 'installs', app.appId);
    if (isFirstInstall) {
      const record: InstalledApp = {
        appId: app.appId,
        userId,
        appName: clampString(app.appName, VALIDATION_LIMITS.APP_NAME_MAX),
        packageName: clampString(app.packageName, VALIDATION_LIMITS.PACKAGE_NAME_MAX),
        installedVersionCode: app.versionCode,
        installedVersionName: clampString(app.versionName, VALIDATION_LIMITS.VERSION_NAME_MAX),
        installedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(installRef, record);
      await updateDoc(doc(db, 'apps', app.appId), {
        installCount: increment(1),
      });
    } else {
      await updateDoc(installRef, {
        appName: clampString(app.appName, VALIDATION_LIMITS.APP_NAME_MAX),
        packageName: clampString(app.packageName, VALIDATION_LIMITS.PACKAGE_NAME_MAX),
        installedVersionCode: app.versionCode,
        installedVersionName: clampString(app.versionName, VALIDATION_LIMITS.VERSION_NAME_MAX),
        updatedAt: serverTimestamp(),
      });
    }

    // Record real timestamped install/update event for developer D3 analytics
    const now = new Date();
    const dayKey = now.toISOString().slice(0, 10);
    const eventId = sanitizeId(`ev_${dayKey.replace(/-/g, '')}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
    const ev: InstallEvent = {
      eventId,
      appId: app.appId,
      userId,
      kind: isFirstInstall ? 'install' : 'update',
      dayKey,
      versionCode: Math.max(1, Math.round(app.versionCode)),
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'apps', app.appId, 'installEvents', eventId), ev);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordPublicVisitorInstallEvent(
  app: PublishedApp,
  visitorDeviceId: string,
  isFirstInstall: boolean
): Promise<void> {
  const safeVisitorId = sanitizeId(
    visitorDeviceId.startsWith('guest_') ? visitorDeviceId : `guest_${visitorDeviceId}`
  );
  if (isFirstInstall) {
    await updateDoc(doc(db, 'apps', app.appId), {
      installCount: increment(1),
    });
  }
  const now = new Date();
  const dayKey = now.toISOString().slice(0, 10);
  const eventId = sanitizeId(
    `ev_${dayKey.replace(/-/g, '')}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  );
  const ev: InstallEvent = {
    eventId,
    appId: app.appId,
    userId: safeVisitorId,
    kind: isFirstInstall ? 'install' : 'update',
    dayKey,
    versionCode: Math.max(1, Math.round(app.versionCode)),
    createdAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'apps', app.appId, 'installEvents', eventId), ev);
}

export async function fetchInstallEventsForApps(appIds: string[]): Promise<InstallEvent[]> {
  if (appIds.length === 0) return [];
  const results: InstallEvent[] = [];
  await Promise.all(
    appIds.map(async (appId) => {
      try {
        const snap = await getDocs(
          query(collection(db, 'apps', appId, 'installEvents'), limit(300))
        );
        snap.docs.forEach((d) => {
          results.push(d.data() as InstallEvent);
        });
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.LIST, `apps/${appId}/installEvents`);
        } catch {
          // ignore individual app failure to keep dashboard resilient
        }
      }
    })
  );
  return results;
}

export async function uninstallAppInCloud(userId: string, appId: string): Promise<void> {
  const path = `users/${userId}/installs/${appId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'installs', appId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleWishlistInCloud(
  userId: string,
  appId: string,
  isSaved: boolean
): Promise<void> {
  const path = `users/${userId}/wishlist/${appId}`;
  try {
    const ref = doc(db, 'users', userId, 'wishlist', appId);
    if (isSaved) {
      await deleteDoc(ref);
    } else {
      const item: WishlistItem = {
        appId,
        userId,
        addedAt: serverTimestamp(),
      };
      await setDoc(ref, item);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitAppReview(
  appId: string,
  userId: string,
  userName: string,
  rating: number,
  comment: string
): Promise<void> {
  const safeRating = Math.min(5, Math.max(1, Math.round(rating)));
  const safeComment = clampString(comment, VALIDATION_LIMITS.REVIEW_COMMENT_MAX);
  const safeName = clampString(userName || 'Visitor', VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const path = `apps/${appId}/reviews/${userId}`;

  try {
    const appRef = doc(db, 'apps', appId);
    const reviewRef = doc(db, 'apps', appId, 'reviews', userId);

    await runTransaction(db, async (tx) => {
      const appSnap = await tx.get(appRef);
      if (!appSnap.exists()) throw new Error('App not found');
      const appData = appSnap.data() as PublishedApp;
      const reviewSnap = await tx.get(reviewRef);

      if (reviewSnap.exists()) {
        const oldReview = reviewSnap.data() as AppReview;
        const nextSum = Math.max(0, appData.ratingSum - oldReview.rating + safeRating);
        tx.update(reviewRef, {
          userName: safeName,
          rating: safeRating,
          comment: safeComment,
          updatedAt: serverTimestamp(),
        });
        tx.update(appRef, {
          ratingSum: nextSum,
          ratingCount: appData.ratingCount,
        });
      } else {
        tx.set(reviewRef, {
          appId,
          userId,
          userName: safeName,
          rating: safeRating,
          comment: safeComment,
          developerReply: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(appRef, {
          ratingSum: appData.ratingSum + safeRating,
          ratingCount: appData.ratingCount + 1,
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function replyToAppReview(
  appId: string,
  reviewUserId: string,
  reply: string
): Promise<void> {
  const path = `apps/${appId}/reviews/${reviewUserId}`;
  try {
    await updateDoc(doc(db, 'apps', appId, 'reviews', reviewUserId), {
      developerReply: clampString(reply, VALIDATION_LIMITS.DEV_REPLY_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rollbackAppToVersion(
  app: PublishedApp,
  target: AppVersion
): Promise<number> {
  const path = `apps/${app.appId}`;
  const nextVersionCode = Math.max(app.versionCode, target.versionCode) + 1;
  const rollbackNotes = `Rolled back to v${target.versionName} (original code ${target.versionCode}).${
    target.releaseNotes ? `\n\nOriginal notes: ${target.releaseNotes}` : ''
  }`.slice(0, VALIDATION_LIMITS.RELEASE_NOTES_MAX);

  try {
    await updateDoc(doc(db, 'apps', app.appId), {
      versionName: clampString(target.versionName, VALIDATION_LIMITS.VERSION_NAME_MAX),
      versionCode: nextVersionCode,
      apkFileName: clampString(target.apkFileName, VALIDATION_LIMITS.APK_FILENAME_MAX),
      apkSizeBytes: Math.max(0, Math.round(target.apkSizeBytes)),
      apkDownloadUrl: clampString(target.apkDownloadUrl, VALIDATION_LIMITS.URL_MAX),
      apkSha256: clampString(target.apkSha256, VALIDATION_LIMITS.SHA256_MAX),
      distributionTrack: target.distributionTrack,
      releaseNotes: rollbackNotes,
      updatedAt: serverTimestamp(),
    });

    const versionId = sanitizeId(`v${nextVersionCode}_rb_${Date.now().toString(36)}`);
    const snapshot: AppVersion = {
      versionId,
      appId: app.appId,
      developerId: app.developerId,
      versionName: clampString(target.versionName, VALIDATION_LIMITS.VERSION_NAME_MAX),
      versionCode: nextVersionCode,
      apkFileName: clampString(target.apkFileName, VALIDATION_LIMITS.APK_FILENAME_MAX),
      apkSizeBytes: Math.max(0, Math.round(target.apkSizeBytes)),
      apkSha256: clampString(target.apkSha256, VALIDATION_LIMITS.SHA256_MAX),
      apkDownloadUrl: clampString(target.apkDownloadUrl, VALIDATION_LIMITS.URL_MAX),
      distributionTrack: target.distributionTrack,
      releaseNotes: rollbackNotes,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'apps', app.appId, 'versions', versionId), snapshot);
    return nextVersionCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAllDeveloperApps(uid: string): Promise<number> {
  const path = `apps (developerId=${uid})`;
  try {
    const appsSnap = await getDocs(
      query(collection(db, 'apps'), where('developerId', '==', uid), limit(60))
    );
    let count = 0;
    for (const appDoc of appsSnap.docs) {
      await deletePublishedApp(appDoc.id);
      count += 1;
    }
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteUserAccountAndData(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    // 1. Delete all apps owned by this user (and their subcollections)
    await deleteAllDeveloperApps(uid);

    // 2. Delete user's installed apps and wishlist items
    const [installsSnap, wishlistSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'installs'), where('userId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'wishlist'), where('userId', '==', uid), limit(100))),
    ]);
    const batch = writeBatch(db);
    installsSnap.forEach((d) => batch.delete(d.ref));
    wishlistSnap.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeAllUsersForAdmin(
  onData: (users: UserProfile[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as UserProfile);
      list.sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // surfaced via onError
      }
    }
  );
}

export function subscribeAllAppsForAdmin(
  onData: (apps: PublishedApp[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = 'apps';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as PublishedApp);
      list.sort((a, b) => getTimeMs(b.updatedAt) - getTimeMs(a.updatedAt));
      onData(list);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // surfaced via onError
      }
    }
  );
}

export function subscribeAdminMembers(
  onData: (admins: AdminMember[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'admins';
  const q = query(collection(db, path), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as AdminMember);
      onData(list);
    },
    (error) => {
      onError?.(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // handled silently
      }
    }
  );
}

export async function grantAdminAccess(targetUser: UserProfile, adminUid: string): Promise<void> {
  const path = `admins/${targetUser.uid}`;
  try {
    const member: AdminMember = {
      uid: targetUser.uid,
      email: clampString(targetUser.email || '', VALIDATION_LIMITS.EMAIL_MAX),
      grantedByUid: adminUid,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'admins', targetUser.uid), member);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokeAdminAccess(targetUid: string): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function isUserAccountDeleted(uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'deletedUsers', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function adminDeleteUserAccountAndData(
  targetUid: string,
  adminUid: string
): Promise<{ deletedApps: number }> {
  const path = `users/${targetUid}`;
  try {
    const deletedApps = await deleteAllDeveloperApps(targetUid);
    const [installsSnap, wishlistSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', targetUid, 'installs'), limit(100))),
      getDocs(query(collection(db, 'users', targetUid, 'wishlist'), limit(100))),
    ]);
    const batch = writeBatch(db);
    installsSnap.forEach((d) => batch.delete(d.ref));
    wishlistSnap.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', targetUid));
    const tombstone: DeletedUserRecord = {
      uid: targetUid,
      deletedByUid: adminUid,
      reason: 'Account removed by administrator',
      deletedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'deletedUsers', targetUid), tombstone);
    await batch.commit();

    try {
      await deleteDoc(doc(db, 'admins', targetUid));
    } catch {
      // Ignore if target was not an admin or caller is not bootstrapped admin
    }

    return { deletedApps };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function getTimeMs(value: unknown): number {
  if (!value) return 0;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}
