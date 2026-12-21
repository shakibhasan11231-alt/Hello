import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  UserPlus,
  X,
} from 'lucide-react';
import { FIREBASE_AUTH_PROVIDERS_URL, isValidUsername, normalizeUsername } from '../firebase';
import { VALIDATION_LIMITS } from '../types';

export type AuthMode = 'login' | 'register';

export interface DeveloperAuthSubmitPayload {
  mode: AuthMode;
  displayName: string;
  username: string;
  password: string;
}

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: DeveloperAuthSubmitPayload) => Promise<void>;
  defaultMode?: AuthMode;
  busy: boolean;
  error: string;
  providerSetupNeeded?: boolean;
}

export function AuthModal({
  open,
  onClose,
  onSubmit,
  defaultMode = 'login',
  busy,
  error,
  providerSetupNeeded = false,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(defaultMode);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (open) {
      setMode(defaultMode);
      setLocalError('');
      setPassword('');
      setConfirmPassword('');
    }
  }, [open, defaultMode]);

  if (!open) return null;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');

    const cleanUsername = normalizeUsername(username);
    const cleanName = displayName.trim();

    if (mode === 'register' && cleanName.length < 2) {
      setLocalError('Please enter your developer or studio name (at least 2 characters).');
      return;
    }

    if (!isValidUsername(cleanUsername)) {
      setLocalError(
        'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.'
      );
      return;
    }

    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters long.');
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }

    await onSubmit({
      mode,
      displayName: cleanName || cleanUsername,
      username: cleanUsername,
      password,
    });
  };

  const activeError = localError || error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 dark:bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 shadow-xl dark:shadow-2xl dark:shadow-black/70 rounded-2xl p-6 space-y-5 relative max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close Developer Console login"
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1.5 pr-8">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <Code2 className="w-3.5 h-3.5" />
            Developer Console
          </div>
          <h2 id="auth-modal-title" className="font-display text-xl font-bold text-slate-900 dark:text-white">
            {mode === 'register' ? 'Register Developer Account' : 'Developer Console Login'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {mode === 'register'
              ? 'Create a developer account with your studio name, username, and password to publish APKs and manage updates. Visitors can download apps directly without registering.'
              : 'Sign in with your developer username and password. Your published APKs, analytics, and settings stay saved across sessions.'}
          </p>
        </div>

        {/* Login / Register Mode Switch */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-950 border border-transparent dark:border-slate-700/80 rounded-xl">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode('login');
              setLocalError('');
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'login'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            Login
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMode('register');
              setLocalError('');
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'register'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            Register
          </button>
        </div>

        {providerSetupNeeded && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Enable Email/Password in Firebase Console once</span>
            </div>
            <p className="leading-relaxed">
              Open Firebase Authentication → Sign-in method → enable <strong>Email/Password</strong>, then click {mode === 'register' ? 'Register' : 'Login'} again.
            </p>
            <a
              href={FIREBASE_AUTH_PROVIDERS_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300 underline"
            >
              Open Firebase Auth Providers
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 dark:border-red-700/80 bg-red-50 dark:bg-red-950/60 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-200"
          >
            {activeError}
          </div>
        )}

        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-3.5">
          {mode === 'register' && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Developer / Studio name
              </span>
              <input
                type="text"
                required
                autoComplete="name"
                maxLength={VALIDATION_LIMITS.DISPLAY_NAME_MAX}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Nova Apps Studio"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Username
            </span>
            <input
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={30}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. nova_studio"
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Password
            </span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 pl-3 pr-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          {mode === 'register' && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Confirm password
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600/90 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy
              ? mode === 'register'
                ? 'Creating developer account...'
                : 'Signing in...'
              : mode === 'register'
                ? 'Register Developer Account'
                : 'Login to Developer Console'}
          </button>
        </form>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-relaxed">
          Logout never deletes your saved account or published apps. You can delete your account manually anytime in Studio Settings.
        </p>
      </div>
    </div>
  );
}
