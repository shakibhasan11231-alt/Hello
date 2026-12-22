import crypto from 'node:crypto';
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
}

interface FirestoreRestDoc {
  fields?: Record<string, FirestoreFieldValue>;
}

const DEFAULT_ADMIN_CODE_SHA256 = '8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918';
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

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

function getSessionSecret(cfg: FirebaseAppletConfig): string {
  if (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim()) {
    return process.env.ADMIN_SESSION_SECRET.trim();
  }
  // Deterministic fallback scoped to this deployment/project when env secret is unset across serverless instances
  return crypto
    .createHash('sha256')
    .update(`${cfg.projectId}:${cfg.firestoreDatabaseId}:${cfg.apiKey}:admin-session`)
    .digest('hex');
}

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

function signAdminSession(uid: string, secret: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, exp: Date.now() + ADMIN_SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminSession(token: string, expectedUid: string, secret: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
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
  const authHeader = req.headers.get('authorization');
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

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const action = url.pathname.split('/').filter(Boolean).pop() || '';

  try {
    const cfg = loadFirebaseConfig();
    const secret = getSessionSecret(cfg);
    const caller = await verifyFirebaseBearerToken(req, cfg);
    if (!caller) {
      return Response.json(
        { error: 'Sign in with an authorized admin account first.' },
        { status: 401 }
      );
    }

    if (req.method === 'GET' && action === 'status') {
      const stored = await fetchStoredAdminAccess(cfg, caller.idToken);
      if (stored.status === 'forbidden') {
        return Response.json(
          { isAdmin: false, error: 'This account does not have administrator permissions.' },
          { status: 403 }
        );
      }
      const managedByEnv = Boolean(process.env.ADMIN_ACCESS_CODE && process.env.ADMIN_ACCESS_CODE.trim());
      return Response.json({
        isAdmin: true,
        hasCustomCode: stored.status === 'found',
        managedByEnv,
        email: caller.email,
      });
    }

    if (req.method === 'POST' && action === 'login') {
      const body = (await req.json().catch(() => null)) as { accessCode?: unknown } | null;
      const accessCode = typeof body?.accessCode === 'string' ? body.accessCode.trim() : '';
      if (!accessCode) {
        return Response.json({ error: 'Enter the admin access code.' }, { status: 400 });
      }
      const stored = await fetchStoredAdminAccess(cfg, caller.idToken);
      if (stored.status === 'forbidden') {
        return Response.json(
          { error: 'This signed-in account does not have administrator permissions.' },
          { status: 403 }
        );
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
        return Response.json({ error: 'Invalid admin access code.' }, { status: 401 });
      }

      return Response.json({
        ok: true,
        token: signAdminSession(caller.uid, secret),
        isDefaultCode,
        managedByEnv: Boolean(envCode),
      });
    }

    if (req.method === 'POST' && action === 'change-code') {
      const adminSession = req.headers.get('x-admin-session') || '';
      if (!verifyAdminSession(adminSession, caller.uid, secret)) {
        return Response.json(
          { error: 'Admin session expired. Please unlock the admin panel again.' },
          { status: 401 }
        );
      }
      if (process.env.ADMIN_ACCESS_CODE && process.env.ADMIN_ACCESS_CODE.trim()) {
        return Response.json(
          { error: 'Access code is currently controlled by the ADMIN_ACCESS_CODE environment secret.' },
          { status: 400 }
        );
      }

      const body = (await req.json().catch(() => null)) as {
        currentCode?: unknown;
        newCode?: unknown;
      } | null;
      const currentCode = typeof body?.currentCode === 'string' ? body.currentCode.trim() : '';
      const newCode = typeof body?.newCode === 'string' ? body.newCode.trim() : '';
      if (newCode.length < 4 || newCode.length > 64) {
        return Response.json(
          { error: 'New access code must be between 4 and 64 characters.' },
          { status: 400 }
        );
      }
      if (currentCode === newCode) {
        return Response.json(
          { error: 'New access code must differ from your current access code.' },
          { status: 400 }
        );
      }

      const stored = await fetchStoredAdminAccess(cfg, caller.idToken);
      if (stored.status === 'forbidden') {
        return Response.json({ error: 'Administrator permission denied.' }, { status: 403 });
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
        return Response.json({ error: 'Current access code is incorrect.' }, { status: 401 });
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.scryptSync(newCode, salt, 64).toString('hex');
      const saved = await saveStoredAdminAccess(
        cfg,
        caller.idToken,
        caller.uid,
        caller.email,
        salt,
        hash
      );
      if (!saved) {
        return Response.json({ error: 'Could not save the new access code.' }, { status: 500 });
      }

      return Response.json({
        ok: true,
        isDefaultCode: crypto.timingSafeEqual(
          sha256Buffer(newCode),
          Buffer.from(DEFAULT_ADMIN_CODE_SHA256, 'hex')
        ),
      });
    }

    return Response.json({ error: 'Not found.' }, { status: 404 });
  } catch (err) {
    console.error('Netlify admin function error:', err);
    return Response.json({ error: 'Admin service request failed.' }, { status: 500 });
  }
}
