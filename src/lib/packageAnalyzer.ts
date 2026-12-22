import JSZip from 'jszip';
import {
  type AppAnalysisDetails,
  type CertificateDetails,
  type CodePatternFinding,
  type DeepPackageAnalysisResult,
  type FieldSourceTag,
  type ManifestMetaDataEntry,
  type PackageFileType,
  type PermissionEntry,
  type SuspiciousUrlFinding,
} from '../publishingTypes';
import { VALIDATION_LIMITS } from '../types';
import { shortPermissionName } from './securityAnalyzer';

const HIGH_RISK_PERMS: Record<string, string> = {
  BIND_ACCESSIBILITY_SERVICE: 'Can read screen content and perform automated actions on behalf of the user.',
  SYSTEM_ALERT_WINDOW: 'Can draw floating overlays above other apps.',
  REQUEST_INSTALL_PACKAGES: 'Can prompt the user to install additional APK packages.',
  READ_SMS: 'Can read incoming and stored SMS messages.',
  SEND_SMS: 'Can send SMS messages directly.',
  RECEIVE_SMS: 'Can intercept incoming SMS messages.',
  READ_CALL_LOG: 'Can inspect phone call history.',
  WRITE_CALL_LOG: 'Can modify call history records.',
  PROCESS_OUTGOING_CALLS: 'Can monitor or redirect outgoing calls.',
  MANAGE_EXTERNAL_STORAGE: 'Requests broad all-files access across device storage.',
  DEVICE_ADMIN: 'Can enforce device administration policies.',
  PACKAGE_USAGE_STATS: 'Can track usage of other installed apps.',
  QUERY_ALL_PACKAGES: 'Can enumerate all apps installed on the device.',
};

const MODERATE_RISK_PERMS: Record<string, string> = {
  CAMERA: 'Accesses the device camera.',
  RECORD_AUDIO: 'Accesses the microphone for recording.',
  ACCESS_FINE_LOCATION: 'Reads precise GPS location.',
  ACCESS_COARSE_LOCATION: 'Reads approximate network location.',
  ACCESS_BACKGROUND_LOCATION: 'Reads location while running in the background.',
  READ_CONTACTS: 'Reads saved contacts.',
  WRITE_CONTACTS: 'Modifies saved contacts.',
  READ_EXTERNAL_STORAGE: 'Reads shared storage files and media.',
  WRITE_EXTERNAL_STORAGE: 'Writes files to shared storage.',
  READ_MEDIA_IMAGES: 'Reads images from gallery.',
  READ_MEDIA_VIDEO: 'Reads videos from gallery.',
  CALL_PHONE: 'Can initiate phone calls directly.',
  READ_PHONE_STATE: 'Reads cellular network and phone state.',
  BLUETOOTH_CONNECT: 'Connects to paired Bluetooth devices.',
  POST_NOTIFICATIONS: 'Displays push or local notifications.',
};

const NORMAL_PERM_NOTES: Record<string, string> = {
  INTERNET: 'Standard network access.',
  ACCESS_NETWORK_STATE: 'Reads Wi-Fi and mobile connectivity state.',
  ACCESS_WIFI_STATE: 'Reads current Wi-Fi status.',
  WAKE_LOCK: 'Keeps CPU/screen awake during active work.',
  VIBRATE: 'Uses the vibration motor.',
  RECEIVE_BOOT_COMPLETED: 'Schedules background work after reboot.',
  FOREGROUND_SERVICE: 'Runs visible foreground services.',
  BILLING: 'Supports in-app purchases.',
};

