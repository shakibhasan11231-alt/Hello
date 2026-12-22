import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { buildServerApkUrl, isServerApkRouteActive } from '../lib/apkStorage';
import type { PublishedApp } from '../types';

interface QrDownloadModalProps {
  open: boolean;
  app: PublishedApp;
  onClose: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function QrDownloadModal({
  open,
  app,
  onClose,
  onToast,
}: QrDownloadModalProps) {
  const hasExternalApkUrl = Boolean(app.apkDownloadUrl && /^https?:\/\//i.test(app.apkDownloadUrl));
  const [target, setTarget] = useState<'apk' | 'page'>('apk');
  const [serverRouteLive, setServerRouteLive] = useState<boolean>(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || hasExternalApkUrl) return;
    let active = true;
    void isServerApkRouteActive(app.appId, app.versionCode, app.apkFileName).then((live) => {
      if (active) setServerRouteLive(live);
    });
    return () => {
      active = false;
    };
  }, [open, hasExternalApkUrl, app.appId, app.versionCode, app.apkFileName]);

  const directApkUrl = hasExternalApkUrl
    ? app.apkDownloadUrl
    : serverRouteLive
      ? buildServerApkUrl(app.appId, app.versionCode, app.apkFileName || `${app.packageName}.apk`)
      : `${window.location.origin}${window.location.pathname}#download/${app.appId}/${app.versionCode}`;

  const encodedUrl =
    target === 'apk'
      ? directApkUrl
      : `${window.location.origin}${window.location.pathname}#app/${app.appId}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(encodedUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, encodedUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(encodedUrl);
      setCopied(true);
      onToast('success', 'Link copied to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('info', encodedUrl);
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${app.packageName}-v${app.versionName}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 dark:bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 shadow-xl dark:shadow-2xl dark:shadow-black/70 rounded-2xl p-6 space-y-5 relative"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close QR dialog"
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1 pr-8">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
            <Smartphone className="w-4 h-4" />
            Scan on Android
          </div>
          <h2 id="qr-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {app.appName} v{app.versionName}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Scan with any Android phone camera to download and install this APK directly on your device.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-transparent dark:border-slate-700/80">
          <button
            type="button"
            onClick={() => setTarget('apk')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              target === 'apk'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Direct APK
          </button>
          <button
            type="button"
            onClick={() => setTarget('page')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              target === 'page'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            App page
          </button>
        </div>

        <div className="flex justify-center py-2">
          <div className="p-3 bg-white rounded-xl border border-slate-200 dark:border-slate-500 shadow-xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for ${app.appName}`}
                className="w-56 h-56 block"
              />
            ) : (
              <div className="w-56 h-56 bg-slate-100 animate-pulse rounded-lg" />
            )}
          </div>
        </div>

        <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 break-all">
          {encodedUrl}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-slate-300 dark:border-slate-600/90 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <button
            type="button"
            onClick={handleDownloadQr}
            disabled={!qrDataUrl}
            className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Save QR
          </button>
        </div>
      </div>
    </div>
  );
}
