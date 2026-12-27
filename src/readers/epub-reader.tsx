import { Reader, useReader } from '@epubjs-react-native/core';
import { useFileSystem } from '@epubjs-react-native/expo-file-system';
import { forwardRef, useImperativeHandle } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import type { ReaderHandle, ReaderProps } from './types';
import { clampProgress, normalizeEpubProgress } from '@/utils/locators';

export const EpubReader = forwardRef<ReaderHandle, ReaderProps>(function EpubReader(
  { uri, initialLocator, rtl, onLocation, onToggleControls, onNextPageBoundary, onMetadata },
  ref,
) {
  const { atEnd, atStart, goNext, goPrevious, goToLocation, getLocations, getMeta, isLoading } = useReader();
  useImperativeHandle(ref, () => ({
    previous: () => {
      if (isLoading || (rtl ? atEnd : atStart)) return isLoading;
      (rtl ? goNext : goPrevious)();
      return true;
    },
    next: () => {
      if (isLoading || (rtl ? atStart : atEnd)) return isLoading;
      (rtl ? goPrevious : goNext)();
      return true;
    },
    seek: (progress) => {
      const locations = getLocations();
      const target = locations[Math.round(clampProgress(progress) * (locations.length - 1))];
      if (target) goToLocation(target);
    },
  }));
  return <View style={styles.container}>
    <Reader src={uri} fileSystem={useFileSystem} flow="paginated" spread="none" enableSwipe
      initialLocation={initialLocator?.kind === 'epubCfi' ? initialLocator.cfi : undefined}
      onReady={() => {
        const meta = getMeta();
        onMetadata?.({ title: meta.title, author: meta.author });
      }}
      onSingleTap={onToggleControls}
      onSwipeLeft={() => { if (atEnd) onNextPageBoundary?.(); }}
      renderLoadingFileComponent={() => <View style={styles.loading}><ActivityIndicator color="#2E7D32" /></View>}
      renderOpeningBookComponent={() => <View style={styles.loading}><ActivityIndicator color="#2E7D32" /></View>}
      onLocationChange={(_total, location, progress) => {
        const normalized = normalizeEpubProgress(progress);
        onLocation({ kind: 'epubCfi', cfi: location.start.cfi, percent: normalized }, normalized);
      }} />
  </View>;
});

const styles = StyleSheet.create({ container: { flex: 1 }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center' } });
