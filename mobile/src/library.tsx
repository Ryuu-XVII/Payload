import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AppState, BackHandler, Keyboard, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text,
  TextInput, ToastAndroid, View, useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apkAction, device, releaseAction, type CatalogApp, type Installed } from './client';
import { Cover } from './cover';
import { HOUR, isNewApp, pickFeatured, type Candidate } from './featured';
import { AppBar, AppRow, Button, Glyph, IconButton, Notice, Skeleton, fonts, styles, useTheme } from './ui';

const filters = {
  all: 'All apps',
  updates: 'Updates available',
  installed: 'Installed',
  available: 'Not installed',
  downloaded: 'Ready to install',
};
export type CatalogFilter = keyof typeof filters;

type LibraryProps = {
  apps: CatalogApp[] | null;
  installed: Record<string, Installed | null>;
  isDownloaded: (app: CatalogApp) => boolean;
  refreshing: boolean;
  busy: boolean;
  error?: string;
  activity?: ReactNode;
  refresh: () => void;
  settings: () => void;
  select: (id: string) => void;
  act: (app: CatalogApp) => void;
  query: string;
  setQuery: (query: string) => void;
  filter: CatalogFilter;
  setFilter: (filter: CatalogFilter) => void;
};

const currentHour = () => Math.floor(Date.now() / HOUR);

// Hold the featured app while an APK operation is running.
function useHour(paused: boolean) {
  const [hour, setHour] = useState(currentHour);
  useEffect(() => {
    if (paused) return;
    const update = () => setHour(currentHour());
    update();
    const timer = setInterval(update, 30_000);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => {
      clearInterval(timer);
      foreground.remove();
    };
  }, [paused]);
  return hour;
}

