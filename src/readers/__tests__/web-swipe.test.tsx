import type { ReaderHandle, ReaderProps } from '../types';
import { watchEpubForwardSwipe } from '../epub-reader.web';

const mockUseState = jest.fn();
const mockUseEffect = jest.fn();
const mockUseRef = jest.fn((current: unknown) => ({ current }));
const mockUseImperativeHandle = jest.fn((ref: { current: unknown }, create: () => unknown) => { ref.current = create(); });
const mockEpub = jest.fn();
let stateValues: unknown[] = [];
let stateIndex = 0;

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  forwardRef: (render: unknown) => ({ render }),
  useEffect: (...args: unknown[]) => mockUseEffect(...args),
  useImperativeHandle: (ref: { current: unknown }, create: () => unknown) => mockUseImperativeHandle(ref, create),
  useMemo: (factory: () => unknown) => factory(),
  useRef: (current: unknown) => mockUseRef(current),
  useState: () => mockUseState(),
}));

jest.mock('expo-image', () => ({ Image: 'image' }));
jest.mock('epubjs', () => ({ __esModule: true, default: (...args: unknown[]) => mockEpub(...args) }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', Pressable: 'pressable', Text: 'text', View: 'view',
  Platform: { OS: 'web', select: (values: Record<string, unknown>) => values.web ?? values.default ?? values.native },
  StyleSheet: { create: (styles: unknown) => styles },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));

import { CbzReader } from '../cbz-reader.web';
import { EpubReader } from '../epub-reader.web';
import { PdfReader } from '../pdf-reader.web';

type Renderable<T> = { render: (props: T, ref: { current: ReaderHandle | null }) => { props: Record<string, (...args: unknown[]) => void> } };
const cbzRender = (CbzReader as unknown as Renderable<ReaderProps & { itemId: string; rtl: boolean }>).render;
const epubRender = (EpubReader as unknown as Renderable<ReaderProps>).render;
const pdfRender = (PdfReader as unknown as Renderable<ReaderProps>).render;

function prepareState(values: unknown[]) {
  stateValues = values;
  stateIndex = 0;
  mockUseState.mockImplementation(() => [stateValues[stateIndex++], jest.fn()]);
  mockUseRef.mockImplementation((current: unknown) => ({ current }));
}

beforeEach(() => {
  mockUseEffect.mockReset();
  mockUseImperativeHandle.mockClear();
  mockUseRef.mockClear();
});

it('opens the next CBZ book on a forward swipe past the last web page', () => {
  prepareState([['one.jpg', 'two.jpg'], 1, 1, null]);
  const onNextPageBoundary = jest.fn();
  const onToggleControls = jest.fn();
  const tree = cbzRender({
    uri: 'book.cbz', initialLocator: null, itemId: 'one', rtl: false,
    onLocation: jest.fn(), onToggleControls, onNextPageBoundary,
  }, { current: null });

  tree.props.onTouchStart({ nativeEvent: { touches: [{ pageX: 120 }] } });
  tree.props.onTouchEnd({ nativeEvent: { changedTouches: [{ pageX: 50 }] } });
  tree.props.onPress();

  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
  expect(onToggleControls).not.toHaveBeenCalled();
});

it('opens the next PDF book on an upward swipe past the last web page', () => {
  prepareState([4, 4, false, null]);
  const onNextPageBoundary = jest.fn();
  const onToggleControls = jest.fn();
  const tree = pdfRender({
    uri: 'book.pdf', initialLocator: null,
    onLocation: jest.fn(), onToggleControls, onNextPageBoundary,
  }, { current: null });

  tree.props.onTouchStart({ nativeEvent: { touches: [{ pageX: 100, pageY: 220 }] } });
  tree.props.onTouchEnd({ nativeEvent: { changedTouches: [{ pageX: 105, pageY: 140 }] } });
  tree.props.onPress();

  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
  expect(onToggleControls).not.toHaveBeenCalled();
});