const SDK_SIGNATURES: { name: string; match: RegExp }[] = [
  { name: 'Firebase SDK', match: /com\/google\/firebase|firebase-core|firebase_common/i },
  { name: 'Google Play Services', match: /com\/google\/android\/gms/i },
  { name: 'Google Mobile Ads (AdMob)', match: /com\/google\/android\/gms\/ads|play-services-ads/i },
  { name: 'Google Play Billing', match: /com\/android\/billingclient/i },
  { name: 'Flutter Engine', match: /libflutter\.so|flutter_assets\//i },
  { name: 'React Native', match: /libhermes\.so|index\.android\.bundle|libreactnative/i },
  { name: 'Unity Engine', match: /libunity\.so|libil2cpp\.so/i },
  { name: 'Kotlin Runtime', match: /kotlin\/jvm|META-INF\/.*kotlin_module/i },
  { name: 'OkHttp', match: /okhttp3\/|META-INF\/okhttp/i },
  { name: 'Retrofit', match: /retrofit2\//i },
  { name: 'Glide Image Loader', match: /com\/bumptech\/glide/i },
  { name: 'Room Database', match: /androidx\/room/i },
  { name: 'WorkManager', match: /androidx\/work/i },
  { name: 'Sentry', match: /io\/sentry/i },
  { name: 'Crashlytics', match: /firebase\/crashlytics/i },
  { name: 'Facebook SDK', match: /com\/facebook\/FacebookSdk|facebook-core/i },
  { name: 'OneSignal', match: /com\/onesignal/i },
  { name: 'AppsFlyer', match: /com\/appsflyer/i },
  { name: 'AndroidX Core', match: /androidx\/core|META-INF\/androidx\./i },
];

const SUSPICIOUS_CODE_RULES: {
  pattern: RegExp;
  label: string;
  category: string;
  severity: 'warning' | 'critical';
  detail: string;
}[] = [
  {
    pattern: /DexClassLoader|PathClassLoader|InMemoryDexClassLoader/,
    label: 'Dynamic DEX Loading',
    category: 'Dynamic Code Execution',
    severity: 'critical',
    detail: 'Contains API references capable of loading executable code dynamically at runtime.',
  },
  {
    pattern: /Runtime\.getRuntime|getRuntime\(\)\.exec|ProcessBuilder|\/system\/bin\/sh|\/system\/xbin\/su/,
    label: 'Shell / Root Command Execution',
    category: 'System Execution',
    severity: 'critical',
    detail: 'References shell command execution or root binary paths.',
  },
  {
    pattern: /SmsManager|sendTextMessage|pdus|READ_SMS/,
    label: 'SMS Interception / Dispatch API',
    category: 'Sensitive Messaging',
    severity: 'warning',
    detail: 'References Android SMS APIs that can read or send text messages.',
  },
  {
    pattern: /AccessibilityService|GLOBAL_ACTION_/,
    label: 'Accessibility Service Control',
    category: 'Accessibility Abuse Risk',
    severity: 'warning',
    detail: 'References AccessibilityService automation hooks.',
  },
  {
    pattern: /DevicePolicyManager|lockNow|wipeData/,
    label: 'Device Admin Control API',
    category: 'Elevated Control',
    severity: 'warning',
    detail: 'References DevicePolicyManager administrative actions.',
  },
  {
    pattern: /KeyStore|Cipher\.getInstance\("AES\/ECB|TrustManager|X509TrustManager/,
    label: 'Weak Crypto / Custom TrustManager',
    category: 'Transport & Crypto',
    severity: 'warning',
    detail: 'Contains custom TLS trust manager or ECB cipher mode indicator; verify secure TLS validation.',
  },
  {
    pattern: /setJavaScriptEnabled|addJavascriptInterface/,
    label: 'WebView JavaScript Bridge',
    category: 'WebView Security',
    severity: 'warning',
    detail: 'Exposes JavaScript bridge inside WebView; ensure strict origin allowlisting.',
  },
  {
    pattern: /ngrok\.io|bit\.ly|tinyurl\.com|pastebin\.com|discord\.com\/api\/webhooks|api\.telegram\.org\/bot/,
    label: 'Suspicious Remote Endpoint Pattern',
    category: 'Exfiltration / C2 Indicator',
    severity: 'critical',
    detail: 'Matches known tunneling, paste, or webhook URL patterns often abused for data exfiltration.',
  },
];

function classifyPermission(raw: string): PermissionEntry {
  const shortName = shortPermissionName(raw);
  if (HIGH_RISK_PERMS[shortName]) {
    return {
      raw,
      shortName,
      level: 'high',
      reason: HIGH_RISK_PERMS[shortName],
      explanation: '',
    };
  }
  if (MODERATE_RISK_PERMS[shortName]) {
    return {
      raw,
      shortName,
      level: 'moderate',
      reason: MODERATE_RISK_PERMS[shortName],
      explanation: '',
    };
  }
  return {
    raw,
    shortName,
    level: 'normal',
    reason: NORMAL_PERM_NOTES[shortName] || 'Standard Android permission.',
    explanation: '',
  };
}

function bytesToHexUpper(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

async function computeBufferSha256(buffer: ArrayBuffer): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return '';
    const digest = await subtle.digest('SHA-256', buffer);
    return bytesToHexUpper(digest);
  } catch {
    return '';
  }
}

async function computeFileSha256(file: Blob): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return '';
    if (file.size <= 120 * 1024 * 1024) {
      const buffer = await file.arrayBuffer();
      return bytesToHexUpper(await subtle.digest('SHA-256', buffer));
    }
    const head = new Uint8Array(await file.slice(0, 64 * 1024 * 1024).arrayBuffer());
    const tail = new Uint8Array(
      await file.slice(Math.max(0, file.size - 16 * 1024 * 1024)).arrayBuffer()
    );
    const combined = new Uint8Array(head.length + tail.length + 8);
    combined.set(head, 0);
    combined.set(tail, head.length);
    new DataView(combined.buffer).setFloat64(head.length + tail.length, file.size);
    return bytesToHexUpper(await subtle.digest('SHA-256', combined.buffer));
  } catch {
    return '';
  }
}

