import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, Trash2, UserRound, X } from 'lucide-react';
import { type UserProfile, VALIDATION_LIMITS } from '../types';

interface AccountSettingsModalProps {
  open: boolean;
  profile: UserProfile;
  username: string;
  isGoogleAccount: boolean;
  busy: boolean;
  onClose: () => void;
  onUpdateDisplayName: (displayName: string) => Promise<void>;
  onDeleteAccount: (password?: string) => Promise<string | null>;
}

export function AccountSettingsModal({
  open,
  profile,
  username,
  isGoogleAccount,
  busy,
  onClose,
  onUpdateDisplayName,
  onDeleteAccount,
}: AccountSettingsModalProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [savingName, setSavingName] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) {
      setDisplayName(profile.displayName);
      setShowDeleteConfirm(false);
      setDeletePassword('');
      setDeleteError('');
    }
  }, [open, profile.displayName]);

  if (!open) return null;

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = displayName.trim();
    if (cleaned.length < 2) return;
    setSavingName(true);
    try {
      await onUpdateDisplayName(cleaned);
    } finally {
      setSavingName(false);
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGoogleAccount && !deletePassword) {
      setDeleteError('Enter your password to permanently delete this account.');
      return;
    }
    setDeleteError('');
    setDeleting(true);
    try {
      const err = await onDeleteAccount(isGoogleAccount ? undefined : deletePassword);
      if (err) {
        setDeleteError(err);
      }
    } finally {
      setDeleting(false);
    }
  };

  const identityLabel = isGoogleAccount ? profile.email || username : `@${username}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 dark:bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-settings-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 shadow-xl dark:shadow-2xl dark:shadow-black/70 rounded-2xl p-6 space-y-5 relative max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          disabled={busy || deleting}
          aria-label="Close account settings"
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1 pr-8">
          <div className="flex items-center gap-2">
            <UserRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 id="account-settings-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Account settings
            </h2>
          </div>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
            {identityLabel} · Developer account
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 p-3 text-xs text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
          <span>
            Your profile, installed apps, wishlist, reviews, and published APKs remain saved even when you log out. Nothing is deleted automatically.
          </span>
        </div>

        <form onSubmit={(e) => void handleSaveName(e)} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Display name
            </span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </label>
          <button
            type="submit"
            disabled={savingName || deleting || displayName.trim().length < 2}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            {savingName && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save name
          </button>
        </form>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 space-y-3">
          <div className="space-y-1">
            <h3 className="text-xs font-bold text-red-700 dark:text-red-400">
              Delete account &amp; data
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Manually remove your {identityLabel} account, saved installs, wishlist, and any apps you published. This cannot be undone.
            </p>
          </div>

          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-700/80 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete my account manually
            </button>
          ) : (
            <form onSubmit={(e) => void handleConfirmDelete(e)} className="space-y-3 rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50/70 dark:bg-red-950/35 p-3.5">
              {isGoogleAccount ? (
                <p className="text-xs font-medium text-red-900 dark:text-red-200 leading-relaxed">
                  You will be asked to confirm with Google to permanently delete {identityLabel}.
                </p>
              ) : (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-red-900 dark:text-red-200">
                    Confirm your password to permanently delete {identityLabel}
                  </span>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-9 rounded-lg border border-red-300 dark:border-red-700/80 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                  />
                </label>
              )}

              {deleteError && (
                <p className="text-xs text-red-700 dark:text-red-300">{deleteError}</p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {deleting
                    ? 'Deleting...'
                    : isGoogleAccount
                      ? 'Confirm with Google & delete'
                      : 'Permanently delete'}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeletePassword('');
                    setDeleteError('');
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
