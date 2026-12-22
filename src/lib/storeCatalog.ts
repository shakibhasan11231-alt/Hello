import {
  DEFAULT_DATA_SAFETY,
  safeJsonParse,
  type AppAssetRecord,
  type AppMetadataRecord,
  type DataSafetyInfo,
  type FieldSourceTag,
  type PackageFileType,
  type StoreEvaluation,
  type StoreProfileId,
  type StoreRequirementItem,
  type UploadedAppRecord,
} from '../publishingTypes';

export interface StoreProfileDefinition {
  id: StoreProfileId;
  name: string;
  shortName: string;
  officialPortalUrl: string;
  acceptedFormats: PackageFileType[];
  preferredFormat: PackageFileType;
  requiresFeatureGraphic: boolean;
  requiresTabletScreenshots: boolean;
  requiresPrivacyPolicy: boolean;
  requiresDataSafety: boolean;
  requiresTargetSdk?: number;
  iconSpec: string;
  bannerSpec: string;
  screenshotSpec: string;
  apiAvailable: boolean;
  apiIntegrationNote: string;
  notes: string;
}

export const STORE_PROFILES: StoreProfileDefinition[] = [
  {
    id: 'apkpure',
    name: 'APKPure',
    shortName: 'APKPure',
    officialPortalUrl: 'https://developer.apkpure.com/',
    acceptedFormats: ['apk'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: false,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG',
    bannerSpec: '1024×500 PNG/JPG (recommended)',
    screenshotSpec: 'Min 2 phone screenshots (PNG/JPG)',
    apiAvailable: false,
    apiIntegrationNote:
      'No public unauthenticated APKPure publishing API is available here. Export the prepared APKPure ZIP package and upload via the official APKPure Developer Console, then record the published URL.',
    notes: 'Requires signed APK file, accurate package ID, SHA-256 checksum, icon, screenshots, and contact email.',
  },
  {
    id: 'google_play',
    name: 'Google Play Store',
    shortName: 'Google Play',
    officialPortalUrl: 'https://play.google.com/console/',
    acceptedFormats: ['aab'],
    preferredFormat: 'aab',
    requiresFeatureGraphic: true,
    requiresTabletScreenshots: true,
    requiresPrivacyPolicy: true,
    requiresDataSafety: true,
    requiresTargetSdk: 34,
    iconSpec: '512×512 PNG (32-bit, max 1 MB)',
    bannerSpec: '1024×500 PNG/JPG Feature Graphic',
    screenshotSpec: 'Min 2 phone + recommended tablet screenshots',
    apiAvailable: false,
    apiIntegrationNote:
      'Direct Google Play Publishing API requires a Google Cloud service account linked inside Play Console. Without server-side service account credentials, export the validated Play Store package and submit manually.',
    notes: 'Requires Android App Bundle (.aab) for new apps, targetSdkVersion 34+, Data Safety form, Ads declaration, Content Rating, and App Access notes.',
  },
  {
    id: 'samsung_galaxy',
    name: 'Samsung Galaxy Store',
    shortName: 'Galaxy Store',
    officialPortalUrl: 'https://seller.samsungapps.com/',
    acceptedFormats: ['apk'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: true,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG',
    bannerSpec: '1024×500 Cover Image',
    screenshotSpec: 'Min 4 phone screenshots (recommended)',
    apiAvailable: false,
    apiIntegrationNote:
      'Requires Samsung Seller Portal Content Publish API key & account approval. Package exported for manual upload.',
    notes: 'Accepts signed APK binaries; verify Samsung device compatibility and age rating declarations.',
  },
  {
    id: 'amazon_appstore',
    name: 'Amazon Appstore',
    shortName: 'Amazon',
    officialPortalUrl: 'https://developer.amazon.com/apps-and-games',
    acceptedFormats: ['apk'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: false,
    requiresTabletScreenshots: true,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG (transparent allowed)',
    bannerSpec: '1024×500 Promotional Image',
    screenshotSpec: 'Min 3 screenshots (Fire/Android ratios)',
    apiAvailable: false,
    apiIntegrationNote:
      'Requires Amazon App Submission API OAuth credentials. Export package and upload via Amazon Developer Console.',
    notes: 'Accepts APK only (no AAB). Avoid Google Mobile Services hard dependencies for Fire OS compatibility.',
  },
  {
    id: 'huawei_appgallery',
    name: 'Huawei AppGallery',
    shortName: 'AppGallery',
    officialPortalUrl: 'https://developer.huawei.com/consumer/en/appgallery',
    acceptedFormats: ['apk', 'aab'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: true,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: true,
    iconSpec: '216×216 or 512×512 PNG',
    bannerSpec: '1080×600 / 1024×500 Feature Banner',
    screenshotSpec: 'Min 3 phone screenshots',
    apiAvailable: false,
    apiIntegrationNote:
      'Requires Huawei AppGallery Connect Publishing API client ID & secret. Package exported for AppGallery Connect upload.',
    notes: 'Supports both APK and AAB. Requires privacy policy, copyright/ICP info for certain regions, and HMS check if GMS is detected.',
  },
  {
    id: 'xiaomi_getapps',
    name: 'Xiaomi GetApps',
    shortName: 'GetApps',
    officialPortalUrl: 'https://global.developer.mi.com/',
    acceptedFormats: ['apk'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: false,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG',
    bannerSpec: '1024×500 Banner (optional)',
    screenshotSpec: 'Min 3 vertical phone screenshots',
    apiAvailable: false,
    apiIntegrationNote:
      'Export the prepared Xiaomi GetApps package and upload through Xiaomi Global Developer Console.',
    notes: 'Accepts signed APK packages. Clearly document permissions and developer support email.',
  },
  {
    id: 'oppo_appmarket',
    name: 'OPPO App Market',
    shortName: 'OPPO Market',
    officialPortalUrl: 'https://open.oppomobile.com/',
    acceptedFormats: ['apk'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: false,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG',
    bannerSpec: '1080×450 Promo Banner (optional)',
    screenshotSpec: 'Min 3 phone screenshots',
    apiAvailable: false,
    apiIntegrationNote:
      'Export package for manual submission on OPPO Open Platform.',
    notes: 'Requires signed APK, copyright declaration, privacy policy URL, and Chinese/English listing support depending on region.',
  },
  {
    id: 'vivo_appstore',
    name: 'Vivo App Store',
    shortName: 'Vivo Store',
    officialPortalUrl: 'https://developer.vivo.com/',
    acceptedFormats: ['apk'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: false,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG',
    bannerSpec: '1024×500 Promo Graphic (optional)',
    screenshotSpec: 'Min 3 phone screenshots',
    apiAvailable: false,
    apiIntegrationNote:
      'Export package for manual submission on Vivo Developer Console.',
    notes: 'Accepts signed APK only. Ensure accurate age restriction and developer contact information.',
  },
  {
    id: 'other',
    name: 'Other Android Marketplace',
    shortName: 'Other Store',
    officialPortalUrl: 'https://developer.android.com/distribute',
    acceptedFormats: ['apk', 'aab'],
    preferredFormat: 'apk',
    requiresFeatureGraphic: false,
    requiresTabletScreenshots: false,
    requiresPrivacyPolicy: true,
    requiresDataSafety: false,
    iconSpec: '512×512 PNG',
    bannerSpec: '1024×500 Feature Banner (optional)',
    screenshotSpec: 'Min 2 screenshots',
    apiAvailable: false,
    apiIntegrationNote:
      'Universal submission bundle suitable for F-Droid (source), Aptoide, Uptodown, itch.io, or direct enterprise distribution.',
    notes: 'Maps universal Android metadata and exported graphics for custom marketplace uploads.',
  },
];

export function getStoreProfile(storeId: StoreProfileId): StoreProfileDefinition {
  return STORE_PROFILES.find((s) => s.id === storeId) || STORE_PROFILES[STORE_PROFILES.length - 1];
}

function getFieldSource(
  sources: Record<string, FieldSourceTag>,
  key: string,
  value: string
): FieldSourceTag {
  if (!value.trim()) return 'missing';
  return sources[key] || 'manual';
}

export function evaluateStoreRequirements(
  store: StoreProfileDefinition,
  app: UploadedAppRecord,
  metadata: AppMetadataRecord | null,
  assets: AppAssetRecord[]
): StoreEvaluation {
  const sources = safeJsonParse<Record<string, FieldSourceTag>>(metadata?.fieldSourcesJson, {});
  const dataSafety = safeJsonParse<DataSafetyInfo>(metadata?.dataSafetyJson, DEFAULT_DATA_SAFETY);
  const checklist: StoreRequirementItem[] = [];

  const fileCompatible = store.acceptedFormats.includes(app.fileType);

  // 1. Binary & Format
  checklist.push({
    id: 'binary_format',
    section: 'Binary',
    label: `Package File (${store.acceptedFormats.map((f) => f.toUpperCase()).join(' / ')})`,
    required: true,
    status: fileCompatible ? 'met' : 'incompatible',
    source: 'verified',
    valuePreview: `${app.fileType.toUpperCase()} · ${app.fileName}`,
    note: fileCompatible
      ? `${store.name} accepts ${app.fileType.toUpperCase()} packages.`
      : `${store.name} requires ${store.acceptedFormats.map((f) => f.toUpperCase()).join(' or ')} — uploaded ${app.fileType.toUpperCase()} is incompatible.`,
  });

  checklist.push({
    id: 'binary_signature',
    section: 'Binary',
    label: 'Signing Certificate',
    required: true,
    status: app.signatureDetected ? 'met' : 'warning',
    source: app.signatureDetected ? 'verified' : 'missing',
    valuePreview: app.signatureDetected
      ? app.signatureSchemes.join(', ') || 'Signature detected'
      : 'Not detected',
    note: app.signatureDetected
      ? 'Package contains a valid signature scheme header.'
      : 'Unsigned build detected — sign with release keystore before store upload.',
  });

  checklist.push({
    id: 'binary_sha256',
    section: 'Binary',
    label: 'SHA-256 Checksum',
    required: true,
    status: app.sha256.length >= 32 ? 'met' : 'missing',
    source: app.sha256 ? 'verified' : 'missing',
    valuePreview: app.sha256 ? `${app.sha256.slice(0, 18)}…` : '',
    note: 'Required for integrity verification and APKPure package matching.',
  });

  if (store.requiresTargetSdk) {
    const ok = app.targetSdk >= store.requiresTargetSdk;
    checklist.push({
      id: 'binary_target_sdk',
      section: 'Binary',
      label: `Target SDK API ${store.requiresTargetSdk}+`,
      required: true,
      status: ok ? 'met' : 'incompatible',
      source: app.targetSdk > 0 ? 'verified' : 'missing',
      valuePreview: app.targetSdk > 0 ? `API ${app.targetSdk}` : 'Unknown',
      note: ok
        ? `Target SDK API ${app.targetSdk} meets requirement.`
        : `${store.name} mandates targetSdkVersion ${store.requiresTargetSdk}+ for new submissions.`,
    });
  }

  // 2. Basic Info
  const title = metadata?.appTitle || app.appName || '';
  checklist.push({
    id: 'meta_title',
    section: 'Basic Info',
    label: 'App Title',
    required: true,
    status: title.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'appTitle', title),
    valuePreview: title,
    note: 'Keep clear and under store title character limits (30–50 chars recommended).',
  });

  const pkg = app.packageName || '';
  checklist.push({
    id: 'meta_package',
    section: 'Basic Info',
    label: 'Package Name (Application ID)',
    required: true,
    status: pkg.trim() ? 'met' : 'missing',
    source: pkg ? 'verified' : 'missing',
    valuePreview: pkg,
    note: 'Unique reverse-domain identifier extracted from manifest.',
  });

  const shortDesc = metadata?.shortDescription || '';
  checklist.push({
    id: 'meta_short_desc',
    section: 'Basic Info',
    label: 'Short Description',
    required: true,
    status: shortDesc.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'shortDescription', shortDesc),
    valuePreview: shortDesc.slice(0, 80),
    note: 'Summary shown on store listing cards (max 80 chars for Google Play).',
  });

  const fullDesc = metadata?.fullDescription || '';
  checklist.push({
    id: 'meta_full_desc',
    section: 'Basic Info',
    label: 'Full Description',
    required: true,
    status: fullDesc.trim().length >= 30 ? 'met' : 'missing',
    source: getFieldSource(sources, 'fullDescription', fullDesc),
    valuePreview: fullDesc ? `${fullDesc.length} characters` : '',
    note: 'Detailed overview of features and value (avoid keyword stuffing).',
  });

  const category = metadata?.category || '';
  checklist.push({
    id: 'meta_category',
    section: 'Basic Info',
    label: 'App Category',
    required: true,
    status: category.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'category', category),
    valuePreview: category,
    note: 'Primary marketplace category.',
  });

  const devName = metadata?.developerName || '';
  checklist.push({
    id: 'meta_dev_name',
    section: 'Basic Info',
    label: 'Developer Name',
    required: true,
    status: devName.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'developerName', devName),
    valuePreview: devName,
    note: 'Legal or studio name displayed to users.',
  });

  const devEmail = metadata?.developerEmail || '';
  checklist.push({
    id: 'meta_dev_email',
    section: 'Basic Info',
    label: 'Developer Contact Email',
    required: true,
    status: devEmail.includes('@') ? 'met' : 'missing',
    source: getFieldSource(sources, 'developerEmail', devEmail),
    valuePreview: devEmail,
    note: 'Never fabricated — enter a real monitored support email.',
  });

  const website = metadata?.officialWebsite || '';
  checklist.push({
    id: 'meta_website',
    section: 'Basic Info',
    label: 'Official Website',
    required: false,
    status: website.trim() ? 'met' : 'warning',
    source: getFieldSource(sources, 'officialWebsite', website),
    valuePreview: website,
    note: 'Recommended for verification and brand trust.',
  });

  const countries = metadata?.countryAvailability || '';
  checklist.push({
    id: 'meta_countries',
    section: 'Basic Info',
    label: 'Countries & Regions',
    required: true,
    status: countries.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'countryAvailability', countries),
    valuePreview: countries,
    note: 'Specify target distribution countries/regions.',
  });

  // 3. Release Info
  checklist.push({
    id: 'rel_version',
    section: 'Release',
    label: 'Version Name & Code',
    required: true,
    status: app.versionName && app.versionCode > 0 ? 'met' : 'missing',
    source: app.versionName ? 'verified' : 'missing',
    valuePreview: `${app.versionName || '—'} (code ${app.versionCode || 0})`,
    note: 'Must increment versionCode for every update.',
  });

  const releaseNotes = metadata?.releaseNotes || metadata?.whatsNew || '';
  checklist.push({
    id: 'rel_notes',
    section: 'Release',
    label: "Release Notes / What's New",
    required: true,
    status: releaseNotes.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'releaseNotes', releaseNotes),
    valuePreview: releaseNotes.slice(0, 80),
    note: 'Summarizes changes in this release.',
  });

  // 4. Graphics
  const hasIcon =
    Boolean(app.iconDataUrl) || assets.some((a) => a.assetType === 'icon');
  checklist.push({
    id: 'gfx_icon',
    section: 'Graphics',
    label: `App Icon (${store.iconSpec})`,
    required: true,
    status: hasIcon ? 'met' : 'missing',
    source: hasIcon ? (app.iconDataUrl ? 'verified' : 'generated') : 'missing',
    valuePreview: hasIcon ? 'Ready' : 'Missing',
    note: 'Use Asset Generator to resize to 512×512 PNG.',
  });

  const hasFeature = assets.some(
    (a) => a.assetType === 'feature_graphic' || a.assetType === 'store_banner'
  );
  checklist.push({
    id: 'gfx_feature',
    section: 'Graphics',
    label: `Feature Graphic / Banner (${store.bannerSpec})`,
    required: store.requiresFeatureGraphic,
    status: hasFeature ? 'met' : store.requiresFeatureGraphic ? 'missing' : 'warning',
    source: hasFeature ? 'generated' : 'missing',
    valuePreview: hasFeature ? 'Ready' : 'Not created',
    note: 'Generate a clean branded feature graphic from the real app icon.',
  });

  const phoneShots = assets.filter((a) => a.assetType === 'phone_screenshot').length;
  checklist.push({
    id: 'gfx_phone_shots',
    section: 'Graphics',
    label: 'Phone Screenshots',
    required: true,
    status: phoneShots >= 2 ? 'met' : 'missing',
    source: phoneShots > 0 ? 'manual' : 'missing',
    valuePreview: `${phoneShots} uploaded`,
    note: store.screenshotSpec,
  });

  if (store.requiresTabletScreenshots) {
    const tabShots = assets.filter((a) => a.assetType === 'tablet_screenshot').length;
    checklist.push({
      id: 'gfx_tablet_shots',
      section: 'Graphics',
      label: 'Tablet Screenshots',
      required: false,
      status: tabShots >= 1 ? 'met' : 'warning',
      source: tabShots > 0 ? 'manual' : 'missing',
      valuePreview: `${tabShots} uploaded`,
      note: 'Recommended for tablet storefront visibility.',
    });
  }

  // 5. Compliance
  const privacyUrl = metadata?.privacyPolicyUrl || '';
  checklist.push({
    id: 'comp_privacy',
    section: 'Compliance',
    label: 'Privacy Policy URL',
    required: store.requiresPrivacyPolicy,
    status: /^https?:\/\//i.test(privacyUrl) ? 'met' : 'missing',
    source: privacyUrl ? 'manual' : 'missing',
    valuePreview: privacyUrl,
    note: 'Required legal URL — Play Nova never invents privacy policy links.',
  });

  const contentRating = metadata?.contentRating || '';
  checklist.push({
    id: 'comp_rating',
    section: 'Compliance',
    label: 'Content Rating & Age Restrictions',
    required: true,
    status: contentRating.trim() ? 'met' : 'missing',
    source: getFieldSource(sources, 'contentRating', contentRating),
    valuePreview: contentRating,
    note: 'Confirm official IARC/age rating questionnaire in store console.',
  });

  const adsDecl = metadata?.adsDeclaration || 'unknown';
  checklist.push({
    id: 'comp_ads',
    section: 'Compliance',
    label: 'Ads Declaration',
    required: store.id === 'google_play',
    status: adsDecl !== 'unknown' ? 'met' : 'missing',
    source: adsDecl !== 'unknown' ? 'manual' : 'missing',
    valuePreview: adsDecl === 'unknown' ? 'Not declared' : adsDecl === 'contains_ads' ? 'Contains ads' : 'No ads',
    note: 'Must be explicitly confirmed by the developer.',
  });

  if (store.requiresDataSafety) {
    const dsComplete =
      dataSafety.collectsData !== 'unknown' && dataSafety.sharesData !== 'unknown';
    checklist.push({
      id: 'comp_data_safety',
      section: 'Compliance',
      label: 'Data Safety Questionnaire',
      required: true,
      status: dsComplete ? 'met' : 'missing',
      source: dsComplete ? 'manual' : 'missing',
      valuePreview: dsComplete
        ? `Collects: ${dataSafety.collectsData} · Shares: ${dataSafety.sharesData}`
        : 'Incomplete',
      note: 'Confirm real data collection & encryption practices before submission.',
    });
  }

  const targetAudience = metadata?.targetAudience || '';
  checklist.push({
    id: 'comp_audience',
    section: 'Compliance',
    label: 'Target Audience',
    required: store.id === 'google_play',
    status: targetAudience.trim() ? 'met' : 'warning',
    source: getFieldSource(sources, 'targetAudience', targetAudience),
    valuePreview: targetAudience,
    note: 'Declare intended age groups and families policy applicability.',
  });

  const permExp = metadata?.permissionsExplanation || '';
  if (app.permissionsCount > 0) {
    checklist.push({
      id: 'comp_perms_explain',
      section: 'Compliance',
      label: 'Permissions Explanation',
      required: false,
      status: permExp.trim() ? 'met' : 'warning',
      source: getFieldSource(sources, 'permissionsExplanation', permExp),
      valuePreview: permExp ? 'Provided' : 'Missing explanation',
      note: 'Explain why declared Android permissions are needed for reviewers.',
    });
  }

  const requiredItems = checklist.filter((i) => i.required);
  const metCount = checklist.filter((i) => i.status === 'met').length;
  const missingCount = checklist.filter((i) => i.required && i.status === 'missing').length;
  const warningCount = checklist.filter((i) => i.status === 'warning').length;
  const incompatibleCount = checklist.filter((i) => i.status === 'incompatible').length;
  const requiredMet = requiredItems.filter((i) => i.status === 'met').length;
  const readinessPercent =
    requiredItems.length > 0 ? Math.round((requiredMet / requiredItems.length) * 100) : 0;

  return {
    storeId: store.id,
    storeName: store.name,
    shortName: store.shortName,
    officialPortalUrl: store.officialPortalUrl,
    acceptedFormats: store.acceptedFormats,
    preferredFormat: store.preferredFormat,
    fileCompatible,
    readinessPercent,
    metCount,
    missingCount,
    warningCount,
    incompatibleCount,
    apiAvailable: store.apiAvailable,
    apiIntegrationNote: store.apiIntegrationNote,
    checklist,
  };
}

export function evaluateAllStores(
  app: UploadedAppRecord,
  metadata: AppMetadataRecord | null,
  assets: AppAssetRecord[]
): StoreEvaluation[] {
  return STORE_PROFILES.map((s) => evaluateStoreRequirements(s, app, metadata, assets));
}
