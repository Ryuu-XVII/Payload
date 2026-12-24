import { createContext, useContext, useState, type ComponentProps, type ReactNode } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { Image, Pressable, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from 'react-native';
import { androidRequirement, apkAction, releaseAction, type CatalogApp, type Installed } from './client';

const light = {
  surface: '#F7F9FE', panel: '#EDF1F9', track: '#CDD7EC',
  ink: '#101726', muted: '#49576D', line: '#C4CDDC',
  accent: '#104BD1', onAccent: '#FFFFFF', highlight: '#1249BB',
  tonal: '#DEEAFF', tonalInk: '#123E9F', neutral: '#E4E9F2',
  error: '#8B242F', errorPanel: '#FCE7E9',
};
const dark: typeof light = {
  surface: '#090D14', panel: '#171F2D', track: '#32445D',
  ink: '#F8FAFF', muted: '#C0CADD', line: '#3A465B',
  accent: '#104EDB', onAccent: '#FFFFFF', highlight: '#98CAFF',
  tonal: '#112B53', tonalInk: '#C2DEFF', neutral: '#283140',
  error: '#FFC1C3', errorPanel: '#48252C',
};

export const fonts = { bold: 'Manrope_700Bold', extraBold: 'Manrope_800ExtraBold' };
export type ThemePreference = 'dark' | 'light' | 'device';
export const ThemePreferenceContext = createContext<ThemePreference>('dark');

export function useTheme() {
  const preference = useContext(ThemePreferenceContext);
  const deviceTheme = useColorScheme();
  const isDark = (preference === 'device' ? deviceTheme : preference) !== 'light';
  return { colors: isDark ? dark : light, isDark, preference };
}

type GlyphName = ComponentProps<typeof Feather>['name'] | 'shield-check';

export function Glyph({ name, size, color }: { name: GlyphName; size: number; color: string }) {
  return (
    <View style={[styles.glyph, { width: size, height: size }]} importantForAccessibility="no-hide-descendants">
      <Feather name={name === 'shield-check' ? 'shield' : name} size={size} color={color} allowFontScaling={false} />
      {name === 'shield-check' && <Feather name="check" size={size * 0.5} color={color}
        allowFontScaling={false} style={{ position: 'absolute' }} />}
    </View>
  );
}

export function IconButton({ name, label, onPress, disabled = false, onImage = false }: {
  name: GlyphName; label: string; onPress: () => void; disabled?: boolean; onImage?: boolean;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      android_ripple={{ color: '#819ECC55', borderless: true, radius: 24 }}
      style={[styles.iconButton, onImage && styles.imageButton, disabled && styles.disabled,
        focused && { borderColor: onImage ? '#FFFFFF' : colors.highlight }]}
    >
      <Glyph name={name} size={23} color={onImage ? '#FFFFFF' : name === 'sliders' ? colors.highlight : colors.ink} />
    </Pressable>
  );
}

export function Button({ children, onPress, type = 'filled', disabled = false, label, icon, compact = false }: {
  children: string;
  onPress: () => void;
  type?: 'filled' | 'tonal' | 'neutral' | 'text';
  disabled?: boolean;
  label?: string;
  icon?: GlyphName;
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const backgroundColor = { filled: colors.accent, tonal: colors.tonal, neutral: colors.neutral, text: 'transparent' }[type];
  const color = { filled: colors.onAccent, tonal: colors.tonalInk, neutral: colors.ink, text: colors.highlight }[type];
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label ?? children} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      android_ripple={{ color: '#A9BFE74D', foreground: true }}
      style={({ pressed }) => [styles.button, disabled && styles.disabled, pressed && { opacity: 0.84 }]}
    >
      <View style={[styles.buttonFace, compact && styles.compact, {
        backgroundColor, borderColor: focused ? colors.ink : 'transparent',
      }]}>
        {icon && <Glyph name={icon} size={20} color={color} />}
        <Text style={[styles.label, compact && styles.compactLabel, { color }]}>{children}</Text>
      </View>
    </Pressable>
  );
}

export function AppBar({ title, back, backLabel = 'Back to library', right, branded = false }: {
  title: string; back?: () => void; backLabel?: string; right?: ReactNode; branded?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.center, styles.bar, { backgroundColor: colors.surface }]}>
      {back && <IconButton name="arrow-left" label={backLabel} onPress={back} />}
      {branded && <Image accessible={false} source={require('../assets/logo.png')} style={styles.barLogo} />}
      <Text style={[styles.barTitle, { color: colors.ink }]}>{title}</Text>
      {right}
    </View>
  );
}

export function appIconSource(app: CatalogApp) {
  return { uri: `data:image/png;base64,${app.icon}` };
}

export function Icon({ app, large = false }: { app: CatalogApp; large?: boolean }) {
  const { colors } = useTheme();
  const size = large ? 84 : 52;
  return <Image accessible={false} source={appIconSource(app)}
    style={{ width: size, height: size, borderRadius: large ? 22 : 14, backgroundColor: colors.panel }} />;
}

