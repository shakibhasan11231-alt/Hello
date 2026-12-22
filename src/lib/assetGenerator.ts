import { type PublishingAssetType } from '../publishingTypes';

export interface AssetPresetSpec {
  id: string;
  label: string;
  assetType: PublishingAssetType;
  storeId: string;
  width: number;
  height: number;
  description: string;
}

export const ASSET_PRESETS: AssetPresetSpec[] = [
  {
    id: 'icon_512',
    label: 'Store Icon 512×512',
    assetType: 'icon',
    storeId: 'all',
    width: 512,
    height: 512,
    description: 'Standard hi-res icon for Google Play, APKPure, Samsung & Amazon',
  },
  {
    id: 'feature_1024_500',
    label: 'Feature Graphic 1024×500',
    assetType: 'feature_graphic',
    storeId: 'google_play',
    width: 1024,
    height: 500,
    description: 'Google Play, Samsung Galaxy Store & APKPure header graphic',
  },
  {
    id: 'banner_1080_600',
    label: 'AppGallery Banner 1080×600',
    assetType: 'store_banner',
    storeId: 'huawei_appgallery',
    width: 1080,
    height: 600,
    description: 'Huawei AppGallery storefront feature banner',
  },
  {
    id: 'promo_1280_720',
    label: 'Promo Card 1280×720',
    assetType: 'promo_image',
    storeId: 'all',
    width: 1280,
    height: 720,
    description: 'Wide promotional artwork preserving real app identity',
  },
  {
    id: 'phone_1080_1920',
    label: 'Phone Screenshot 1080×1920',
    assetType: 'phone_screenshot',
    storeId: 'all',
    width: 1080,
    height: 1920,
    description: 'Portrait 9:16 phone screenshot resize preset',
  },
  {
    id: 'tablet_1200_1920',
    label: 'Tablet Screenshot 1200×1920',
    assetType: 'tablet_screenshot',
    storeId: 'google_play',
    width: 1200,
    height: 1920,
    description: 'Portrait tablet screenshot resize preset',
  },
];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image source.'));
    img.src = src;
  });
}

function sampleDominantColors(img: HTMLImageElement): { primary: string; secondary: string } {
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const ctx = c.getContext('2d');
    if (!ctx) return { primary: '#0f172a', secondary: '#059669' };
    ctx.drawImage(img, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 180) continue;
      // Ignore near-white pixels so white icon backgrounds don't wash out banner
      if (data[i] > 235 && data[i + 1] > 235 && data[i + 2] > 235) continue;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count++;
    }
    if (count === 0) return { primary: '#0f172a', secondary: '#059669' };
    r = Math.round(r / count);
    g = Math.round(g / count);
    b = Math.round(b / count);
    const darkR = Math.max(12, Math.round(r * 0.35));
    const darkG = Math.max(18, Math.round(g * 0.35));
    const darkB = Math.max(28, Math.round(b * 0.35));
    return {
      primary: `rgb(${darkR}, ${darkG}, ${darkB})`,
      secondary: `rgb(${r}, ${g}, ${b})`,
    };
  } catch {
    return { primary: '#0f172a', secondary: '#059669' };
  }
}

export interface GeneratedAssetOutput {
  dataUrl: string;
  storageDataUrl: string;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return dataUrl.length;
  return Math.round(((dataUrl.length - idx - 1) * 3) / 4);
}

/**
 * Produces both a crisp full-resolution asset dataUrl (for ZIP export / direct download)
 * and a compact Firestore-safe preview dataUrl (< 240 KB).
 */
async function finalizeCanvas(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
): Promise<GeneratedAssetOutput> {
  const fullDataUrl = canvas.toDataURL(mimeType, mimeType === 'image/png' ? undefined : 0.92);
  let storageDataUrl = fullDataUrl;
  const maxChars = 230000;

  if (storageDataUrl.length > maxChars) {
    storageDataUrl = canvas.toDataURL('image/jpeg', 0.8);
  }
  if (storageDataUrl.length > maxChars) {
    const scale = Math.min(0.75, 760 / Math.max(canvas.width, canvas.height));
    const s = document.createElement('canvas');
    s.width = Math.max(64, Math.round(canvas.width * scale));
    s.height = Math.max(64, Math.round(canvas.height * scale));
    const sCtx = s.getContext('2d');
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, s.width, s.height);
      storageDataUrl = s.toDataURL('image/jpeg', 0.72);
    }
  }
  if (storageDataUrl.length > maxChars) {
    const s = document.createElement('canvas');
    s.width = Math.max(64, Math.round(canvas.width * 0.45));
    s.height = Math.max(64, Math.round(canvas.height * 0.45));
    const sCtx = s.getContext('2d');
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, s.width, s.height);
      storageDataUrl = s.toDataURL('image/jpeg', 0.62);
    }
  }

  return {
    dataUrl: fullDataUrl,
    storageDataUrl: storageDataUrl.length <= 255000 ? storageDataUrl : '',
    width: canvas.width,
    height: canvas.height,
    mimeType,
    sizeBytes: estimateDataUrlBytes(fullDataUrl),
  };
}

