import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { EpubReader } from '../epub-reader';
import { PdfReader } from '../pdf-reader';
import type { ReaderHandle } from '../types';

const mockGoNext = jest.fn();
const mockGoPrevious = jest.fn();
const mockGoToLocation = jest.fn();
let mockLoading = false;
let mockStart = false;
let mockEnd = false;
jest.mock('@epubjs-react-native/core', () => ({ Reader: 'epub', useReader: () => ({
  atStart: mockStart, atEnd: mockEnd, isLoading: mockLoading, goNext: mockGoNext, goPrevious: mockGoPrevious,
  goToLocation: mockGoToLocation, getLocations: () => ['start', 'middle', 'end'], getMeta: () => ({ title: 'Book', author: 'Ada' }),
}) }));
jest.mock('@epubjs-react-native/expo-file-system', () => ({ useFileSystem: jest.fn() }));
jest.mock('react-native-pdf-jsi', () => ({ PdfView: 'pdf-view' }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', View: 'view', StyleSheet: { create: (styles: unknown) => styles },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
}));
const component = (name: string) => name as unknown as React.ElementType;
const onLocation = jest.fn(); const onMetadata = jest.fn(); const onToggleControls = jest.fn(); const onNextPageBoundary = jest.fn();
let renderer: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks(); mockLoading = false; mockStart = false; mockEnd = false;
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

it('restores EPUB position, reports metadata and location, and navigates to a selected location', async () => {
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" initialLocator={{ kind: 'epubCfi', cfi: 'start', percent: 0 }} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} onMetadata={onMetadata} />); });
  const reader = renderer.root.findByType(component('epub'));
  expect(reader.props.initialLocation).toBe('start');
  await act(async () => { reader.props.onReady(); reader.props.onLocationChange(3, { start: { cfi: 'middle' } }, 0.5); reader.props.onSingleTap(); });
  expect(onMetadata).toHaveBeenCalledWith({ title: 'Book', author: 'Ada' });
  expect(onLocation).toHaveBeenCalledWith({ kind: 'epubCfi', cfi: 'middle', percent: 0.5 }, 0.5);
  expect(onToggleControls).toHaveBeenCalledTimes(1);
  await act(async () => { reader.props.onSwipeLeft(); });
  expect(onNextPageBoundary).not.toHaveBeenCalled();
  expect(ref.current!.previous()).toBe(true);
  expect(ref.current!.next()).toBe(true);
  ref.current!.seek(0.7);
  expect(mockGoPrevious).toHaveBeenCalledTimes(1);
  expect(mockGoNext).toHaveBeenCalledTimes(1);
  expect(mockGoToLocation).toHaveBeenCalledWith('middle');
});

it('opens the next book when a forward EPUB swipe reaches the end', async () => {
  const ref = React.createRef<ReaderHandle>();
  mockEnd = true;
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" initialLocator={null} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} />); });
  const reader = renderer.root.findByType(component('epub'));
  await act(async () => { reader.props.onSwipeLeft(); });
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});

it('does not navigate beyond EPUB boundaries or before loading finishes', async () => {
  const ref = React.createRef<ReaderHandle>();
  mockStart = true; mockEnd = true;
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" initialLocator={null} onLocation={onLocation} onToggleControls={onToggleControls} />); });
  expect(ref.current!.previous()).toBe(false);
  expect(ref.current!.next()).toBe(false);
  mockLoading = true;
  await act(async () => { renderer.update(<EpubReader ref={ref} uri="file://book" initialLocator={null} onLocation={onLocation} onToggleControls={onToggleControls} />); });
  expect(ref.current!.previous()).toBe(true);
  expect(ref.current!.next()).toBe(true);
  expect(mockGoNext).not.toHaveBeenCalled();
});

