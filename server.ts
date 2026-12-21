import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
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
