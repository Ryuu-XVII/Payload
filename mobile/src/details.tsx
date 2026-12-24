import { useMemo } from 'react';
import { ActivityIndicator, Animated, ScrollView, StyleSheet, Text, View, useAnimatedValue, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { androidMinimum, androidRequirement, apkAction, device, fileSize, type CatalogApp, type Installed } from './client';
import { Cover } from './cover';
import { Button, Glyph, Icon, IconButton, Notice, fonts, styles, useTheme } from './ui';

export type Flow = {
  id: string;
  phase: 'permission' | 'allowed' | 'downloading' | 'verifying' | 'staging' | 'confirm' | 'installing' | 'result';
  received?: number;
  size?: number;
  progress?: number;
  outcome?: string;
  message?: string;
};

type DetailsProps = {
  app: CatalogApp;
  installed?: Installed | null;
  downloaded: boolean;
  flow?: Flow;
  busy: boolean;
  openError?: string;
  back: () => void;
  backLabel?: string;
  act: () => void;
  settings: () => void;
  confirm: () => void;
  cancel: () => void;
};

export function Details({ back, backLabel = 'Back to library', ...props }: DetailsProps) {
  const { app, installed } = props;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const available = Math.min(640, width - insets.left - insets.right) / Math.max(1, fontScale);
  const barHeight = insets.top + 60;
  const coverHeight = Math.max(barHeight + 56, Math.min(width * 0.74, height * 0.37, 360));
  const scrollY = useAnimatedValue(0);
  const trackScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true },
  ), [scrollY]);
  const barOpacity = useMemo(() => scrollY.interpolate({
    inputRange: [coverHeight - barHeight - 48, coverHeight - barHeight],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  }), [scrollY, barHeight, coverHeight]);
  const fallback = app.compatible && app.compatible.versionCode !== app.latest.versionCode ? app.compatible : null;
  const current = installed && (installed.versionName || String(installed.versionCode));
  const facts = [
    { label: 'Installed', value: current ?? (installed === null ? 'Not installed' : 'Checking…') },
    { label: 'Latest', value: app.latest.versionName, target: !!app.compatible && !fallback },
    ...(fallback ? [{ label: 'For this phone', value: fallback.versionName, target: true }] : []),
    { label: 'APK size', value: fileSize((fallback ?? app.latest).size) },
  ];
  const rows = available < 345 || !!fallback || app.latest.versionName.length > 9 || (current?.length ?? 0) > 9;

  return (
    <>
      <Animated.ScrollView style={styles.safe} scrollEventThrottle={16} onScroll={trackScroll}>
        <View style={{ height: coverHeight }}>
          <Cover variant="detail" app={app} />
        </View>
        <View style={[styles.center, styles.content, layout.content]}>
          <View style={[layout.identity, available < 300 && layout.stacked]}>
            <Icon app={app} large />
            <View style={layout.identityText}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{app.name}</Text>
              <Text selectable style={[styles.body, { color: colors.muted }]}>{app.packageId}</Text>
            </View>
          </View>
          <View style={[layout.facts, rows && layout.factRows, { backgroundColor: colors.panel, borderColor: colors.line }]}>
            {facts.map(({ label, value, target }, index) => (
              <View key={label} accessible style={[
                rows ? layout.row : layout.column,
                rows && available < 245 && layout.stacked,
                index > 0 && !rows && { borderStartWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
              ]}>
                <Text style={[styles.small, { color: colors.muted }]}>{label}</Text>
                <Text style={[
                  layout.value,
                  (rows || value.length > 7) && layout.smallValue,
                  { color: target ? colors.highlight : colors.ink },
                ]}>{value}</Text>
              </View>
            ))}
          </View>
          {app.latest.minSdk > device.sdk && <Notice message={
            fallback ? `The latest release needs ${androidMinimum(app.latest.minSdk)}. You can install version ${fallback.versionName} on this phone.`
              : androidRequirement(app.latest.minSdk)
          } />}
          <View style={layout.notes}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]}>Release notes</Text>
            {fallback && <Text style={[styles.small, { color: colors.muted }]}>Version {app.latest.versionName} · Latest</Text>}
            <Text selectable style={[styles.body, { color: colors.muted }]}>{app.latest.notes.trim() || 'No release notes provided.'}</Text>
          </View>
          {fallback && <View style={layout.notes}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.ink }]}>Version {fallback.versionName} notes</Text>
            <Text selectable style={[styles.body, { color: colors.muted }]}>{fallback.notes.trim() || 'No release notes provided.'}</Text>
          </View>}
        </View>
      </Animated.ScrollView>
      <View style={[layout.bar, { height: barHeight }]} pointerEvents="box-none">
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, layout.barFill, { opacity: barOpacity }]} />
        <View style={[styles.center, layout.back]} pointerEvents="box-none">
          <IconButton name="arrow-left" label={backLabel} onPress={back} onImage />
          <Animated.View pointerEvents="none" style={{ flex: 1, opacity: barOpacity }}>
            <Text accessible={false} importantForAccessibility="no" numberOfLines={1} style={layout.barTitle}>{app.name}</Text>
          </Animated.View>
        </View>
      </View>
      <InstallDock {...props} />
    </>
  );
}

