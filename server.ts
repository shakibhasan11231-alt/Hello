import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_CATEGORIES = [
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

const VALID_CONTENT_RATINGS = [
  'Everyone',
  'Everyone 10+',
  'Teen',
  'Mature 17+',
] as const;

const VALID_DISTRIBUTION_TRACKS = [
  'Production',
  'Open Beta',
  'Alpha',
  'Internal',
] as const;

const VALID_SEVERITIES = ['critical', 'warning', 'info'] as const;

const LIMITS = {
  APP_NAME_MAX: 100,
  PACKAGE_NAME_MAX: 160,
  SHORT_DESC_MAX: 200,
  FULL_DESC_MAX: 4000,
  REGIONS_MAX: 200,
  RELEASE_NOTES_MAX: 1500,
  VERSION_NAME_MAX: 40,
  DISPLAY_NAME_MAX: 80,
  APK_FILENAME_MAX: 200,
  URL_MAX: 500,
};

function clampText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizePackageName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, LIMITS.PACKAGE_NAME_MAX);
  return cleaned;
}

function sanitizeStringArray(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const cleaned = item.trim().slice(0, maxLen);
      if (cleaned) result.push(cleaned);
    }
    if (result.length >= maxItems) break;
  }
  return result;
}

function toSafeNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function pickAllowed<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T[number];
  }
  return fallback;
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  const fallbackMsg = 'AI pre-publish check failed. Please try again.';
  if (!err || typeof err !== 'object') {
    return { status: 502, message: fallbackMsg };
  }
  const e = err as { status?: number; statusCode?: number; message?: string };
  const rawMessage = typeof e.message === 'string' ? e.message : fallbackMsg;
  const status = typeof e.status === 'number'
    ? e.status
    : typeof e.statusCode === 'number'
      ? e.statusCode
      : 502;

  if (status === 400 || status === 401 || status === 403) {
    return {
      status,
      message: 'AI service access failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message: 'AI service is temporarily rate-limited. Please wait a few seconds and try again.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 502,
    message: rawMessage.slice(0, 260) || fallbackMsg,
  };
}

const REVIEW_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    readinessScore: {
      type: 'integer',
      description: 'Store publish readiness score from 0 to 100 based on the submitted draft before fixes.',
    },
    summary: {
      type: 'string',
      description: 'Short 1-2 sentence plain-language summary of what problems were found and fixed.',
    },
    issues: {
      type: 'array',
      description: 'Concrete problems found in the app listing or APK metadata.',
      items: {
        type: 'object',
        properties: {
          field: {
            type: 'string',
            description: 'The field or APK area with an issue (e.g. shortDescription, fullDescription, packageName, releaseNotes, targetSdk, permissions, category, contentRating, distributionRegions, icon, screenshots).',
          },
          severity: {
            type: 'string',
            enum: ['critical', 'warning', 'info'],
          },
          problem: {
            type: 'string',
            description: 'Clear description of the problem detected before publishing.',
          },
          fixApplied: {
            type: 'string',
            description: 'If autoFixable is true, describe the exact improvement put into fixedFields. If autoFixable is false, give a clear step the developer must do in Android Studio or asset upload.',
          },
          autoFixable: {
            type: 'boolean',
            description: 'True if fixedFields resolves this issue automatically; false if it requires rebuilding the APK or uploading images.',
          },
        },
        required: ['field', 'severity', 'problem', 'fixApplied', 'autoFixable'],
      },
    },
    fixedFields: {
      type: 'object',
      properties: {
        appName: { type: 'string' },
        packageName: { type: 'string' },
        versionName: { type: 'string' },
        shortDescription: { type: 'string' },
        fullDescription: { type: 'string' },
        category: { type: 'string', enum: [...VALID_CATEGORIES] },
        contentRating: { type: 'string', enum: [...VALID_CONTENT_RATINGS] },
        distributionTrack: { type: 'string', enum: [...VALID_DISTRIBUTION_TRACKS] },
        distributionRegions: { type: 'string' },
        releaseNotes: { type: 'string' },
        isKidsFriendly: { type: 'boolean' },
      },
      required: [
        'appName',
        'packageName',
        'versionName',
        'shortDescription',
        'fullDescription',
        'category',
        'contentRating',
        'distributionTrack',
        'distributionRegions',
        'releaseNotes',
        'isKidsFriendly',
      ],
    },
  },
  required: ['readinessScore', 'summary', 'issues', 'fixedFields'],
};

