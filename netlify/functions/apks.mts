import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

interface FirestoreFieldValue {
  stringValue?: string;
  integerValue?: string;
}

interface FirestoreRestDoc {
  fields?: Record<string, FirestoreFieldValue>;
}

const NETLIFY_MAX_BODY_BYTES = 5_500_000;

function loadFirebaseConfig(): FirebaseAppletConfig {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, '../../firebase-applet-config.json'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as Partial<FirebaseAppletConfig>;
      if (parsed.projectId && parsed.apiKey && parsed.firestoreDatabaseId) {
        return {
          projectId: parsed.projectId,
          apiKey: parsed.apiKey,
          firestoreDatabaseId: parsed.firestoreDatabaseId,
        };
      }
    }
  }
  throw new Error('Missing firebase-applet-config.json');
}

function sanitizeDownloadFileName(raw: string | undefined, fallback: string): string {
  const base = (raw || fallback || 'app.apk')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/[\r\n]+/g, '')
    .trim()
    .slice(0, 140);
  if (!base) return 'app.apk';
  return base.toLowerCase().endsWith('.apk') ? base : `${base}.apk`;
}

function parseApkParams(req: Request): { appId: string; versionParam: string; fileName?: string } {
  const url = new URL(req.url);
  const segments = url.pathname.split('/').filter(Boolean);
  // Matches /api/apks/:appId/:versionCode/:fileName?
  const apksIdx = segments.indexOf('apks');
  if (apksIdx !== -1 && segments.length >= apksIdx + 3) {
    return {
      appId: decodeURIComponent(segments[apksIdx + 1] || ''),
      versionParam: decodeURIComponent(segments[apksIdx + 2] || ''),
      fileName: segments[apksIdx + 3] ? decodeURIComponent(segments[apksIdx + 3]) : undefined,
    };
  }
  return {
    appId: url.searchParams.get('appId') || '',
    versionParam: url.searchParams.get('versionCode') || '',
    fileName: url.searchParams.get('fileName') || undefined,
  };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }

  const { appId, versionParam, fileName } = parseApkParams(req);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(appId)) {
    return Response.json({ error: 'Invalid app ID.' }, { status: 400 });
  }
  if (versionParam !== 'latest' && !/^\d+$/.test(versionParam)) {
    return Response.json({ error: 'Invalid version code.' }, { status: 400 });
  }

  try {
    const cfg = loadFirebaseConfig();
    const docBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

    const appResp = await fetch(
      `${docBase}/apps/${encodeURIComponent(appId)}?key=${encodeURIComponent(cfg.apiKey)}`
    );
    if (!appResp.ok) {
      return Response.json({ error: 'App not found.' }, { status: 404 });
    }

    const appDoc = (await appResp.json()) as FirestoreRestDoc;
    const appFields = appDoc.fields || {};
    if (appFields.status?.stringValue !== 'published') {
      return Response.json({ error: 'App is not published.' }, { status: 404 });
    }

    const liveVersionCode = Number(appFields.versionCode?.integerValue || '1');
    const targetVersionCode = versionParam === 'latest'
      ? liveVersionCode
      : Math.max(1, Number.parseInt(versionParam, 10));

    const apkSizeBytes = Number(appFields.apkSizeBytes?.integerValue || '0');
    const externalUrl = appFields.apkDownloadUrl?.stringValue || '';

    if (apkSizeBytes > NETLIFY_MAX_BODY_BYTES && !/^https?:\/\//i.test(externalUrl)) {
      if (req.method === 'HEAD') {
        return new Response(null, { status: 413 });
      }
      const origin = new URL(req.url).origin;
      return Response.redirect(`${origin}/#download/${encodeURIComponent(appId)}/${targetVersionCode}`, 302);
    }

    const safeFileName = sanitizeDownloadFileName(
      fileName || appFields.apkFileName?.stringValue,
      `${appId}-v${targetVersionCode}.apk`
    );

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
        if (Number(f.versionCode?.integerValue || '0') === targetVersionCode) {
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
      if (/^https?:\/\//i.test(externalUrl)) {
        return Response.redirect(externalUrl, 302);
      }
      return Response.json({ error: 'APK binary not uploaded for this release.' }, { status: 404 });
    }

    matchingChunks.sort((a, b) => a.index - b.index);
    const expectedTotal = matchingChunks[0].total;
    if (
      matchingChunks.length !== expectedTotal ||
      matchingChunks.some((chunk, idx) => chunk.index !== idx)
    ) {
      return Response.json({ error: 'APK upload is incomplete.' }, { status: 503 });
    }

    const buffers = matchingChunks.map((chunk) => Buffer.from(chunk.dataBase64, 'base64'));
    const fullBuffer = Buffer.concat(buffers);

    if (fullBuffer.byteLength > NETLIFY_MAX_BODY_BYTES) {
      if (req.method === 'HEAD') {
        return new Response(null, { status: 413 });
      }
      const origin = new URL(req.url).origin;
      return Response.redirect(`${origin}/#download/${encodeURIComponent(appId)}/${targetVersionCode}`, 302);
    }

    return new Response(req.method === 'HEAD' ? null : new Uint8Array(fullBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'Content-Length': String(fullBuffer.byteLength),
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    console.error('Netlify APK function error:', err);
    return Response.json({ error: 'Could not prepare APK download.' }, { status: 500 });
  }
}