function InstallDock({ app, installed, downloaded, flow, busy, openError, act, settings, confirm, cancel }: Omit<DetailsProps, 'back' | 'backLabel'>) {
  const { colors } = useTheme();
  const action = apkAction(app, installed, downloaded);
  const phase = flow?.phase;
  const downloadProgress = phase === 'downloading' && flow?.size
    ? Math.min(100, Math.floor((flow.received ?? 0) / flow.size * 100)) : undefined;
  const installProgress = flow?.progress === undefined ? undefined
    : Math.max(0, Math.min(100, Math.floor(flow.progress * 100)));
  const installing = phase === 'staging' || phase === 'installing' || phase === 'confirm';
  const progress = phase === 'downloading' ? downloadProgress : installing ? installProgress : undefined;
  let status: string | undefined;
  let button: string | null = action;
  let press = act;
  let disabled = busy && action !== 'Open';
  switch (flow?.phase) {
    case 'permission':
      status = 'In Android settings, turn on Allow from this source for Payload. Then return here to continue.';
      button = 'Open Android settings';
      press = settings;
      break;
    case 'allowed':
      status = 'Android now allows installs from Payload.';
      break;
    case 'downloading':
      status = `Downloading · ${fileSize(flow.received ?? 0)} of ${fileSize(flow.size ?? 0)}`;
      button = null;
      break;
    case 'verifying':
      status = 'Verifying the downloaded APK…';
      button = null;
      break;
    case 'confirm':
      status = flow.message ?? (app.packageId === device.packageId
        ? 'Confirm the update in Android, then reopen Payload.'
        : 'The APK is ready. Review and confirm the installation in Android.');
      button = 'Continue in Android';
      press = confirm;
      disabled = false;
      break;
    case 'staging':
      status = 'Preparing APK for Android…';
      button = null;
      break;
    case 'installing':
      status = progress === 100 ? 'Finalizing installation…' : 'Android is installing the app…';
      button = null;
      break;
    case 'result':
      // Only show verification for the release still selected by the catalog.
      if (flow.outcome === 'downloaded') break;
      status = flow.message;
      if (downloaded && flow.outcome !== 'success' && status && !status.includes('The APK is still saved.')) {
        status += ' The downloaded APK is ready to retry.';
      }
      break;
  }
  if (!status && !openError && !button) return null;
  const verified = !status && downloaded && (action === 'Install' || action === 'Install update');
  return (
    <ScrollView bounces={false} style={layout.dock} contentContainerStyle={[styles.center, layout.dockContents]}>
      {openError && <Notice message={openError} error />}
      {verified && <View style={layout.verified}>
        <Glyph name="shield-check" size={23} color={colors.highlight} />
        <Text accessibilityLiveRegion="polite" style={[styles.body, layout.status, { color: colors.ink }]}>Download verified</Text>
      </View>}
      {status && (progress !== undefined ? (
        <View style={layout.progress}>
          <View style={layout.progressLabel}>
            <Text style={[styles.small, layout.status, { color: colors.ink }]}>{status}</Text>
            <Text style={[styles.small, { color: colors.ink }]}>{progress}%</Text>
          </View>
          <View accessible accessibilityRole="progressbar" accessibilityLabel={installing ? 'APK installation' : 'APK download'}
            accessibilityValue={{ min: 0, max: 100, now: progress }}
            style={[layout.progressTrack, { backgroundColor: colors.track }]}>
            <View style={[layout.progressFill, { backgroundColor: colors.highlight, width: `${progress}%` }]} />
          </View>
        </View>
      ) : phase === 'verifying' || (installing && phase !== 'confirm') ? (
        <View style={[layout.progress, layout.progressLabel]}>
          <Text accessibilityLiveRegion="polite" style={[styles.small, layout.status, { color: colors.ink }]}>{status}</Text>
          <ActivityIndicator accessibilityLabel={installing ? 'APK installation' : 'APK verification'} color={colors.highlight} />
        </View>
      ) : <Notice message={status} error={phase === 'result' && !['success', 'cancelled'].includes(flow?.outcome ?? '')} />)}
      {button && <Button onPress={press} disabled={disabled} icon={button === 'Download' ? 'download' : undefined}>{button}</Button>}
      {(phase === 'confirm' || phase === 'installing') && <Button type="text" onPress={cancel}>Cancel installation</Button>}
    </ScrollView>
  );
}

const layout = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, justifyContent: 'flex-end' },
  barFill: { backgroundColor: '#090D14' },
  back: { height: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  barTitle: { fontSize: 18, fontFamily: fonts.bold, color: '#FFFFFF' },
  content: { gap: 20, paddingTop: 6 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  identityText: { flexShrink: 1, gap: 2 },
  facts: { flexDirection: 'row', paddingVertical: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  factRows: { flexDirection: 'column', paddingHorizontal: 16, gap: 12 },
  column: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 6 },
  value: { flexShrink: 1, fontSize: 21, fontFamily: fonts.bold, fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
  smallValue: { fontSize: 16, letterSpacing: 0 },
  notes: { gap: 8 },
  dock: { flexGrow: 0, maxHeight: '55%' },
  dockContents: { paddingVertical: 14, paddingHorizontal: 20, gap: 14 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  status: { flexShrink: 1 },
  progress: { gap: 10, paddingVertical: 6 },
  progressLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  progressTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
});