const app = express();
app.use(express.json({ limit: '512kb' }));

app.post('/api/ai/review-and-fix', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    res.status(500).json({
      error: 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
    });
    return;
  }

  const body = req.body;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Invalid request body.' });
    return;
  }

  const draft = {
    mode: body.mode === 'edit' ? 'edit' : 'create',
    focusUpdate: Boolean(body.focusUpdate),
    appName: clampText(body.appName, LIMITS.APP_NAME_MAX),
    packageName: clampText(body.packageName, LIMITS.PACKAGE_NAME_MAX),
    versionName: clampText(body.versionName, LIMITS.VERSION_NAME_MAX) || '1.0.0',
    versionCode: toSafeNumber(body.versionCode, 1, 1, 2147483647),
    minSdk: toSafeNumber(body.minSdk, 24, 1, 40),
    targetSdk: toSafeNumber(body.targetSdk, 34, 1, 40),
    apkFileName: clampText(body.apkFileName, LIMITS.APK_FILENAME_MAX),
    apkSizeBytes: toSafeNumber(body.apkSizeBytes, 0, 0, 10_000_000_000),
    apkSha256: clampText(body.apkSha256, 80),
    apkDownloadUrl: clampText(body.apkDownloadUrl, LIMITS.URL_MAX),
    supportedAbis: sanitizeStringArray(body.supportedAbis, 10, 40),
    permissions: sanitizeStringArray(body.permissions, 40, 120),
    shortDescription: clampText(body.shortDescription, LIMITS.SHORT_DESC_MAX),
    fullDescription: clampText(body.fullDescription, LIMITS.FULL_DESC_MAX),
    category: pickAllowed(body.category, VALID_CATEGORIES, 'Tools'),
    contentRating: pickAllowed(body.contentRating, VALID_CONTENT_RATINGS, 'Everyone'),
    distributionTrack: pickAllowed(body.distributionTrack, VALID_DISTRIBUTION_TRACKS, 'Production'),
    distributionRegions: clampText(body.distributionRegions, LIMITS.REGIONS_MAX),
    releaseNotes: clampText(body.releaseNotes, LIMITS.RELEASE_NOTES_MAX),
    developerName: clampText(body.developerName, LIMITS.DISPLAY_NAME_MAX),
    isKidsFriendly: Boolean(body.isKidsFriendly),
    screenshotCount: toSafeNumber(body.screenshotCount, 0, 0, 50),
    hasIcon: Boolean(body.hasIcon),
  };

  if (!draft.appName && !draft.apkFileName && !draft.packageName) {
    res.status(400).json({
      error: 'Please upload an APK file or enter an app name before running AI pre-publish checks.',
    });
    return;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = [
    'You are the PlayNova Pre-Publish App Doctor and Listing Auto-Fixer for an Android APK store (similar to Google Play Store & APKPure).',
    'Inspect the submitted app draft and APK metadata strictly before publishing.',
    'Find real problems such as:',
    '- Missing, too short, vague, spammy, or poorly written shortDescription or fullDescription.',
    '- Missing or uninformative releaseNotes (especially important when focusUpdate is true or mode is edit).',
    '- Malformed or non-reverse-domain packageName (clean to lowercase letters, digits, dots, underscores, hyphens; e.g., com.studio.appname).',
    '- Messy appName formatting (extra spaces, .apk extension, underscores, all-caps spam) or awkward versionName.',
    '- Empty or unclear distributionRegions (normalize cleanly, e.g., "Global" if blank).',
    '- Mismatched category, contentRating, or isKidsFriendly flag (for example, Mature 17+ cannot be isKidsFriendly: true; Kids category must be Everyone or Everyone 10+).',
    '- APK binary / technical warnings that cannot be fixed in text fields (mark autoFixable: false): outdated targetSdk (< 34), very old minSdk, high-risk permissions (SMS, CALL_LOG, READ_CONTACTS, SYSTEM_ALERT_WINDOW, ACCESS_FINE_LOCATION, REQUEST_INSTALL_PACKAGES, etc.), missing SHA-256 checksum, missing icon, or missing screenshots.',
    '- Note: Never invent fake permissions, fake user reviews, fake download numbers, or fake certifications.',
    '- Preserve factual accuracy based strictly on the provided appName, packageName, apkFileName, category, permissions, ABIs, and SDK levels.',
    '- Write clear, honest, Play Store-ready copy in English when filling/fixing shortDescription (<= 160 chars ideal, max 200), fullDescription (concise structured plain text with key capabilities and compatibility info, NO markdown asterisks or headings), and releaseNotes.',
    '- If existing text is already strong and accurate, keep it or only polish typos/grammar.',
    '- Ensure every field in fixedFields complies with the exact length limits and enums.',
  ].join('\n');

  const prompt = `Audit this Android app draft before publishing and return JSON with readinessScore, summary, issues, and fixedFields.\n\nDraft JSON:\n${JSON.stringify(draft, null, 2)}`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: systemInstruction,
      input: prompt,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: REVIEW_RESPONSE_SCHEMA,
      },
    });

    const rawText = interaction.output_text;
    if (!rawText || !rawText.trim()) {
      res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      readinessScore?: unknown;
      summary?: unknown;
      issues?: unknown;
      fixedFields?: Record<string, unknown>;
    };

    const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const safeIssues = rawIssues
      .slice(0, 20)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const problem = clampText(obj.problem, 400);
        const fixApplied = clampText(obj.fixApplied, 400);
        if (!problem) return null;
        return {
          field: clampText(obj.field, 60) || 'listing',
          severity: pickAllowed(obj.severity, VALID_SEVERITIES, 'info'),
          problem,
          fixApplied,
          autoFixable: Boolean(obj.autoFixable),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const rf = parsed.fixedFields && typeof parsed.fixedFields === 'object' ? parsed.fixedFields : {};

    const safeCategory = pickAllowed(rf.category, VALID_CATEGORIES, draft.category);
    let safeRating = pickAllowed(rf.contentRating, VALID_CONTENT_RATINGS, draft.contentRating);
    let safeKids = typeof rf.isKidsFriendly === 'boolean' ? rf.isKidsFriendly : draft.isKidsFriendly;

    // Enforce consistent safety invariants
    if (safeRating === 'Mature 17+' || safeRating === 'Teen') {
      safeKids = false;
    }
    if (safeCategory === 'Kids' && safeRating !== 'Everyone' && safeRating !== 'Everyone 10+') {
      safeRating = 'Everyone';
      safeKids = true;
    }

    const cleanedPkg = sanitizePackageName(
      typeof rf.packageName === 'string' && rf.packageName.trim()
        ? rf.packageName
        : draft.packageName
    );

    const safeFixedFields = {
      appName: clampText(rf.appName, LIMITS.APP_NAME_MAX) || draft.appName,
      packageName: cleanedPkg || sanitizePackageName(draft.packageName) || 'com.playnova.app',
      versionName: clampText(rf.versionName, LIMITS.VERSION_NAME_MAX) || draft.versionName,
      shortDescription: clampText(rf.shortDescription, LIMITS.SHORT_DESC_MAX) || draft.shortDescription,
      fullDescription: clampText(rf.fullDescription, LIMITS.FULL_DESC_MAX) || draft.fullDescription,
      category: safeCategory,
      contentRating: safeRating,
      distributionTrack: pickAllowed(rf.distributionTrack, VALID_DISTRIBUTION_TRACKS, draft.distributionTrack),
      distributionRegions: clampText(rf.distributionRegions, LIMITS.REGIONS_MAX) || draft.distributionRegions || 'Global',
      releaseNotes: clampText(rf.releaseNotes, LIMITS.RELEASE_NOTES_MAX) || draft.releaseNotes,
      isKidsFriendly: safeKids,
    };

    res.json({
      readinessScore: toSafeNumber(parsed.readinessScore, 70, 0, 100),
      summary: clampText(parsed.summary, 400) || 'Pre-publish AI inspection complete.',
      issues: safeIssues,
      fixedFields: safeFixedFields,
    });
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    res.status(status).json({ error: message });
  }
});

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

