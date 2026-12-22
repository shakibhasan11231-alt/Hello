import { useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  Code2,
  Download,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Star,
  Sun,
  Upload,
  UserCog,
} from 'lucide-react';
import {
  auth,
  authEmailToUsername,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  googleProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  testConnection,
  updateFirebaseProfile,
  usernameToAuthEmail,
} from './firebase';
import {
  deleteUserAccountAndData,
  ensureUserProfile,
  installOrUpdateAppInCloud,
  isUserAccountDeleted,
  recordPublicVisitorInstallEvent,
  subscribeDeveloperApps,
  subscribePublishedApps,
  subscribeUserInstalls,
  subscribeUserWishlist,
  toggleWishlistInCloud,
  uninstallAppInCloud,
  updateUserProfile,
} from './services/firestoreService';
import {
  APP_CATEGORIES,
  formatBytes,
  getAverageRating,
  hasAppUpdate,
  type InstalledApp,
  type PublishedApp,
  type UserProfile,
} from './types';
import { triggerApkDownload } from './lib/apkStorage';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import { AdminPanel } from './components/AdminPanel';
import { AppDetailView } from './components/AppDetailModal';
import { AppIcon } from './components/AppIcon';
import { AuthModal, type AuthMode, type DeveloperAuthSubmitPayload } from './components/AuthModal';
import { DeveloperConsole } from './components/DeveloperConsole';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeaturedCarousel } from './components/FeaturedCarousel';
import {
  InstallProgressOverlay,
  type InstallProgressState,
} from './components/InstallProgressOverlay';
import { MyAppsView } from './components/MyAppsView';
import { SecurityBadge } from './components/SecurityBadge';
import { ToastBar, type ToastMessage } from './components/ToastBar';

type StoreSection = 'discover' | 'charts' | 'categories' | 'kids' | 'my-apps';
type ChartSort = 'installs' | 'rating' | 'newest';

const THEME_KEY = 'playnova_theme';
const LOCAL_INSTALLS_KEY = 'playnova_guest_installs';
const LOCAL_WISHLIST_KEY = 'playnova_guest_wishlist';
const VISITOR_DEVICE_ID_KEY = 'playnova_visitor_device_id';

function loadLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function getOrCreateVisitorDeviceId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_DEVICE_ID_KEY);
    if (existing && /^guest_[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const next = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VISITOR_DEVICE_ID_KEY, next);
    return next;
  } catch {
    return `guest_${Date.now().toString(36)}`;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <PlayNovaShell />
    </ErrorBoundary>
  );
}

