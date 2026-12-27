import type { Book, Location, Rendition } from 'epubjs';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { clampProgress } from '@/utils/locators';
import type { ReaderHandle, ReaderProps } from './types';

export const EpubReader = forwardRef<ReaderHandle, ReaderProps>(function EpubReader(
  { uri, initialLocator, rtl, onLocation, onToggleControls, onNextPageBoundary, onMetadata },
  ref,
) {
  const host = useRef<HTMLElement | null>(null);
  const book = useRef<Book | null>(null);
  const rendition = useRef<Rendition | null>(null);
  const boundary = useRef({ atStart: false, atEnd: false });
  const nextPageBoundary = useRef(onNextPageBoundary);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { nextPageBoundary.current = onNextPageBoundary; }, [onNextPageBoundary]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      if (!host.current) return;
      const [{ default: ePub }, response] = await Promise.all([import('epubjs'), fetch(uri)]);
      const loadedBook = ePub(await response.arrayBuffer());
      book.current = loadedBook;
      await loadedBook.ready;
      await loadedBook.locations.generate(1500);
      const metadata = await loadedBook.loaded.metadata;
      if (!mounted) return;
      onMetadata?.({ title: metadata.title, author: metadata.creator });
      const loadedRendition = loadedBook.renderTo(host.current, { width: '100%', height: '100%', spread: 'none', flow: 'paginated' });
      rendition.current = loadedRendition;
      loadedRendition.on('relocated', (location: Location) => {
        boundary.current = { atStart: location.atStart, atEnd: location.atEnd };
        const cfi = location.start.cfi;
        const percent = clampProgress(loadedBook.locations.percentageFromCfi(cfi));
        onLocation({ kind: 'epubCfi', cfi, percent }, percent);
      });
      const attachedDocuments = new WeakSet<Document>();
      loadedRendition.on('rendered', (_section: unknown, view: { contents: { document: Document } }) => {
        attachEpubRenderedDocumentSwipe(
          view,
          attachedDocuments,
          () => boundary.current.atEnd,
          () => nextPageBoundary.current?.(),
        );
      });
      loadedRendition.on('click', onToggleControls);
      await loadedRendition.display(initialLocator?.kind === 'epubCfi' ? initialLocator.cfi : undefined);
      if (mounted) setLoading(false);
    })().catch((caught) => mounted && setError(caught instanceof Error ? caught.message : String(caught)));
    return () => {
      mounted = false;
      rendition.current?.destroy();
      book.current?.destroy();
      rendition.current = null;
      book.current = null;
    };
  }, [initialLocator, onLocation, onMetadata, onToggleControls, uri]);

  useImperativeHandle(ref, () => ({
    previous: () => {
      if (loading || (rtl ? boundary.current.atEnd : boundary.current.atStart)) return loading;
      void (rtl ? rendition.current?.next() : rendition.current?.prev());
      return true;
    },
    next: () => {
      if (loading || (rtl ? boundary.current.atStart : boundary.current.atEnd)) return loading;
      void (rtl ? rendition.current?.prev() : rendition.current?.next());
      return true;
    },
    seek: (progress) => {
      const cfi = book.current?.locations.cfiFromPercentage(clampProgress(progress));
      if (cfi) void rendition.current?.display(cfi);
    },
  }));

  return <View style={styles.container}>
    <div ref={(node) => { host.current = node; }} style={{ width: '100%', height: '100%', background: '#fff' }} />
    {loading && !error ? <View style={styles.overlay}><ActivityIndicator color="#2E7D32" /></View> : null}
    {error ? <View style={styles.overlay}><Text style={styles.error}>{error}</Text></View> : null}
  </View>;
});

export function watchEpubForwardSwipe(document: Document, isAtEnd: () => boolean, onForwardSwipe: () => void) {
  let touchStart: { x: number; y: number } | null = null;
  const onTouchStart = (event: TouchEvent) => {
    const touch = event.changedTouches[0];
    touchStart = touch ? { x: touch.screenX, y: touch.screenY } : null;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const touch = event.changedTouches[0];
    if (touchStart && touch && touchStart.x - touch.screenX > 48 &&
      Math.abs(touchStart.x - touch.screenX) > Math.abs(touchStart.y - touch.screenY) && isAtEnd()) {
      onForwardSwipe();
    }
    touchStart = null;
  };
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchend', onTouchEnd, { passive: true });
  return () => {
    document.removeEventListener('touchstart', onTouchStart);
    document.removeEventListener('touchend', onTouchEnd);
  };
}

export function attachEpubRenderedDocumentSwipe(
  view: { contents: { document: Document } },
  attachedDocuments: WeakSet<Document>,
  isAtEnd: () => boolean,
  onForwardSwipe: () => void,
) {
  const contentDocument = view.contents.document;
  if (attachedDocuments.has(contentDocument)) return false;
  attachedDocuments.add(contentDocument);
  watchEpubForwardSwipe(contentDocument, isAtEnd, onForwardSwipe);
  return true;
}

const styles = StyleSheet.create({
  container: { flex: 1, position: 'relative' },
  overlay: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', padding: 32 },
  error: { color: '#b91c1c', textAlign: 'center' },
});