let cachedFirebaseConfig: FirebaseAppletConfig | null = null;
function getFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;
  const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
  const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
  if (!parsed.projectId || !parsed.apiKey || !parsed.firestoreDatabaseId) {
    throw new Error('Missing Firebase project configuration');
  }
  cachedFirebaseConfig = {
    projectId: parsed.projectId,
    apiKey: parsed.apiKey,
    firestoreDatabaseId: parsed.firestoreDatabaseId,
  };
  return cachedFirebaseConfig;
}

interface FirestoreFieldValue {
  stringValue?: string;
  integerValue?: string;
  timestampValue?: string;
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreFieldValue>;
}

const APK_CACHE_DIR = '/tmp/playnova_apks';

function sanitizeDownloadFileName(raw: string | undefined, fallback: string): string {
  const base = (raw || fallback || 'app.apk')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/[\r\n]+/g, '')
    .trim()
    .slice(0, 140);
  if (!base) return 'app.apk';
  return base.toLowerCase().endsWith('.apk') ? base : `${base}.apk`;
}

async function handleApkDownloadRequest(req: Request, res: Response): Promise<void> {
  const appId = typeof req.params.appId === 'string' ? req.params.appId.trim() : '';
  const versionParam = typeof req.params.versionCode === 'string' ? req.params.versionCode.trim() : '';
  const requestedFileName = typeof req.params.fileName === 'string' ? req.params.fileName : undefined;

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(appId)) {
    res.status(400).json({ error: 'Invalid app ID.' });
    return;
  }
  if (versionParam !== 'latest' && !/^\d+$/.test(versionParam)) {
    res.status(400).json({ error: 'Invalid version code.' });
    return;
  }

  try {
    const cfg = getFirebaseAppletConfig();
    const docBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

    const appResp = await fetch(
      `${docBase}/apps/${encodeURIComponent(appId)}?key=${encodeURIComponent(cfg.apiKey)}`
    );
    if (!appResp.ok) {
      res.status(404).json({ error: 'App not found.' });
      return;
    }

    const appDoc = (await appResp.json()) as FirestoreRestDoc;
    const appFields = appDoc.fields || {};
    if (appFields.status?.stringValue !== 'published') {
      res.status(404).json({ error: 'App is not published.' });
      return;
    }

    const liveVersionCode = Number(appFields.versionCode?.integerValue || '1');
    const targetVersionCode = versionParam === 'latest'
      ? liveVersionCode
      : Math.max(1, Number.parseInt(versionParam, 10));

    const safeFileName = sanitizeDownloadFileName(
      requestedFileName || appFields.apkFileName?.stringValue,
      `${appId}-v${targetVersionCode}.apk`
    );

    const shaSeed = (appFields.apkSha256?.stringValue || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
    const cacheFileName = `${appId}_v${targetVersionCode}${shaSeed ? `_${shaSeed}` : ''}.apk`;
    const cachePath = path.join(APK_CACHE_DIR, cacheFileName);

    if (fs.existsSync(cachePath)) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.sendFile(cachePath);
      return;
    }

    // Load APK binary chunks for this app via Firestore REST :runQuery (avoids listDocuments 403 on Enterprise rules)
    const matchingChunks: { index: number; total: number; dataBase64: string }[] = [];
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/apps/${encodeURIComponent(appId)}:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
    const queryResp = await fetch(runQueryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'apkChunks' }],
          limit: 250,
        },
      }),
    });
    if (queryResp.ok) {
      const rows = (await queryResp.json()) as Array<{ document?: FirestoreRestDoc }>;
      for (const row of rows) {
        const d = row.document;
        if (!d) continue;
        const f = d.fields || {};
        const chunkVersion = Number(f.versionCode?.integerValue || '0');
        if (chunkVersion === targetVersionCode) {
          const index = Number(f.chunkIndex?.integerValue ?? '-1');
          const total = Number(f.totalChunks?.integerValue ?? '0');
          const dataBase64 = f.dataBase64?.stringValue || '';
          if (index >= 0 && total > 0 && dataBase64) {
            matchingChunks.push({ index, total, dataBase64 });
          }
        }
      }
    }

    if (matchingChunks.length === 0) {
      const externalUrl = appFields.apkDownloadUrl?.stringValue || '';
      if (/^https?:\/\//i.test(externalUrl)) {
        res.redirect(302, externalUrl);
        return;
      }
      res.status(404).json({
        error: 'APK file is not uploaded to cloud storage for this release.',
      });
      return;
    }

    matchingChunks.sort((a, b) => a.index - b.index);
    const expectedTotal = matchingChunks[0].total;
    if (
      matchingChunks.length !== expectedTotal ||
      matchingChunks.some((chunk, idx) => chunk.index !== idx)
    ) {
      res.status(503).json({ error: 'APK upload is incomplete. Please try again in a moment.' });
      return;
    }

    const buffers = matchingChunks.map((chunk) => Buffer.from(chunk.dataBase64, 'base64'));
    const fullBuffer = Buffer.concat(buffers);

    fs.mkdirSync(APK_CACHE_DIR, { recursive: true });
    const tmpPath = `${cachePath}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, fullBuffer);
    fs.renameSync(tmpPath, cachePath);

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(cachePath);
  } catch (err) {
    console.error('APK download stream error:', err);
    res.status(500).json({ error: 'Could not prepare APK download.' });
  }
}

app.get('/api/apks/:appId/:versionCode/:fileName', (req: Request, res: Response) => {
  void handleApkDownloadRequest(req, res);
});

app.get('/api/apks/:appId/:versionCode', (req: Request, res: Response) => {
  void handleApkDownloadRequest(req, res);
});

const DEFAULT_ADMIN_CODE_SHA256 = '8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918';
const ADMIN_SESSION_SECRET =
  (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim()) ||
  crypto.randomBytes(32).toString('hex');
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function sha256Buffer(input: string): Buffer {
  return crypto.createHash('sha256').update(input, 'utf8').digest();
}

function timingSafeEqualStr(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function verifyScryptCode(code: string, salt: string, expectedHex: string): boolean {
  try {
    const derived = crypto.scryptSync(code, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signAdminSession(uid: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, exp: Date.now() + ADMIN_SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminSession(token: string, expectedUid: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    return decoded.uid === expectedUid && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

async function verifyFirebaseBearerToken(
  req: Request,
  cfg: FirebaseAppletConfig
): Promise<{ uid: string; email: string; emailVerified: boolean; idToken: string } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  const lookupResp = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!lookupResp.ok) return null;
  const data = (await lookupResp.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
  };
  const user = data.users?.[0];
  if (!user?.localId) return null;
  return {
    uid: user.localId,
    email: user.email || '',
    emailVerified: Boolean(user.emailVerified),
    idToken,
  };
}

type StoredAdminAccessResult =
  | { status: 'forbidden' }
  | { status: 'missing' }
  | { status: 'found'; salt: string; hash: string };

async function fetchStoredAdminAccess(
  cfg: FirebaseAppletConfig,
  idToken: string
): Promise<StoredAdminAccessResult> {
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/adminSettings/access?key=${encodeURIComponent(cfg.apiKey)}`;
  const resp = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (resp.status === 403 || resp.status === 401) {
    return { status: 'forbidden' };
  }
  if (resp.status === 404) {
    return { status: 'missing' };
  }
  if (!resp.ok) {
    throw new Error(`Unexpected Firestore status ${resp.status}`);
  }
  const docData = (await resp.json()) as FirestoreRestDoc;
  const salt = docData.fields?.salt?.stringValue || '';
  const hash = docData.fields?.hash?.stringValue || '';
  if (!salt || !hash) return { status: 'missing' };
  return { status: 'found', salt, hash };
}