/**
 * Generates a clean branded Feature Graphic / Banner / Promo Image preserving the real app icon and name.
 * Never fabricates fake UI screenshots.
 */
export async function generateBrandedBannerAsset(options: {
  appName: string;
  tagline: string;
  packageName: string;
  iconDataUrl?: string;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  accentHex?: string;
}): Promise<GeneratedAssetOutput> {
  const { width, height, appName, tagline, packageName, iconDataUrl, mimeType } = options;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  let iconImg: HTMLImageElement | null = null;
  let primary = '#0f172a';
  let secondary = options.accentHex || '#059669';

  if (iconDataUrl) {
    try {
      iconImg = await loadImage(iconDataUrl);
      const colors = sampleDominantColors(iconImg);
      primary = colors.primary;
      if (!options.accentHex) secondary = colors.secondary;
    } catch {
      iconImg = null;
    }
  }

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, primary);
  grad.addColorStop(1, secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric overlay
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(width * 0.88, height * 0.18, height * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.beginPath();
  ctx.arc(width * 0.12, height * 0.92, height * 0.42, 0, Math.PI * 2);
  ctx.fill();

  const iconSize = Math.round(Math.min(height * 0.56, width * 0.24));
  const padX = Math.round(width * 0.08);
  const iconX = padX;
  const iconY = Math.round((height - iconSize) / 2);

  // Rounded icon tile
  const radius = Math.round(iconSize * 0.22);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(iconX, iconY, iconSize, iconSize, radius);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();

  if (iconImg) {
    ctx.drawImage(iconImg, iconX, iconY, iconSize, iconSize);
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(iconX, iconY, iconSize, iconSize);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(iconSize * 0.42)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((appName || 'A').charAt(0).toUpperCase(), iconX + iconSize / 2, iconY + iconSize / 2);
  }
  ctx.restore();

  // Text block
  const textX = iconX + iconSize + Math.round(width * 0.055);
  const maxTextW = width - textX - padX;
  const titleSize = Math.round(Math.min(height * 0.145, width * 0.068));
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${titleSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

  const displayTitle = (appName || 'Android Application').slice(0, 34);
  const titleY = Math.round(height * 0.28);
  ctx.fillText(displayTitle, textX, titleY, maxTextW);

  // Tagline
  const subSize = Math.round(Math.min(height * 0.062, width * 0.028));
  ctx.font = `500 ${subSize}px "DM Sans", system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  const safeTagline = (tagline || 'Available for Android devices').slice(0, 72);
  ctx.fillText(safeTagline, textX, titleY + titleSize + Math.round(height * 0.045), maxTextW);

  // Package identifier footer
  if (packageName) {
    ctx.font = `500 ${Math.round(subSize * 0.78)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fillText(packageName, textX, titleY + titleSize + Math.round(height * 0.16), maxTextW);
  }

  return finalizeCanvas(canvas, mimeType);
}

/**
 * Resizes and converts an uploaded icon or real screenshot to exact store dimensions.
 */
export async function resizeAndConvertImage(options: {
  sourceDataUrl: string;
  targetWidth: number;
  targetHeight: number;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  fitMode?: 'cover' | 'contain';
  backgroundHex?: string;
}): Promise<GeneratedAssetOutput> {
  const {
    sourceDataUrl,
    targetWidth,
    targetHeight,
    mimeType,
    fitMode = 'contain',
    backgroundHex = '#0f172a',
  } = options;

  const img = await loadImage(sourceDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  if (mimeType === 'image/jpeg' || fitMode === 'contain') {
    ctx.fillStyle = backgroundHex;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }

  const ratio =
    fitMode === 'cover'
      ? Math.max(targetWidth / img.width, targetHeight / img.height)
      : Math.min(targetWidth / img.width, targetHeight / img.height);
  const drawW = Math.round(img.width * ratio);
  const drawH = Math.round(img.height * ratio);
  const dx = Math.round((targetWidth - drawW) / 2);
  const dy = Math.round((targetHeight - drawH) / 2);
  ctx.drawImage(img, dx, dy, drawW, drawH);

  return finalizeCanvas(canvas, mimeType);
}

export function triggerDataUrlDownload(dataUrl: string, fileName: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
