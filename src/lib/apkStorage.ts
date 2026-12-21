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

export async function triggerApkDownload(
  key: string,
  fileName: string,
  externalUrl?: string
): Promise<'local' | 'external' | 'none'> {
  const localBlob = await getLocalApkBlob(key);
  if (localBlob) {
    const url = URL.createObjectURL(localBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'app.apk';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'local';
  }
  if (externalUrl && /^https?:\/\//i.test(externalUrl)) {
    const a = document.createElement('a');
    a.href = externalUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.download = fileName || 'app.apk';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return 'external';
  }
  return 'none';
}