async function saveStoredAdminAccess(
  cfg: FirebaseAppletConfig,
  idToken: string,
  uid: string,
  email: string,
  salt: string,
  hash: string
): Promise<boolean> {
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:commit?key=${encodeURIComponent(cfg.apiKey)}`;
  const docName = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/adminSettings/access`;
  const resp = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: {
              salt: { stringValue: salt },
              hash: { stringValue: hash },
              updatedByUid: { stringValue: uid },
              updatedByEmail: { stringValue: email.slice(0, 160) },
            },
          },
          updateTransforms: [
            {
              fieldPath: 'updatedAt',
              setToServerValue: 'REQUEST_TIME',
            },
          ],
        },
      ],
    }),
  });
  return resp.ok;
}

app.get('/api/admin/status', async (req: Request, res: Response) => {
  try {
    const cfg = getFirebaseAppletConfig();
    const caller = await verifyFirebaseBearerToken(req, cfg);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in with an authorized account first.' });
      return;
    }
    const stored = await fetchStoredAdminAccess(cfg, caller.idToken);
    if (stored.status === 'forbidden') {
      res.status(403).json({
        isAdmin: false,
        error: 'This account does not have administrator permissions.',
      });
      return;
    }
    const managedByEnv = Boolean(process.env.ADMIN_ACCESS_CODE && process.env.ADMIN_ACCESS_CODE.trim());
    res.json({
      isAdmin: true,
      hasCustomCode: stored.status === 'found',
      managedByEnv,
      email: caller.email,
    });
  } catch (err) {
    console.error('Admin status error:', err);
    res.status(500).json({ error: 'Could not verify administrator status.' });
  }
});

