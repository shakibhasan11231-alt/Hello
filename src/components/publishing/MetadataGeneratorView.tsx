import { useEffect, useState } from 'react';
import {
  Check,
  FileText,
  Save,
} from 'lucide-react';
import {
  DEFAULT_DATA_SAFETY,
  safeJsonParse,
  type AppMetadataRecord,
  type DataSafetyInfo,
  type FieldSourceTag,
  type PermissionEntry,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { APP_CATEGORIES, CONTENT_RATINGS } from '../../types';
import { FieldSourceBadge } from './SecurityBadgeInline';

interface MetadataGeneratorViewProps {
  app: UploadedAppRecord | null;
  metadata: AppMetadataRecord | null;
  permissions: PermissionEntry[];
  defaultDeveloperName: string;
  defaultDeveloperEmail: string;
  defaultWebsite: string;
  onSaveMetadata: (
    data: Omit<AppMetadataRecord, 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onSaveDefaults?: () => void;
  onOpenUpload: () => void;
}

export function MetadataGeneratorView({
  app,
  metadata,
  permissions: _permissions,
  defaultDeveloperName,
  defaultDeveloperEmail,
  defaultWebsite,
  onSaveMetadata,
  onOpenUpload,
}: MetadataGeneratorViewProps) {
  const [form, setForm] = useState({
    appTitle: '',
    shortDescription: '',
    fullDescription: '',
    category: 'Tools',
    developerName: '',
    developerEmail: '',
    officialWebsite: '',
    supportUrl: '',
    privacyPolicyUrl: '',
    appLanguage: 'English',
    countryAvailability: 'Global',
    releaseNotes: '',
    whatsNew: '',
    contentRating: 'Everyone',
    adsDeclaration: 'unknown' as 'unknown' | 'contains_ads' | 'no_ads',
    privacyInfo: '',
    permissionsExplanation: '',
    targetAudience: '',
    ageRestrictions: '',
    appAccessInstructions: '',
    copyrightInfo: '',
  });
  const [dataSafety, setDataSafety] = useState<DataSafetyInfo>(DEFAULT_DATA_SAFETY);
  const [sources, setSources] = useState<Record<string, FieldSourceTag>>({});
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!app) return;
    setForm({
      appTitle: metadata?.appTitle || app.appName || '',
      shortDescription: metadata?.shortDescription || '',
      fullDescription: metadata?.fullDescription || '',
      category: metadata?.category || 'Tools',
      developerName: metadata?.developerName || defaultDeveloperName || '',
      developerEmail: metadata?.developerEmail || defaultDeveloperEmail || '',
      officialWebsite: metadata?.officialWebsite || defaultWebsite || '',
      supportUrl: metadata?.supportUrl || '',
      privacyPolicyUrl: metadata?.privacyPolicyUrl || '',
      appLanguage: metadata?.appLanguage || 'English',
      countryAvailability: metadata?.countryAvailability || 'Global',
      releaseNotes: metadata?.releaseNotes || '',
      whatsNew: metadata?.whatsNew || '',
      contentRating: metadata?.contentRating || 'Everyone',
      adsDeclaration: metadata?.adsDeclaration || 'unknown',
      privacyInfo: metadata?.privacyInfo || '',
      permissionsExplanation: metadata?.permissionsExplanation || '',
      targetAudience: metadata?.targetAudience || '',
      ageRestrictions: metadata?.ageRestrictions || '',
      appAccessInstructions: metadata?.appAccessInstructions || '',
      copyrightInfo: metadata?.copyrightInfo || '',
    });
    setDataSafety(safeJsonParse<DataSafetyInfo>(metadata?.dataSafetyJson, DEFAULT_DATA_SAFETY));
    setSources(safeJsonParse<Record<string, FieldSourceTag>>(metadata?.fieldSourcesJson, {}));
  }, [app, metadata, defaultDeveloperName, defaultDeveloperEmail, defaultWebsite]);

  if (!app) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <FileText className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
          Upload an APK or AAB to edit app listing metadata.
        </p>
        <button
          type="button"
          onClick={onOpenUpload}
          className="mt-4 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          Upload APK/AAB
        </button>
      </div>
    );
  }

  const updateField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSources((prev) => ({
      ...prev,
      [key]: String(value).trim() ? 'manual' : 'missing',
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveMetadata({
        uploadId: app.uploadId,
        developerId: app.developerId,
        ...form,
        dataSafetyJson: JSON.stringify(dataSafety),
        fieldSourcesJson: JSON.stringify(sources),
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const fieldSrc = (key: string, val: string): FieldSourceTag =>
    !val.trim() ? 'missing' : sources[key] || 'manual';

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Metadata Editor
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Review and edit your app listing details, descriptions, and compliance information for PlayNova.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {savedToast ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            <span>{savedToast ? 'Saved' : saving ? 'Saving…' : 'Save Metadata'}</span>
          </button>
        </div>
      </div>

      {/* Basic Info */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Basic Store Information</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>App Title</span>
              <FieldSourceBadge source={fieldSrc('appTitle', form.appTitle)} />
            </span>
            <input
              type="text"
              maxLength={120}
              value={form.appTitle}
              onChange={(e) => updateField('appTitle', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Category</span>
              <FieldSourceBadge source={fieldSrc('category', form.category)} />
            </span>
            <select
              value={form.category}
              onChange={(e) => updateField('category', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {APP_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Short Description ({form.shortDescription.length}/200)</span>
              <FieldSourceBadge source={fieldSrc('shortDescription', form.shortDescription)} />
            </span>
            <input
              type="text"
              maxLength={200}
              value={form.shortDescription}
              onChange={(e) => updateField('shortDescription', e.target.value)}
              placeholder="Concise summary shown on PlayNova app cards"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Full Description ({form.fullDescription.length}/5000)</span>
              <FieldSourceBadge source={fieldSrc('fullDescription', form.fullDescription)} />
            </span>
            <textarea
              rows={5}
              maxLength={5000}
              value={form.fullDescription}
              onChange={(e) => updateField('fullDescription', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Developer Name</span>
              <FieldSourceBadge source={fieldSrc('developerName', form.developerName)} />
            </span>
            <input
              type="text"
              value={form.developerName}
              onChange={(e) => updateField('developerName', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Developer Email</span>
              <FieldSourceBadge source={fieldSrc('developerEmail', form.developerEmail)} />
            </span>
            <input
              type="email"
              value={form.developerEmail}
              onChange={(e) => updateField('developerEmail', e.target.value)}
              placeholder="support@yourdomain.com"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Official Website</span>
              <FieldSourceBadge source={fieldSrc('officialWebsite', form.officialWebsite)} />
            </span>
            <input
              type="url"
              value={form.officialWebsite}
              onChange={(e) => updateField('officialWebsite', e.target.value)}
              placeholder="https://yourdomain.com"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Support URL</span>
              <FieldSourceBadge source={fieldSrc('supportUrl', form.supportUrl)} />
            </span>
            <input
              type="url"
              value={form.supportUrl}
              onChange={(e) => updateField('supportUrl', e.target.value)}
              placeholder="https://yourdomain.com/support"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Privacy Policy URL</span>
              <FieldSourceBadge source={fieldSrc('privacyPolicyUrl', form.privacyPolicyUrl)} />
            </span>
            <input
              type="url"
              value={form.privacyPolicyUrl}
              onChange={(e) => updateField('privacyPolicyUrl', e.target.value)}
              placeholder="https://yourdomain.com/privacy"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">App Language</span>
            <input
              type="text"
              value={form.appLanguage}
              onChange={(e) => updateField('appLanguage', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Country Availability</span>
            <input
              type="text"
              value={form.countryAvailability}
              onChange={(e) => updateField('countryAvailability', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>
      </section>

      {/* Release Notes */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Release Information</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Release Notes</span>
              <FieldSourceBadge source={fieldSrc('releaseNotes', form.releaseNotes)} />
            </span>
            <textarea
              rows={3}
              value={form.releaseNotes}
              onChange={(e) => updateField('releaseNotes', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>What&apos;s New</span>
              <FieldSourceBadge source={fieldSrc('whatsNew', form.whatsNew)} />
            </span>
            <textarea
              rows={3}
              value={form.whatsNew}
              onChange={(e) => updateField('whatsNew', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>
      </section>

      {/* Compliance */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Compliance & Safety Declarations
        </h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Review and confirm every legal declaration manually before submitting to any store.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Content Rating</span>
            <select
              value={form.contentRating}
              onChange={(e) => updateField('contentRating', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {CONTENT_RATINGS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Ads Declaration</span>
              <FieldSourceBadge source={form.adsDeclaration === 'unknown' ? 'missing' : 'manual'} />
            </span>
            <select
              value={form.adsDeclaration}
              onChange={(e) =>
                updateField('adsDeclaration', e.target.value as 'unknown' | 'contains_ads' | 'no_ads')
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="unknown">Not declared (Missing)</option>
              <option value="no_ads">No, my app does not contain ads</option>
              <option value="contains_ads">Yes, my app contains ads</option>
            </select>
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Target Audience</span>
              <FieldSourceBadge source={fieldSrc('targetAudience', form.targetAudience)} />
            </span>
            <input
              type="text"
              value={form.targetAudience}
              onChange={(e) => updateField('targetAudience', e.target.value)}
              placeholder="e.g. Ages 13+"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Data Safety: Collects Data?</span>
            <select
              value={dataSafety.collectsData}
              onChange={(e) =>
                setDataSafety((d) => ({ ...d, collectsData: e.target.value as DataSafetyInfo['collectsData'] }))
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="unknown">Not declared</option>
              <option value="no">No data collected</option>
              <option value="yes">Yes, collects data</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Data Safety: Shares Data?</span>
            <select
              value={dataSafety.sharesData}
              onChange={(e) =>
                setDataSafety((d) => ({ ...d, sharesData: e.target.value as DataSafetyInfo['sharesData'] }))
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="unknown">Not declared</option>
              <option value="no">No third-party sharing</option>
              <option value="yes">Yes, shares data</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Encrypted in Transit?</span>
            <select
              value={dataSafety.encryptedInTransit}
              onChange={(e) =>
                setDataSafety((d) => ({
                  ...d,
                  encryptedInTransit: e.target.value as DataSafetyInfo['encryptedInTransit'],
                }))
              }
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="unknown">Not declared</option>
              <option value="yes">Yes (HTTPS/TLS)</option>
              <option value="no">No</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Age Restrictions</span>
            <input
              type="text"
              value={form.ageRestrictions}
              onChange={(e) => updateField('ageRestrictions', e.target.value)}
              placeholder="e.g. All ages / 18+"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block sm:col-span-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Copyright Information</span>
            <input
              type="text"
              value={form.copyrightInfo}
              onChange={(e) => updateField('copyrightInfo', e.target.value)}
              placeholder="© 2026 Your Legal Entity"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block sm:col-span-2 lg:col-span-3">
            <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Permissions Explanation (for store reviewers)</span>
              <FieldSourceBadge source={fieldSrc('permissionsExplanation', form.permissionsExplanation)} />
            </span>
            <textarea
              rows={2}
              value={form.permissionsExplanation}
              onChange={(e) => updateField('permissionsExplanation', e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>

          <label className="block sm:col-span-2 lg:col-span-3">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              App Access Instructions (login credentials or notes for reviewers)
            </span>
            <textarea
              rows={2}
              value={form.appAccessInstructions}
              onChange={(e) => updateField('appAccessInstructions', e.target.value)}
              placeholder="No login required, or describe how store reviewers can access gated features."
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
        </div>
      </section>
    </form>
  );
}
