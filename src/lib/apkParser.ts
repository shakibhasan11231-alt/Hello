import JSZip from 'jszip';
import { ParsedApkMetadata, VALIDATION_LIMITS } from '../types';

/**
 * Cleanly formats a raw APK filename into a readable fallback app name.
 */
function deriveNameFromFilename(fileName: string): string {
  const base = fileName.replace(/\.(apk|xapk|apks|zip)$/i, '');
  const cleaned = base
    .replace(/[-_.]?(v?\d+(\.\d+)+|release|debug|universal|arm64|armeabi|signed|unsigned|aligned)/gi, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Android App';
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .slice(0, VALIDATION_LIMITS.APP_NAME_MAX);
}

/**
 * Computes a real SHA-256 hex digest using Web Crypto API.
 * For very large files (>120MB), hashes the first 64MB + last 16MB + file size
 * to avoid exhausting browser RAM while remaining deterministic.
 */
async function computeSha256(file: File): Promise<string> {
  try {
    if (!window.crypto?.subtle) return '';
    if (file.size <= 120 * 1024 * 1024) {
      const buffer = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    }
    const head = new Uint8Array(await file.slice(0, 64 * 1024 * 1024).arrayBuffer());
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 16 * 1024 * 1024)).arrayBuffer());
    const combined = new Uint8Array(head.length + tail.length + 8);
    combined.set(head, 0);
    combined.set(tail, head.length);
    new DataView(combined.buffer).setFloat64(head.length + tail.length, file.size);
    const digest = await crypto.subtle.digest('SHA-256', combined.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  } catch {
    return '';
  }
}

/**
 * Decodes an Android Binary XML (AXML) string pool and extracts key manifest attributes.
 */