it('restores PDF position, clamps seeks, reports progress, and stops at boundaries', async () => {
  const goToPage = jest.fn();
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<PdfReader ref={ref} uri="file://book" initialLocator={{ kind: 'page', index: 2, total: 4 }} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} onMetadata={onMetadata} />, { createNodeMock: () => ({ goToPage }) }); });
  const pdf = renderer.root.findByType(component('pdf-view'));
  expect(pdf.props.initialPage).toBe(1);
  expect(pdf.props.horizontal).toBe(true);
  expect(pdf.props.scrollEnabled).toBe(false);
  expect(pdf.props.enablePaging).toBe(false);
  expect(ref.current!.next()).toBe(true);
  expect(goToPage).not.toHaveBeenCalled();
  await act(async () => { pdf.props.onLoad({ pageCount: 4 }); pdf.props.onPageChange({ page: 1, pageCount: 4 }); });
  expect(onMetadata).toHaveBeenCalledWith({ pageCount: 4 });
  expect(onLocation).toHaveBeenCalledWith({ kind: 'page', index: 2, total: 4 }, 0.5);
  expect(ref.current!.previous()).toBe(true);
  expect(goToPage).toHaveBeenLastCalledWith(0, { animated: false });
  ref.current!.seek(2);
  expect(goToPage).toHaveBeenLastCalledWith(3, { animated: false });
  await act(async () => { pdf.props.onPageChange({ page: 3, pageCount: 4 }); });
  expect(ref.current!.next()).toBe(false);
  await act(async () => { pdf.props.onPageChange({ page: 0, pageCount: 4 }); });
  expect(ref.current!.previous()).toBe(false);
  await act(async () => {
    pdf.props.onPageChange({ page: 3, pageCount: 4 });
    const container = renderer.root.findByType(component('view'));
    container.props.onTouchStart({ nativeEvent: { pageX: 100, pageY: 200 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 100, pageY: 120 } });
  });
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});

it('moves exactly one PDF page in each horizontal swipe direction', async () => {
  const goToPage = jest.fn();
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<PdfReader ref={ref} uri="file://book" initialLocator={{ kind: 'page', index: 2, total: 4 }} onLocation={onLocation} onToggleControls={onToggleControls} />, { createNodeMock: () => ({ goToPage }) }); });
  const pdf = renderer.root.findByType(component('pdf-view'));
  await act(async () => { pdf.props.onLoad({ pageCount: 4 }); pdf.props.onPageChange({ page: 1, pageCount: 4 }); });
  const container = renderer.root.findByType(component('view'));
  await act(async () => {
    container.props.onTouchStart({ nativeEvent: { pageX: 240, pageY: 300 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 120, pageY: 304 } });
  });
  expect(goToPage).toHaveBeenCalledWith(2, { animated: false });
  expect(onToggleControls).not.toHaveBeenCalled();
  await act(async () => { pdf.props.onPageChange({ page: 2, pageCount: 4 }); });
  await act(async () => {
    container.props.onTouchStart({ nativeEvent: { pageX: 120, pageY: 300 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 240, pageY: 304 } });
  });
  expect(goToPage).toHaveBeenLastCalledWith(1, { animated: false });
});

it('toggles chrome on taps and ignores reverse swipes before load and at page one', async () => {
  const goToPage = jest.fn();
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<PdfReader ref={ref} uri="file://book" initialLocator={{ kind: 'page', index: 2, total: 4 }} onLocation={onLocation} onToggleControls={onToggleControls} />, { createNodeMock: () => ({ goToPage }) }); });
  const pdf = renderer.root.findByType(component('pdf-view'));
  const container = renderer.root.findByType(component('view'));

  await act(async () => { container.props.onTouchEnd({ nativeEvent: { pageX: 100, pageY: 100 } }); });
  await act(async () => {
    container.props.onTouchStart({ nativeEvent: { pageX: 100, pageY: 100 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 112, pageY: 108 } });
  });
  expect(onToggleControls).toHaveBeenCalledTimes(1);

  await act(async () => {
    container.props.onTouchStart({ nativeEvent: { pageX: 100, pageY: 100 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 220, pageY: 104 } });
  });
  expect(goToPage).not.toHaveBeenCalled();

  await act(async () => { pdf.props.onLoad({ pageCount: 4 }); pdf.props.onPageChange({ page: 0, pageCount: 4 }); });
  await act(async () => {
    container.props.onTouchStart({ nativeEvent: { pageX: 100, pageY: 100 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 220, pageY: 104 } });
  });
  expect(goToPage).not.toHaveBeenCalled();
});

it('opens the next book for a forward swipe at the last PDF page', async () => {
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<PdfReader ref={ref} uri="file://book" initialLocator={{ kind: 'page', index: 4, total: 4 }} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} />, { createNodeMock: () => ({ goToPage: jest.fn() }) }); });
  const pdf = renderer.root.findByType(component('pdf-view'));
  const container = renderer.root.findByType(component('view'));
  await act(async () => { pdf.props.onLoad({ pageCount: 4 }); pdf.props.onPageChange({ page: 3, pageCount: 4 }); });

  await act(async () => {
    container.props.onTouchStart({ nativeEvent: { pageX: 240, pageY: 300 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 120, pageY: 304 } });
  });
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});
