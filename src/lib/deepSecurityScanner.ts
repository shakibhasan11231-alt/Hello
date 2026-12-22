import {
  type DeepPackageAnalysisResult,
  type DeepSecurityReport,
  type DuplicateConflictInfo,
  type SecurityCheckResult,
} from '../publishingTypes';

export interface ExistingPackageRef {
  id: string;
  packageName: string;
  versionCode: number;
  versionName: string;
  sha256?: string;
  source: 'uploaded_apps' | 'published_apps';
}

/**
 * Runs a real, evidence-based static security scan over an analyzed APK/AAB package.
 * Never marks a file SAFE if archive parsing failed or critical indicators exist.
 */
export function runDeepSecurityScan(
  analysis: DeepPackageAnalysisResult,
  existingRecords: ExistingPackageRef[] = []
): DeepSecurityReport {
  const scannedAtIso = new Date().toISOString();
  const checks: SecurityCheckResult[] = [];

  if (!analysis.archiveReadable) {
    checks.push({
      id: 'integrity_archive',
      category: 'File Integrity',
      label: 'Archive Structure Validation',
      status: 'failed',
      detail: analysis.parseError || 'Uploaded file could not be unpacked as a valid APK/AAB ZIP archive.',
    });
    return {
      status: 'SCAN FAILED',
      riskScore: 100,
      blockedFromPublishing: true,
      summary: 'Scan failed because the uploaded file is corrupted or not a valid APK/AAB archive. Publishing is blocked.',
      checks,
      suspiciousUrls: [],
      codePatterns: [],
      certificate: analysis.details.certificate,
      duplicateConflict: { hasPackageConflict: false, hasDuplicateVersion: false, conflictDetails: [] },
      scannedAtIso,
    };
  }

  let riskScore = 0;
  let criticalCount = 0;
  let warningCount = 0;

  const pushCheck = (c: SecurityCheckResult) => {
    checks.push(c);
    if (c.status === 'critical') {
      criticalCount++;
      riskScore += 30;
    } else if (c.status === 'warning') {
      warningCount++;
      riskScore += 12;
    } else if (c.status === 'failed') {
      criticalCount++;
      riskScore += 40;
    }
  };

  // 1. File Integrity & Zip-Bomb check
  if (analysis.sha256.length >= 32) {
    pushCheck({
      id: 'integrity_sha256',
      category: 'File Integrity',
      label: 'SHA-256 Digest Computed',
      status: 'pass',
      detail: `SHA-256 hash recorded (${analysis.sha256.slice(0, 16)}…).`,
      evidence: analysis.sha256,
    });
  } else {
    pushCheck({
      id: 'integrity_sha256',
      category: 'File Integrity',
      label: 'SHA-256 Digest Unavailable',
      status: 'warning',
      detail: 'Web Crypto API was unavailable; checksum could not be verified.',
    });
  }

  if (analysis.details.compressionRatio > 45) {
    pushCheck({
      id: 'integrity_zipbomb',
      category: 'File Integrity',
      label: 'Abnormal Compression Ratio',
      status: 'critical',
      detail: `Archive expands ${analysis.details.compressionRatio}x uncompressed size (possible zip-bomb payload).`,
    });
  } else {
    pushCheck({
      id: 'integrity_zipbomb',
      category: 'File Integrity',
      label: 'Archive Expansion Ratio',
      status: 'pass',
      detail:
        analysis.details.compressionRatio > 0
          ? `Compression ratio is ${analysis.details.compressionRatio}x (within normal range).`
          : 'No zip-bomb expansion anomalies detected.',
    });
  }

  // 2. Signature & Certificate Validity
  const cert = analysis.details.certificate;
  if (cert.signatureDetected) {
    pushCheck({
      id: 'sig_present',
      category: 'Signature & Certificate',
      label: 'Package Signature Detected',
      status: 'pass',
      detail: `Detected signing schemes: ${cert.signatureSchemes.join(', ') || 'Present'}.`,
      evidence: cert.certFingerprintSha256 || cert.metaInfFiles.join(', '),
    });
  } else {
    pushCheck({
      id: 'sig_present',
      category: 'Signature & Certificate',
      label: 'Unsigned Package',
      status: 'warning',
      detail: 'No v1 JAR signature (META-INF/*.RSA|DSA|EC) or v2/v3 APK Signing Block detected. Stores require signed release builds.',
    });
  }

  // 3. Nested Executables / Malware Indicators
  if (analysis.details.nestedExecutables.length > 0) {
    pushCheck({
      id: 'malware_nested',
      category: 'Malware Indicators',
      label: 'Nested Executable Assets Found',
      status: 'critical',
      detail: `Detected ${analysis.details.nestedExecutables.length} embedded executable/binary file(s) inside assets/.`,
      evidence: analysis.details.nestedExecutables.slice(0, 6).join(', '),
    });
  } else {
    pushCheck({
      id: 'malware_nested',
      category: 'Malware Indicators',
      label: 'Embedded Asset Executables',
      status: 'pass',
      detail: 'No nested APK, DEX, ELF, or shell script files found inside assets/.',
    });
  }

  // 4. Dangerous Permissions & Trojan Combo
  const highPerms = analysis.permissions.filter((p) => p.level === 'high');
  const modPerms = analysis.permissions.filter((p) => p.level === 'moderate');
  const hasSms = highPerms.some((p) => p.shortName === 'READ_SMS' || p.shortName === 'RECEIVE_SMS');
  const hasOverlayOrAccess = highPerms.some(
    (p) => p.shortName === 'SYSTEM_ALERT_WINDOW' || p.shortName === 'BIND_ACCESSIBILITY_SERVICE'
  );

  if (hasSms && hasOverlayOrAccess) {
    pushCheck({
      id: 'perm_combo',
      category: 'Known Indicators',
      label: 'SMS + Overlay/Accessibility Combo',
      status: 'critical',
      detail: 'High-risk permission combination commonly associated with banking trojans or OTP interceptors.',
      evidence: highPerms.map((p) => p.shortName).join(', '),
    });
  }

  if (highPerms.length >= 3) {
    pushCheck({
      id: 'perm_high',
      category: 'Dangerous Permissions',
      label: `${highPerms.length} High-Risk Permissions`,
      status: 'critical',
      detail: 'Package declares 3 or more elevated Android permissions requiring manual security audit.',
      evidence: highPerms.map((p) => p.shortName).join(', '),
    });
  } else if (highPerms.length > 0) {
    pushCheck({
      id: 'perm_high',
      category: 'Dangerous Permissions',
      label: `${highPerms.length} Elevated Permission(s)`,
      status: 'warning',
      detail: 'Store reviewers will require a clear justification for elevated permissions.',
      evidence: highPerms.map((p) => p.shortName).join(', '),
    });
  } else {
    pushCheck({
      id: 'perm_high',
      category: 'Dangerous Permissions',
      label: 'Elevated Permissions Check',
      status: 'pass',
      detail: `No high-risk permissions detected (${modPerms.length} moderate runtime permission(s)).`,
    });
  }

  // 5. Suspicious Code Patterns
  const criticalPatterns = analysis.details.codePatterns.filter((p) => p.severity === 'critical');
  const warningPatterns = analysis.details.codePatterns.filter((p) => p.severity === 'warning');
  if (criticalPatterns.length > 0) {
    pushCheck({
      id: 'code_critical',
      category: 'Suspicious Code Patterns',
      label: `${criticalPatterns.length} Critical Code Indicator(s)`,
      status: 'critical',
      detail: criticalPatterns.map((p) => p.pattern).join('; '),
      evidence: criticalPatterns.map((p) => `${p.pattern} (${p.sourceFile})`).slice(0, 5).join(', '),
    });
  } else if (warningPatterns.length > 0) {
    pushCheck({
      id: 'code_warning',
      category: 'Suspicious Code Patterns',
      label: `${warningPatterns.length} Code Pattern(s) to Review`,
      status: 'warning',
      detail: warningPatterns.map((p) => p.pattern).join('; '),
      evidence: warningPatterns.map((p) => `${p.pattern} (${p.sourceFile})`).slice(0, 5).join(', '),
    });
  } else {
    pushCheck({
      id: 'code_clean',
      category: 'Suspicious Code Patterns',
      label: 'Static DEX/Asset Pattern Scan',
      status: 'pass',
      detail: 'No dynamic DEX loaders, root/shell hooks, or suspicious C2 patterns detected in scanned entries.',
    });
  }

  // 6. Suspicious Embedded URLs
  const criticalUrls = analysis.details.suspiciousUrls.filter((u) => u.severity === 'critical');
  const warningUrls = analysis.details.suspiciousUrls.filter((u) => u.severity === 'warning');
  if (criticalUrls.length > 0) {
    pushCheck({
      id: 'urls_critical',
      category: 'Suspicious URLs',
      label: `${criticalUrls.length} Critical Embedded URL(s)`,
      status: 'critical',
      detail: 'Found raw IP addresses, webhook endpoints, or high-abuse domains inside package files.',
      evidence: criticalUrls.slice(0, 4).map((u) => u.url).join(', '),
    });
  } else if (warningUrls.length > 0) {
    pushCheck({
      id: 'urls_warning',
      category: 'Suspicious URLs',
      label: `${warningUrls.length} Cleartext HTTP URL(s)`,
      status: 'warning',
      detail: 'Unencrypted HTTP URLs detected; migrate endpoints to HTTPS before store submission.',
      evidence: warningUrls.slice(0, 4).map((u) => u.url).join(', '),
    });
  } else {
    pushCheck({
      id: 'urls_clean',
      category: 'Suspicious URLs',
      label: 'Embedded URL Inspection',
      status: 'pass',
      detail: `Scanned ${analysis.details.suspiciousUrls.length} external URL(s); no suspicious endpoints flagged.`,
    });
  }

  // 7. Package Conflicts & Duplicate Versions
  const duplicateConflict: DuplicateConflictInfo = {
    hasPackageConflict: false,
    hasDuplicateVersion: false,
    conflictDetails: [],
  };
  if (analysis.packageName) {
    for (const ref of existingRecords) {
      if (ref.packageName === analysis.packageName) {
        if (ref.versionCode === analysis.versionCode && analysis.versionCode > 0) {
          duplicateConflict.hasDuplicateVersion = true;
          duplicateConflict.conflictDetails.push(
            `Duplicate versionCode ${ref.versionCode} (${ref.versionName}) already exists in ${ref.source.replace('_', ' ')}.`
          );
        } else if (ref.sha256 && analysis.sha256 && ref.sha256 === analysis.sha256) {
          duplicateConflict.hasDuplicateVersion = true;
          duplicateConflict.conflictDetails.push(
            `Identical SHA-256 binary already exists in ${ref.source.replace('_', ' ')}.`
          );
        } else {
          duplicateConflict.hasPackageConflict = true;
          duplicateConflict.conflictDetails.push(
            `Package ID already registered (${ref.versionName} / code ${ref.versionCode}) in ${ref.source.replace('_', ' ')}.`
          );
        }
      }
    }
  }

  if (duplicateConflict.hasDuplicateVersion) {
    pushCheck({
      id: 'dup_version',
      category: 'Duplicate Versions',
      label: 'Duplicate Version Detected',
      status: 'warning',
      detail: duplicateConflict.conflictDetails[0] || 'This package version already exists.',
    });
  } else {
    pushCheck({
      id: 'dup_version',
      category: 'Duplicate Versions',
      label: 'Duplicate Version Check',
      status: 'pass',
      detail: 'No duplicate versionCode or identical SHA-256 found in existing records.',
    });
  }

  if (duplicateConflict.hasPackageConflict) {
    pushCheck({
      id: 'pkg_conflict',
      category: 'Package Conflicts',
      label: 'Existing Package ID Found',
      status: 'warning',
      detail: `Another version of ${analysis.packageName} exists; confirm this is an intentional upgrade.`,
    });
  } else {
    pushCheck({
      id: 'pkg_conflict',
      category: 'Package Conflicts',
      label: 'Package Conflict Check',
      status: 'pass',
      detail: analysis.packageName
        ? `No conflicting package record for ${analysis.packageName}.`
        : 'Package name missing; verify before publishing.',
    });
  }

  // 8. Android Compatibility
  if (analysis.targetSdk > 0 && analysis.targetSdk < 34) {
    pushCheck({
      id: 'compat_target_sdk',
      category: 'Android Compatibility',
      label: `Target SDK ${analysis.targetSdk} Below Modern Requirement`,
      status: 'warning',
      detail: 'Google Play requires targetSdkVersion 34+ (Android 14+) for new apps and updates.',
    });
  } else if (analysis.targetSdk >= 34) {
    pushCheck({
      id: 'compat_target_sdk',
      category: 'Android Compatibility',
      label: `Target SDK API ${analysis.targetSdk}`,
      status: 'pass',
      detail: 'Meets modern Android target SDK requirements.',
    });
  } else {
    pushCheck({
      id: 'compat_target_sdk',
      category: 'Android Compatibility',
      label: 'Target SDK Not Extracted',
      status: 'warning',
      detail: 'Could not read targetSdkVersion from manifest; verify in build.gradle.',
    });
  }

  const hasNative = analysis.supportedAbis.some((a) => a !== 'universal');
  if (hasNative && !analysis.supportedAbis.includes('arm64-v8a')) {
    pushCheck({
      id: 'compat_64bit',
      category: 'Android Compatibility',
      label: 'Missing 64-bit arm64-v8a ABI',
      status: 'warning',
      detail: `Native libraries present (${analysis.supportedAbis.join(', ')}) without arm64-v8a; Google Play requires 64-bit support.`,
    });
  } else {
    pushCheck({
      id: 'compat_64bit',
      category: 'Android Compatibility',
      label: '64-bit Architecture Compatibility',
      status: 'pass',
      detail: hasNative
        ? `Includes arm64-v8a (${analysis.supportedAbis.join(', ')}).`
        : 'No native architecture restrictions (universal bytecode).',
    });
  }

  riskScore = Math.min(100, riskScore);

  let status: DeepSecurityReport['status'] = 'SAFE TO REVIEW';
  let blockedFromPublishing = false;
  let summary =
    'Static archive scan completed with no critical security indicators. Review permissions and metadata before submitting.';

  if (criticalCount > 0 || riskScore >= 60) {
    status = 'CRITICAL RISK';
    blockedFromPublishing = true;
    summary = `Blocked: detected ${criticalCount} critical indicator(s) (risk score ${riskScore}/100). Remediate issues and re-scan before publishing.`;
  } else if (warningCount > 0 || riskScore >= 18) {
    status = 'WARNING';
    summary = `Completed with ${warningCount} warning(s) (risk score ${riskScore}/100). Review highlighted findings before store submission.`;
  }

  return {
    status,
    riskScore,
    blockedFromPublishing,
    summary,
    checks,
    suspiciousUrls: analysis.details.suspiciousUrls,
    codePatterns: analysis.details.codePatterns,
    certificate: cert,
    duplicateConflict,
    scannedAtIso,
  };
}
