import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '512kb' }));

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
