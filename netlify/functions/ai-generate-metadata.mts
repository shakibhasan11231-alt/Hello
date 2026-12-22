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

function clampText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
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

function pickAllowed<T extends readonly string[]>(
  value: unknown,
  allowed: T,
  fallback: T[number]
): T[number] {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T[number];
  }
  return fallback;
}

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
    return Response.json(
      { error: 'Analyze an APK or AAB file before generating store metadata.' },
      { status: 400 }
    );
  }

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

  try {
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
      return Response.json({ error: 'AI returned an empty response.' }, { status: 502 });
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    return Response.json({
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
    const msg = err instanceof Error ? err.message.slice(0, 240) : 'AI metadata generation failed.';
    return Response.json({ error: msg }, { status: 502 });
  }
}
