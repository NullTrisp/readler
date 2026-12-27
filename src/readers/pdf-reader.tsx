import { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { PdfView, type PdfViewRef } from 'react-native-pdf-jsi';

import type { ReaderHandle, ReaderProps } from './types';
import { pageFromProgress } from '@/utils/locators';

export const PdfReader = forwardRef<ReaderHandle, ReaderProps>(function PdfReader(
  { uri, initialLocator, onLocation, onToggleControls, onNextPageBoundary, onMetadata },
  ref,
) {
  const pdf = useRef<PdfViewRef>(null);
  const current = useRef(initialLocator?.kind === 'page' ? initialLocator.index : 1);
  const total = useRef(initialLocator?.kind === 'page' ? initialLocator.total ?? 1 : 1);
  const ready = useRef(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  useImperativeHandle(ref, () => ({
    previous: () => {
      if (!ready.current || current.current <= 1) return !ready.current;
      pdf.current?.goToPage(current.current - 2, { animated: false });
      return true;
    },
    next: () => {
      if (!ready.current || current.current >= total.current) return !ready.current;
      pdf.current?.goToPage(current.current, { animated: false });
      return true;
    },
    seek: (progress) => pdf.current?.goToPage(pageFromProgress(progress, total.current) - 1, { animated: false }),
  }));
  return <View style={styles.container}
    onTouchStart={(event) => { touchStart.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }; }}
    onTouchEnd={(event) => {
      const start = touchStart.current;
      touchStart.current = null;
      if (!start) return;
      const dx = event.nativeEvent.pageX - start.x;
      const dy = event.nativeEvent.pageY - start.y;
      if (Math.abs(dy) > 48 && Math.abs(dy) > Math.abs(dx)) {
        if (dy < 0 && ready.current && current.current >= total.current) onNextPageBoundary?.();
        return;
      }
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
        if (!ready.current) return;
        if (dx < 0) {
          if (current.current >= total.current) onNextPageBoundary?.();
          else pdf.current?.goToPage(current.current, { animated: false });
        } else if (current.current > 1) {
          pdf.current?.goToPage(current.current - 2, { animated: false });
        }
        return;
      }
      onToggleControls();
    }}>
    <PdfView ref={pdf} source={{ uri }} initialPage={Math.max(0, (initialLocator?.kind === 'page' ? initialLocator.index : 1) - 1)}
      style={styles.pdf} horizontal scrollEnabled={false} enablePaging={false} enableDoubleTapZoom
      onLoad={({ pageCount }) => {
        ready.current = true;
        total.current = pageCount;
        current.current = Math.max(1, Math.min(current.current, pageCount));
        onMetadata?.({ pageCount });
        onLocation({ kind: 'page', index: current.current, total: pageCount }, current.current / pageCount);
      }}
      onPageChange={({ page, pageCount }) => {
        current.current = page + 1;
        total.current = pageCount;
        onLocation({ kind: 'page', index: page + 1, total: pageCount }, (page + 1) / pageCount);
      }} />
  </View>;
});

const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: '#111' }, pdf: { flex: 1, backgroundColor: '#111' } });
