import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  ArrowUpRight,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Package,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { type User } from 'firebase/auth';
import { auth } from '../firebase';
import {
  adminDeleteUserAccountAndData,
  deletePublishedApp,
  grantAdminAccess,
  revokeAdminAccess,
  subscribeAdminMembers,
  subscribeAllAppsForAdmin,
  subscribeAllUsersForAdmin,
} from '../services/firestoreService';
import {
  type AdminMember,
  formatBytes,
  formatDate,
  getAverageRating,
  type PublishedApp,
  type UserProfile,
} from '../types';
import { AppIcon } from './AppIcon';
import { AppPublishEditor } from './AppPublishEditor';
import { PublishingCenter } from './publishing/PublishingCenter';

type AdminTab = 'overview' | 'users' | 'apps' | 'publishing_center' | 'security';
type UserRoleFilter = 'all' | 'developer' | 'visitor';
type AppStatusFilter = 'all' | 'published' | 'draft';

interface AdminSessionState {
  token: string;
  isDefaultCode: boolean;
  managedByEnv: boolean;
}

interface AdminStatusResponse {
  isAdmin?: boolean;
  hasCustomCode?: boolean;
  managedByEnv?: boolean;
  email?: string;
  error?: string;
}

interface AdminPanelProps {
  firebaseUser: User | null;
  onGoogleSignIn: () => Promise<void>;
  onSwitchToStore: () => void;
  onViewPublicApp: (app: PublishedApp) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

const PRIMARY_ADMIN_EMAIL = 'shakibhasan11231@gmail.com';

export function AdminPanel({
  firebaseUser,
  onGoogleSignIn,
  onSwitchToStore,
  onViewPublicApp,
  onToast,
}: AdminPanelProps) {
  // Admin session token stays strictly in React memory (never persisted in localStorage/sessionStorage)
  const [session, setSession] = useState<AdminSessionState | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [isAuthorizedAdminAccount, setIsAuthorizedAdminAccount] = useState(false);
  const [managedByEnv, setManagedByEnv] = useState(false);

  // Login gate form
  const [accessCodeInput, setAccessCodeInput] = useState('');
  const [showAccessCode, setShowAccessCode] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);

