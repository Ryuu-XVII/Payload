import MaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { Image, StyleSheet, View, type ImageURISource } from 'react-native';
import type { CatalogApp } from './client';
import { appIconSource, useTheme } from './ui';

type CoverProps = { variant: 'welcome' } | { variant: 'card' | 'detail'; app: CatalogApp };

// Stretch only the blurred outer fifth of each edge, keeping the actual logo at its original proportions.
function IconArtwork({ source, detail }: { source: ImageURISource; detail: boolean }) {
  return (
    <>
      <View style={styles.ambient}>
        <View style={styles.edge}>
          <Image source={source} blurRadius={10} resizeMethod="resize" resizeMode="stretch" fadeDuration={0} style={styles.sample} />
        </View>
        {detail && <View style={styles.edge}>
          <Image source={source} blurRadius={10} resizeMethod="resize" resizeMode="stretch" fadeDuration={0}
            style={[styles.sample, styles.right]} />
        </View>}
      </View>
      <MaskedView style={[styles.artwork, !detail && styles.cardArtwork]} maskElement={
        <LinearGradient
          colors={['transparent', '#000', '#000', detail ? 'transparent' : '#000']}
          locations={[0, 0.16, 0.84, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      }>
        <Image source={source} resizeMethod="resize" resizeMode="contain" fadeDuration={0} style={styles.art} />
      </MaskedView>
    </>
  );
}

export const Cover = memo(function Cover(props: CoverProps) {
  const { colors } = useTheme();
  const detail = props.variant === 'detail';
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants"
      style={[styles.cover, detail && styles.center]}>
      {props.variant === 'welcome' ? (
        <Image source={require('../assets/orbit.png')} resizeMode="cover" fadeDuration={0} style={styles.art} />
      ) : !!props.app.icon && (
        <IconArtwork key={props.app.packageId} source={appIconSource(props.app)} detail={detail} />
      )}
      {!detail ? (
        <LinearGradient
          colors={['#070E1CEB', '#070E1CC4', '#070E1C00']}
          locations={[0, 0.36, 0.7]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <>
          <LinearGradient
            colors={['#05091055', '#05091000', '#05091000', '#05091055']}
            locations={[0, 0.42, 0.58, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['#050910CC', '#05091088', '#05091000', colors.surface + '00', colors.surface + '33', colors.surface]}
            locations={[0, 0.1, 0.26, 0.7, 0.83, 0.995]} style={styles.shade}
          />
        </>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFillObject, backgroundColor: '#101E35', overflow: 'hidden', alignItems: 'flex-end' },
  center: { alignItems: 'center' },
  art: { width: '100%', height: '100%' },
  ambient: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', backgroundColor: '#3064CE' },
  edge: { flex: 1, overflow: 'hidden' },
  sample: { width: '100%', height: '100%', transformOrigin: 'left center', transform: [{ scaleX: 5 }] },
  right: { transformOrigin: 'right center' },
  artwork: { height: '100%', aspectRatio: 1 },
  cardArtwork: { maxWidth: '62%' },
  shade: { ...StyleSheet.absoluteFillObject, bottom: -1 },
});
