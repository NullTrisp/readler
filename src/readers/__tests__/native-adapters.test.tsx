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
jest.mock('react-native-pdf', () => 'pdf');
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
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" rtl={false} initialLocator={{ kind: 'epubCfi', cfi: 'start', percent: 0 }} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} onMetadata={onMetadata} />); });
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
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" rtl={false} initialLocator={null} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} />); });
  const reader = renderer.root.findByType(component('epub'));
  await act(async () => { reader.props.onSwipeLeft(); });
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});

it('does not navigate beyond EPUB boundaries or before loading finishes', async () => {
  const ref = React.createRef<ReaderHandle>();
  mockStart = true; mockEnd = true;
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" rtl={false} initialLocator={null} onLocation={onLocation} onToggleControls={onToggleControls} />); });
  expect(ref.current!.previous()).toBe(false);
  expect(ref.current!.next()).toBe(false);
  mockLoading = true;
  await act(async () => { renderer.update(<EpubReader ref={ref} uri="file://book" rtl={false} initialLocator={null} onLocation={onLocation} onToggleControls={onToggleControls} />); });
  expect(ref.current!.previous()).toBe(true);
  expect(ref.current!.next()).toBe(true);
  expect(mockGoNext).not.toHaveBeenCalled();
});

it('reverses EPUB previous and next actions for right-to-left reading', async () => {
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<EpubReader ref={ref} uri="file://book" initialLocator={null} rtl onLocation={onLocation} onToggleControls={onToggleControls} />); });
  ref.current!.previous(); ref.current!.next();
  expect(mockGoNext).toHaveBeenCalledTimes(1); expect(mockGoPrevious).toHaveBeenCalledTimes(1);
});

it('reverses PDF previous and next page actions for right-to-left reading', async () => {
  const setPage = jest.fn(); const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<PdfReader ref={ref} uri="file://book" initialLocator={{ kind: 'page', index: 2, total: 4 }} rtl onLocation={onLocation} onToggleControls={onToggleControls} />, { createNodeMock: () => ({ setPage }) }); });
  const pdf = renderer.root.findByType(component('pdf'));
  await act(async () => { pdf.props.onLoadComplete(4); pdf.props.onPageChanged(2, 4); });
  ref.current!.previous(); expect(setPage).toHaveBeenLastCalledWith(3);
  ref.current!.next(); expect(setPage).toHaveBeenLastCalledWith(1);
});

it('restores PDF pages, clamps seeks, reports progress, and stops at boundaries', async () => {
  const setPage = jest.fn();
  const ref = React.createRef<ReaderHandle>();
  await act(async () => { renderer = create(<PdfReader ref={ref} uri="file://book" rtl={false} initialLocator={{ kind: 'page', index: 2, total: 4 }} onLocation={onLocation} onToggleControls={onToggleControls} onNextPageBoundary={onNextPageBoundary} onMetadata={onMetadata} />, { createNodeMock: () => ({ setPage }) }); });
  const pdf = renderer.root.findByType(component('pdf'));
  expect(pdf.props.page).toBe(2);
  expect(ref.current!.next()).toBe(true);
  expect(setPage).not.toHaveBeenCalled();
  await act(async () => { pdf.props.onLoadComplete(4); pdf.props.onPageChanged(2, 4); });
  expect(onMetadata).toHaveBeenCalledWith({ pageCount: 4 });
  expect(onLocation).toHaveBeenCalledWith({ kind: 'page', index: 2, total: 4 }, 0.5);
  expect(ref.current!.previous()).toBe(true);
  expect(setPage).toHaveBeenLastCalledWith(1);
  ref.current!.seek(2);
  expect(setPage).toHaveBeenLastCalledWith(4);
  await act(async () => { pdf.props.onPageChanged(4, 4); });
  expect(ref.current!.next()).toBe(false);
  await act(async () => { pdf.props.onPageChanged(1, 4); });
  expect(ref.current!.previous()).toBe(false);
  await act(async () => {
    pdf.props.onPageChanged(4, 4);
    const container = renderer.root.findByType(component('view'));
    container.props.onTouchStart({ nativeEvent: { pageX: 100, pageY: 200 } });
    container.props.onTouchEnd({ nativeEvent: { pageX: 100, pageY: 120 } });
  });
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});