app.post('/api/admin/login', async (req: Request, res: Response) => {
  try {
    const cfg = getFirebaseAppletConfig();
    const caller = await verifyFirebaseBearerToken(req, cfg);
    if (!caller) {
      res.status(401).json({ error: 'Sign in with an authorized admin Google account first.' });
      return;
    }
    const accessCode = typeof req.body?.accessCode === 'string' ? req.body.accessCode.trim() : '';
    if (!accessCode) {
      res.status(400).json({ error: 'Enter the admin access code.' });
      return;
    }

    const stored = await fetchStoredAdminAccess(cfg, caller.idToken);
    if (stored.status === 'forbidden') {
      res.status(403).json({
        error: 'This signed-in account does not have administrator permissions.',
      });
      return;
    }

    const envCode = process.env.ADMIN_ACCESS_CODE?.trim() || '';
    let valid = false;
    let isDefaultCode = false;
    if (envCode) {
      valid = timingSafeEqualStr(accessCode, envCode);
    } else if (stored.status === 'found') {
      valid = verifyScryptCode(accessCode, stored.salt, stored.hash);
      isDefaultCode = crypto.timingSafeEqual(
        sha256Buffer(accessCode),
        Buffer.from(DEFAULT_ADMIN_CODE_SHA256, 'hex')
      );
    } else {
      valid = crypto.timingSafeEqual(
        sha256Buffer(accessCode),
        Buffer.from(DEFAULT_ADMIN_CODE_SHA256, 'hex')
      );
      isDefaultCode = valid;
    }

    if (!valid) {
      res.status(401).json({ error: 'Invalid admin access code.' });
      return;
    }

    const token = signAdminSession(caller.uid);
    res.json({
      ok: true,
      token,
      isDefaultCode,
      managedByEnv: Boolean(envCode),
    });
  } catch (err) {
    console.error('Admin login error:', err);
    res.status(500).json({ error: 'Could not verify admin access code.' });
  }
});

