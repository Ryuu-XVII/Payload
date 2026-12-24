import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, AppState, BackHandler, Image, Keyboard, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  apkAction, ApiError, device, getCatalog, installer, startDownload,
  releaseAction, type CatalogApp, type Installed, type Release,
} from './src/client';
import { AppBar, Button, Notice, Skeleton, styles, ThemePreferenceContext, type ThemePreference, useTheme } from './src/ui';
import { Cover } from './src/cover';
import { Details, type Flow } from './src/details';
import { Library, type CatalogFilter } from './src/library';
import { useUpdateNotifications } from './src/update-notifications';
import { SettingsPage } from './src/settings';

const tokenKey = 'payload-owner-token';
const themeKey = 'payload-theme';
const messages: Record<string, string> = {
  success: 'Installed successfully.',
  cancelled: 'Installation was cancelled.',
  signing: 'The signing certificate does not match the installed app. Publish an APK signed with a compatible key to update in place.',
  incompatible: 'This APK is incompatible with this phone.',
  storage: 'Android ran out of space. Free up some storage and retry.',
  blocked: 'Android blocked the installation. Check the install permission and any device restrictions.',
  interrupted: 'The installation was interrupted. Retry to start again.',
  failed: 'Android could not install this APK. Retry the installation.',
};
const nativeErrors: Record<string, string> = {
  ERR_PAYLOAD_DOWNLOAD: 'The download failed. Check your connection and retry.',
  ERR_PAYLOAD_DOWNLOAD_START: 'Could not start the download. Open Payload and retry.',
  ERR_PAYLOAD_DOWNLOAD_INTERRUPTED: 'Android stopped the download. Tap Download to try again.',
  ERR_PAYLOAD_DOWNLOAD_ACCESS: 'The store rejected your owner token.',
  ERR_PAYLOAD_DOWNLOAD_UNAVAILABLE: 'This APK is no longer available. Refresh the library.',
  ERR_PAYLOAD_INTEGRITY: 'The download did not match the published APK. Retry to download it again.',
  ERR_PAYLOAD_INCOMPATIBLE: 'This APK is incompatible with this phone or does not match the selected release.',
  ERR_PAYLOAD_MISSING_APK: 'The saved APK is unavailable. Download it before installing.',
  ERR_PAYLOAD_STORAGE: 'There is not enough free space for this APK. Free up some storage and retry.',
  ERR_PAYLOAD_STAGING: 'Android could not prepare the APK. Check available storage and retry.',
  ERR_PAYLOAD_BUSY: 'Another download or installation is in progress.',
  ERR_PAYLOAD_OPEN: 'Android could not open this app.',
};

const releaseKey = (release: Pick<Release, 'versionCode' | 'sha256'>) => `${release.versionCode}:${release.sha256}`;