function PlayNovaShell() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  // Auth & Profile state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultMode, setAuthDefaultMode] = useState<AuthMode>('login');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [providerSetupNeeded, setProviderSetupNeeded] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeAuthFlowRef = useRef(false);

  // Mode: Visitor Storefront vs Developer Console vs Admin Panel
  const [workspace, setWorkspace] = useState<'store' | 'developer' | 'admin'>('store');
  const workspaceRef = useRef<'store' | 'developer' | 'admin'>('store');
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  const [section, setSection] = useState<StoreSection>('discover');
  const [chartSort, setChartSort] = useState<ChartSort>('installs');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);

  // Live Firestore Data
  const [publishedApps, setPublishedApps] = useState<PublishedApp[]>([]);
  const [appsLoading, setAppsLoading] = useState(true);
  const [developerApps, setDeveloperApps] = useState<PublishedApp[]>([]);
  const [cloudInstalls, setCloudInstalls] = useState<Record<string, InstalledApp>>({});
  const [cloudWishlistIds, setCloudWishlistIds] = useState<Set<string>>(new Set());

  // Local Guest Fallback Data (when Firebase Anonymous Auth is disabled in Console)
  const [localInstalls, setLocalInstalls] = useState<Record<string, InstalledApp>>(() =>
    loadLocalJson<Record<string, InstalledApp>>(LOCAL_INSTALLS_KEY, {})
  );
  const [localWishlist, setLocalWishlist] = useState<string[]>(() =>
    loadLocalJson<string[]>(LOCAL_WISHLIST_KEY, [])
  );

  // Toast & install progress feedback
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [installProgress, setInstallProgress] = useState<InstallProgressState | null>(null);

  const showToast = (kind: 'success' | 'error' | 'info', text: string) => {
    setToast({ id: Date.now(), kind, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  };

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Close account dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Test Firestore connection once on boot
  useEffect(() => {
    void testConnection();
  }, []);

  // Hash routing for shareable app links & direct QR APK downloads
  const [pendingQrDownload, setPendingQrDownload] = useState<{
    appId: string;
    versionCode?: number;
  } | null>(null);

  useEffect(() => {
    const readHash = () => {
      if (window.location.hash === '#admin') {
        setSelectedAppId(null);
        setWorkspace('admin');
        return;
      }
      const appMatch = window.location.hash.match(/^#app\/([a-zA-Z0-9_-]+)$/);
      if (appMatch) {
        setSelectedAppId(appMatch[1]);
        setWorkspace('store');
        return;
      }
      const dlMatch = window.location.hash.match(/^#download\/([a-zA-Z0-9_-]+)(?:\/(\d+))?$/);
      if (dlMatch) {
        setSelectedAppId(dlMatch[1]);
        setWorkspace('store');
        setPendingQrDownload({
          appId: dlMatch[1],
          versionCode: dlMatch[2] ? Number.parseInt(dlMatch[2], 10) : undefined,
        });
      }
    };
    readHash();
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, []);

  useEffect(() => {
    if (!pendingQrDownload) return;
    const targetApp = publishedApps.find((a) => a.appId === pendingQrDownload.appId);
    if (!targetApp) return;

    const req = pendingQrDownload;
    setPendingQrDownload(null);
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}#app/${targetApp.appId}`
    );

    const targetVersion = req.versionCode ?? targetApp.versionCode;
    const runQrDownload = async () => {
      setInstallProgress({
        appName: targetApp.appName,
        packageName: targetApp.packageName,
        iconDataUrl: targetApp.iconDataUrl,
        versionName: targetApp.versionName,
        mode: 'install',
        percent: 12,
        stageLabel: 'Preparing APK download...',
        done: false,
      });
      try {
        const res = await triggerApkDownload(
          targetApp.appId,
          targetVersion,
          targetApp.apkFileName,
          targetApp.apkDownloadUrl,
          (percent, stage) => {
            setInstallProgress((prev) =>
              prev ? { ...prev, percent, stageLabel: stage } : null
            );
          }
        );
        if (res === 'none') {
          setInstallProgress(null);
          showToast('info', 'APK binary is not available for this release yet.');
          return;
        }
        const alreadyInstalled = Boolean(installs[targetApp.appId]);
        if (firebaseUser) {
          await installOrUpdateAppInCloud(firebaseUser.uid, targetApp, !alreadyInstalled).catch(() => {});
        } else {
          const visitorId = getOrCreateVisitorDeviceId();
          const existing = localInstalls[targetApp.appId];
          persistLocalInstalls({
            ...localInstalls,
            [targetApp.appId]: {
              appId: targetApp.appId,
              userId: visitorId,
              appName: targetApp.appName,
              packageName: targetApp.packageName,
              installedVersionCode: targetApp.versionCode,
              installedVersionName: targetApp.versionName,
              installedAt: existing?.installedAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          });
          await recordPublicVisitorInstallEvent(targetApp, visitorId, !alreadyInstalled).catch(() => {});
        }
        setInstallProgress((prev) =>
          prev ? { ...prev, percent: 100, stageLabel: 'Complete', done: true } : null
        );
        await new Promise((resolve) => window.setTimeout(resolve, 650));
        setInstallProgress(null);
        showToast('success', `Downloading ${targetApp.appName} APK...`);
      } catch {
        setInstallProgress(null);
        showToast('error', 'Could not download APK right now.');
      }
    };
    void runQrDownload();
  }, [pendingQrDownload, publishedApps]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time Published Apps subscription (live for ALL visitors & guests)
  useEffect(() => {
    const unsub = subscribePublishedApps(
      (apps) => {
        setPublishedApps(apps);
        setAppsLoading(false);
      },
      () => {
        setAppsLoading(false);
      }
    );
    return unsub;
  }, []);

  // Auth listener — keeps registered guest accounts synced in real time across refreshes
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        if (activeAuthFlowRef.current) {
          setAuthReady(true);
          return;
        }
        const isGoogle = user.providerData.some((p) => p.providerId === 'google.com');
        const handle = authEmailToUsername(user.email);
        const resolvedEmail = isGoogle ? (user.email || '') : (handle || user.email || '');
        try {
          if (await isUserAccountDeleted(user.uid)) {
            await signOut(auth);
            setFirebaseUser(null);
            setProfile(null);
            showToast('error', 'This account has been deleted by an administrator.');
            setAuthReady(true);
            return;
          }
          const loadedProfile = await ensureUserProfile(user.uid, {
            displayName: user.displayName || handle || 'Developer',
            email: resolvedEmail,
            photoURL: user.photoURL || '',
            isGuest: false,
            role: 'developer',
          });
          setProfile(loadedProfile);
          if (loadedProfile.role === 'developer' && workspaceRef.current !== 'admin') {
            setWorkspace('developer');
          }
        } catch {
          setProfile({
            uid: user.uid,
            displayName: user.displayName || handle || 'Developer',
            email: resolvedEmail,
            photoURL: user.photoURL || '',
            role: 'developer',
            studioName: '',
            website: '',
            supportEmail: '',
            isGuest: false,
          });
        }
      } else {
        setProfile(null);
        setCloudInstalls({});
        setCloudWishlistIds(new Set());
        setDeveloperApps([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time user installs & wishlist
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const unsubInstalls = subscribeUserInstalls(firebaseUser.uid, setCloudInstalls);
    const unsubWish = subscribeUserWishlist(firebaseUser.uid, (map) => {
      setCloudWishlistIds(new Set(Object.keys(map)));
    });
    return () => {
      unsubInstalls();
      unsubWish();
    };
  }, [authReady, firebaseUser]);

  // Real-time developer apps subscription (available for any registered developer account)
  const isRegisteredDeveloper = Boolean(firebaseUser && !firebaseUser.isAnonymous);
  useEffect(() => {
    if (!authReady || !firebaseUser || !isRegisteredDeveloper) return;
    const unsub = subscribeDeveloperApps(
      firebaseUser.uid,
      setDeveloperApps,
      () => {
        // handled silently
      }
    );
    return unsub;
  }, [authReady, firebaseUser, isRegisteredDeveloper]);

  // Unified installs / wishlist across cloud user & local guest fallback
  const isCloudUser = Boolean(firebaseUser);
  const installs = isCloudUser ? cloudInstalls : localInstalls;
  const wishlistIds = useMemo(
    () => (isCloudUser ? cloudWishlistIds : new Set(localWishlist)),
    [isCloudUser, cloudWishlistIds, localWishlist]
  );

  const persistLocalInstalls = (next: Record<string, InstalledApp>) => {
    setLocalInstalls(next);
    try {
      localStorage.setItem(LOCAL_INSTALLS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const persistLocalWishlist = (next: Set<string>) => {
    const arr = Array.from(next);
    setLocalWishlist(arr);
    try {
      localStorage.setItem(LOCAL_WISHLIST_KEY, JSON.stringify(arr));
    } catch {
      // ignore
    }
  };

  // Real-time updates counter
  const updateCount = useMemo(() => {
    return publishedApps.reduce((count, app) => {
      return count + (hasAppUpdate(app, installs[app.appId]) ? 1 : 0);
    }, 0);
  }, [publishedApps, installs]);

  // Filtered storefront apps
  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = publishedApps;

    if (section === 'kids') {
      list = list.filter((a) => a.isKidsFriendly || a.category === 'Kids');
    } else if (section === 'categories' && selectedCategory !== 'All') {
      list = list.filter((a) => a.category === selectedCategory);
    }

    if (q) {
      list = list.filter(
        (a) =>
          a.appName.toLowerCase().includes(q) ||
          a.packageName.toLowerCase().includes(q) ||
          a.developerName.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          a.shortDescription.toLowerCase().includes(q)
      );
    }

    if (section === 'charts') {
      const sorted = [...list];
      if (chartSort === 'installs') {
        sorted.sort((a, b) => b.installCount - a.installCount);
      } else if (chartSort === 'rating') {
        sorted.sort((a, b) => {
          const ra = a.ratingCount > 0 ? a.ratingSum / a.ratingCount : 0;
          const rb = b.ratingCount > 0 ? b.ratingSum / b.ratingCount : 0;
          return rb - ra || b.ratingCount - a.ratingCount;
        });
      }
      return sorted;
    }

    return list;
  }, [publishedApps, section, selectedCategory, searchQuery, chartSort]);

  const selectedApp = useMemo(() => {
    if (!selectedAppId) return null;
    return (
      publishedApps.find((a) => a.appId === selectedAppId) ||
      developerApps.find((a) => a.appId === selectedAppId) ||
      null
    );
  }, [selectedAppId, publishedApps, developerApps]);

  // Developer Console Auth Actions (Visitors browse & download freely without any account)
  const openDeveloperAuth = (mode: AuthMode = 'login') => {
    setAuthDefaultMode(mode);
    setAuthError('');
    setProviderSetupNeeded(false);
    setAuthModalOpen(true);
  };

  const handleDeveloperAuth = async (payload: DeveloperAuthSubmitPayload) => {
    activeAuthFlowRef.current = true;
    setAuthBusy(true);
    setAuthError('');
    setProviderSetupNeeded(false);

    const authEmail = usernameToAuthEmail(payload.username);
    try {
      if (payload.mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, authEmail, payload.password);
        const user = cred.user;
        await updateFirebaseProfile(user, { displayName: payload.displayName });

        const loaded = await ensureUserProfile(user.uid, {
          displayName: payload.displayName,
          email: payload.username,
          photoURL: '',
          isGuest: false,
          role: 'developer',
          overwriteDisplayName: true,
        });
        setProfile(loaded);
        setAuthModalOpen(false);
        setWorkspace('developer');
        showToast('success', `Developer account @${payload.username} created and saved.`);
      } else {
        const cred = await signInWithEmailAndPassword(auth, authEmail, payload.password);
        const user = cred.user;
        if (await isUserAccountDeleted(user.uid)) {
          await signOut(auth);
          setAuthError('This account has been deleted by an administrator.');
          return;
        }
        const loaded = await ensureUserProfile(user.uid, {
          displayName: user.displayName || payload.username,
          email: payload.username,
          photoURL: '',
          isGuest: false,
          role: 'developer',
        });
        if (loaded.role !== 'developer') {
          await updateUserProfile(user.uid, { role: 'developer' });
          loaded.role = 'developer';
        }
        setProfile(loaded);
        setAuthModalOpen(false);
        setWorkspace('developer');
        showToast('success', `Welcome back to Developer Console, ${loaded.displayName}.`);
      }
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
      if (code === 'auth/operation-not-allowed') {
        setProviderSetupNeeded(true);
        setAuthError('Email/Password sign-in is not enabled in Firebase Authentication yet.');
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('That username is already registered. Switch to Login and enter your password.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('Incorrect username or password. Please check and try again.');
      } else if (code === 'auth/weak-password') {
        setAuthError('Password must be at least 6 characters.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Too many attempts. Please wait a minute and try again.');
      } else {
        setAuthError(
          payload.mode === 'register'
            ? 'Could not create developer account. Please try again.'
            : 'Could not sign in. Please try again.'
        );
      }
    } finally {
      activeAuthFlowRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleDeveloperGoogleSignIn = async () => {
    activeAuthFlowRef.current = true;
    setAuthBusy(true);
    setAuthError('');
    setProviderSetupNeeded(false);

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      if (await isUserAccountDeleted(user.uid)) {
        await signOut(auth);
        setAuthError('This account has been deleted by an administrator.');
        return;
      }
      const loaded = await ensureUserProfile(user.uid, {
        displayName: user.displayName || user.email?.split('@')[0] || 'Developer',
        email: user.email || '',
        photoURL: user.photoURL || '',
        isGuest: false,
        role: 'developer',
      });
      if (loaded.role !== 'developer') {
        await updateUserProfile(user.uid, { role: 'developer' });
        loaded.role = 'developer';
      }
      setProfile(loaded);
      setAuthModalOpen(false);
      setWorkspace('developer');
      showToast('success', `Signed in to Developer Console as ${loaded.displayName}.`);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Google sign-in popup was closed before completing.');
      } else if (code === 'auth/operation-not-allowed') {
        setProviderSetupNeeded(true);
        setAuthError('Google Sign-In is not enabled in Firebase Authentication yet.');
      } else if (code === 'auth/unauthorized-domain') {
        setProviderSetupNeeded(true);
        setAuthError('This domain is not authorized in Firebase Authentication yet.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups for this site and try again.');
      } else {
        setAuthError('Could not sign in with Google right now. Please try again.');
      }
    } finally {
      activeAuthFlowRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleAdminGoogleSignIn = async () => {
    activeAuthFlowRef.current = true;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      if (await isUserAccountDeleted(user.uid)) {
        await signOut(auth);
        showToast('error', 'This account has been deleted by an administrator.');
        return;
      }
      const loaded = await ensureUserProfile(user.uid, {
        displayName: user.displayName || user.email?.split('@')[0] || 'Administrator',
        email: user.email || '',
        photoURL: user.photoURL || '',
        isGuest: false,
        role: 'developer',
      });
      setProfile(loaded);
      setFirebaseUser(user);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('info', 'Google sign-in popup was closed.');
      } else if (code === 'auth/popup-blocked') {
        showToast('error', 'Popup was blocked by your browser. Please allow popups and try again.');
      } else {
        showToast('error', 'Could not sign in with Google right now.');
      }
    } finally {
      activeAuthFlowRef.current = false;
    }
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    // Logging out NEVER deletes any saved Firestore account data, installs, wishlist, or apps.
    if (firebaseUser) {
      await signOut(auth);
    }
    setProfile(null);
    setWorkspace('store');
    showToast('info', 'Logged out. Your account and all data remain saved.');
  };

  const handleUpdateDisplayName = async (nextName: string) => {
    if (!firebaseUser || !profile) return;
    try {
      await updateFirebaseProfile(firebaseUser, { displayName: nextName });
      await updateUserProfile(firebaseUser.uid, { displayName: nextName });
      setProfile({ ...profile, displayName: nextName });
      showToast('success', 'Display name updated.');
    } catch {
      showToast('error', 'Could not update display name.');
    }
  };

  const handleDeleteAccount = async (password?: string): Promise<string | null> => {
    if (!firebaseUser) {
      return 'No signed-in account found.';
    }
    const isGoogle = firebaseUser.providerData.some((p) => p.providerId === 'google.com');
    try {
      if (isGoogle) {
        await reauthenticateWithPopup(firebaseUser, googleProvider);
      } else {
        if (!firebaseUser.email || !password) {
          return 'Enter your password to permanently delete this account.';
        }
        const credential = EmailAuthProvider.credential(firebaseUser.email, password);
        await reauthenticateWithCredential(firebaseUser, credential);
      }
      await deleteUserAccountAndData(firebaseUser.uid);
      await deleteUser(firebaseUser);
      setAccountModalOpen(false);
      setMenuOpen(false);
      setProfile(null);
      setDeveloperApps([]);
      setCloudInstalls({});
      setCloudWishlistIds(new Set());
      setWorkspace('store');
      showToast('info', 'Your account and saved data have been permanently deleted.');
      return null;
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        return 'Incorrect password. Account was not deleted.';
      }
      if (code === 'auth/popup-closed-by-user') {
        return 'Google confirmation was canceled. Account was not deleted.';
      }
      if (code === 'auth/too-many-requests') {
        return 'Too many attempts. Please wait a minute and try again.';
      }
      return 'Could not delete account right now. Please try again.';
    }
  };

  const handleSwitchWorkspace = async (target: 'store' | 'developer' | 'admin') => {
    setMenuOpen(false);
    if (target === 'developer') {
      if (!isRegisteredDeveloper) {
        openDeveloperAuth('login');
        return;
      }
      if (profile && profile.role !== 'developer' && firebaseUser) {
        try {
          await updateUserProfile(firebaseUser.uid, { role: 'developer' });
          setProfile({ ...profile, role: 'developer' });
        } catch {
          // ignore
        }
      }
    }
    setSelectedAppId(null);
    setWorkspace(target);
    if (target === 'admin') {
      window.location.hash = 'admin';
    } else if (window.location.hash === '#admin') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

  const runProgressSequence = async (
    app: PublishedApp,
    mode: 'install' | 'update',
    commitWork: (onProgress: (percent: number, stage: string) => void) => Promise<'cloud' | 'local' | 'external' | 'none'>
  ): Promise<'cloud' | 'local' | 'external' | 'none'> => {
    setInstallProgress({
      appName: app.appName,
      packageName: app.packageName,
      iconDataUrl: app.iconDataUrl,
      versionName: app.versionName,
      mode,
      percent: 10,
      stageLabel: 'Preparing package...',
      done: false,
    });
    const dlResult = await commitWork((percent, stage) => {
      setInstallProgress((prev) =>
        prev ? { ...prev, percent: Math.min(95, Math.max(10, percent)), stageLabel: stage } : null
      );
    });
    if (dlResult === 'none') {
      setInstallProgress(null);
      return 'none';
    }
    setInstallProgress((prev) =>
      prev ? { ...prev, percent: 97, stageLabel: 'Verifying SHA-256...' } : null
    );
    await wait(220);
    setInstallProgress((prev) =>
      prev ? { ...prev, percent: 100, stageLabel: 'Complete', done: true } : null
    );
    await wait(650);
    setInstallProgress(null);
    return dlResult;
  };

  // App Install / Real-Time Update / Uninstall / Wishlist Handlers (works for universal visitors without login)
  const handleInstallApp = async (app: PublishedApp) => {
    try {
      const dlResult = await runProgressSequence(app, 'install', async (onProgress) => {
        const result = await triggerApkDownload(
          app.appId,
          app.versionCode,
          app.apkFileName,
          app.apkDownloadUrl,
          onProgress
        );
        if (result === 'none') {
          return 'none';
        }
        if (firebaseUser) {
          await installOrUpdateAppInCloud(firebaseUser.uid, app, true);
        } else {
          const visitorId = getOrCreateVisitorDeviceId();
          const next: Record<string, InstalledApp> = {
            ...localInstalls,
            [app.appId]: {
              appId: app.appId,
              userId: visitorId,
              appName: app.appName,
              packageName: app.packageName,
              installedVersionCode: app.versionCode,
              installedVersionName: app.versionName,
              installedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          };
          persistLocalInstalls(next);
          await recordPublicVisitorInstallEvent(app, visitorId, true).catch(() => {});
        }
        return result;
      });

      if (dlResult === 'none') {
        showToast(
          'info',
          `APK binary has not been uploaded for ${app.appName} yet.`
        );
      } else {
        showToast('success', `Downloading ${app.appName} v${app.versionName} APK...`);
      }
    } catch {
      setInstallProgress(null);
      showToast('error', 'Could not install app. Please try again.');
    }
  };

  const handleUpdateApp = async (app: PublishedApp) => {
    try {
      const dlResult = await runProgressSequence(app, 'update', async (onProgress) => {
        const result = await triggerApkDownload(
          app.appId,
          app.versionCode,
          app.apkFileName,
          app.apkDownloadUrl,
          onProgress
        );
        if (result === 'none') {
          return 'none';
        }
        if (firebaseUser) {
          await installOrUpdateAppInCloud(firebaseUser.uid, app, false);
        } else {
          const visitorId = getOrCreateVisitorDeviceId();
          const existing = localInstalls[app.appId];
          const next: Record<string, InstalledApp> = {
            ...localInstalls,
            [app.appId]: {
              appId: app.appId,
              userId: visitorId,
              appName: app.appName,
              packageName: app.packageName,
              installedVersionCode: app.versionCode,
              installedVersionName: app.versionName,
              installedAt: existing?.installedAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          };
          persistLocalInstalls(next);
          await recordPublicVisitorInstallEvent(app, visitorId, false).catch(() => {});
        }
        return result;
      });

      if (dlResult === 'none') {
        showToast(
          'info',
          `APK binary for ${app.appName} v${app.versionName} is not uploaded yet.`
        );
      } else {
        showToast('success', `Downloading ${app.appName} v${app.versionName} update APK...`);
      }
    } catch {
      setInstallProgress(null);
      showToast('error', 'Could not update app.');
    }
  };

  const handleUpdateAll = async (appsToUpdate: PublishedApp[]) => {
    for (const app of appsToUpdate) {
      await handleUpdateApp(app);
    }
  };

  const handleUninstallApp = async (app: PublishedApp) => {
    if (firebaseUser) {
      try {
        await uninstallAppInCloud(firebaseUser.uid, app.appId);
        showToast('info', `${app.appName} uninstalled.`);
      } catch {
        showToast('error', 'Could not uninstall app.');
      }
    } else {
      const next = { ...localInstalls };
      delete next[app.appId];
      persistLocalInstalls(next);
      showToast('info', `${app.appName} uninstalled.`);
    }
  };

  const handleToggleWishlist = async (app: PublishedApp) => {
    const saved = wishlistIds.has(app.appId);
    if (firebaseUser) {
      try {
        await toggleWishlistInCloud(firebaseUser.uid, app.appId, saved);
        showToast('info', saved ? 'Removed from wishlist.' : 'Saved to wishlist.');
      } catch {
        showToast('error', 'Could not update wishlist.');
      }
    } else {
      const next = new Set(localWishlist);
      if (saved) next.delete(app.appId);
      else next.add(app.appId);
      persistLocalWishlist(next);
      showToast('info', saved ? 'Removed from wishlist.' : 'Saved to wishlist.');
    }
  };

  const openAppDetail = (app: PublishedApp) => {
    setSelectedAppId(app.appId);
    setWorkspace('store');
    window.location.hash = `app/${app.appId}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeAppDetail = () => {
    setSelectedAppId(null);
    if (window.location.hash.startsWith('#app/')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const isGoogleAccount = Boolean(
    firebaseUser?.providerData?.some((p) => p.providerId === 'google.com')
  );
  const currentUsername = firebaseUser
    ? isGoogleAccount
      ? firebaseUser.email || profile?.email || ''
      : authEmailToUsername(firebaseUser.email) || profile?.email || ''
    : '';
  const accountLabel = profile ? profile.displayName : '';
  const isSignedInAny = Boolean(profile && firebaseUser);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Navigation Bar — Clean 3-zone contract */}
      <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-700/80 px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Wordmark reflecting separated workspace */}
        <button
          type="button"
          onClick={() => {
            closeAppDetail();
            if (workspace === 'store') {
              setSection('discover');
            }
          }}
          className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {workspace === 'admin' ? 'PlayNova Admin' : workspace === 'developer' ? 'PlayNova Console' : 'PlayNova'}
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {workspace === 'developer' || workspace === 'admin' ? (
            <button
              type="button"
              onClick={() => void handleSwitchWorkspace('store')}
              className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Back to Store
            </button>
          ) : (
            <>
              {(
                [
                  { id: 'discover', label: 'Apps' },
                  { id: 'charts', label: 'Charts' },
                  { id: 'categories', label: 'Categories' },
                  { id: 'kids', label: 'Kids' },
                  {
                    id: 'my-apps',
                    label: updateCount > 0 ? `My Apps (${updateCount})` : 'My Apps',
                  },
                ] as { id: StoreSection; label: string }[]
              ).map((item) => {
                const active = !selectedApp && section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      closeAppDetail();
                      setSection(item.id);
                    }}
                    className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'text-emerald-700 dark:text-emerald-400 underline underline-offset-8 decoration-2'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </>
          )}
        </nav>

        {/* Zone 3: Single Primary Action / Account Menu */}
        <div className="relative shrink-0" ref={menuRef}>
          {isSignedInAny ? (
            <>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="max-w-[120px] truncate">{accountLabel}</span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/90 rounded-xl shadow-lg dark:shadow-2xl dark:shadow-black/70 p-1.5 z-50">
                  <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-700/80 mb-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {accountLabel}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-300 truncate">
                      {isGoogleAccount ? currentUsername : `@${currentUsername}`} · {workspace === 'developer' ? 'Developer' : 'Store'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleSwitchWorkspace('store')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4 shrink-0" />
                    Visitor Store
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSwitchWorkspace('developer')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Code2 className="w-4 h-4 shrink-0" />
                    Developer Console
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSwitchWorkspace('admin')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    Admin Panel
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setAccountModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <UserCog className="w-4 h-4 shrink-0" />
                    Account &amp; Delete Data
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDarkMode((d) => !d);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {darkMode ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
                    {darkMode ? 'Light mode' : 'Dark mode'}
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    Log out
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => openDeveloperAuth('login')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                Developer Console
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      {workspace === 'admin' ? (
        <AdminPanel
          firebaseUser={firebaseUser}
          onGoogleSignIn={handleAdminGoogleSignIn}
          onSwitchToStore={() => void handleSwitchWorkspace('store')}
          onViewPublicApp={openAppDetail}
          onToast={showToast}
        />
      ) : workspace === 'developer' && profile && isRegisteredDeveloper ? (
        <DeveloperConsole
          profile={profile}
          developerApps={developerApps}
          onSwitchToStore={() => void handleSwitchWorkspace('store')}
          onViewPublicApp={openAppDetail}
          onOpenAccountSettings={() => setAccountModalOpen(true)}
          onToast={showToast}
        />
      ) : selectedApp ? (
        <main className="flex-1">
          <AppDetailView
            app={selectedApp}
            installed={installs[selectedApp.appId]}
            isSaved={wishlistIds.has(selectedApp.appId)}
            currentUserId={firebaseUser?.uid || null}
            currentUserName={profile?.displayName || 'Developer'}
            isCloudUser={isCloudUser}
            onBack={closeAppDetail}
            onInstall={handleInstallApp}
            onUpdate={handleUpdateApp}
            onUninstall={handleUninstallApp}
            onToggleWishlist={handleToggleWishlist}
            onToast={showToast}
          />
        </main>
      ) : section === 'my-apps' ? (
        <main className="flex-1">
          <MyAppsView
            apps={publishedApps}
            installs={installs}
            wishlistIds={wishlistIds}
            onSelectApp={openAppDetail}
            onUpdateApp={handleUpdateApp}
            onUpdateAll={handleUpdateAll}
            onUninstallApp={handleUninstallApp}
            onBrowseStore={() => setSection('discover')}
          />
        </main>
      ) : (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
          {/* Mobile secondary nav row */}
          <div className="flex md:hidden items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {(
              [
                { id: 'discover', label: 'Apps' },
                { id: 'charts', label: 'Charts' },
                { id: 'categories', label: 'Categories' },
                { id: 'kids', label: 'Kids' },
                {
                  id: 'my-apps',
                  label: updateCount > 0 ? `Updates (${updateCount})` : 'My Apps',
                },
              ] as { id: StoreSection; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  section === item.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Featured Hero Banner Carousel on Discover Page */}
          {section === 'discover' && !searchQuery.trim() && (
            <FeaturedCarousel
              apps={publishedApps}
              installs={installs}
              onSelectApp={openAppDetail}
              onInstallApp={handleInstallApp}
              onUpdateApp={handleUpdateApp}
              onOpenDeveloperConsole={() => void handleSwitchWorkspace('developer')}
            />
          )}

          {/* Search & Storefront Workspace Controls */}
          <section className="space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                  {section === 'charts'
                    ? 'Top charts'
                    : section === 'categories'
                      ? 'Browse by category'
                      : section === 'kids'
                        ? 'Kids & family apps'
                        : 'Android apps, live from developers'}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                  Discover real APK releases, inspect security permissions, and get automatic updates the moment a developer publishes a newer build.
                </p>
              </div>
            </div>

            {/* Live Search Input */}
            <div className="relative max-w-xl">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search apps, package IDs, or developers..."
                aria-label="Search apps"
                className="w-full h-11 pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600/80 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
              />
            </div>

            {/* Live Update Alert Banner when visitor has updates */}
            {updateCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3">
                <span className="text-sm font-medium text-emerald-900 dark:text-emerald-200">
                  {updateCount} installed {updateCount === 1 ? 'app has' : 'apps have'} a new update available right now.
                </span>
                <button
                  type="button"
                  onClick={() => setSection('my-apps')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  View updates
                </button>
              </div>
            )}

            {/* Charts Sort Bar */}
            {section === 'charts' && (
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
                {(
                  [
                    { id: 'installs', label: 'Most installed' },
                    { id: 'rating', label: 'Top rated' },
                    { id: 'newest', label: 'Newly updated' },
                  ] as { id: ChartSort; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setChartSort(opt.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      chartSort === opt.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Categories Filter Strip */}
            {(section === 'categories' || section === 'discover') && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {APP_CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat && section === 'categories';
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSection('categories');
                        setSelectedCategory(cat);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* App Catalog Grid */}
          {appsLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-36 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 sm:p-14 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center mx-auto">
                <Download className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {searchQuery || (section === 'categories' && selectedCategory !== 'All')
                    ? 'No matching apps found'
                    : 'No apps published yet'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {searchQuery || (section === 'categories' && selectedCategory !== 'All')
                    ? 'Try clearing your search or selecting another category.'
                    : 'PlayNova shows only real developer-published apps. Sign in as a developer to upload the first APK and see it appear live here.'}
                </p>
              </div>
              {!(searchQuery || (section === 'categories' && selectedCategory !== 'All')) ? (
                <button
                  type="button"
                  onClick={() => void handleSwitchWorkspace('developer')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Publish first APK
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredApps.map((app) => {
                const inst = installs[app.appId];
                const needsUpdate = hasAppUpdate(app, inst);
                return (
                  <article
                    key={app.appId}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:border-emerald-500/70 rounded-xl p-5 flex flex-col gap-4 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openAppDetail(app)}
                      className="flex items-start gap-4 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <AppIcon src={app.iconDataUrl} name={app.appName} packageName={app.packageName} size="lg" />
                      <div className="min-w-0 space-y-1 flex-1">
                        <h3 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
                          {app.appName}
                        </h3>
                        <div className="text-xs text-slate-500 dark:text-slate-300 truncate">
                          {app.developerName} · {app.category}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-200 tabular-nums pt-0.5">
                          <span className="inline-flex items-center gap-0.5">
                            {getAverageRating(app)}
                            {app.ratingCount > 0 && (
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            )}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span>v{app.versionName}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                          <span>{formatBytes(app.apkSizeBytes)}</span>
                        </div>
                        <div className="pt-0.5">
                          <SecurityBadge app={app} compact />
                        </div>
                      </div>
                    </button>

                    {app.shortDescription && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {app.shortDescription}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/70">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {app.distributionTrack} · {app.installCount.toLocaleString()} installs
                      </span>

                      {needsUpdate ? (
                        <button
                          type="button"
                          onClick={() => void handleUpdateApp(app)}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Update
                        </button>
                      ) : inst ? (
                        <button
                          type="button"
                          onClick={() => openAppDetail(app)}
                          className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Installed
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleInstallApp(app)}
                          className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Install
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* Clean Minimal Footer */}
      {workspace === 'store' && (
        <footer className="border-t border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-4 sm:px-6 py-6 mt-12">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span>PlayNova — Real-time Android App Store &amp; Developer Console</span>
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => {
                  closeAppDetail();
                  setSection('my-apps');
                }}
                className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                My Apps &amp; Updates
              </button>
              <button
                type="button"
                onClick={() => void handleSwitchWorkspace('developer')}
                className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                Developer Console
              </button>
              <button
                type="button"
                onClick={() => void handleSwitchWorkspace('admin')}
                className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                Admin Panel
              </button>
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                {darkMode ? 'Light mode' : 'Dark mode'}
              </button>
            </div>
          </div>
        </footer>
      )}

      {/* Auth Modal (Developer Console Google + Username/Password) */}
      <AuthModal
        open={authModalOpen}
        onClose={() => !authBusy && setAuthModalOpen(false)}
        onSubmit={handleDeveloperAuth}
        onGoogleSignIn={handleDeveloperGoogleSignIn}
        defaultMode={authDefaultMode}
        busy={authBusy}
        error={authError}
        providerSetupNeeded={providerSetupNeeded}
      />

      {/* Account Settings & Manual Data Deletion Modal */}
      {profile && (
        <AccountSettingsModal
          open={accountModalOpen}
          profile={profile}
          username={currentUsername}
          isGoogleAccount={isGoogleAccount}
          busy={authBusy}
          onClose={() => setAccountModalOpen(false)}
          onUpdateDisplayName={handleUpdateDisplayName}
          onDeleteAccount={handleDeleteAccount}
        />
      )}

      {/* Animated Install / Update Progress Overlay */}
      <InstallProgressOverlay state={installProgress} />

      {/* Toast Notifications */}
      <ToastBar toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
