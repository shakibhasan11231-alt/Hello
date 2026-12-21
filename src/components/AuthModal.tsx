import { useState } from 'react';
import { Code2, ShoppingBag, UserRound, X } from 'lucide-react';
import type { UserRole } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onGoogleSignIn: (role: UserRole) => Promise<void>;
  onGuestSignIn: () => Promise<void>;
  defaultRole?: UserRole;
  busy: boolean;
  error: string;
}

export function AuthModal({
  open,
  onClose,
  onGoogleSignIn,
  onGuestSignIn,
  defaultRole = 'visitor',
  busy,
  error,
}: AuthModalProps) {
  const [selectedRole, setSelectedRole] = useState<UserRole>(defaultRole);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 dark:bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 shadow-xl dark:shadow-2xl dark:shadow-black/70 rounded-2xl p-6 space-y-5 relative">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close sign in dialog"
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1.5 pr-8">
          <h2 id="auth-modal-title" className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Sign in to PlayNova
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Choose whether you are browsing apps as a visitor or publishing APKs as a developer.
          </p>
        </div>

        {/* Account Purpose Segmented Switch */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-950 border border-transparent dark:border-slate-700/80 rounded-xl">
          <button
            type="button"
            onClick={() => setSelectedRole('visitor')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              selectedRole === 'visitor'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            Visitor
          </button>
          <button
            type="button"
            onClick={() => setSelectedRole('developer')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
              selectedRole === 'developer'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Code2 className="w-4 h-4 shrink-0" />
            Developer
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {selectedRole === 'developer'
            ? 'Developer Console requires a verified Google account so only you can publish APKs, upload gallery screenshots, edit distribution settings, and push live updates.'
            : 'Visitors can install apps, receive automatic real-time update alerts, save a wishlist, and post reviews using either Google or Guest sign-in.'}
        </p>

        {error && (
          <div className="rounded-lg border border-red-300 dark:border-red-700/80 bg-red-50 dark:bg-red-950/60 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => onGoogleSignIn(selectedRole)}
            className="w-full h-11 flex items-center justify-center gap-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="currentColor"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="currentColor"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="currentColor"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            {busy
              ? 'Signing in...'
              : selectedRole === 'developer'
                ? 'Continue with Google (Developer)'
                : 'Continue with Google'}
          </button>

          {selectedRole === 'visitor' && (
            <button
              type="button"
              disabled={busy}
              onClick={onGuestSignIn}
              className="w-full h-11 flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer"
            >
              <UserRound className="w-4 h-4 shrink-0" />
              Continue as Guest
            </button>
          )}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
          No fake profiles or demo apps — every listing syncs live from the database.
        </p>
      </div>
    </div>
  );
}
