import JSZip from 'jszip';
import {
  safeJsonParse,
  type AppAssetRecord,
  type AppMetadataRecord,
  type DataSafetyInfo,
  type DeepSecurityReport,
  type PermissionEntry,
  type StoreEvaluation,
  type UploadedAppRecord,
} from '../publishingTypes';

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const bin = atob(dataUrl.slice(comma + 1));
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  } catch {
    return null;
  }
}

function extFromMime(mimeType: string): string {
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  return 'png';
}

export interface PackageExportInput {
  app: UploadedAppRecord;
  metadata: AppMetadataRecord | null;
  permissions: PermissionEntry[];
  assets: AppAssetRecord[];
  securityReport: DeepSecurityReport | null;
  evaluation: StoreEvaluation;
  binaryFile?: File | null;
}

/**
 * Generates a real downloadable multi-file ZIP submission package tailored to a specific store.
 */
export async function buildStoreSubmissionZip(input: PackageExportInput): Promise<Blob> {
  const { app, metadata, permissions, assets, securityReport, evaluation, binaryFile } = input;
  const zip = new JSZip();

  const dataSafety = safeJsonParse<DataSafetyInfo>(metadata?.dataSafetyJson, {
    collectsData: 'unknown',
    sharesData: 'unknown',
    encryptedInTransit: 'unknown',
    dataDeletionUrl: '',
    dataTypesNote: '',
  });

  const manifest = {
    generatedAt: new Date().toISOString(),
    generator: 'Play Nova Publishing Center',
    targetStore: {
      id: evaluation.storeId,
      name: evaluation.storeName,
      officialPortalUrl: evaluation.officialPortalUrl,
      acceptedFormats: evaluation.acceptedFormats,
      fileCompatible: evaluation.fileCompatible,
      readinessPercent: evaluation.readinessPercent,
      apiAvailable: evaluation.apiAvailable,
      apiIntegrationNote: evaluation.apiIntegrationNote,
    },
    package: {
      fileType: app.fileType,
      fileName: app.fileName,
      fileSizeBytes: app.fileSizeBytes,
      sha256: app.sha256,
      appName: app.appName,
      appLabel: app.appLabel,
      packageName: app.packageName,
      versionName: app.versionName,
      versionCode: app.versionCode,
      minSdk: app.minSdk,
      targetSdk: app.targetSdk,
      supportedAbis: app.supportedAbis,
      signatureDetected: app.signatureDetected,
      signatureSchemes: app.signatureSchemes,
      certSummary: app.certSummary,
      sdkInfo: app.sdkInfo,
    },
    listing: {
      appTitle: metadata?.appTitle || app.appName,
      shortDescription: metadata?.shortDescription || '',
      fullDescription: metadata?.fullDescription || '',
      category: metadata?.category || '',
      developerName: metadata?.developerName || '',
      developerEmail: metadata?.developerEmail || '',
      officialWebsite: metadata?.officialWebsite || '',
      supportUrl: metadata?.supportUrl || '',
      privacyPolicyUrl: metadata?.privacyPolicyUrl || '',
      appLanguage: metadata?.appLanguage || '',
      countryAvailability: metadata?.countryAvailability || '',
      releaseNotes: metadata?.releaseNotes || '',
      whatsNew: metadata?.whatsNew || '',
    },
    compliance: {
      contentRating: metadata?.contentRating || '',
      adsDeclaration: metadata?.adsDeclaration || 'unknown',
      dataSafety,
      privacyInfo: metadata?.privacyInfo || '',
      permissionsExplanation: metadata?.permissionsExplanation || '',
      targetAudience: metadata?.targetAudience || '',
      ageRestrictions: metadata?.ageRestrictions || '',
      appAccessInstructions: metadata?.appAccessInstructions || '',
      copyrightInfo: metadata?.copyrightInfo || '',
    },
    securityStatus: securityReport?.status || app.securityStatus,
    missingRequirements: evaluation.checklist
      .filter((i) => i.required && (i.status === 'missing' || i.status === 'incompatible'))
      .map((i) => ({ label: i.label, status: i.status, note: i.note })),
  };

  zip.file('submission-manifest.json', JSON.stringify(manifest, null, 2));

  const listingCopy = [
    `STORE: ${evaluation.storeName}`,
    `OFFICIAL PORTAL: ${evaluation.officialPortalUrl}`,
    `PACKAGE ID: ${app.packageName}`,
    `VERSION: ${app.versionName} (code ${app.versionCode})`,
    `FORMAT: ${app.fileType.toUpperCase()} (${evaluation.fileCompatible ? 'Compatible' : 'INCOMPATIBLE'})`,
    `SECURITY STATUS: ${securityReport?.status || app.securityStatus}`,
    `READINESS: ${evaluation.readinessPercent}%`,
    '',
    '=== APP TITLE ===',
    metadata?.appTitle || app.appName,
    '',
    '=== SHORT DESCRIPTION ===',
    metadata?.shortDescription || '[MISSING]',
    '',
    '=== FULL DESCRIPTION ===',
    metadata?.fullDescription || '[MISSING]',
    '',
    "=== RELEASE NOTES / WHAT'S NEW ===",
    metadata?.releaseNotes || metadata?.whatsNew || '[MISSING]',
    '',
    '=== DEVELOPER & LEGAL ===',
    `Developer Name: ${metadata?.developerName || '[MISSING]'}`,
    `Developer Email: ${metadata?.developerEmail || '[MISSING]'}`,
    `Official Website: ${metadata?.officialWebsite || '[MISSING]'}`,
    `Support URL: ${metadata?.supportUrl || '[MISSING]'}`,
    `Privacy Policy URL: ${metadata?.privacyPolicyUrl || '[MISSING]'}`,
    `Content Rating: ${metadata?.contentRating || '[MISSING]'}`,
    `Ads Declaration: ${metadata?.adsDeclaration || 'unknown'}`,
    `Target Audience: ${metadata?.targetAudience || '[MISSING]'}`,
    `App Access Instructions: ${metadata?.appAccessInstructions || '[MISSING]'}`,
    `Copyright: ${metadata?.copyrightInfo || '[MISSING]'}`,
    '',
    '=== NOTE ===',
    evaluation.apiIntegrationNote,
  ].join('\n');
  zip.file('listing-copy.txt', listingCopy);

  const checklistMd = [
    `# ${evaluation.storeName} Submission Checklist`,
    '',
    `- **App**: ${app.appName} (\`${app.packageName}\`)`,
    `- **File**: \`${app.fileName}\` (${app.fileType.toUpperCase()})`,
    `- **SHA-256**: \`${app.sha256 || 'Unavailable'}\``,
    `- **Security Verdict**: **${securityReport?.status || app.securityStatus}**`,
    `- **Readiness**: **${evaluation.readinessPercent}%**`,
    `- **Official Portal**: ${evaluation.officialPortalUrl}`,
    '',
    '| Section | Requirement | Status | Source | Value / Notes |',
    '| --- | --- | --- | --- | --- |',
    ...evaluation.checklist.map(
      (i) =>
        `| ${i.section} | ${i.label} | ${i.status.toUpperCase()} | ${i.source} | ${(i.valuePreview || i.note).replace(/\|/g, '/')} |`
    ),
    '',
    `> ${evaluation.apiIntegrationNote}`,
  ].join('\n');
  zip.file('requirements-checklist.md', checklistMd);

  zip.file('permissions-report.json', JSON.stringify(permissions, null, 2));

  if (securityReport) {
    zip.file('security-report.json', JSON.stringify(securityReport, null, 2));
    const secTxt = [
      `SECURITY STATUS: ${securityReport.status}`,
      `RISK SCORE: ${securityReport.riskScore}/100`,
      `BLOCKED FROM PUBLISHING: ${securityReport.blockedFromPublishing ? 'YES' : 'NO'}`,
      `SUMMARY: ${securityReport.summary}`,
      '',
      '=== CHECKS ===',
      ...securityReport.checks.map(
        (c) => `[${c.status.toUpperCase()}] ${c.category} — ${c.label}: ${c.detail}`
      ),
    ].join('\n');
    zip.file('security-report.txt', secTxt);
  }

  // Add image assets
  const assetsFolder = zip.folder('assets');
  if (assetsFolder) {
    if (app.iconDataUrl) {
      const iconBytes = dataUrlToBytes(app.iconDataUrl);
      if (iconBytes) assetsFolder.file('app-icon-extracted.png', iconBytes);
    }
    assets.forEach((asset, idx) => {
      const b = dataUrlToBytes(asset.imageDataUrl);
      if (b) {
        const ext = extFromMime(asset.mimeType);
        const safeLabel = `${asset.assetType}-${idx + 1}-${asset.width}x${asset.height}.${ext}`;
        assetsFolder.file(safeLabel, b);
      }
    });
  }

  // Include binary if available in memory and <= 85 MB so browser RAM stays safe
  const binaryFolder = zip.folder('binary');
  if (binaryFolder) {
    if (binaryFile && binaryFile.size <= 85 * 1024 * 1024) {
      binaryFolder.file(binaryFile.name, await binaryFile.arrayBuffer());
    } else {
      binaryFolder.file(
        'README_BINARY.txt',
        [
          `Binary File: ${app.fileName}`,
          `Format: ${app.fileType.toUpperCase()}`,
          `Size: ${app.fileSizeBytes} bytes`,
          `SHA-256: ${app.sha256 || 'Not computed'}`,
          '',
          binaryFile
            ? 'Binary exceeded the 85 MB in-browser ZIP packaging limit. Attach the original file directly when uploading to the store console.'
            : 'Original local binary file is not attached in this browser session. Re-select the APK/AAB file in Play Nova to include it inside the ZIP, or attach it directly at the store portal.',
        ].join('\n')
      );
    }
  }

  return zip.generateAsync({ type: 'blob' });
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
