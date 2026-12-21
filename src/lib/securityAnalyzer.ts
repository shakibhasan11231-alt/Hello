import type { PublishedApp } from '../types';

export type SecurityVerdict = 'verified' | 'low-risk' | 'caution' | 'high-risk';

export interface PermissionFinding {
  raw: string;
  shortName: string;
  level: 'high' | 'moderate' | 'normal';
  reason: string;
}

export interface SecurityReport {
  verdict: SecurityVerdict;
  label: string;
  summary: string;
  riskScore: number; // 0 (cleanest) to 100 (highest risk)
  integrityVerified: boolean;
  targetSdkModern: boolean;
  highRiskCount: number;
  moderateRiskCount: number;
  normalCount: number;
  findings: PermissionFinding[];
  checks: { label: string; passed: boolean; detail: string }[];
}

const HIGH_RISK_PERMISSIONS: Record<string, string> = {
  BIND_ACCESSIBILITY_SERVICE: 'Can read screen content and perform actions on your behalf.',
  SYSTEM_ALERT_WINDOW: 'Can draw overlays over other apps.',
  REQUEST_INSTALL_PACKAGES: 'Can prompt to install other APK packages.',
  READ_SMS: 'Can read incoming and stored text messages.',
  SEND_SMS: 'Can send text messages without opening the Messages app.',
  RECEIVE_SMS: 'Can intercept incoming text messages.',
  READ_CALL_LOG: 'Can inspect phone call history.',
  WRITE_CALL_LOG: 'Can modify call history records.',
  PROCESS_OUTGOING_CALLS: 'Can monitor or redirect outgoing calls.',
  MANAGE_EXTERNAL_STORAGE: 'Has broad access to all files on device storage.',
  DEVICE_ADMIN: 'Can enforce device administration policies.',
  PACKAGE_USAGE_STATS: 'Can track which apps you open and use.',
  QUERY_ALL_PACKAGES: 'Can enumerate all apps installed on the device.',
};

const MODERATE_RISK_PERMISSIONS: Record<string, string> = {
  CAMERA: 'Accesses the device camera.',
  RECORD_AUDIO: 'Accesses the microphone for audio recording.',
  ACCESS_FINE_LOCATION: 'Reads precise GPS location.',
  ACCESS_COARSE_LOCATION: 'Reads approximate network location.',
  ACCESS_BACKGROUND_LOCATION: 'Reads location even when the app is closed.',
  READ_CONTACTS: 'Reads saved contacts.',
  WRITE_CONTACTS: 'Modifies saved contacts.',
  READ_EXTERNAL_STORAGE: 'Reads media and files on shared storage.',
  WRITE_EXTERNAL_STORAGE: 'Writes files to shared storage.',
  READ_MEDIA_IMAGES: 'Reads photos from device gallery.',
  READ_MEDIA_VIDEO: 'Reads videos from device gallery.',
  CALL_PHONE: 'Can initiate phone calls directly.',
  READ_PHONE_STATE: 'Reads cellular network and device status.',
  BLUETOOTH_CONNECT: 'Connects to paired Bluetooth devices.',
  POST_NOTIFICATIONS: 'Sends notifications.',
};

const NORMAL_PERMISSION_NOTES: Record<string, string> = {
  INTERNET: 'Standard internet access.',
  ACCESS_NETWORK_STATE: 'Checks whether Wi-Fi or mobile data is connected.',
  ACCESS_WIFI_STATE: 'Reads current Wi-Fi status.',
  WAKE_LOCK: 'Prevents screen from sleeping during active tasks.',
  VIBRATE: 'Uses device vibration motor.',
  RECEIVE_BOOT_COMPLETED: 'Starts scheduled work after device restart.',
  FOREGROUND_SERVICE: 'Runs visible background tasks (such as audio playback).',
  BILLING: 'Supports in-app purchases.',
};

export function shortPermissionName(raw: string): string {
  return raw.replace(/^android\.permission\./, '').trim();
}

