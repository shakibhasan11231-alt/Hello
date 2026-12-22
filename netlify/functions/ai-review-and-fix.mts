import { GoogleGenAI } from '@google/genai';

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
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, LIMITS.PACKAGE_NAME_MAX);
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

const REVIEW_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    readinessScore: { type: 'integer' },
    summary: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          severity: { type: 'string', enum: ['critical', 'warning', 'info'] },
          problem: { type: 'string' },
          fixApplied: { type: 'string' },
          autoFixable: { type: 'boolean' },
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

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return Response.json(
      { error: 'GEMINI_API_KEY is not configured in Netlify Environment Variables.' },
      { status: 500 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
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
    return Response.json(
      { error: 'Please upload an APK file or enter an app name before running AI pre-publish checks.' },
      { status: 400 }
    );
  }

  const ai = new GoogleGenAI({ apiKey });
  const systemInstruction = [
    'You are the PlayNova Pre-Publish App Doctor and Listing Auto-Fixer for an Android APK store (similar to Google Play Store & APKPure).',
    'Inspect the submitted app draft and APK metadata strictly before publishing.',
    'Find real problems such as missing/weak shortDescription, fullDescription, releaseNotes, malformed packageName, messy appName, empty distributionRegions, mismatched category/contentRating/isKidsFriendly, and non-auto-fixable APK warnings (outdated targetSdk < 34, high-risk permissions, missing SHA-256, icon, or screenshots).',
    'Never invent fake permissions, reviews, download numbers, or certifications.',
    'Write clear Play Store-ready copy in English using plain text (no markdown headings or asterisks).',
  ].join('\n');

  const prompt = `Audit this Android app draft before publishing and return JSON with readinessScore, summary, issues, and fixedFields.\n\nDraft JSON:\n${JSON.stringify(draft, null, 2)}`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: systemInstruction,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: REVIEW_RESPONSE_SCHEMA,
      },
    });

    const rawText = interaction.output_text;
    if (!rawText || !rawText.trim()) {
      return Response.json({ error: 'AI returned an empty response. Please try again.' }, { status: 502 });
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

    if (safeRating === 'Mature 17+' || safeRating === 'Teen') {
      safeKids = false;
    }
    if (safeCategory === 'Kids' && safeRating !== 'Everyone' && safeRating !== 'Everyone 10+') {
      safeRating = 'Everyone';
      safeKids = true;
    }

    const cleanedPkg = sanitizePackageName(
      typeof rf.packageName === 'string' && rf.packageName.trim() ? rf.packageName : draft.packageName
    );

    return Response.json({
      readinessScore: toSafeNumber(parsed.readinessScore, 70, 0, 100),
      summary: clampText(parsed.summary, 400) || 'Pre-publish AI inspection complete.',
      issues: safeIssues,
      fixedFields: {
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
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 240) : 'AI pre-publish check failed.';
    return Response.json({ error: msg }, { status: 502 });
  }
}