export function AppRow({ app, installed, downloaded, details, act, busy, showPackage }: {
  app: CatalogApp;
  installed?: Installed | null;
  downloaded: boolean;
  details: () => void;
  act: () => void;
  busy: boolean;
  showPackage?: boolean;
}) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const stacked = width / fontScale < 320;
  const action = apkAction(app, installed, downloaded);
  const update = releaseAction(app, installed) === 'Update';
  const identity = showPackage ? `${app.name}, ${app.packageId}` : app.name;
  const current = installed?.versionName || installed?.versionCode;
  const target = app.compatible?.versionName;
  let description = target ? `Version ${target}` : androidRequirement(app.latest.minSdk);
  if (installed) description = update ? `${current} installed · ${target} available` : `${current} installed`;
  return (
    <View style={[styles.row, stacked && styles.stackedRow, { borderBottomColor: colors.line }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${identity}. ${description}. App details`}
        android_ripple={{ color: colors.track }}
        onPress={details}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.rowDetails, stacked && styles.stackedDetails, {
          backgroundColor: focused ? colors.panel : 'transparent',
        }]}
      >
        <Icon app={app} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: colors.ink }]}>{app.name}</Text>
          {showPackage && <Text style={[styles.small, { color: colors.muted }]}>{app.packageId}</Text>}
          <Text style={[styles.small, { color: update ? colors.tonalInk : colors.muted }]}>{description}</Text>
        </View>
      </Pressable>
      {action && <View style={stacked && styles.stackedButton}>
        <Button compact label={`${action} ${identity}`} onPress={act} disabled={busy && action !== 'Open'}
          type={update ? 'filled' : action === 'Open' ? 'neutral' : 'tonal'}>{action}</Button>
      </View>}
    </View>
  );
}

export function Notice({ message, error = false }: { message: string; error?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: error ? colors.errorPanel : colors.panel }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.body, { color: error ? colors.error : colors.ink }]}>{message}</Text>
    </View>
  );
}

export function Skeleton() {
  const { colors } = useTheme();
  return <View accessible accessibilityLabel="Loading library" accessibilityState={{ busy: true }} style={{ paddingTop: 8 }}>
    {[0, 1, 2].map(index => <View key={index} style={[styles.row, { borderBottomColor: colors.line }]}>
      <View style={[styles.bone, { width: 50, height: 50, borderRadius: 13, backgroundColor: colors.track }]} />
      <View style={{ flex: 1, gap: 9 }}>
        <View style={[styles.bone, { width: '72%', backgroundColor: colors.track }]} />
        <View style={[styles.bone, { width: '47%', backgroundColor: colors.panel }]} />
      </View>
      <View style={[styles.bone, { height: 36, width: 72, borderRadius: 18, backgroundColor: colors.panel }]} />
    </View>)}
  </View>;
}

export const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 28, flexGrow: 1 },
  bar: { minHeight: 68, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4 },
  barLogo: { width: 38, height: 38, borderRadius: 10, marginHorizontal: 8 },
  barTitle: { fontSize: 22, fontFamily: fonts.extraBold, flex: 1, paddingVertical: 7, letterSpacing: -0.6 },
  glyph: { alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, borderWidth: 2, borderColor: 'transparent' },
  imageButton: { backgroundColor: '#080D18C9', borderWidth: 1, borderColor: '#FFFFFF42' },
  disabled: { opacity: 0.52 },
  button: { minHeight: 48, maxWidth: '100%', borderRadius: 40, justifyContent: 'center', overflow: 'hidden' },
  buttonFace: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 40, paddingHorizontal: 18, paddingVertical: 8, borderWidth: 2 },
  compact: { minWidth: 100, minHeight: 36, paddingVertical: 4, paddingHorizontal: 13 },
  label: { flexShrink: 1, fontSize: 16, fontFamily: fonts.extraBold, textAlign: 'center' },
  compactLabel: { fontSize: 14, fontFamily: fonts.bold },
  title: { fontSize: 33, fontFamily: fonts.extraBold, letterSpacing: -1 },
  sectionTitle: { fontSize: 24, fontFamily: fonts.extraBold, letterSpacing: -0.6 },
  row: { minHeight: 77, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  rowDetails: { flex: 1, minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, overflow: 'hidden' },
  stackedRow: { flexDirection: 'column', gap: 0 },
  stackedDetails: { width: '100%', flex: 0, flexShrink: 0 },
  stackedButton: { alignSelf: 'flex-end', marginBottom: 10 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 18, fontFamily: fonts.extraBold, letterSpacing: -0.3 },
  body: { fontSize: 16, lineHeight: 24 },
  small: { fontSize: 14, lineHeight: 20 },
  notice: { paddingHorizontal: 15, paddingVertical: 12, borderRadius: 14 },
  bone: { height: 10, borderRadius: 5 },
});