function FeaturedApp({ app, installed, downloaded, isNew, showPackage, details, act, busy }: {
  app: CatalogApp;
  installed?: Installed | null;
  downloaded: boolean;
  isNew: boolean;
  showPackage: boolean;
  details: () => void;
  act: () => void;
  busy: boolean;
}) {
  const { fontScale, width } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const update = releaseAction(app, installed) === 'Update';
  const action = apkAction(app, installed, downloaded);
  const current = installed?.versionName || installed?.versionCode;
  const target = app.compatible?.versionName;
  const status = app.packageId === device.packageId ? 'Payload update'
    : update ? 'Update available' : installed ? 'Installed' : downloaded ? 'Ready to install' : isNew ? 'New app' : 'Available';
  const version = update ? `${current} → ${target}` : `Version ${current ?? target}`;
  const identity = showPackage ? `${app.name}, ${app.packageId}` : app.name;
  const versionLabel = update ? `${current} installed, ${target} available` : version;
  const wideText = width < 350 || fontScale > 1.2 || app.name.length > 10 || version.length > 20 || showPackage;

  return (
    <View style={[layout.feature, focused && layout.focused]}>
      <Cover variant="card" app={app} />
      {wideText && <View style={layout.scrim} />}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${identity}. ${status}. ${versionLabel}. App details`}
        style={StyleSheet.absoluteFill}
        android_ripple={{ color: '#FFFFFF24' }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={details}
      />
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={!wideText && layout.shortCopy}>
        <View style={layout.status}>
          <Glyph name={update ? 'refresh-cw' : installed || downloaded ? 'check-circle' : 'download-cloud'}
            color="#A3D3FF" size={18} />
          <Text style={layout.statusText}>{status}</Text>
        </View>
        <Text style={[styles.title, layout.name]}>{app.name}</Text>
        {showPackage && <Text style={[styles.small, layout.package]}>{app.packageId}</Text>}
        <Text style={layout.version}>{version}</Text>
      </View>
      {action && <View style={layout.cta}>
        <Button label={`${action} ${identity}`} onPress={act} disabled={busy && action !== 'Open'}
          icon={action === 'Download' ? 'download' : action === 'Open' ? 'arrow-up-right' : undefined}>
          {action}
        </Button>
      </View>}
    </View>
  );
}

function FilterSheet({ filter, choose, close }: {
  filter: CatalogFilter;
  choose: (filter: CatalogFilter) => void;
  close: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View style={layout.overlay}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.center, layout.sheet, { backgroundColor: colors.panel }]}>
          <View style={layout.heading}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, layout.grow, { color: colors.ink }]}>Filter catalog</Text>
            <IconButton name="x" label="Close filters" onPress={close} />
          </View>
          <ScrollView>
            {(Object.keys(filters) as CatalogFilter[]).map(key => (
              <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: key === filter }}
                onPress={() => choose(key)} android_ripple={{ color: colors.track }} style={layout.option}>
                <Text style={[styles.body, layout.grow, { color: key === filter ? colors.highlight : colors.ink }]}>{filters[key]}</Text>
                {key === filter && <Glyph name="check" size={22} color={colors.highlight} />}
              </Pressable>
            ))}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function Library({
  apps, installed, isDownloaded, refreshing, busy, error, activity, refresh, settings, select, act,
  query, setQuery, filter, setFilter,
}: LibraryProps) {
  const { colors } = useTheme();
  const hour = useHour(busy);
  const [searching, setSearching] = useState(!!query);
  const [showFilters, setShowFilters] = useState(false);
  const input = useRef<TextInput>(null);
  const requestedRefresh = useRef(false);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    if (!refreshing && requestedRefresh.current) {
      requestedRefresh.current = false;
      if (apps && !error) ToastAndroid.show('Library refreshed', ToastAndroid.SHORT);
    }
  }, [refreshing, apps, error]);

  useEffect(() => {
    if (!searching && filter === 'all') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (searching) {
        setSearching(false);
        setQuery('');
      } else setFilter('all');
      return true;
    });
    return () => back.remove();
  }, [searching, filter, setQuery, setFilter]);

  const reload = () => {
    requestedRefresh.current = true;
    refresh();
  };
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    Keyboard.dismiss();
  };
  const updates: CatalogApp[] = [];
  const catalog: CatalogApp[] = [];
  const names = new Map<string, number>();
  for (const app of apps ?? []) {
    const update = releaseAction(app, installed[app.packageId]) === 'Update';
    if (app.packageId === device.packageId) {
      if (!update) continue;
      updates.unshift(app);
    } else if (update) updates.push(app);
    else catalog.push(app);
    const name = app.name.toLowerCase();
    names.set(name, (names.get(name) ?? 0) + 1);
  }

  const propsFor = (app: CatalogApp) => ({
    app, busy, installed: app.packageId === device.packageId ? device : installed[app.packageId],
    showPackage: (names.get(app.name.toLowerCase()) ?? 0) > 1,
    downloaded: isDownloaded(app),
    details: () => select(app.packageId),
    act: () => act(app),
  });
  const row = (app: CatalogApp) => <AppRow key={app.packageId} {...propsFor(app)} />;
  const browsing = !searching && filter === 'all';
  const candidates: Candidate[] = [...updates, ...catalog]
    .filter(app => app.compatible || installed[app.packageId])
    .map(app => ({
      id: app.packageId,
      update: updates.includes(app),
      installed: !!installed[app.packageId],
      // The date belongs to the latest release, which this phone may not support.
      publishedAt: app.compatible?.versionCode === app.latest.versionCode ? app.publishedAt : undefined,
      firstPublishedAt: app.firstPublishedAt,
    }));
  const featuredId = browsing ? pickFeatured(candidates, hour) : undefined;
  const featured = candidates.find(app => app.id === featuredId);
  const featuredApp = apps?.find(app => app.packageId === featuredId);
  const otherUpdates = updates.filter(app => app !== featuredApp);
  const term = query.trim().toLowerCase();
  const results = browsing ? catalog.filter(app => app !== featuredApp) : [...updates, ...catalog].filter(app => {
    if (!app.name.toLowerCase().includes(term) && !app.packageId.toLowerCase().includes(term)) return false;
    const current = app.packageId === device.packageId ? device : installed[app.packageId];
    const action = releaseAction(app, current);
    switch (filter) {
      case 'updates': return action === 'Update';
      case 'installed': return !!current;
      case 'available': return !current;
      case 'downloaded': return isDownloaded(app) && (action === 'Install' || action === 'Update');
      case 'all': return true;
    }
  });
  const filterButton = <IconButton name="sliders" label="Filter catalog" onPress={() => {
    Keyboard.dismiss();
    setShowFilters(true);
  }} />;
  const empty = !updates.length && !catalog.length;

  return (
    <>
      <AppBar title="Payload" branded right={<>
        <IconButton name="refresh-cw" label="Check for updates" disabled={refreshing || busy} onPress={reload} />
        <IconButton name="settings" label="Settings" onPress={settings} />
      </>} />
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing && apps !== null} enabled={!busy}
          onRefresh={reload} colors={[colors.highlight]} progressBackgroundColor={colors.panel} />}
        contentContainerStyle={[styles.center, styles.content, layout.library]}>
        {searching ? <View style={[layout.search, { backgroundColor: colors.panel, borderColor: colors.line }]}>
          <IconButton name="arrow-left" label="Close search" onPress={closeSearch} />
          <TextInput ref={input} accessibilityLabel="Search apps" placeholder="App name or package ID"
            autoCapitalize="none" autoCorrect={false} autoFocus={!query} returnKeyType="search"
            value={query} onChangeText={setQuery} selectionColor={colors.highlight}
            placeholderTextColor={colors.muted} style={[layout.input, { color: colors.ink }]} />
          {!!query && <IconButton name="x" label="Clear search" onPress={() => {
            setQuery('');
            input.current?.focus();
          }} />}
        </View> : <View style={layout.heading}>
          <Text accessibilityRole="header" style={[styles.title, layout.grow, { color: colors.ink }]}>Library</Text>
          <IconButton name="search" label="Search apps" onPress={() => setSearching(true)} />
        </View>}
        {error && <View style={layout.empty}>
          <Notice message={error} error />
          <Button type="tonal" disabled={refreshing || busy} onPress={reload}>Retry</Button>
        </View>}
        {activity}
        {!apps && !error && <Skeleton />}
        {apps && empty && !error && <View style={layout.empty}>
          <Text style={[styles.sectionTitle, { color: colors.ink }]}>No published apps</Text>
          <Text style={[styles.body, { color: colors.muted }]}>Publish your first APK from your computer, then pull down to refresh.</Text>
          <Button type="tonal" disabled={refreshing || busy} onPress={reload}>Refresh library</Button>
        </View>}
        {featured && featuredApp && <FeaturedApp key={featured.id} {...propsFor(featuredApp)} isNew={isNewApp(featured, hour * HOUR)} />}
        {browsing && otherUpdates.length > 0 && <View>
          <View style={layout.heading}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, layout.grow, { color: colors.ink }]}>
              {featured?.update ? 'More updates' : 'Updates'}
            </Text>
            {!results.length && filterButton}
          </View>
          {otherUpdates.map(row)}
        </View>}
        {!empty && (results.length > 0 || !browsing) && <View>
          <View style={layout.heading}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, layout.grow, { color: colors.ink }]}>
              {filter !== 'all' ? filters[filter] : searching ? 'Search results' : 'Catalog'}
            </Text>
            {filter !== 'all' && <IconButton name="x" label="Clear catalog filter" onPress={() => setFilter('all')} />}
            {filterButton}
          </View>
          {results.map(row)}
          {!results.length && <View style={layout.empty}>
            <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.muted }]}>No matching apps</Text>
            <Button type="tonal" onPress={() => { closeSearch(); setFilter('all'); }}>Show full library</Button>
          </View>}
        </View>}
      </ScrollView>
      {showFilters && <FilterSheet filter={filter} close={() => setShowFilters(false)} choose={key => {
        setFilter(key);
        setShowFilters(false);
        scroll.current?.scrollTo({ y: 0, animated: false });
      }} />}
    </>
  );
}

const layout = StyleSheet.create({
  library: { paddingTop: 6, gap: 14 },
  grow: { flex: 1 },
  heading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', marginRight: -8 },
  feature: { minHeight: 196, padding: 18, gap: 16, justifyContent: 'center', overflow: 'hidden',
    borderWidth: 1, borderRadius: 22, borderColor: '#304155', backgroundColor: '#09111C' },
  focused: { borderColor: '#A3D3FF' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: '#060C1699' },
  shortCopy: { width: '68%' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingBottom: 8 },
  statusText: { color: '#F6FAFF', flexShrink: 1, fontSize: 15, fontFamily: fonts.bold },
  name: { color: '#FFFFFF', fontSize: 35, letterSpacing: -1.1 },
  package: { color: '#E0E9F8' },
  version: { fontSize: 16, fontWeight: '500', color: '#D6E2F6', marginTop: 2 },
  cta: { alignSelf: 'flex-start', maxWidth: '100%' },
  search: { flexDirection: 'row', alignItems: 'center', borderRadius: 26, borderWidth: 1 },
  input: { flex: 1, minHeight: 48, fontSize: 16 },
  empty: { gap: 12, alignItems: 'flex-start' },
  overlay: { flex: 1, backgroundColor: '#00000080', justifyContent: 'flex-end' },
  sheet: { padding: 22, paddingTop: 12, maxHeight: '85%', borderTopLeftRadius: 26, borderTopRightRadius: 26 },
  option: { minHeight: 54, paddingVertical: 10, flexDirection: 'row', gap: 8, alignItems: 'center' },
});
