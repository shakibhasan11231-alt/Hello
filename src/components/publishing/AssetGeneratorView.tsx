import { useRef, useState } from 'react';
import {
  Download,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  ASSET_PRESETS,
  generateBrandedBannerAsset,
  resizeAndConvertImage,
  triggerDataUrlDownload,
} from '../../lib/assetGenerator';
import {
  type AppAssetRecord,
  type AppMetadataRecord,
  type PublishingAssetType,
  type UploadedAppRecord,
} from '../../publishingTypes';
import { makeId } from '../../services/publishingService';
import { formatBytes } from '../../types';

interface AssetGeneratorViewProps {
  app: UploadedAppRecord | null;
  metadata: AppMetadataRecord | null;
  assets: AppAssetRecord[];
  onSaveAsset: (asset: Omit<AppAssetRecord, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onOpenUpload: () => void;
}

export function AssetGeneratorView({
  app,
  metadata,
  assets,
  onSaveAsset,
  onDeleteAsset,
  onOpenUpload,
}: AssetGeneratorViewProps) {
  const [format, setFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadType, setUploadType] = useState<PublishingAssetType>('phone_screenshot');
  const [resizeW, setResizeW] = useState(1080);
  const [resizeH, setResizeH] = useState(1920);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!app) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <ImageIcon className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
          Upload an APK or AAB to generate and resize store graphics.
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

  const handleGeneratePreset = async (presetId: string) => {
    const preset = ASSET_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setBusyId(presetId);
    setErrorMsg(null);
    try {
      const output =
        preset.assetType === 'icon' && app.iconDataUrl
          ? await resizeAndConvertImage({
              sourceDataUrl: app.iconDataUrl,
              targetWidth: preset.width,
              targetHeight: preset.height,
              mimeType: format,
              fitMode: 'cover',
            })
          : await generateBrandedBannerAsset({
              appName: metadata?.appTitle || app.appName,
              tagline: metadata?.shortDescription || 'Android application ready for distribution',
              packageName: app.packageName,
              iconDataUrl: app.iconDataUrl,
              width: preset.width,
              height: preset.height,
              mimeType: format,
            });

      if (!output.storageDataUrl) {
        setErrorMsg('Generated asset exceeded cloud preview size limit — downloaded locally instead.');
        triggerDataUrlDownload(
          output.dataUrl,
          `${app.packageName || 'app'}-${preset.id}.${format.split('/')[1]}`
        );
        return;
      }

      await onSaveAsset({
        assetId: makeId('asset'),
        uploadId: app.uploadId,
        developerId: app.developerId,
        assetType: preset.assetType,
        storeId: preset.storeId,
        label: preset.label,
        width: output.width,
        height: output.height,
        mimeType: output.mimeType,
        source: 'generated',
        imageDataUrl: output.storageDataUrl,
        sizeBytes: output.sizeBytes,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Asset generation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualUpload = async (file: File | undefined) => {
    if (!file) return;
    setBusyId('manual');
    setErrorMsg(null);
    try {
      const reader = new FileReader();
      const rawDataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read uploaded image.'));
        reader.readAsDataURL(file);
      });

      const out = await resizeAndConvertImage({
        sourceDataUrl: rawDataUrl,
        targetWidth: Math.max(64, Math.min(2048, Number(resizeW) || 1080)),
        targetHeight: Math.max(64, Math.min(2048, Number(resizeH) || 1920)),
        mimeType: format,
        fitMode: 'contain',
      });

      if (!out.storageDataUrl) {
        setErrorMsg('Resized image is still too large for Firestore preview; try JPEG or WebP format.');
        return;
      }

      await onSaveAsset({
        assetId: makeId('asset'),
        uploadId: app.uploadId,
        developerId: app.developerId,
        assetType: uploadType,
        storeId: 'all',
        label: file.name.slice(0, 100),
        width: out.width,
        height: out.height,
        mimeType: out.mimeType,
        source: 'manual',
        imageDataUrl: out.storageDataUrl,
        sizeBytes: out.sizeBytes,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process image upload.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Asset Generator
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Resize icons, generate branded banners preserving your real app icon, and convert real screenshots into exact store formats. No misleading fake screenshots are created.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">Output Format:</span>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as 'image/png' | 'image/jpeg' | 'image/webp')}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="image/png">PNG</option>
            <option value="image/jpeg">JPEG</option>
            <option value="image/webp">WebP</option>
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Branded Preset Generators */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ASSET_PRESETS.filter(
          (p) => p.assetType !== 'phone_screenshot' && p.assetType !== 'tablet_screenshot'
        ).map((preset) => (
          <div
            key={preset.id}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">{preset.label}</p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{preset.description}</p>
            </div>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleGeneratePreset(preset.id)}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              {busyId === preset.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              <span>Generate</span>
            </button>
          </div>
        ))}
      </div>

      {/* Manual Upload & Resize */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Upload & Resize Real Screenshots / Custom Assets
        </h3>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs">
            <span className="block font-medium text-slate-600 dark:text-slate-400">Asset Type</span>
            <select
              value={uploadType}
              onChange={(e) => {
                const val = e.target.value as PublishingAssetType;
                setUploadType(val);
                if (val === 'icon') { setResizeW(512); setResizeH(512); }
                else if (val === 'feature_graphic') { setResizeW(1024); setResizeH(500); }
                else if (val === 'tablet_screenshot') { setResizeW(1200); setResizeH(1920); }
                else if (val === 'phone_screenshot') { setResizeW(1080); setResizeH(1920); }
              }}
              className="mt-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="phone_screenshot">Phone Screenshot</option>
              <option value="tablet_screenshot">Tablet Screenshot</option>
              <option value="icon">App Icon</option>
              <option value="feature_graphic">Feature Graphic</option>
              <option value="store_banner">Store Banner</option>
              <option value="promo_image">Promotional Image</option>
              <option value="preview_image">Preview Image</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="block font-medium text-slate-600 dark:text-slate-400">Width (px)</span>
            <input
              type="number"
              min={64}
              max={2048}
              value={resizeW}
              onChange={(e) => setResizeW(Number(e.target.value))}
              className="mt-1 w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <label className="text-xs">
            <span className="block font-medium text-slate-600 dark:text-slate-400">Height (px)</span>
            <input
              type="number"
              min={64}
              max={2048}
              value={resizeH}
              onChange={(e) => setResizeH(Number(e.target.value))}
              className="mt-1 w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              void handleManualUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {busyId === 'manual' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>Upload & Resize Image</span>
          </button>
        </div>
      </div>

      {/* Saved Assets Gallery */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Prepared Store Assets ({assets.length})
        </h3>
        {assets.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500">
            No store graphics prepared yet. Generate a feature graphic or upload phone screenshots above.
          </p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {assets.map((asset) => (
              <div
                key={asset.assetId}
                className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="flex h-36 items-center justify-center bg-slate-900/5 p-2 dark:bg-slate-900">
                  <img
                    src={asset.imageDataUrl}
                    alt={asset.label}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="p-3 text-xs">
                  <p className="truncate font-semibold text-slate-900 dark:text-white">{asset.label}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {asset.width}×{asset.height} · {asset.source} · {formatBytes(asset.sizeBytes)}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        triggerDataUrlDownload(
                          asset.imageDataUrl,
                          `${asset.assetType}-${asset.width}x${asset.height}.${asset.mimeType.split('/')[1] || 'png'}`
                        )
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteAsset(asset.assetId)}
                      className="inline-flex items-center justify-center rounded border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:hover:bg-rose-950/30"
                      title="Delete asset"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