function detectFileType(fileName: string, entryNames: string[]): PackageFileType {
  if (/\.aab$/i.test(fileName)) return 'aab';
  if (entryNames.includes('BundleConfig.pb') || entryNames.some((n) => n.startsWith('base/manifest/'))) {
    return 'aab';
  }
  return 'apk';
}

function checkApkSigningBlock(bytes: Uint8Array): boolean {
  // Magic ASCII: "APK Sig Block 42" appears 16 bytes before End of Central Directory (or near footer)
  const magic = [65, 80, 75, 32, 83, 105, 103, 32, 66, 108, 111, 99, 107, 32, 52, 50];
  const scanLimit = Math.min(bytes.length, 4 * 1024 * 1024);
  const start = Math.max(0, bytes.length - scanLimit);
  for (let i = start; i <= bytes.length - magic.length; i++) {
    let match = true;
    for (let j = 0; j < magic.length; j++) {
      if (bytes[i + j] !== magic[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

function extractReadableCertHints(certBytes: Uint8Array): {
  issuer: string;
  subject: string;
  serialHint: string;
  certAlgorithm: string;
} {
  // Decode printable ASCII spans from DER/PKCS#7 blob without fabricating nonexistent fields.
  const text = new TextDecoder('latin1').decode(certBytes);
  const printableTokens = (text.match(/[A-Za-z0-9@._\- ,+=()/:]{4,80}/g) || []).filter(
    (t) => /[A-Za-z]{2,}/.test(t) && !/^[A-Z0-9+/=]{24,}$/.test(t)
  );
  const uniq = Array.from(new Set(printableTokens.map((t) => t.trim()))).slice(0, 20);

  let certAlgorithm = 'Unknown';
  if (/SHA256withRSA|1\.2\.840\.113549\.1\.1\.11/i.test(text) || certBytes.length > 0) {
    // Check common OID byte sequences for SHA256withRSA / ECDSA / SHA1withRSA
    const hex = Array.from(certBytes.subarray(0, Math.min(certBytes.length, 4096)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    if (hex.includes('2a864886f70d01010b')) certAlgorithm = 'SHA256withRSA';
    else if (hex.includes('2a864886f70d010105')) certAlgorithm = 'SHA1withRSA';
    else if (hex.includes('2a8648ce3d040302')) certAlgorithm = 'SHA256withECDSA';
  }

  const cnMatch = uniq.filter((t) => /^[A-Za-z][A-Za-z0-9 .,'&-]{2,50}$/.test(t));
  const issuer = cnMatch.slice(0, 2).join(', ') || '';
  const subject = cnMatch.length > 2 ? cnMatch.slice(0, 3).join(', ') : issuer;
  const serialHint =
    certBytes.length >= 16
      ? bytesToHexUpper(certBytes.slice(0, 8).buffer).replace(/(.{2})(?=.)/g, '$1:')
      : '';

  return { issuer, subject, serialHint, certAlgorithm };
}

interface ParsedManifest {
  format: 'axml' | 'xml' | 'protobuf' | 'unavailable';
  packageName?: string;
  versionName?: string;
  versionCode?: number;
  minSdk?: number;
  targetSdk?: number;
  appLabel?: string;
  permissions: string[];
  activities: string[];
  services: string[];
  receivers: string[];
  providers: string[];
  metadata: ManifestMetaDataEntry[];
}

function parsePlainXmlManifest(text: string): ParsedManifest {
  const pkg = text.match(/package\s*=\s*["']([^"']+)["']/)?.[1];
  const vName = text.match(/android:versionName\s*=\s*["']([^"']+)["']/)?.[1];
  const vCodeRaw = text.match(/android:versionCode\s*=\s*["'](\d+)["']/)?.[1];
  const minSdkRaw = text.match(/android:minSdkVersion\s*=\s*["'](\d+)["']/)?.[1];
  const targetSdkRaw = text.match(/android:targetSdkVersion\s*=\s*["'](\d+)["']/)?.[1];
  const label = text.match(/<application[^>]*android:label\s*=\s*["']([^"@][^"']*)["']/)?.[1];

  const extractTags = (tag: string) =>
    Array.from(
      text.matchAll(new RegExp(`<(?:${tag})[^>]*android:name\\s*=\\s*["']([^"']+)["']`, 'gi'))
    )
      .map((m) => m[1])
      .filter((v): v is string => typeof v === 'string' && v.length > 0);

  const metadata: ManifestMetaDataEntry[] = Array.from(
    text.matchAll(/<meta-data[^>]*android:name\s*=\s*["']([^"']+)["'][^>]*(?:android:value\s*=\s*["']([^"']*)["'])?/gi)
  ).map((m) => ({ name: m[1], value: m[2] || '' }));

  return {
    format: 'xml',
    packageName: pkg,
    versionName: vName,
    versionCode: vCodeRaw ? parseInt(vCodeRaw, 10) : undefined,
    minSdk: minSdkRaw ? parseInt(minSdkRaw, 10) : undefined,
    targetSdk: targetSdkRaw ? parseInt(targetSdkRaw, 10) : undefined,
    appLabel: label,
    permissions: Array.from(new Set(extractTags('uses-permission|uses-permission-sdk-23'))),
    activities: Array.from(new Set(extractTags('activity'))),
    services: Array.from(new Set(extractTags('service'))),
    receivers: Array.from(new Set(extractTags('receiver'))),
    providers: Array.from(new Set(extractTags('provider'))),
    metadata: metadata.slice(0, 40),
  };
}

function parseAxmlManifest(buffer: ArrayBuffer): ParsedManifest {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const out: ParsedManifest = {
    format: 'axml',
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
    metadata: [],
  };

  if (bytes.length < 36) {
    out.format = 'unavailable';
    return out;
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
    const charLen = bytes[p++];
    if (charLen & 0x80) p++;
    let byteLen = bytes[p++];
    if (byteLen & 0x80) {
      byteLen = ((byteLen & 0x7f) << 8) | bytes[p++];
    }
    return new TextDecoder('utf-8').decode(bytes.subarray(p, Math.min(p + byteLen, bytes.length)));
  };

  const getStr = (idx: number): string | undefined =>
    idx >= 0 && idx < strings.length ? strings[idx] : undefined;

  const permSet = new Set<string>();
  const actSet = new Set<string>();
  const svcSet = new Set<string>();
  const rcvSet = new Set<string>();
  const prvSet = new Set<string>();

  while (offset + 8 <= bytes.length) {
    const chunkType = view.getUint16(offset, true);
    const headerSize = view.getUint16(offset + 2, true);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkSize < 8 || offset + chunkSize > bytes.length) break;

    if (chunkType === 0x0001 && offset + 28 <= bytes.length) {
      const stringCount = view.getUint32(offset + 8, true);
      const flags = view.getUint32(offset + 16, true);
      const stringsStart = view.getUint32(offset + 20, true);
      const isUtf8 = (flags & (1 << 8)) !== 0;

      for (let i = 0; i < stringCount; i++) {
        const entryOffsetPos = offset + headerSize + i * 4;
        if (entryOffsetPos + 4 > bytes.length) break;
        const strOffset = view.getUint32(entryOffsetPos, true);
        const absPos = offset + stringsStart + strOffset;
        strings.push(
          absPos < bytes.length
            ? isUtf8
              ? readUtf8String(absPos)
              : readUtf16String(absPos)
            : ''
        );
      }
    } else if (chunkType === 0x0102 && offset + 36 <= bytes.length) {
      const nameIdx = view.getInt32(offset + 20, true);
      const attrStart = view.getUint16(offset + 24, true);
      const attrSize = view.getUint16(offset + 26, true);
      const attrCount = view.getUint16(offset + 28, true);
      const tagName = (getStr(nameIdx) || '').toLowerCase();

      const attrs: Record<string, { str?: string; int?: number }> = {};
      const attrsBase = offset + 16 + attrStart;
      for (let i = 0; i < attrCount; i++) {
        const aPos = attrsBase + i * attrSize;
        if (aPos + 20 > bytes.length) break;
        const attrName = getStr(view.getInt32(aPos + 4, true)) || '';
        const rawValueIdx = view.getInt32(aPos + 8, true);
        const dataType = bytes[aPos + 15];
        const data = view.getInt32(aPos + 16, true);
        const strVal = rawValueIdx >= 0 ? getStr(rawValueIdx) : dataType === 0x03 ? getStr(data) : undefined;
        attrs[attrName] = { str: strVal, int: data };
      }

      if (tagName === 'manifest') {
        if (attrs.package?.str) out.packageName = attrs.package.str;
        if (attrs.versionName?.str) out.versionName = attrs.versionName.str;
        if (attrs.versionCode?.int && attrs.versionCode.int > 0) out.versionCode = attrs.versionCode.int;
      } else if (tagName === 'uses-sdk') {
        if (attrs.minSdkVersion?.int && attrs.minSdkVersion.int > 0 && attrs.minSdkVersion.int < 100) {
          out.minSdk = attrs.minSdkVersion.int;
        }
        if (attrs.targetSdkVersion?.int && attrs.targetSdkVersion.int > 0 && attrs.targetSdkVersion.int < 100) {
          out.targetSdk = attrs.targetSdkVersion.int;
        }
      } else if (tagName === 'uses-permission' || tagName === 'uses-permission-sdk-23') {
        if (attrs.name?.str) permSet.add(attrs.name.str);
      } else if (tagName === 'application') {
        if (attrs.label?.str && !attrs.label.str.startsWith('@')) out.appLabel = attrs.label.str;
      } else if (tagName === 'activity' || tagName === 'activity-alias') {
        if (attrs.name?.str) actSet.add(attrs.name.str);
      } else if (tagName === 'service') {
        if (attrs.name?.str) svcSet.add(attrs.name.str);
      } else if (tagName === 'receiver') {
        if (attrs.name?.str) rcvSet.add(attrs.name.str);
      } else if (tagName === 'provider') {
        if (attrs.name?.str) prvSet.add(attrs.name.str);
      } else if (tagName === 'meta-data' && attrs.name?.str && out.metadata.length < 40) {
        out.metadata.push({
          name: attrs.name.str,
          value: attrs.value?.str ?? (attrs.value?.int !== undefined ? String(attrs.value.int) : ''),
        });
      }
    }
    offset += chunkSize;
  }

  out.permissions = Array.from(permSet);
  out.activities = Array.from(actSet).slice(0, 80);
  out.services = Array.from(svcSet).slice(0, 60);
  out.receivers = Array.from(rcvSet).slice(0, 60);
  out.providers = Array.from(prvSet).slice(0, 40);
  return out;
}

/**
 * Best-effort extraction from AAB protobuf-encoded base/manifest/AndroidManifest.xml.
 * Extracts genuine embedded strings (package name, permissions, components, version patterns).
 */
function parseAabProtobufManifest(buffer: ArrayBuffer): ParsedManifest {
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder('latin1').decode(bytes);
  const tokens = Array.from(new Set(text.match(/[a-zA-Z0-9._:/$-]{3,160}/g) || []));

  const permissions = tokens.filter((t) => /^android\.permission\.[A-Z0-9_]+$/.test(t));
  const pkgCandidates = tokens.filter(
    (t) =>
      /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(t) &&
      !t.startsWith('android.') &&
      !t.startsWith('http.') &&
      !t.startsWith('schemas.') &&
      !t.includes('Activity') &&
      !t.includes('Service')
  );
  const activities = tokens.filter((t) => /Activity$|MainActivity|SplashActivity/.test(t)).slice(0, 60);
  const services = tokens.filter((t) => /Service$/.test(t) && t.includes('.')).slice(0, 40);
  const receivers = tokens.filter((t) => /Receiver$/.test(t) && t.includes('.')).slice(0, 40);
  const providers = tokens.filter((t) => /Provider$/.test(t) && t.includes('.')).slice(0, 30);

  const verMatch = text.match(/versionName[^A-Za-z0-9]{1,8}(\d+\.\d+(?:\.\d+)?)/i);
  const minSdkMatch = text.match(/minSdkVersion[^0-9]{1,12}(\d{2})/);
  const targetSdkMatch = text.match(/targetSdkVersion[^0-9]{1,12}(\d{2})/);
  const labelMatch = text.match(/label[^A-Za-z0-9]{1,8}([A-Za-z][A-Za-z0-9 _-]{2,40})/);

  const metadata: ManifestMetaDataEntry[] = [];
  for (const t of tokens) {
    if (/(com\.google\.firebase|com\.google\.android\.gms\.ads|flutterEmbedding|unity\.)/i.test(t) && metadata.length < 30) {
      metadata.push({ name: t, value: '(from AAB manifest)' });
    }
  }

  return {
    format: 'protobuf',
    packageName: pkgCandidates[0],
    versionName: verMatch?.[1],
    minSdk: minSdkMatch ? parseInt(minSdkMatch[1], 10) : undefined,
    targetSdk: targetSdkMatch ? parseInt(targetSdkMatch[1], 10) : undefined,
    appLabel: labelMatch?.[1] && !/^(android|manifest|application|http)/i.test(labelMatch[1]) ? labelMatch[1].trim() : undefined,
    permissions: Array.from(new Set(permissions)),
    activities,
    services,
    receivers,
    providers,
    metadata,
  };
}

function scanTextForUrls(text: string, sourceFile: string, outMap: Map<string, SuspiciousUrlFinding>) {
  const urls = text.match(/https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]{5,180}/g) || [];
  for (const rawUrl of urls) {
    const clean = rawUrl.replace(/[),.;'"<>]+$/, '');
    if (outMap.has(clean)) continue;
    // Skip standard harmless schema/namespace URLs
    if (/schemas\.android\.com|www\.w3\.org|ns\.adobe\.com|apache\.org\/licenses|xml\.org|github\.com\/google|developers\.google\.com|play\.google\.com/i.test(clean)) {
      continue;
    }

    let severity: 'info' | 'warning' | 'critical' = 'info';
    let reason = 'Embedded external URL detected.';

    if (/^http:\/\//i.test(clean) && !/localhost|127\.0\.0\.1|example\.com/i.test(clean)) {
      severity = 'warning';
      reason = 'Uses unencrypted HTTP transport (cleartext traffic risk).';
    }
    if (/^https?:\/\/(\d{1,3}\.){3}\d{1,3}(:\d+)?/i.test(clean)) {
      severity = 'critical';
      reason = 'Connects directly to a raw IP address instead of a verified domain.';
    }
    if (/\.(xyz|top|tk|ml|ga|cf|onion|ru\/|pw\/)|ngrok\.io|pastebin\.com|discord\.com\/api\/webhooks|api\.telegram\.org\/bot/i.test(clean)) {
      severity = 'critical';
      reason = 'Matches suspicious tunneling, webhook, or high-abuse URL indicator.';
    }

    if (severity !== 'info' || outMap.size < 40) {
      outMap.set(clean, { url: clean, sourceFile, severity, reason });
    }
    if (outMap.size >= 80) break;
  }
}

async function compressIconBrowser(blob: Blob): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return '';
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const size = Math.min(192, Math.max(img.width, img.height) || 192);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > VALIDATION_LIMITS.ICON_DATA_URL_MAX) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        }
        URL.revokeObjectURL(url);
        resolve(dataUrl.length <= VALIDATION_LIMITS.ICON_DATA_URL_MAX ? dataUrl : '');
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

function deriveAppName(fileName: string): string {
  const base = fileName.replace(/\.(apk|aab|xapk|apks|zip)$/i, '');
  const cleaned = base
    .replace(/[-_.]?(v?\d+(\.\d+)+|release|debug|universal|arm64|armeabi|signed|unsigned|aligned)/gi, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, VALIDATION_LIMITS.APP_NAME_MAX);
}

/**
 * Full real APK & AAB analyzer used by the Play Nova Publishing Center.
 * Works on Browser `File` objects and Node.js `Blob` / `Uint8Array` via `analyzePackageBlob`.
 */
export async function analyzePackageFile(file: File): Promise<DeepPackageAnalysisResult> {
  return analyzePackageBlob(file, file.name);
}

export async function analyzePackageBlob(
  blob: Blob,
  fileName: string
): Promise<DeepPackageAnalysisResult> {
  const sha256Promise = computeFileSha256(blob);
  const notes: string[] = [];
  const fieldSources: Record<string, FieldSourceTag> = {};

  const certificate: CertificateDetails = {
    signatureDetected: false,
    signatureSchemes: [],
    metaInfFiles: [],
    issuer: '',
    subject: '',
    serialHint: '',
    certFingerprintSha256: '',
    certAlgorithm: 'Unknown',
    hasV2V3SigningBlock: false,
    notes: [],
  };

  let fileType: PackageFileType = /\.aab$/i.test(fileName) ? 'aab' : 'apk';
  let appLabel = '';
  let packageName = '';
  let versionName = '';
  let versionCode = 0;
  let minSdk = 0;
  let targetSdk = 0;
  let supportedAbis: string[] = [];
  let permissions: PermissionEntry[] = [];
  let activities: string[] = [];
  let services: string[] = [];
  let receivers: string[] = [];
  let providers: string[] = [];
  let applicationMetadata: ManifestMetaDataEntry[] = [];
  let sdkInfo: string[] = [];
  let nativeLibraries: string[] = [];
  let embeddedAssets: string[] = [];
  let nestedExecutables: string[] = [];
  let suspiciousUrls: SuspiciousUrlFinding[] = [];
  let codePatterns: CodePatternFinding[] = [];
  let dexCount = 0;
  let entryCount = 0;
  let iconDataUrl = '';
  let manifestFormat: AppAnalysisDetails['manifestFormat'] = 'unavailable';
  let bundleConfigPresent = false;
  let uncompressedTotalBytes = 0;
  let archiveReadable = false;
  let parseError: string | undefined;

  try {
    // Detect APK Signature Scheme v2/v3 block if file <= 80 MB
    if (blob.size <= 80 * 1024 * 1024) {
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      if (checkApkSigningBlock(rawBytes)) {
        certificate.hasV2V3SigningBlock = true;
        certificate.signatureDetected = true;
        certificate.signatureSchemes.push('v2/v3');
        certificate.notes.push('APK Signing Block v2/v3 magic header verified in binary.');
      }
    }

    const zip = await JSZip.loadAsync(blob);
    archiveReadable = true;
    const entries = Object.keys(zip.files);
    entryCount = entries.length;
    fileType = detectFileType(fileName, entries);
    bundleConfigPresent = entries.includes('BundleConfig.pb');
    notes.push(`Archive format detected: ${fileType.toUpperCase()} (${entryCount} entries)`);

    const abiSet = new Set<string>();
    const sdkSet = new Set<string>();
    const urlMap = new Map<string, SuspiciousUrlFinding>();
    const patternSeen = new Set<string>();
    const iconCandidates: { name: string; score: number }[] = [];
    const certEntryNames: string[] = [];
    const scannableEntries: string[] = [];

    for (const entryName of entries) {
      const zObj = zip.files[entryName];
      if (!zObj.dir) {
        const internalData = zObj as unknown as { _data?: { uncompressedSize?: number } };
        uncompressedTotalBytes += Number(internalData?._data?.uncompressedSize || 0);
      }

      if (/^(base\/dex\/)?classes\d*\.dex$/i.test(entryName)) {
        dexCount++;
        scannableEntries.push(entryName);
      }
      if (/^META-INF\//i.test(entryName) && !zObj.dir) {
        certificate.metaInfFiles.push(entryName);
        if (/\.(RSA|DSA|EC)$/i.test(entryName)) {
          certEntryNames.push(entryName);
          certificate.signatureDetected = true;
          if (!certificate.signatureSchemes.includes('v1 (JAR)')) {
            certificate.signatureSchemes.push('v1 (JAR)');
          }
        } else if (/\.SF$/i.test(entryName)) {
          certificate.signatureDetected = true;
          if (!certificate.signatureSchemes.includes('v1 (JAR)')) {
            certificate.signatureSchemes.push('v1 (JAR)');
          }
        }
      }

      const abiMatch = entryName.match(/^(?:base\/)?lib\/([^/]+)\//);
      if (abiMatch) abiSet.add(abiMatch[1]);
      if (/^(?:base\/)?lib\/.+\.so$/i.test(entryName)) {
        nativeLibraries.push(entryName);
      }
      if (/^(?:base\/)?assets\//i.test(entryName) && !zObj.dir) {
        embeddedAssets.push(entryName);
        if (/\.(apk|dex|jar|so|elf|sh|bat|exe|ps1)$/i.test(entryName)) {
          nestedExecutables.push(entryName);
        }
        if (/\.(js|json|xml|txt|cfg|conf|properties|html|bundle)$/i.test(entryName)) {
          scannableEntries.push(entryName);
        }
      }

      for (const sig of SDK_SIGNATURES) {
        if (sig.match.test(entryName)) sdkSet.add(sig.name);
      }

      if (/^(?:base\/)?res\/.*\.(png|webp)$/i.test(entryName)) {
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
        if (score >= 60) iconCandidates.push({ name: entryName, score });
      }
    }

    supportedAbis = Array.from(abiSet).slice(0, 16);
    if (supportedAbis.length === 0) {
      supportedAbis = ['universal'];
    }

    // Parse manifest
    const manifestPath =
      fileType === 'aab' && zip.file('base/manifest/AndroidManifest.xml')
        ? 'base/manifest/AndroidManifest.xml'
        : zip.file('AndroidManifest.xml')
          ? 'AndroidManifest.xml'
          : zip.file('base/manifest/AndroidManifest.xml')
            ? 'base/manifest/AndroidManifest.xml'
            : null;

    if (manifestPath) {
      const mBuf = await zip.file(manifestPath)!.async('arraybuffer');
      const mView = new DataView(mBuf);
      const header = mBuf.byteLength >= 4 ? mView.getUint16(0, true) : 0;
      const headText = new TextDecoder('utf-8').decode(new Uint8Array(mBuf.slice(0, Math.min(200, mBuf.byteLength))));

      let parsed: ParsedManifest;
      if (header === 0x0003) {
        parsed = parseAxmlManifest(mBuf);
      } else if (headText.includes('<manifest') || headText.includes('<?xml')) {
        parsed = parsePlainXmlManifest(new TextDecoder('utf-8').decode(mBuf));
      } else {
        parsed = parseAabProtobufManifest(mBuf);
      }

      manifestFormat = parsed.format;
      if (parsed.packageName) packageName = parsed.packageName.slice(0, 180);
      if (parsed.versionName) versionName = parsed.versionName.slice(0, 60);
      if (parsed.versionCode && parsed.versionCode > 0) versionCode = parsed.versionCode;
      if (parsed.minSdk && parsed.minSdk > 0) minSdk = parsed.minSdk;
      if (parsed.targetSdk && parsed.targetSdk > 0) targetSdk = parsed.targetSdk;
      if (parsed.appLabel) appLabel = parsed.appLabel.slice(0, 120);
      permissions = parsed.permissions.map(classifyPermission);
      activities = parsed.activities;
      services = parsed.services;
      receivers = parsed.receivers;
      providers = parsed.providers;
      applicationMetadata = parsed.metadata;
      notes.push(`Parsed ${manifestPath} (${parsed.format.toUpperCase()})`);
    } else {
      notes.push('Manifest file was not found inside this archive.');
    }

    // Parse certificate metadata from META-INF/*.RSA|DSA|EC
    if (certEntryNames.length > 0) {
      const cEntry = zip.file(certEntryNames[0]);
      if (cEntry) {
        const cBuf = await cEntry.async('arraybuffer');
        const cBytes = new Uint8Array(cBuf);
        certificate.certFingerprintSha256 = await computeBufferSha256(cBuf);
        const hints = extractReadableCertHints(cBytes);
        certificate.issuer = hints.issuer;
        certificate.subject = hints.subject;
        certificate.serialHint = hints.serialHint;
        certificate.certAlgorithm = hints.certAlgorithm;
        certificate.notes.push(`Certificate file inspected: ${certEntryNames[0]}`);
      }
    } else if (!certificate.signatureDetected) {
      certificate.notes.push('No JAR signature (META-INF/*.RSA|DSA|EC) or v2/v3 signing block detected.');
    }

    // Static scan of up to 12 DEX / asset text files (capped at 6MB each) for URLs, SDKs, and suspicious APIs
    for (const scanName of scannableEntries.slice(0, 12)) {
      const entry = zip.file(scanName);
      if (!entry) continue;
      try {
        const buf = await entry.async('arraybuffer');
        const sliceLen = Math.min(buf.byteLength, 4 * 1024 * 1024);
        const content = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, sliceLen));

        scanTextForUrls(content, scanName, urlMap);

        for (const sig of SDK_SIGNATURES) {
          if (sig.match.test(content)) sdkSet.add(sig.name);
        }

        for (const rule of SUSPICIOUS_CODE_RULES) {
          const key = `${rule.label}:${scanName}`;
          if (!patternSeen.has(key) && rule.pattern.test(content)) {
            patternSeen.add(key);
            codePatterns.push({
              pattern: rule.label,
              category: rule.category,
              sourceFile: scanName,
              severity: rule.severity,
              detail: rule.detail,
            });
          }
        }
      } catch {
        continue;
      }
    }

    // Also include URLs spotted inside manifest meta-data
    for (const md of applicationMetadata) {
      if (md.value) scanTextForUrls(md.value, 'AndroidManifest.xml', urlMap);
    }

    suspiciousUrls = Array.from(urlMap.values()).slice(0, 80);
    sdkInfo = Array.from(sdkSet).slice(0, 40);

    // Extract highest-resolution launcher icon
    iconCandidates.sort((a, b) => b.score - a.score);
    for (const cand of iconCandidates.slice(0, 5)) {
      try {
        const z = zip.file(cand.name);
        if (!z) continue;
        const imgBlob = await z.async('blob');
        const dataUrl = await compressIconBrowser(imgBlob);
        if (dataUrl) {
          iconDataUrl = dataUrl;
          notes.push(`Extracted app icon from ${cand.name}`);
          break;
        }
      } catch {
        continue;
      }
    }
  } catch (err) {
    archiveReadable = false;
    parseError = err instanceof Error ? err.message : 'Unable to read archive as valid ZIP/APK/AAB.';
    notes.push(`Archive parse failed: ${parseError}`);
  }

  const sha256 = await sha256Promise;
  const fallbackName = deriveAppName(fileName);
  const appName = appLabel || fallbackName || 'Untitled App';

  fieldSources.appName = appLabel ? 'verified' : fallbackName ? 'manual' : 'missing';
  fieldSources.appLabel = appLabel ? 'verified' : 'missing';
  fieldSources.packageName = packageName ? 'verified' : 'missing';
  fieldSources.versionName = versionName ? 'verified' : 'missing';
  fieldSources.versionCode = versionCode > 0 ? 'verified' : 'missing';
  fieldSources.minSdk = minSdk > 0 ? 'verified' : 'missing';
  fieldSources.targetSdk = targetSdk > 0 ? 'verified' : 'missing';
  fieldSources.sha256 = sha256 ? 'verified' : 'missing';
  fieldSources.icon = iconDataUrl ? 'verified' : 'missing';
  fieldSources.signature = certificate.signatureDetected ? 'verified' : 'missing';
  fieldSources.permissions = permissions.length > 0 ? 'verified' : 'missing';
  fieldSources.supportedAbis = supportedAbis.length > 0 && supportedAbis[0] !== 'universal' ? 'verified' : 'missing';

  const compressionRatio =
    blob.size > 0 && uncompressedTotalBytes > 0
      ? Number((uncompressedTotalBytes / blob.size).toFixed(2))
      : 0;

  return {
    fileType,
    fileName: fileName.slice(0, 240),
    fileSizeBytes: Math.max(0, Math.round(blob.size)),
    sha256: sha256.slice(0, 80),
    appName: appName.slice(0, 120),
    appLabel: appLabel.slice(0, 120),
    packageName,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    supportedAbis,
    permissions,
    dexCount,
    entryCount,
    iconDataUrl,
    fieldSources,
    archiveReadable,
    parseError,
    details: {
      activities,
      services,
      receivers,
      providers,
      applicationMetadata,
      sdkInfo,
      certificate,
      nativeLibraries: nativeLibraries.slice(0, 80),
      embeddedAssets: embeddedAssets.slice(0, 80),
      extractionNotes: notes,
      manifestFormat,
      bundleConfigPresent,
      uncompressedTotalBytes,
      compressionRatio,
      suspiciousUrls,
      codePatterns: codePatterns.slice(0, 50),
      nestedExecutables: nestedExecutables.slice(0, 30),
    },
  };
}
