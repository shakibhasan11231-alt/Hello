import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../firebase';

const DB_NAME = 'playnova_apk_cache';
const STORE_NAME = 'apks';
const DB_VERSION = 1;

function openApkDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveLocalApkBlob(key: string, file: File | Blob): Promise<void> {
  try {
    const db = await openApkDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(file, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful skip if IndexedDB quota or private browsing blocks storage
  }
}

export async function getLocalApkBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openApkDb();
    const result = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export function buildServerApkPath(appId: string, versionCode: number, fileName?: string): string {
  const safeVersion = Math.max(1, Math.round(versionCode || 1));
  const cleanName = encodeURIComponent((fileName || `${appId}.apk`).trim() || `${appId}.apk`);
  return `/api/apks/${encodeURIComponent(appId)}/${safeVersion}/${cleanName}`;
}

export function buildServerApkUrl(appId: string, versionCode: number, fileName?: string): string {
  return `${window.location.origin}${buildServerApkPath(appId, versionCode, fileName)}`;
}

export async function isServerApkRouteActive(appId: string, versionCode: number, fileName?: string): Promise<boolean> {
  try {
    const probe = await fetch(buildServerApkPath(appId, versionCode, fileName), { method: 'HEAD' });
    const contentType = (probe.headers.get('content-type') || '').toLowerCase();
    return probe.ok && !contentType.includes('text/html');
  } catch {
    return false;
  }
}

interface CloudApkChunkDoc {
  versionCode: number;
  chunkIndex: number;
  totalChunks: number;
  dataBase64: string;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getMatchingCloudChunks(appId: string, versionCode: number): Promise<CloudApkChunkDoc[]> {
  const safeVersion = Math.max(1, Math.round(versionCode || 1));
  const snap = await getDocs(query(collection(db, 'apps', appId, 'apkChunks'), limit(200)));
  const matching: CloudApkChunkDoc[] = [];
  snap.docs.forEach((d) => {
    const data = d.data() as Partial<CloudApkChunkDoc>;
    if (
      Number(data.versionCode) === safeVersion &&
      typeof data.chunkIndex === 'number' &&
      typeof data.totalChunks === 'number' &&
      typeof data.dataBase64 === 'string' &&
      data.dataBase64.length > 0
    ) {
      matching.push({
        versionCode: safeVersion,
        chunkIndex: data.chunkIndex,
        totalChunks: data.totalChunks,
        dataBase64: data.dataBase64,
      });
    }
  });
  return matching;
}

export async function hasCloudApkChunks(appId: string, versionCode: number): Promise<boolean> {
  try {
    const matching = await getMatchingCloudChunks(appId, versionCode);
    if (matching.length === 0) return false;
    const expectedTotal = matching[0].totalChunks;
    return expectedTotal > 0 && matching.length === expectedTotal;
  } catch {
    return false;
  }
}

async function fetchApkBlobFromCloudChunks(
  appId: string,
  versionCode: number,
  onProgress?: (percent: number, stage: string) => void
): Promise<Blob | null> {
  const safeVersion = Math.max(1, Math.round(versionCode || 1));
  try {
    onProgress?.(22, 'Fetching APK package from cloud...');
    const matching = await getMatchingCloudChunks(appId, safeVersion);
    if (matching.length === 0) return null;
    matching.sort((a, b) => a.chunkIndex - b.chunkIndex);
    const expectedTotal = matching[0].totalChunks;
    if (
      expectedTotal <= 0 ||
      matching.length !== expectedTotal ||
      matching.some((chunk, idx) => chunk.chunkIndex !== idx)
    ) {
      return null;
    }

    onProgress?.(64, 'Assembling APK binary...');
    const parts: Uint8Array[] = [];
    for (let i = 0; i < matching.length; i++) {
      parts.push(base64ToUint8Array(matching[i].dataBase64));
      if (i % 6 === 0 || i === matching.length - 1) {
        const pct = 64 + Math.round(((i + 1) / matching.length) * 28);
        onProgress?.(pct, 'Assembling APK binary...');
      }
    }

    const totalLength = parts.reduce((sum, arr) => sum + arr.byteLength, 0);
    const merged = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    return new Blob([merged], { type: 'application/vnd.android.package-archive' });
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = fileName || 'app.apk';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function triggerApkDownload(
  appId: string,
  versionCode: number,
  fileName: string,
  externalUrl?: string,
  onProgress?: (percent: number, stage: string) => void
): Promise<'cloud' | 'local' | 'external' | 'none'> {
  if (externalUrl && /^https?:\/\//i.test(externalUrl)) {
    onProgress?.(65, 'Opening APK download...');
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = externalUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.download = fileName || 'app.apk';
    document.body.appendChild(a);
    a.click();
    a.remove();
    onProgress?.(95, 'Starting download...');
    return 'external';
  }

  onProgress?.(18, 'Connecting to APK server...');
  const serverPath = buildServerApkPath(appId, versionCode, fileName);
  try {
    const probe = await fetch(serverPath, { method: 'HEAD' });
    const contentType = (probe.headers.get('content-type') || '').toLowerCase();
    if (probe.ok && contentType.includes('android.package-archive')) {
      onProgress?.(78, 'Starting APK download...');
      const a = document.createElement('a');
      a.style.display = 'none';
      a.href = serverPath;
      a.download = fileName || `${appId}.apk`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onProgress?.(95, 'Starting download...');
      return 'cloud';
    }
  } catch {
    // Fall through to client-side cloud chunk fetch & local cache
  }

  const safeVersion = Math.max(1, Math.round(versionCode || 1));
  const cacheKey = `${appId}_${safeVersion}`;
  const localBlob = await getLocalApkBlob(cacheKey);
  if (localBlob && localBlob.size > 0) {
    onProgress?.(85, 'Preparing APK download...');
    triggerBlobDownload(localBlob, fileName || `${appId}.apk`);
    onProgress?.(95, 'Starting download...');
    return 'local';
  }

  const cloudBlob = await fetchApkBlobFromCloudChunks(appId, safeVersion, onProgress);
  if (cloudBlob && cloudBlob.size > 0) {
    await saveLocalApkBlob(cacheKey, cloudBlob);
    onProgress?.(95, 'Starting download...');
    triggerBlobDownload(cloudBlob, fileName || `${appId}.apk`);
    return 'cloud';
  }

  return 'none';
}