it('opens the next EPUB book only for a forward horizontal swipe at the end', () => {
  const handlers = new Map<string, EventListenerOrEventListenerObject>();
  const document = {
    addEventListener: jest.fn((name: string, listener: EventListenerOrEventListenerObject) => handlers.set(name, listener)),
    removeEventListener: jest.fn(),
  } as unknown as Document;
  let atEnd = true;
  const onForwardSwipe = jest.fn();
  const cleanup = watchEpubForwardSwipe(document, () => atEnd, onForwardSwipe);
  const fire = (name: string, x: number, y: number) => {
    const handler = handlers.get(name) as (event: TouchEvent) => void;
    handler({ changedTouches: [{ screenX: x, screenY: y }] } as unknown as TouchEvent);
  };

  fire('touchstart', 180, 90);
  fire('touchend', 100, 92);
  atEnd = false;
  fire('touchstart', 180, 90);
  fire('touchend', 100, 90);
  atEnd = true;
  fire('touchstart', 100, 180);
  fire('touchend', 92, 100);
  cleanup();

  expect(onForwardSwipe).toHaveBeenCalledTimes(1);
  expect(document.removeEventListener).toHaveBeenCalledTimes(2);
});

it('attaches one EPUB swipe listener per rendered document and uses the latest boundary state', async () => {
  prepareState([true, null]);
  const effectCallbacks: Array<() => (() => void) | void> = [];
  mockUseEffect.mockImplementation((callback: () => (() => void) | void) => { effectCallbacks.push(callback); });
  let refIndex = 0;
  mockUseRef.mockImplementation((current: unknown) => ({ current: refIndex++ === 0 ? {} : current }));
  const onNextPageBoundary = jest.fn();
  const handlers = new Map<string, EventListenerOrEventListenerObject>();
  const contentDocument = {
    addEventListener: jest.fn((name: string, listener: EventListenerOrEventListenerObject) => handlers.set(name, listener)),
    removeEventListener: jest.fn(),
  } as unknown as Document;
  const renditionHandlers = new Map<string, (...args: unknown[]) => void>();
  const rendition = {
    on: jest.fn((name: string, listener: (...args: unknown[]) => void) => renditionHandlers.set(name, listener)),
    display: jest.fn().mockResolvedValue(undefined),
    destroy: jest.fn(),
  };
  const loadedBook = {
    ready: Promise.resolve(),
    locations: { generate: jest.fn().mockResolvedValue(undefined), percentageFromCfi: () => 1, cfiFromPercentage: () => 'end' },
    loaded: { metadata: Promise.resolve({ title: 'Book', creator: 'Reader' }) },
    renderTo: jest.fn(() => rendition),
    destroy: jest.fn(),
  };
  mockEpub.mockReturnValue(loadedBook);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = jest.fn().mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(0) }) as typeof fetch;
  epubRender({
    uri: 'book.epub', initialLocator: null, onLocation: jest.fn(), onToggleControls: jest.fn(), onNextPageBoundary,
  }, { current: null });

  const cleanup = effectCallbacks[1]();
  for (let attempt = 0; attempt < 10 && !renditionHandlers.has('rendered'); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(mockEpub).toHaveBeenCalledTimes(1);
  expect(renditionHandlers.has('rendered')).toBe(true);
  renditionHandlers.get('relocated')?.({ atStart: false, atEnd: true, start: { cfi: 'end' } });
  const rendered = renditionHandlers.get('rendered')!;
  rendered(null, { contents: { document: contentDocument } });
  rendered(null, { contents: { document: contentDocument } });
  const fire = (name: string, x: number, y: number) => {
    const handler = handlers.get(name) as (event: TouchEvent) => void;
    handler({ changedTouches: [{ screenX: x, screenY: y }] } as unknown as TouchEvent);
  };
  fire('touchstart', 180, 90);
  fire('touchend', 100, 90);
  cleanup?.();

  expect(contentDocument.addEventListener).toHaveBeenCalledTimes(2);
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
  expect(rendition.destroy).toHaveBeenCalledTimes(1);
  globalThis.fetch = originalFetch;
});