app.post('/api/admin/change-code', async (req: Request, res: Response) => {
  try {
    const cfg = getFirebaseAppletConfig();
    const caller = await verifyFirebaseBearerToken(req, cfg);
    if (!caller) {
      res.status(401).json({ error: 'Sign in with an authorized admin account first.' });
      return;
    }
    const adminSession = typeof req.headers['x-admin-session'] === 'string'
      ? req.headers['x-admin-session']
      : '';
    if (!verifyAdminSession(adminSession, caller.uid)) {
      res.status(401).json({ error: 'Admin session expired. Please unlock the admin panel again.' });
      return;
    }
    if (process.env.ADMIN_ACCESS_CODE && process.env.ADMIN_ACCESS_CODE.trim()) {
      res.status(400).json({
        error: 'Access code is currently controlled by the ADMIN_ACCESS_CODE environment secret.',
      });
      return;
    }

    const currentCode = typeof req.body?.currentCode === 'string' ? req.body.currentCode.trim() : '';
    const newCode = typeof req.body?.newCode === 'string' ? req.body.newCode.trim() : '';
    if (newCode.length < 4 || newCode.length > 64) {
      res.status(400).json({ error: 'New access code must be between 4 and 64 characters.' });
      return;
    }
    if (currentCode === newCode) {
      res.status(400).json({ error: 'New access code must differ from your current access code.' });
      return;
    }

    const stored = await fetchStoredAdminAccess(cfg, caller.idToken);
    if (stored.status === 'forbidden') {
      res.status(403).json({ error: 'Administrator permission denied.' });
      return;
    }

    let currentValid = false;
    if (stored.status === 'found') {
      currentValid = verifyScryptCode(currentCode, stored.salt, stored.hash);
    } else {
      currentValid = crypto.timingSafeEqual(
        sha256Buffer(currentCode),
        Buffer.from(DEFAULT_ADMIN_CODE_SHA256, 'hex')
      );
    }
    if (!currentValid) {
      res.status(401).json({ error: 'Current access code is incorrect.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(newCode, salt, 64).toString('hex');
    const saved = await saveStoredAdminAccess(cfg, caller.idToken, caller.uid, caller.email, salt, hash);
    if (!saved) {
      res.status(500).json({ error: 'Could not save the new access code.' });
      return;
    }

    res.json({
      ok: true,
      isDefaultCode: crypto.timingSafeEqual(
        sha256Buffer(newCode),
        Buffer.from(DEFAULT_ADMIN_CODE_SHA256, 'hex')
      ),
    });
  } catch (err) {
    console.error('Admin change-code error:', err);
    res.status(500).json({ error: 'Could not update the admin access code.' });
  }
});

const METADATA_GEN_SCHEMA = {
  type: 'object',
  properties: {
    appTitle: { type: 'string' },
    shortDescription: { type: 'string' },
    fullDescription: { type: 'string' },
    category: { type: 'string', enum: [...VALID_CATEGORIES] },
    contentRating: { type: 'string', enum: [...VALID_CONTENT_RATINGS] },
    releaseNotes: { type: 'string' },
    whatsNew: { type: 'string' },
    targetAudience: { type: 'string' },
    permissionsExplanation: { type: 'string' },
    missingReminders: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'appTitle',
    'shortDescription',
    'fullDescription',
    'category',
    'contentRating',
    'releaseNotes',
    'whatsNew',
    'targetAudience',
    'permissionsExplanation',
    'missingReminders',
  ],
};

app.post('/api/ai/generate-metadata', async (req: Request, res: Response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    res.status(500).json({
      error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to generate AI metadata.',
    });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const inputFacts = {
    appName: clampText(body.appName, 120),
    appLabel: clampText(body.appLabel, 120),
    packageName: clampText(body.packageName, 180),
    fileType: body.fileType === 'aab' ? 'aab' : 'apk',
    versionName: clampText(body.versionName, 60) || '1.0.0',
    versionCode: toSafeNumber(body.versionCode, 1, 0, 2147483647),
    minSdk: toSafeNumber(body.minSdk, 0, 0, 100),
    targetSdk: toSafeNumber(body.targetSdk, 0, 0, 100),
    supportedAbis: sanitizeStringArray(body.supportedAbis, 16, 40),
    permissions: sanitizeStringArray(body.permissions, 40, 140),
    sdkInfo: sanitizeStringArray(body.sdkInfo, 40, 80),
    existingShortDescription: clampText(body.existingShortDescription, 200),
    existingFullDescription: clampText(body.existingFullDescription, 4000),
    existingCategory: clampText(body.existingCategory, 60),
    targetStore: clampText(body.targetStore, 60) || 'Multi-Store',
  };

  if (!inputFacts.appName && !inputFacts.packageName) {
    res.status(400).json({ error: 'Analyze an APK or AAB file before generating store metadata.' });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const systemInstruction = [
      'You are an Android app store listing specialist preparing draft metadata for Google Play, APKPure, Samsung Galaxy Store, Amazon Appstore, Huawei AppGallery, Xiaomi GetApps, OPPO, and Vivo.',
      'Use ONLY factual information provided about the uploaded APK/AAB (app name, package name, version, permissions, SDKs, ABIs).',
      'Write clean plain-text English copy (no markdown asterisks or headings).',
      'Keep shortDescription concise (under 80 characters if possible, max 180).',
      'CRITICAL: Never fabricate privacy policy URLs, developer emails, websites, copyright owners, ads declarations, or legal claims. Put reminders for missing legal/contact items into missingReminders.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: systemInstruction,
      input: `Generate truthful draft Android store listing metadata from these extracted APK/AAB facts:\n\n${JSON.stringify(inputFacts, null, 2)}`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: METADATA_GEN_SCHEMA,
      },
    });

    const rawText = interaction.output_text;
    if (!rawText || !rawText.trim()) {
      res.status(502).json({ error: 'AI returned an empty response.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    res.json({
      appTitle: clampText(parsed.appTitle, 120) || inputFacts.appName,
      shortDescription: clampText(parsed.shortDescription, 200),
      fullDescription: clampText(parsed.fullDescription, 5000),
      category: pickAllowed(parsed.category, VALID_CATEGORIES, 'Tools'),
      contentRating: pickAllowed(parsed.contentRating, VALID_CONTENT_RATINGS, 'Everyone'),
      releaseNotes: clampText(parsed.releaseNotes, 2000),
      whatsNew: clampText(parsed.whatsNew, 2000),
      targetAudience: clampText(parsed.targetAudience, 160),
      permissionsExplanation: clampText(parsed.permissionsExplanation, 3000),
      missingReminders: sanitizeStringArray(parsed.missingReminders, 12, 160),
    });
  } catch (err) {
    const details = extractErrorDetails(err);
    console.error('AI metadata generation error:', err);
    res.status(details.status).json({ error: details.message });
  }
});

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PlayNova server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PlayNova server:', err);
  process.exit(1);
});