export function analyzeAppSecurity(
  input: Pick<
    PublishedApp,
    'permissions' | 'apkSha256' | 'targetSdk' | 'minSdk' | 'supportedAbis'
  >
): SecurityReport {
  const uniquePerms = Array.from(new Set(input.permissions || [])).filter(Boolean);
  const findings: PermissionFinding[] = [];
  let highRiskCount = 0;
  let moderateRiskCount = 0;
  let normalCount = 0;

  for (const raw of uniquePerms) {
    const shortName = shortPermissionName(raw);
    if (HIGH_RISK_PERMISSIONS[shortName]) {
      highRiskCount++;
      findings.push({
        raw,
        shortName,
        level: 'high',
        reason: HIGH_RISK_PERMISSIONS[shortName],
      });
    } else if (MODERATE_RISK_PERMISSIONS[shortName]) {
      moderateRiskCount++;
      findings.push({
        raw,
        shortName,
        level: 'moderate',
        reason: MODERATE_RISK_PERMISSIONS[shortName],
      });
    } else {
      normalCount++;
      findings.push({
        raw,
        shortName,
        level: 'normal',
        reason: NORMAL_PERMISSION_NOTES[shortName] || 'Standard Android app permission.',
      });
    }
  }

  // Sort high -> moderate -> normal
  const levelOrder = { high: 0, moderate: 1, normal: 2 };
  findings.sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);

  const integrityVerified = Boolean(input.apkSha256 && input.apkSha256.length >= 32);
  const targetSdkModern = (input.targetSdk || 0) >= 30;

  let riskScore = highRiskCount * 24 + moderateRiskCount * 6;
  if (!integrityVerified) riskScore += 12;
  if (!targetSdkModern) riskScore += 15;
  riskScore = Math.min(100, riskScore);

  const hasComboThreat =
    findings.some((f) => f.shortName === 'READ_SMS' || f.shortName === 'RECEIVE_SMS') &&
    findings.some((f) => f.shortName === 'SYSTEM_ALERT_WINDOW' || f.shortName === 'BIND_ACCESSIBILITY_SERVICE');

  let verdict: SecurityVerdict = 'verified';
  let label = 'Verified Safe';
  let summary = 'No high-risk permissions detected and package metadata passed static inspection.';

  if (hasComboThreat || highRiskCount >= 3 || riskScore >= 60) {
    verdict = 'high-risk';
    label = 'High Risk';
    summary =
      hasComboThreat
        ? 'Flagged sensitive SMS and overlay/accessibility permission combination. Review carefully before installing.'
        : `Detected ${highRiskCount} high-risk permissions requiring elevated system access.`;
  } else if (highRiskCount >= 1 || !targetSdkModern || riskScore >= 28) {
    verdict = 'caution';
    label = 'Review Permissions';
    summary =
      highRiskCount >= 1
        ? `Includes ${highRiskCount} elevated permission${highRiskCount === 1 ? '' : 's'} that deserve review before installation.`
        : 'Targets an older Android SDK level; verify compatibility and source trust.';
  } else if (moderateRiskCount >= 3 || !integrityVerified) {
    verdict = 'low-risk';
    label = 'Low Risk';
    summary = 'Standard runtime permissions only (such as camera, audio, or location).';
  }

  const checks = [
    {
      label: 'SHA-256 checksum',
      passed: integrityVerified,
      detail: integrityVerified
        ? 'Cryptographic hash recorded for tamper detection.'
        : 'No APK hash captured yet (manual entry or pending APK upload).',
    },
    {
      label: 'Android target SDK',
      passed: targetSdkModern,
      detail: targetSdkModern
        ? `Targets modern Android API ${input.targetSdk}.`
        : `Targets older Android API ${input.targetSdk} (recommended 30+).`,
    },
    {
      label: 'Elevated permissions',
      passed: highRiskCount === 0,
      detail:
        highRiskCount === 0
          ? 'No sensitive overlay, SMS, or accessibility permissions found.'
          : `${highRiskCount} elevated permission${highRiskCount === 1 ? '' : 's'} flagged for review.`,
    },
    {
      label: 'Malware combo scan',
      passed: !hasComboThreat,
      detail: !hasComboThreat
        ? 'No suspicious SMS + overlay/accessibility permission patterns detected.'
        : 'Detected permission pattern frequently associated with trojans.',
    },
  ];

  return {
    verdict,
    label,
    summary,
    riskScore,
    integrityVerified,
    targetSdkModern,
    highRiskCount,
    moderateRiskCount,
    normalCount,
    findings,
    checks,
  };
}