function parseBinaryAndroidManifest(buffer: ArrayBuffer): {
  packageName?: string;
  versionName?: string;
  versionCode?: number;
  minSdk?: number;
  targetSdk?: number;
  appLabel?: string;
  permissions: string[];
} {
  const result: {
    packageName?: string;
    versionName?: string;
    versionCode?: number;
    minSdk?: number;
    targetSdk?: number;
    appLabel?: string;
    permissions: string[];
  } = { permissions: [] };

  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 36) return result;

  const docType = view.getUint16(0, true);
  if (docType !== 0x0003) {
    // Plain-text XML fallback (some debug/test manifests)
    try {
      const text = new TextDecoder('utf-8').decode(bytes);
      const pkg = text.match(/package\s*=\s*["']([^"']+)["']/);
      const vName = text.match(/android:versionName\s*=\s*["']([^"']+)["']/);
      const vCode = text.match(/android:versionCode\s*=\s*["'](\d+)["']/);
      const minSdk = text.match(/android:minSdkVersion\s*=\s*["'](\d+)["']/);
      const targetSdk = text.match(/android:targetSdkVersion\s*=\s*["'](\d+)["']/);
      const label = text.match(/<application[^>]*android:label\s*=\s*["']([^"@][^"']*)["']/);
      const perms = Array.from(text.matchAll(/uses-permission[^>]*android:name\s*=\s*["']([^"']+)["']/g)).map(
        (m) => m[1]
      );
      if (pkg) result.packageName = pkg[1];
      if (vName) result.versionName = vName[1];
      if (vCode) result.versionCode = parseInt(vCode[1], 10);
      if (minSdk) result.minSdk = parseInt(minSdk[1], 10);
      if (targetSdk) result.targetSdk = parseInt(targetSdk[1], 10);
      if (label) result.appLabel = label[1];
      result.permissions = Array.from(new Set(perms)).slice(0, VALIDATION_LIMITS.PERMISSIONS_MAX);
    } catch {
      // ignore
    }
    return result;
  }

  let offset = view.getUint16(2, true);
  const strings: string[] = [];

  const readUtf16String = (pos: number): string => {
    const len = view.getUint16(pos, true);
    let str = '';
    for (let i = 0; i < len && pos + 2 + i * 2 + 1 < bytes.length; i++) {
      const code = view.getUint16(pos + 2 + i * 2, true);
      if (code === 0) break;
      str += String.fromCharCode(code);
    }
    return str;
  };

  const readUtf8String = (pos: number): string => {
    let p = pos;
    let charLen = bytes[p++];
    if (charLen & 0x80) p++;
    let byteLen = bytes[p++];
    if (byteLen & 0x80) {
      byteLen = ((byteLen & 0x7f) << 8) | bytes[p++];
    }
    const end = Math.min(p + byteLen, bytes.length);
    return new TextDecoder('utf-8').decode(bytes.subarray(p, end));
  };

  const getStr = (idx: number): string | undefined => {
    if (idx >= 0 && idx < strings.length) return strings[idx];
    return undefined;
  };

  const permSet = new Set<string>();

  while (offset + 8 <= bytes.length) {
    const chunkType = view.getUint16(offset, true);
    const headerSize = view.getUint16(offset + 2, true);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkSize < 8 || offset + chunkSize > bytes.length) break;

    if (chunkType === 0x0001 && offset + 28 <= bytes.length) {
      // String pool
      const stringCount = view.getUint32(offset + 8, true);
      const flags = view.getUint32(offset + 16, true);
      const stringsStart = view.getUint32(offset + 20, true);
      const isUtf8 = (flags & (1 << 8)) !== 0;

      for (let i = 0; i < stringCount; i++) {
        const entryOffsetPos = offset + headerSize + i * 4;
        if (entryOffsetPos + 4 > bytes.length) break;
        const strOffset = view.getUint32(entryOffsetPos, true);
        const absPos = offset + stringsStart + strOffset;
        if (absPos >= bytes.length) {
          strings.push('');
          continue;
        }
        strings.push(isUtf8 ? readUtf8String(absPos) : readUtf16String(absPos));
      }
    } else if (chunkType === 0x0102 && offset + 36 <= bytes.length) {
      // START_ELEMENT
      const nameIdx = view.getInt32(offset + 20, true);
      const attrStart = view.getUint16(offset + 24, true);
      const attrSize = view.getUint16(offset + 26, true);
      const attrCount = view.getUint16(offset + 28, true);
      const tagName = (getStr(nameIdx) || '').toLowerCase();

      const attrsBase = offset + 16 + attrStart;
      const attrs: Record<string, { str?: string; int?: number; type: number }> = {};

      for (let i = 0; i < attrCount; i++) {
        const aPos = attrsBase + i * attrSize;
        if (aPos + 20 > bytes.length) break;
        const attrNameIdx = view.getInt32(aPos + 4, true);
        const rawValueIdx = view.getInt32(aPos + 8, true);
        const dataType = bytes[aPos + 15];
        const data = view.getInt32(aPos + 16, true);
        const attrName = getStr(attrNameIdx) || '';
        const strVal =
          rawValueIdx >= 0
            ? getStr(rawValueIdx)
            : dataType === 0x03
              ? getStr(data)
              : undefined;
        attrs[attrName] = { str: strVal, int: data, type: dataType };
      }

      if (tagName === 'manifest') {
        if (attrs.package?.str) result.packageName = attrs.package.str;
        if (attrs.versionName?.str) result.versionName = attrs.versionName.str;
        if (attrs.versionCode?.int && attrs.versionCode.int > 0) {
          result.versionCode = attrs.versionCode.int;
        }
      } else if (tagName === 'uses-sdk') {
        if (attrs.minSdkVersion?.int && attrs.minSdkVersion.int > 0 && attrs.minSdkVersion.int < 100) {
          result.minSdk = attrs.minSdkVersion.int;
        }
        if (attrs.targetSdkVersion?.int && attrs.targetSdkVersion.int > 0 && attrs.targetSdkVersion.int < 100) {
          result.targetSdk = attrs.targetSdkVersion.int;
        }
      } else if (tagName === 'uses-permission' || tagName === 'uses-permission-sdk-23') {
        if (attrs.name?.str) permSet.add(attrs.name.str);
      } else if (tagName === 'application') {
        if (attrs.label?.str && !attrs.label.str.startsWith('@')) {
          result.appLabel = attrs.label.str;
        }
      }
    }

    offset += chunkSize;
  }

  result.permissions = Array.from(permSet).slice(0, VALIDATION_LIMITS.PERMISSIONS_MAX);
  return result;
}

/**
 * Compresses an image Blob into a compact Data URL strictly under maxBytes.
 */
async function compressImageBlob(
  blob: Blob,
  maxWidth: number,
  maxHeight: number,
  maxBytes: number,
  preferPng = false
): Promise<string> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        const scale = Math.min(1, maxWidth / width, maxHeight / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const mime = preferPng ? 'image/png' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(mime, 0.82);
        if (dataUrl.length > maxBytes) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (dataUrl.length > maxBytes) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.56);
        }
        if (dataUrl.length > maxBytes) {
          // Downscale further as safety net
          const smaller = document.createElement('canvas');
          smaller.width = Math.max(64, Math.round(width * 0.65));
          smaller.height = Math.max(64, Math.round(height * 0.65));
          const sCtx = smaller.getContext('2d');
          if (sCtx) {
            sCtx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
            dataUrl = smaller.toDataURL('image/jpeg', 0.6);
          }
        }
        URL.revokeObjectURL(url);
        resolve(dataUrl.length <= maxBytes ? dataUrl : '');
      } catch {
        URL.revokeObjectURL(url);
        resolve('');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('');
    };
    img.src = url;
  });
}

/**
 * Compresses an uploaded mobile gallery screenshot for safe Firestore storage.
 */
export async function compressGalleryImage(file: File): Promise<string> {
  return compressImageBlob(file, 960, 1280, VALIDATION_LIMITS.SCREENSHOT_DATA_URL_MAX, false);
}

/**
 * Compresses an uploaded custom app icon image for safe Firestore storage.
 */
export async function compressAppIcon(file: File): Promise<string> {
  return compressImageBlob(file, 192, 192, VALIDATION_LIMITS.ICON_DATA_URL_MAX, true);
}

/**
 * Extracts all metadata automatically from a dropped Android APK file.
 */
export async function parseApkFile(file: File): Promise<ParsedApkMetadata> {
  const notes: string[] = [];
  const sha256Promise = computeSha256(file);

  let packageName = '';
  let versionName = '';
  let versionCode = 1;
  let minSdk = 24;
  let targetSdk = 34;
  let appName = deriveNameFromFilename(file.name);
  let supportedAbis: string[] = [];
  let permissions: string[] = [];
  let iconDataUrl = '';
  let signatureDetected = false;
  let dexCount = 0;
  let entryCount = 0;
  let extractedFromManifest = false;

  try {
    const zip = await JSZip.loadAsync(file);
    const entries = Object.keys(zip.files);
    entryCount = entries.length;

    const abiSet = new Set<string>();
    const iconCandidates: { name: string; score: number }[] = [];

    for (const entryName of entries) {
      if (/^classes\d*\.dex$/i.test(entryName)) {
        dexCount++;
      }
      if (/^META-INF\/.*\.(RSA|DSA|EC|SF)$/i.test(entryName)) {
        signatureDetected = true;
      }
      const abiMatch = entryName.match(/^lib\/([^/]+)\//);
      if (abiMatch) {
        abiSet.add(abiMatch[1]);
      }

      // Look for raster launcher icon inside APK res/ folders
      if (/^res\/.*\.(png|webp)$/i.test(entryName)) {
        const lower = entryName.toLowerCase();
        let score = 0;
        if (lower.includes('ic_launcher_round') || lower.includes('ic_launcher')) score += 100;
        else if (lower.includes('app_icon') || lower.includes('icon')) score += 60;
        if (lower.includes('xxxhdpi')) score += 50;
        else if (lower.includes('xxhdpi')) score += 40;
        else if (lower.includes('xhdpi')) score += 30;
        else if (lower.includes('hdpi')) score += 20;
        else if (lower.includes('mdpi')) score += 10;
        if (lower.includes('foreground') || lower.includes('background') || lower.includes('monochrome')) {
          score -= 35;
        }
        if (score >= 60) {
          iconCandidates.push({ name: entryName, score });
        }
      }
    }

    supportedAbis = Array.from(abiSet).slice(0, VALIDATION_LIMITS.ABIS_MAX);
    if (supportedAbis.length === 0) {
      supportedAbis = ['universal'];
    }

    const manifestFile = zip.file('AndroidManifest.xml');
    if (manifestFile) {
      const manifestBuf = await manifestFile.async('arraybuffer');
      const parsed = parseBinaryAndroidManifest(manifestBuf);
      extractedFromManifest = true;

      if (parsed.packageName) {
        packageName = parsed.packageName.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, VALIDATION_LIMITS.PACKAGE_NAME_MAX);
        notes.push(`Captured package ID: ${packageName}`);
      }
      if (parsed.versionName) {
        versionName = parsed.versionName.slice(0, VALIDATION_LIMITS.VERSION_NAME_MAX);
        notes.push(`Captured version: ${versionName}`);
      }
      if (parsed.versionCode && parsed.versionCode > 0) {
        versionCode = parsed.versionCode;
        notes.push(`Captured version code: ${versionCode}`);
      }
      if (parsed.minSdk) minSdk = parsed.minSdk;
      if (parsed.targetSdk) targetSdk = parsed.targetSdk;
      if (parsed.appLabel) {
        appName = parsed.appLabel.slice(0, VALIDATION_LIMITS.APP_NAME_MAX);
        notes.push(`Captured app label: ${appName}`);
      }
      permissions = parsed.permissions;
      if (permissions.length > 0) {
        notes.push(`Detected ${permissions.length} permission${permissions.length === 1 ? '' : 's'}`);
      }
    } else {
      notes.push('No AndroidManifest.xml found; inferred defaults from file.');
    }

    // Try extracting highest-scored launcher icon
    iconCandidates.sort((a, b) => b.score - a.score);
    for (const candidate of iconCandidates.slice(0, 5)) {
      try {
        const zipEntry = zip.file(candidate.name);
        if (!zipEntry) continue;
        const raw = await zipEntry.async('blob');
        const compressed = await compressImageBlob(
          raw,
          192,
          192,
          VALIDATION_LIMITS.ICON_DATA_URL_MAX,
          true
        );
        if (compressed) {
          iconDataUrl = compressed;
          notes.push(`Extracted icon from ${candidate.name}`);
          break;
        }
      } catch {
        continue;
      }
    }
  } catch {
    notes.push('Could not unpack archive contents; captured file metadata and checksum.');
  }

  const apkSha256 = await sha256Promise;
  if (apkSha256) {
    notes.push('Computed SHA-256 integrity hash.');
  }

  // Ensure valid defaults matching Firestore rules constraints
  if (!packageName) {
    const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 28) || 'androidapp';
    packageName = `com.playnova.${slug}`;
  }
  if (!versionName) {
    const matchVer = file.name.match(/(\d+\.\d+(?:\.\d+)?)/);
    versionName = matchVer ? matchVer[1] : '1.0.0';
  }
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    versionCode = 1;
  }

  return {
    appName: appName.slice(0, VALIDATION_LIMITS.APP_NAME_MAX) || 'Android App',
    packageName: packageName.slice(0, VALIDATION_LIMITS.PACKAGE_NAME_MAX),
    versionName: versionName.slice(0, VALIDATION_LIMITS.VERSION_NAME_MAX),
    versionCode,
    minSdk: Math.min(100, Math.max(1, minSdk)),
    targetSdk: Math.min(100, Math.max(1, targetSdk)),
    apkFileName: file.name.slice(0, VALIDATION_LIMITS.APK_FILENAME_MAX),
    apkSizeBytes: Math.max(0, Math.round(file.size)),
    apkSha256: apkSha256.slice(0, VALIDATION_LIMITS.SHA256_MAX),
    supportedAbis,
    permissions,
    iconDataUrl,
    signatureDetected,
    dexCount,
    entryCount,
    extractedFromManifest,
    extractionNotes: notes,
  };
}