  // Navigation & data state
  const [tab, setTab] = useState<AdminTab>('overview');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allApps, setAllApps] = useState<PublishedApp[]>([]);
  const [adminMembers, setAdminMembers] = useState<AdminMember[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  // Filters & active inspection/editing
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<UserRoleFilter>('all');
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [togglingAdminUid, setTogglingAdminUid] = useState<string | null>(null);

  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<AppStatusFilter>('all');
  const [editingApp, setEditingApp] = useState<PublishedApp | null>(null);
  const [confirmDeleteAppId, setConfirmDeleteAppId] = useState<string | null>(null);
  const [deletingAppId, setDeletingAppId] = useState<string | null>(null);

  // Change access code state (appears automatically after logging in)
  const [showQuickChangeForm, setShowQuickChangeForm] = useState(true);
  const [currentCode, setCurrentCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [confirmNewCode, setConfirmNewCode] = useState('');
  const [showChangeCodes, setShowChangeCodes] = useState(false);
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeError, setChangeError] = useState('');

  // Clear in-memory admin session if Firebase user changes or signs out
  useEffect(() => {
    setSession(null);
    setUnlockError('');
    setStatusError('');
    setAccessCodeInput('');
    setAllUsers([]);
    setAllApps([]);
    setAdminMembers([]);
    setSelectedUser(null);
    setEditingApp(null);

    if (!firebaseUser) {
      setIsAuthorizedAdminAccount(false);
      return;
    }

    let cancelled = false;
    const checkStatus = async () => {
      setCheckingStatus(true);
      try {
        const idToken = await firebaseUser.getIdToken();
        const resp = await fetch('/api/admin/status', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = (await resp.json().catch(() => ({}))) as AdminStatusResponse;
        if (cancelled) return;
        if (resp.ok && data.isAdmin) {
          setIsAuthorizedAdminAccount(true);
          setManagedByEnv(Boolean(data.managedByEnv));
          setStatusError('');
        } else {
          setIsAuthorizedAdminAccount(false);
          setStatusError(
            data.error ||
              'This account does not have administrator permissions.'
          );
        }
      } catch {
        if (!cancelled) {
          setIsAuthorizedAdminAccount(false);
          setStatusError('Could not verify administrator status.');
        }
      } finally {
        if (!cancelled) setCheckingStatus(false);
      }
    };

    void checkStatus();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  // Live Firestore subscriptions once admin session is unlocked
  useEffect(() => {
    if (!session || !firebaseUser) return;
    setDataLoading(true);
    setDataError('');

    let usersLoaded = false;
    let appsLoaded = false;
    const markLoaded = () => {
      if (usersLoaded && appsLoaded) {
        setDataLoading(false);
      }
    };

    const unsubUsers = subscribeAllUsersForAdmin(
      (users) => {
        setAllUsers(users);
        usersLoaded = true;
        markLoaded();
      },
      () => {
        usersLoaded = true;
        markLoaded();
        setDataError('Could not load user directory.');
      }
    );

    const unsubApps = subscribeAllAppsForAdmin(
      (apps) => {
        setAllApps(apps);
        appsLoaded = true;
        markLoaded();
      },
      () => {
        appsLoaded = true;
        markLoaded();
        setDataError('Could not load published apps.');
      }
    );

    const unsubAdmins = subscribeAdminMembers(setAdminMembers);

    return () => {
      unsubUsers();
      unsubApps();
      unsubAdmins();
    };
  }, [session, firebaseUser]);

  // Keep selected user synced with live list
  useEffect(() => {
    if (!selectedUser) return;
    const updated = allUsers.find((u) => u.uid === selectedUser.uid);
    if (!updated) {
      setSelectedUser(null);
    } else {
      setSelectedUser(updated);
    }
  }, [allUsers, selectedUser]);

  const handleGoogleConnect = async () => {
    setGoogleBusy(true);
    setStatusError('');
    setUnlockError('');
    try {
      await onGoogleSignIn();
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) {
      setUnlockError('Sign in with an authorized admin account first.');
      return;
    }
    const cleanCode = accessCodeInput.trim();
    if (!cleanCode) {
      setUnlockError('Enter the admin access code.');
      return;
    }

    setUnlockBusy(true);
    setUnlockError('');
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ accessCode: cleanCode }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        isDefaultCode?: boolean;
        managedByEnv?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.token) {
        setUnlockError(data.error || 'Invalid admin access code.');
        return;
      }

      setSession({
        token: data.token,
        isDefaultCode: Boolean(data.isDefaultCode),
        managedByEnv: Boolean(data.managedByEnv),
      });
      setShowQuickChangeForm(true);
      setAccessCodeInput('');
      setTab('overview');
      onToast('success', 'Admin panel unlocked.');
    } catch {
      setUnlockError('Could not verify access code right now. Please try again.');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleChangeAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !session) return;

    setChangeError('');
    const cur = currentCode.trim();
    const next = newCode.trim();
    const conf = confirmNewCode.trim();

    if (!cur) {
      setChangeError('Enter your current access code.');
      return;
    }
    if (next.length < 4 || next.length > 64) {
      setChangeError('New access code must be 4 to 64 characters long.');
      return;
    }
    if (next !== conf) {
      setChangeError('New access codes do not match.');
      return;
    }
    if (cur === next) {
      setChangeError('Choose a new access code different from the current one.');
      return;
    }

    setChangeBusy(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/admin/change-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'X-Admin-Session': session.token,
        },
        body: JSON.stringify({
          currentCode: cur,
          newCode: next,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        isDefaultCode?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setChangeError(data.error || 'Could not change access code.');
        return;
      }

      setSession((prev) =>
        prev ? { ...prev, isDefaultCode: Boolean(data.isDefaultCode) } : null
      );
      setCurrentCode('');
      setNewCode('');
      setConfirmNewCode('');
      setShowQuickChangeForm(false);
      onToast('success', 'Admin access code updated and saved.');
    } catch {
      setChangeError('Could not update access code. Please try again.');
    } finally {
      setChangeBusy(false);
    }
  };

  const handleDeleteUser = async (target: UserProfile) => {
    if (!firebaseUser) return;
    if (target.uid === firebaseUser.uid) {
      onToast('error', 'You cannot delete the currently active admin account here.');
      return;
    }

    setDeletingUid(target.uid);
    try {
      const res = await adminDeleteUserAccountAndData(target.uid, firebaseUser.uid);
      setConfirmDeleteUid(null);
      if (selectedUser?.uid === target.uid) {
        setSelectedUser(null);
      }
      onToast(
        'success',
        res.deletedApps > 0
          ? `Deleted ${target.displayName} and ${res.deletedApps} published ${res.deletedApps === 1 ? 'app' : 'apps'}.`
          : `Deleted user account ${target.displayName}.`
      );
    } catch {
      onToast('error', 'Could not delete user account. Please check permissions and try again.');
    } finally {
      setDeletingUid(null);
    }
  };

  const handleDeleteApp = async (app: PublishedApp) => {
    setDeletingAppId(app.appId);
    try {
      await deletePublishedApp(app.appId);
      setConfirmDeleteAppId(null);
      if (editingApp?.appId === app.appId) {
        setEditingApp(null);
      }
      onToast('success', `${app.appName} permanently deleted.`);
    } catch {
      onToast('error', `Could not delete ${app.appName}.`);
    } finally {
      setDeletingAppId(null);
    }
  };

  const isPrimaryBootstrappedAdmin =
    Boolean(firebaseUser?.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL && firebaseUser?.emailVerified);

  const adminUidSet = useMemo(() => {
    return new Set(adminMembers.map((m) => m.uid));
  }, [adminMembers]);

  const handleToggleUserAdminRole = async (target: UserProfile) => {
    if (!firebaseUser || !isPrimaryBootstrappedAdmin) return;
    if (target.email.toLowerCase() === PRIMARY_ADMIN_EMAIL) return;

    const currentlyAdmin = adminUidSet.has(target.uid);
    setTogglingAdminUid(target.uid);
    try {
      if (currentlyAdmin) {
        await revokeAdminAccess(target.uid);
        onToast('info', `Removed admin access for ${target.displayName}.`);
      } else {
        await grantAdminAccess(target, firebaseUser.uid);
        onToast('success', `Granted admin access to ${target.displayName}.`);
      }
    } catch {
      onToast('error', 'Could not update admin role.');
    } finally {
      setTogglingAdminUid(null);
    }
  };

  const appsByDeveloper = useMemo(() => {
    const map = new Map<string, PublishedApp[]>();
    for (const app of allApps) {
      const list = map.get(app.developerId) || [];
      list.push(app);
      map.set(app.developerId, list);
    }
    return map;
  }, [allApps]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.studioName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [allUsers, userSearch, userRoleFilter]);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    return allApps.filter((a) => {
      if (appStatusFilter !== 'all' && a.status !== appStatusFilter) return false;
      if (!q) return true;
      return (
        a.appName.toLowerCase().includes(q) ||
        a.packageName.toLowerCase().includes(q) ||
        a.developerName.toLowerCase().includes(q) ||
        a.developerId.toLowerCase().includes(q)
      );
    });
  }, [allApps, appSearch, appStatusFilter]);

  const totalInstalls = allApps.reduce((sum, a) => sum + a.installCount, 0);
  const publishedCount = allApps.filter((a) => a.status === 'published').length;
  const developerCount = allUsers.filter((u) => u.role === 'developer').length;

  // Render Admin Access Gate when locked
  if (!session) {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Admin Panel Login
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Manage all PlayNova user accounts, published apps, and administrator access controls.
            </p>
          </div>

          {checkingStatus ? (
            <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300 py-4">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
              <span>Verifying administrator account...</span>
            </div>
          ) : !firebaseUser || !isAuthorizedAdminAccount ? (
            <div className="space-y-4">
              {firebaseUser && statusError && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-semibold">
                    Signed in as {firebaseUser.email || firebaseUser.displayName}
                  </div>
                  <p>{statusError}</p>
                </div>
              )}

              <button
                type="button"
                disabled={googleBusy}
                onClick={() => void handleGoogleConnect()}
                className="w-full min-h-11 inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {googleBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                {firebaseUser ? 'Switch to Admin Google Account' : 'Sign in with Google'}
              </button>

              <button
                type="button"
                onClick={onSwitchToStore}
                className="w-full min-h-10 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Return to Store
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="text-slate-500 dark:text-slate-400">Authorized account</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                    {firebaseUser.email || firebaseUser.displayName}
                  </div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Admin Access Code
                </span>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showAccessCode ? 'text' : 'password'}
                    value={accessCodeInput}
                    onChange={(e) => setAccessCodeInput(e.target.value)}
                    placeholder="Enter access code"
                    autoFocus
                    className="w-full h-11 pl-9 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccessCode((v) => !v)}
                    aria-label={showAccessCode ? 'Hide access code' : 'Show access code'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showAccessCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              {unlockError && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {unlockError}
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={unlockBusy}
                  className="flex-1 min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {unlockBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  Unlock Admin Panel
                </button>
                <button
                  type="button"
                  onClick={onSwitchToStore}
                  className="min-h-11 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: `Users (${allUsers.length})`, icon: Users },
    { id: 'apps', label: `Apps (${allApps.length})`, icon: Package },
    { id: 'publishing_center', label: 'Publishing Center', icon: ShieldCheck },
    { id: 'security', label: 'Access Code', icon: KeyRound },
  ];

  const renderChangeAccessCodeForm = (compact = false) => (
    <form
      onSubmit={(e) => void handleChangeAccessCode(e)}
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-4 ${
        compact ? '' : 'max-w-lg'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Change Admin Access Code
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {session.managedByEnv || managedByEnv
              ? 'Access code is currently overridden by the ADMIN_ACCESS_CODE environment secret.'
              : 'Update the access code used to unlock this Admin Panel. Your new code takes effect immediately.'}
          </p>
        </div>
        {compact && (
          <button
            type="button"
            onClick={() => setShowQuickChangeForm(false)}
            aria-label="Hide change access code panel"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {!(session.managedByEnv || managedByEnv) && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Current code
              </span>
              <input
                type={showChangeCodes ? 'text' : 'password'}
                value={currentCode}
                onChange={(e) => setCurrentCode(e.target.value)}
                placeholder="Current access code"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                New code
              </span>
              <input
                type={showChangeCodes ? 'text' : 'password'}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Min 4 characters"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Confirm new code
              </span>
              <input
                type={showChangeCodes ? 'text' : 'password'}
                value={confirmNewCode}
                onChange={(e) => setConfirmNewCode(e.target.value)}
                placeholder="Repeat new code"
                className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
              />
            </label>
          </div>

          {changeError && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {changeError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showChangeCodes}
                onChange={(e) => setShowChangeCodes(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              Show access codes
            </label>

            <button
              type="submit"
              disabled={changeBusy}
              className="min-h-10 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {changeBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              Save New Access Code
            </button>
          </div>
        </>
      )}
    </form>
  );

  return (
    <div className="min-h-[calc(100vh-64px)] flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950">
      {/* Admin Sidebar */}
      <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-4 flex flex-col gap-4">
        <div className="px-2 space-y-0.5">
          <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            Admin Panel
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
            {firebaseUser?.email || firebaseUser?.displayName}
          </div>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id && !editingApp;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setEditingApp(null);
                  setTab(item.id);
                }}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-1.5 mt-auto pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setSession(null);
              onToast('info', 'Admin session locked.');
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span>Lock admin panel</span>
            <LogOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onSwitchToStore}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span>Open visitor store</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </aside>

      {/* Main Admin Workspace */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6">
        {editingApp ? (
          <AppPublishEditor
            mode="edit"
            developerId={editingApp.developerId}
            defaultDeveloperName={editingApp.developerName}
            editingApp={editingApp}
            focusUpdate={false}
            onCancel={() => setEditingApp(null)}
            onSuccess={(msg) => {
              onToast('success', msg);
              setEditingApp(null);
              setTab('apps');
            }}
            onError={(msg) => onToast('error', msg)}
          />
        ) : (
          <>
            {/* Automatic Change Access Code option shown right after login */}
            {showQuickChangeForm && tab !== 'security' && (
              <div className="max-w-5xl space-y-3">
                {session.isDefaultCode && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex items-center gap-2.5 text-xs text-amber-950 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      The default access code is currently active. Change your admin access code below to protect user and app controls.
                    </span>
                  </div>
                )}
                {renderChangeAccessCodeForm(true)}
              </div>
            )}

            {dataError && (
              <div className="max-w-5xl rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {dataError}
              </div>
            )}

            {tab === 'publishing_center' && firebaseUser && (
              <PublishingCenter
                profile={{
                  uid: firebaseUser.uid,
                  displayName: firebaseUser.displayName || 'PlayNova Admin',
                  email: firebaseUser.email || '',
                  photoURL: firebaseUser.photoURL || '',
                  role: 'developer',
                  studioName: 'PlayNova Admin',
                  website: '',
                  supportEmail: firebaseUser.email || '',
                  isGuest: false,
                }}
                publishedApps={allApps}
                isAdminMode
                initialSection="dashboard"
              />
            )}

            {tab === 'overview' && (
              <div className="max-w-5xl space-y-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      System Overview
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Real-time directory of all registered users and published applications across PlayNova.
                    </p>
                  </div>
                  {!showQuickChangeForm && (
                    <button
                      type="button"
                      onClick={() => setTab('security')}
                      className="min-h-10 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Change Access Code
                    </button>
                  )}
                </div>

                {/* KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    { label: 'Total users', value: allUsers.length.toLocaleString() },
                    { label: 'Developers', value: developerCount.toLocaleString() },
                    { label: 'Published apps', value: publishedCount.toLocaleString() },
                    { label: 'Total installs', value: totalInstalls.toLocaleString() },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-1"
                    >
                      <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
                      <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                        {stat.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Recent Users & Apps split */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                        Recent Users
                      </h2>
                      <button
                        type="button"
                        onClick={() => setTab('users')}
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        View all users
                      </button>
                    </div>
                    {dataLoading ? (
                      <div className="text-xs text-slate-500 py-6">Loading users...</div>
                    ) : allUsers.length === 0 ? (
                      <div className="text-xs text-slate-500 py-6">No registered users found.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {allUsers.slice(0, 5).map((u) => (
                          <div key={u.uid} className="py-2.5 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {u.displayName}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {u.email || u.uid} · {u.role}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUser(u);
                                setTab('users');
                              }}
                              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                            >
                              Details
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                        Recent Apps
                      </h2>
                      <button
                        type="button"
                        onClick={() => setTab('apps')}
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Manage all apps
                      </button>
                    </div>
                    {dataLoading ? (
                      <div className="text-xs text-slate-500 py-6">Loading apps...</div>
                    ) : allApps.length === 0 ? (
                      <div className="text-xs text-slate-500 py-6">No apps published yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {allApps.slice(0, 5).map((app) => (
                          <div key={app.appId} className="py-2.5 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <AppIcon
                                src={app.iconDataUrl}
                                name={app.appName}
                                packageName={app.packageName}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {app.appName}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  {app.developerName} · v{app.versionName} · {app.status}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditingApp(app)}
                              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                            >
                              Edit
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            )}

            {tab === 'users' && (
              <div className="max-w-5xl space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                      All Users ({allUsers.length})
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Inspect registered user details, studio profiles, published apps, or permanently delete user accounts.
                    </p>
                  </div>
                </div>

                {/* Search & Role Filter */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search by name, email, studio, or UID..."
                      className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                    />
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 self-start">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'developer', label: 'Developers' },
                        { id: 'visitor', label: 'Visitors' },
                      ] as { id: UserRoleFilter; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setUserRoleFilter(opt.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          userRoleFilter === opt.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected User Details Drawer / Card */}
                {selectedUser && (
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 sm:p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                      <div className="space-y-1">
                        <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                          {selectedUser.displayName}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
                          {selectedUser.email || 'No email'} · UID: {selectedUser.uid}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedUser(null)}
                        aria-label="Close user details"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Role &amp; Permissions</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                          {selectedUser.role === 'developer' ? 'Developer' : 'Visitor'}
                          {(selectedUser.email.toLowerCase() === PRIMARY_ADMIN_EMAIL ||
                            adminUidSet.has(selectedUser.uid)) &&
                            ' · Admin'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Studio Name</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                          {selectedUser.studioName || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Support Email</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                          {selectedUser.supportEmail || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Website</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                          {selectedUser.website || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Joined</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {formatDate(selectedUser.createdAt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Last Updated</div>
                        <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                          {formatDate(selectedUser.updatedAt)}
                        </div>
                      </div>
                    </div>

                    {/* Apps owned by this user */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Apps by {selectedUser.displayName} ({(appsByDeveloper.get(selectedUser.uid) || []).length})
                      </div>
                      {(appsByDeveloper.get(selectedUser.uid) || []).length === 0 ? (
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          This user has not published any apps.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                          {(appsByDeveloper.get(selectedUser.uid) || []).map((app) => (
                            <div key={app.appId} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <AppIcon
                                  src={app.iconDataUrl}
                                  name={app.appName}
                                  packageName={app.packageName}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                    {app.appName}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {app.packageName} · v{app.versionName} · {app.status}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setEditingApp(app)}
                                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                              >
                                Edit App
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* User Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {isPrimaryBootstrappedAdmin &&
                      selectedUser.email.toLowerCase() !== PRIMARY_ADMIN_EMAIL ? (
                        <button
                          type="button"
                          disabled={togglingAdminUid === selectedUser.uid}
                          onClick={() => void handleToggleUserAdminRole(selectedUser)}
                          className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          {adminUidSet.has(selectedUser.uid)
                            ? 'Revoke Admin Role'
                            : 'Grant Admin Role'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {selectedUser.uid === firebaseUser?.uid
                            ? 'Active administrator session'
                            : 'Standard user record'}
                        </span>
                      )}

                      {selectedUser.uid !== firebaseUser?.uid && (
                        confirmDeleteUid === selectedUser.uid ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-red-600 dark:text-red-400">
                              Delete user &amp; all their apps?
                            </span>
                            <button
                              type="button"
                              disabled={deletingUid === selectedUser.uid}
                              onClick={() => void handleDeleteUser(selectedUser)}
                              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              {deletingUid === selectedUser.uid ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUid(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUid(selectedUser.uid)}
                            className="min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete User Account
                          </button>
                        )
                      )}
                    </div>
                  </section>
                )}

                {/* Users Data Table */}
                {dataLoading ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-8 text-center text-sm text-slate-500">
                    Loading users...
                  </div>
                ) : filteredUsers.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No matching users found.
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-300">
                          <th className="py-3 px-4 font-medium">User</th>
                          <th className="py-3 px-4 font-medium">Account / Handle</th>
                          <th className="py-3 px-4 font-medium">Role</th>
                          <th className="py-3 px-4 font-medium text-right">Apps</th>
                          <th className="py-3 px-4 font-medium">Joined</th>
                          <th className="py-3 px-4 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                        {filteredUsers.map((user) => {
                          const userAppsCount = (appsByDeveloper.get(user.uid) || []).length;
                          const isSelf = user.uid === firebaseUser?.uid;
                          const isUserAdmin =
                            user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL ||
                            adminUidSet.has(user.uid);
                          return (
                            <tr
                              key={user.uid}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                            >
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[200px]">
                                  {user.displayName}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                                  {user.studioName || user.uid}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                                <div className="truncate max-w-[200px]">
                                  {user.email || '—'}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400 truncate max-w-[200px]">
                                  {user.uid}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-xs whitespace-nowrap">
                                <span className="text-slate-800 dark:text-slate-200">
                                  {user.role === 'developer' ? 'Developer' : 'Visitor'}
                                  {isUserAdmin ? ' · Admin' : ''}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                                {userAppsCount}
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                                {formatDate(user.createdAt)}
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedUser(user)}
                                    className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                                  >
                                    Details
                                  </button>
                                  {!isSelf && (
                                    confirmDeleteUid === user.uid ? (
                                      <button
                                        type="button"
                                        disabled={deletingUid === user.uid}
                                        onClick={() => void handleDeleteUser(user)}
                                        className="px-2.5 py-1.5 rounded-md bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                                      >
                                        {deletingUid === user.uid ? 'Deleting...' : 'Confirm'}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteUid(user.uid)}
                                        aria-label={`Delete user ${user.displayName}`}
                                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === 'apps' && (
              <div className="max-w-5xl space-y-6">
                <div className="space-y-1">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Published &amp; Draft Apps ({allApps.length})
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Edit app listings, change visibility status, or permanently remove any app across all developers.
                  </p>
                </div>

                {/* Search & Status Filter */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={appSearch}
                      onChange={(e) => setAppSearch(e.target.value)}
                      placeholder="Search by app name, package ID, or developer..."
                      className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                    />
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 self-start">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'published', label: 'Published' },
                        { id: 'draft', label: 'Drafts' },
                      ] as { id: AppStatusFilter; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAppStatusFilter(opt.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          appStatusFilter === opt.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {dataLoading ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-8 text-center text-sm text-slate-500">
                    Loading apps...
                  </div>
                ) : filteredApps.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No matching apps found.
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-300">
                          <th className="py-3 px-4 font-medium">App</th>
                          <th className="py-3 px-4 font-medium">Developer</th>
                          <th className="py-3 px-4 font-medium">Version</th>
                          <th className="py-3 px-4 font-medium">Status</th>
                          <th className="py-3 px-4 font-medium text-right">Installs</th>
                          <th className="py-3 px-4 font-medium text-right">Rating</th>
                          <th className="py-3 px-4 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                        {filteredApps.map((app) => (
                          <tr
                            key={app.appId}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3 min-w-[200px]">
                                <AppIcon
                                  src={app.iconDataUrl}
                                  name={app.appName}
                                  packageName={app.packageName}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => onViewPublicApp(app)}
                                    className="font-semibold text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 truncate block cursor-pointer"
                                  >
                                    {app.appName}
                                  </button>
                                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {app.packageName} · {formatBytes(app.apkSizeBytes)}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs">
                              <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[160px]">
                                {app.developerName}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 truncate max-w-[160px]">
                                {app.developerId}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                              <div>v{app.versionName}</div>
                              <div className="text-slate-500 dark:text-slate-400">
                                code {app.versionCode}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs whitespace-nowrap">
                              <div className="text-slate-900 dark:text-slate-100">
                                {app.status === 'published' ? 'Published' : 'Draft'} ·{' '}
                                {app.distributionTrack}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatDate(app.updatedAt)}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                              {app.installCount.toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                              {getAverageRating(app)}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onViewPublicApp(app)}
                                  title="Open store page"
                                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-600/90 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <AppWindow className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingApp(app)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-600/90 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer whitespace-nowrap"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                {confirmDeleteAppId === app.appId ? (
                                  <button
                                    type="button"
                                    disabled={deletingAppId === app.appId}
                                    onClick={() => void handleDeleteApp(app)}
                                    className="px-2.5 py-1.5 rounded-md bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                                  >
                                    {deletingAppId === app.appId ? 'Deleting...' : 'Confirm'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAppId(app.appId)}
                                    aria-label={`Delete ${app.appName}`}
                                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === 'security' && (
              <div className="max-w-3xl space-y-6">
                <div className="space-y-1">
                  <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Access Code &amp; Security
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Manage your Admin Panel access code and active administrator accounts.
                  </p>
                </div>

                {renderChangeAccessCodeForm(false)}

                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    Authorized Administrators
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    The primary site owner ({PRIMARY_ADMIN_EMAIL}) always retains root admin access. Additional admins granted via the Users tab appear below.
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {PRIMARY_ADMIN_EMAIL}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">Primary owner</div>
                      </div>
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                        Active
                      </span>
                    </div>
                    {adminMembers.map((member) => (
                      <div
                        key={member.uid}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {member.email || member.uid}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            UID: {member.uid}
                          </div>
                        </div>
                        {isPrimaryBootstrappedAdmin && (
                          <button
                            type="button"
                            onClick={() => void revokeAdminAccess(member.uid)}
                            className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