function LibraryApp({ setTheme }: { setTheme: (theme: ThemePreference) => void }) {
  const { colors, isDark } = useTheme();
  const [token, setToken] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [starting, setStarting] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [apps, setApps] = useState<CatalogApp[] | null>(null);
  const [installed, setInstalled] = useState<Record<string, Installed | null>>({});
  const [downloads, setDownloads] = useState<Record<string, string | undefined>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const [screen, setScreen] = useState<'library' | 'settings' | 'access'>('library');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [checkedUpdates, setCheckedUpdates] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [flow, setFlow] = useState<Flow>();
  const [openError, setOpenError] = useState<{ id: string; message: string }>();
  const currentFlow = useRef<Flow | undefined>(undefined);
  const currentApps = useRef<CatalogApp[]>([]);
  const catalogRun = useRef(0);
  const lookupRun = useRef(0);
  const catalogLoadedAt = useRef(0);
  const checking = useRef(false);
  const checkingDownload = useRef(false);
  const askedDownloadNotifications = useRef(false);
  const startingInstall = useRef(false);

  const changeFlow = useCallback((value?: Flow) => {
    currentFlow.current = value;
    setFlow(value);
  }, []);

  const lookup = useCallback(async () => {
    const snapshot = currentApps.current;
    const run = ++lookupRun.current;
    const [packages, files] = await Promise.all([
      installer.lookup(snapshot.map(app => app.packageId)),
      Promise.all(snapshot.map(async ({ packageId, compatible }) => [
        packageId,
        compatible && await installer.hasDownload(packageId, compatible.versionCode, compatible.size, compatible.sha256)
          ? releaseKey(compatible) : undefined,
      ] as const)),
    ]);
    if (run === lookupRun.current && snapshot === currentApps.current) {
      setInstalled(packages);
      setDownloads(Object.fromEntries(files));
    }
  }, []);

  const loadCatalog = useCallback(async (key: string, quiet = false) => {
    const run = ++catalogRun.current;
    catalogLoadedAt.current = Date.now();
    if (!quiet) {
      setError(undefined);
      setRefreshing(true);
    }
    try {
      const catalog = await getCatalog(key);
      if (catalogRun.current !== run) return;
      currentApps.current = catalog;
      await lookup();
      if (catalogRun.current === run) {
        setApps(catalog);
        setError(undefined);
        return catalog;
      }
    } catch (cause) {
      if (catalogRun.current !== run) return;
      catalogLoadedAt.current = 0;
      const rejected = cause instanceof ApiError && cause.status === 401;
      if (rejected) {
        setToken(null);
        setScreen('library');
        setApps(null);
        currentApps.current = [];
        setInstalled({});
        setDownloads({});
        await SecureStore.deleteItemAsync(tokenKey).catch(() => undefined);
      }
      if (!quiet || rejected) setError(messageFrom(cause));
    } finally {
      if (catalogRun.current === run) setRefreshing(false);
    }
  }, [lookup]);

  const viewNotification = useCallback((packageId: string) => {
    setScreen('library');
    setSelected(packageId);
    if (token) void loadCatalog(token);
  }, [loadCatalog, token]);
  const notifications = useUpdateNotifications(token, apps, installed, viewNotification);

  const inspectDownload = useCallback(async () => {
    if (checkingDownload.current) return;
    checkingDownload.current = true;
    try {
      const pending = await installer.downloadState();
      if (!pending) return;
      const id = pending.packageId;
      if (pending.stage === 'downloading' || pending.stage === 'verifying') {
        const previous = currentFlow.current;
        if (previous?.phase !== pending.stage || previous.id !== id || previous.received !== pending.received) {
          changeFlow({ id, phase: pending.stage, received: pending.received, size: pending.totalBytes });
        }
        return;
      }
      await installer.clearDownloadResult(pending.id);
      if (pending.stage === 'downloaded') {
        setDownloads(previous => ({ ...previous, [id]: releaseKey(pending) }));
        // Supersede any lookup that began before the file was saved.
        void lookup().catch(() => undefined);
        changeFlow({ id, phase: 'result', outcome: 'downloaded', message: 'APK downloaded and verified. Ready to install.' });
      } else {
        const code = pending.error ?? 'ERR_PAYLOAD_DOWNLOAD';
        changeFlow({ id, phase: 'result', outcome: 'failed', message: nativeErrors[code] ?? nativeErrors.ERR_PAYLOAD_DOWNLOAD });
        if (token && ['ERR_PAYLOAD_DOWNLOAD_ACCESS', 'ERR_PAYLOAD_DOWNLOAD_UNAVAILABLE'].includes(code)) void loadCatalog(token);
      }
    } finally {
      checkingDownload.current = false;
    }
  }, [changeFlow, loadCatalog, lookup, token]);

  useEffect(() => {
    SecureStore.getItemAsync(tokenKey).then(saved => {
      if (saved) {
        setToken(saved);
        void loadCatalog(saved);
      }
    }).catch(() => setError('Could not read the stored token. Enter it again to reconnect.'))
      .finally(() => setStarting(false));
  }, [loadCatalog]);

  const inspectInstall = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const pending = await installer.installState();
      if (pending?.stage === 'finished') {
        const outcome = pending.result ?? 'failed';
        await installer.clearResult(pending.sessionId);
        await lookup().catch(() => undefined);
        const message = pending.packageId === device.packageId && outcome === 'success'
          ? `Payload updated to version ${device.versionName ?? device.versionCode}.`
          : messages[outcome] ?? messages.failed;
        changeFlow({ id: pending.packageId, phase: 'result', outcome, message });
      } else if (pending && currentFlow.current?.phase !== 'downloading' && currentFlow.current?.phase !== 'verifying') {
        const phase = pending.stage === 'confirm' ? 'confirm' : pending.stage === 'preparing' ? 'staging' : 'installing';
        const previous = currentFlow.current;
        if (previous?.phase !== phase || previous.id !== pending.packageId || previous.progress !== pending.progress) {
          changeFlow({ id: pending.packageId, phase, progress: pending.progress });
        }
      }
    } finally {
      checking.current = false;
    }
  }, [changeFlow, lookup]);

  useEffect(() => {
    const check = () => void inspectInstall().catch(() => undefined);
    const checkDownload = () => void inspectDownload().catch(() => undefined);
    const foreground = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      void lookup().catch(() => undefined);
      check();
      checkDownload();
      const previous = currentFlow.current;
      if (previous?.phase === 'permission') {
        void installer.canInstall().then(allowed => {
          if (allowed && currentFlow.current === previous) changeFlow({ id: previous.id, phase: 'allowed' });
        }).catch(() => undefined);
      }
    });
    check();
    checkDownload();
    return () => foreground.remove();
  }, [changeFlow, inspectDownload, inspectInstall, lookup]);

  // Pick up new releases when the owner returns to Payload.
  useEffect(() => {
    if (!token) return;
    const foreground = AppState.addEventListener('change', state => {
      const phase = currentFlow.current?.phase;
      const idle = !phase || phase === 'result' || phase === 'permission' || phase === 'allowed';
      if (state === 'active' && idle && Date.now() - catalogLoadedAt.current > 10 * 60_000) void loadCatalog(token, true);
    });
    return () => foreground.remove();
  }, [loadCatalog, token]);

  const activePhase = flow?.phase;
  useEffect(() => {
    const inspect = activePhase === 'downloading' || activePhase === 'verifying' ? inspectDownload
      : activePhase === 'confirm' || activePhase === 'staging' || activePhase === 'installing' ? inspectInstall : undefined;
    if (!inspect) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const update = (state: string) => {
      clearInterval(timer);
      if (state === 'active') timer = setInterval(() => void inspect().catch(() => undefined), 250);
    };
    const listener = AppState.addEventListener('change', update);
    update(AppState.currentState);
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [activePhase, inspectDownload, inspectInstall]);

  const app = apps?.find(item => item.packageId === selected);
  const viewingApp = !!app;
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'access' && token) {
        setScreen('settings');
        setInput('');
        setError(undefined);
        return true;
      }
      if (viewingApp) {
        setSelected(null);
        return true;
      }
      if (screen === 'settings') {
        setScreen('library');
        setError(undefined);
        return true;
      }
      return false;
    });
    return () => back.remove();
  }, [screen, token, viewingApp]);

  async function connect() {
    const key = input.trim();
    if (!key || submitting) return;
    Keyboard.dismiss();
    setSubmitting(true);
    setError(undefined);
    try {
      const catalog = await getCatalog(key);
      await SecureStore.setItemAsync(tokenKey, key);
      ++catalogRun.current;
      catalogLoadedAt.current = Date.now();
      currentApps.current = catalog;
      await lookup();
      setApps(catalog);
      setToken(key);
      setInput('');
      setQuery('');
      setFilter('all');
      setScreen(token ? 'settings' : 'library');
      setRefreshing(false);
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setSubmitting(false);
    }
  }

  const busy = flow?.phase === 'downloading' || flow?.phase === 'verifying'
    || flow?.phase === 'staging' || flow?.phase === 'confirm' || flow?.phase === 'installing';
  const isDownloaded = (app: CatalogApp) => !!app.compatible && downloads[app.packageId] === releaseKey(app.compatible);

  function signOut() {
    if (!token || signingOut || busy) return;
    const key = token;
    Alert.alert('Sign out of Payload?', 'You’ll need the owner token to connect again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => {
        setSigningOut(true);
        setError(undefined);
        void (async () => {
          await notifications.revoke(key);
          await SecureStore.deleteItemAsync(tokenKey);
          ++catalogRun.current;
          ++lookupRun.current;
          currentApps.current = [];
          setApps(null);
          setInstalled({});
          setDownloads({});
          setRefreshing(false);
          setSelected(null);
          setScreen('library');
          setToken(null);
          changeFlow();
        })().catch(() => setError('Could not sign out. Check your connection and try again.'))
          .finally(() => setSigningOut(false));
      } },
    ]);
  }

  async function act(app: CatalogApp) {
    const id = app.packageId;
    const action = apkAction(app, installed[id], isDownloaded(app));
    setOpenError(undefined);
    if (action === 'Open') {
      try {
        await installer.openApp(id);
        const previous = currentFlow.current;
        if (previous?.id === id && previous.outcome === 'success') changeFlow();
      } catch (cause) {
        setSelected(id);
        setOpenError({ id, message: messageFrom(cause) });
      }
      return;
    }
    if (!action || !token || !app.compatible || busy || startingInstall.current) return;
    const release = app.compatible;
    startingInstall.current = true;
    setSelected(id);
    try {
      if (action === 'Download') {
        changeFlow({ id, phase: 'downloading', received: 0, size: release.size });
        await startDownload(token, app, release);
        if (device.sdk >= 33 && !askedDownloadNotifications.current) {
          void Notifications.getPermissionsAsync().then(permission => {
            if (!permission.granted && permission.canAskAgain && AppState.currentState === 'active') {
              askedDownloadNotifications.current = true;
              return Notifications.requestPermissionsAsync();
            }
          }).catch(() => undefined);
        }
        return;
      }
      changeFlow({ id, phase: 'staging' });
      await installer.startInstall(id, release.versionCode, release.size, release.sha256);
      await inspectInstall();
    } catch (cause) {
      const code = (cause as { code?: string })?.code;
      if (code === 'ERR_PAYLOAD_PERMISSION') {
        changeFlow({ id, phase: 'permission' });
      } else {
        const missing = code === 'ERR_PAYLOAD_MISSING_APK' || code === 'ERR_PAYLOAD_INTEGRITY';
        if (missing) {
          setDownloads(previous => ({ ...previous, [id]: undefined }));
          void lookup().catch(() => undefined);
        }
        const message = action !== 'Download' && !missing ? `${messageFrom(cause)} The APK is still saved.` : messageFrom(cause);
        changeFlow({ id, phase: 'result', outcome: 'failed', message });
        if (cause instanceof ApiError && [401, 404, 410].includes(cause.status)) void loadCatalog(token);
      }
    } finally {
      startingInstall.current = false;
    }
  }

  function settings(id: string) {
    void installer.openInstallSettings().catch(() => {
      changeFlow({ id, phase: 'result', outcome: 'failed', message: 'Could not open Android settings. Retry or find Payload under Install unknown apps in Settings.' });
    });
  }

  function confirm(id: string) {
    void installer.launchConfirmation().then(() => inspectInstall())
      .catch(() => {
        // Keep the progress value so the next poll does not replace this message.
        changeFlow({ id, phase: 'confirm', progress: currentFlow.current?.progress, message: 'Could not open the Android installer. Try again.' });
        void inspectInstall().catch(() => undefined);
      });
  }

  const flowApp = apps?.find(item => item.packageId === flow?.id);
  const self = apps?.find(item => item.packageId === device.packageId);
  const selfUpdate = self && releaseAction(self) === 'Update' ? self : undefined;
  const viewingDetails = !!token && screen !== 'access' && !!app;

  return (
    <SafeAreaView edges={viewingDetails ? ['left', 'right', 'bottom'] : undefined}
      style={[styles.safe, { backgroundColor: colors.surface }]}>
      <StatusBar style={isDark || viewingDetails ? 'light' : 'dark'} />
      {!token || screen === 'access' ? (
        <>
          <AppBar title={token ? 'Owner access' : 'Payload'} branded={!token} backLabel="Back to settings"
            back={token ? () => { setScreen('settings'); setInput(''); setError(undefined); } : undefined} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.center, styles.content, layout.access]}>
            {starting ? <Skeleton /> : <>
              {!token && <View style={layout.welcome}>
                <Cover variant="welcome" />
                <Image accessible={false} source={require('./assets/logo.png')} style={layout.welcomeLogo} />
              </View>}
              <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{token ? 'Replace token' : 'Connect to Payload'}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>
                {token ? 'Enter a new owner token to replace the one saved on this device.' : 'Enter your owner access token to open the private app library.'}
              </Text>
              <Text style={[styles.label, { color: colors.ink, textAlign: 'left' }]}>Owner access token</Text>
              <TextInput
                accessibilityLabel="Owner access token"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                value={input}
                onChangeText={setInput}
                placeholder="Paste token"
                placeholderTextColor={colors.muted}
                selectionColor={colors.highlight}
                returnKeyType="go"
                onSubmitEditing={() => void connect()}
                style={[layout.input, { color: colors.ink, borderColor: colors.line, backgroundColor: colors.panel }]}
              />
              {error && <Notice message={error} error />}
              <Button onPress={() => void connect()} disabled={submitting || !input.trim()} icon={token ? 'save' : 'unlock'}>
                {submitting ? 'Connecting…' : token ? 'Save token' : 'Connect'}
              </Button>
            </>}
          </ScrollView>
        </>
      ) : app ? (
        <Details key={app.packageId}
          app={app}
          installed={app.packageId === device.packageId ? device : installed[app.packageId]}
          downloaded={isDownloaded(app)}
          flow={flow?.id === app.packageId ? flow : undefined}
          busy={busy}
          openError={openError?.id === app.packageId ? openError.message : undefined}
          back={() => setSelected(null)}
          backLabel={screen === 'settings' ? 'Back to settings' : undefined}
          act={() => void act(app)}
          settings={() => settings(app.packageId)}
          confirm={() => confirm(app.packageId)}
          cancel={() => void installer.cancelInstall().then(inspectInstall).catch(() => undefined)}
        />
      ) : screen === 'settings' ? (
        <SettingsPage
          setTheme={setTheme}
          back={() => { setScreen('library'); setError(undefined); }}
          updateVersion={selfUpdate?.compatible?.versionName}
          checkUpdates={() => {
            setCheckedUpdates(false);
            void loadCatalog(token).then(result => setCheckedUpdates(!!result));
          }}
          viewUpdate={() => setSelected(device.packageId)}
          checking={refreshing}
          checked={checkedUpdates}
          busy={busy}
          error={error}
          notifications={notifications}
          notificationsReady={!!apps}
          editAccess={() => { setScreen('access'); setError(undefined); }}
          signOut={signOut}
          signingOut={signingOut}
        />
      ) : (
        <Library
          apps={apps} installed={installed} isDownloaded={isDownloaded}
          refreshing={refreshing} busy={busy} error={error}
          query={query} setQuery={setQuery} filter={filter} setFilter={setFilter}
          refresh={() => void loadCatalog(token)}
          settings={() => { setCheckedUpdates(false); setScreen('settings'); }}
          select={setSelected} act={item => void act(item)}
          activity={flow && (busy || flow.phase === 'result') && (
            <View style={layout.messageActions}>
              <Notice error={flow.phase === 'result' && !['success', 'cancelled', 'downloaded'].includes(flow.outcome ?? '')}
                message={flow.phase === 'result' ? flow.message ?? messages.failed
                  : `${flowApp?.name ?? flow.id} ${flow.phase === 'downloading' ? 'download' : flow.phase === 'verifying' ? 'verification' : 'installation'} in progress.`} />
              {flowApp && (flow.id !== device.packageId || flow.outcome !== 'success')
                && <Button compact type="tonal" onPress={() => setSelected(flow.id)}>View details</Button>}
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

function messageFrom(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong. Try again.';
  const code = (error as Error & { code?: string }).code;
  return (code && nativeErrors[code]) || error.message;
}

export default function App() {
  const [theme, setTheme] = useState<ThemePreference>(() => {
    try {
      const saved = SecureStore.getItem(themeKey);
      if (saved === 'light' || saved === 'device') return saved;
    } catch { /* Use the default theme when local storage is unavailable. */ }
    return 'dark';
  });
  function changeTheme(value: ThemePreference) {
    setTheme(value);
    void SecureStore.setItemAsync(themeKey, value).catch(() => {
      Alert.alert('Theme changed for this session', 'Could not save the theme on this device.');
    });
  }
  return (
    <SafeAreaProvider>
      <ThemePreferenceContext.Provider value={theme}>
        <LibraryApp setTheme={changeTheme} />
      </ThemePreferenceContext.Provider>
    </SafeAreaProvider>
  );
}

const layout = StyleSheet.create({
  access: { paddingTop: 16, gap: 16 },
  welcome: { aspectRatio: 2.1, justifyContent: 'center', overflow: 'hidden', borderRadius: 22, padding: 22 },
  welcomeLogo: { width: 76, height: 76, borderRadius: 20 },
  input: { minHeight: 54, borderWidth: 1, borderRadius: 12, fontSize: 16, paddingHorizontal: 15, paddingVertical: 10 },
  messageActions: { gap: 8, alignItems: 'flex-start' },
});
