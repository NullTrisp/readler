import type { ReaderHandle, ReaderProps } from '../types';
import { attachEpubRenderedDocumentSwipe } from '../epub-reader.web';

const mockUseState = jest.fn();
const mockUseEffect = jest.fn();
const mockUseRef = jest.fn((current: unknown) => ({ current }));
const mockUseImperativeHandle = jest.fn((ref: { current: unknown }, create: () => unknown) => { ref.current = create(); });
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
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', Pressable: 'pressable', Text: 'text', View: 'view',
  Platform: { OS: 'web', select: (values: Record<string, unknown>) => values.web ?? values.default ?? values.native },
  StyleSheet: { create: (styles: unknown) => styles },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));

import { CbzReader } from '../cbz-reader.web';
import { watchEpubForwardSwipe } from '../epub-reader.web';
import { PdfReader } from '../pdf-reader.web';

type Renderable<T> = { render: (props: T, ref: { current: ReaderHandle | null }) => { props: Record<string, (...args: unknown[]) => void> } };
const cbzRender = (CbzReader as unknown as Renderable<ReaderProps & { itemId: string; rtl: boolean }>).render;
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

it('moves between web CBZ pages and keeps taps available', () => {
  prepareState([['one.jpg', 'two.jpg'], 0, 1, null]);
  const onLocation = jest.fn();
  const onToggleControls = jest.fn();
  const tree = cbzRender({
    uri: 'book.cbz', initialLocator: null, itemId: 'one', rtl: false,
    onLocation, onToggleControls,
  }, { current: null });

  tree.props.onTouchStart({ nativeEvent: { touches: [{ pageX: 120 }] } });
  tree.props.onTouchEnd({ nativeEvent: { changedTouches: [{ pageX: 50 }] } });
  tree.props.onPress();
  tree.props.onTouchStart({ nativeEvent: { touches: [{ pageX: 100 }] } });
  tree.props.onTouchEnd({ nativeEvent: { changedTouches: [{ pageX: 90 }] } });
  tree.props.onPress();

  expect(onLocation).toHaveBeenCalledWith({ kind: 'page', index: 2, total: 2 }, 1);
  expect(onToggleControls).toHaveBeenCalledTimes(1);
});

it('opens the next PDF book on an upward swipe past the last web page', () => {
  prepareState([4, 4, false, null]);
  const onNextPageBoundary = jest.fn();
  const onToggleControls = jest.fn();
  const tree = pdfRender({
    uri: 'book.pdf', initialLocator: null,
    rtl: false,
    onLocation: jest.fn(), onToggleControls, onNextPageBoundary,
  }, { current: null });

  tree.props.onTouchStart({ nativeEvent: { touches: [{ pageX: 100, pageY: 220 }] } });
  tree.props.onTouchEnd({ nativeEvent: { changedTouches: [{ pageX: 105, pageY: 140 }] } });
  tree.props.onPress();

  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
  expect(onToggleControls).not.toHaveBeenCalled();
});

it('does not open the next PDF book before its last web page', () => {
  prepareState([2, 4, false, null]);
  const onNextPageBoundary = jest.fn();
  const tree = pdfRender({
    uri: 'book.pdf', initialLocator: null,
    rtl: false,
    onLocation: jest.fn(), onToggleControls: jest.fn(), onNextPageBoundary,
  }, { current: null });

  tree.props.onTouchStart({ nativeEvent: { touches: [{ pageX: 100, pageY: 220 }] } });
  tree.props.onTouchEnd({ nativeEvent: { changedTouches: [{ pageX: 100, pageY: 140 }] } });

  expect(onNextPageBoundary).not.toHaveBeenCalled();
});

it('opens the next EPUB book only for a forward horizontal swipe at the end', () => {
  const handlers = new Map<string, EventListenerOrEventListenerObject>();
  const document = {
    addEventListener: jest.fn((name: string, listener: EventListenerOrEventListenerObject) => handlers.set(name, listener)),
    removeEventListener: jest.fn(),
  } as unknown as Document;
  let atEnd = true;
  const onForwardSwipe = jest.fn();
  const attachedDocuments = new WeakSet<Document>();
  const view = { contents: { document } };
  expect(attachEpubRenderedDocumentSwipe(view, attachedDocuments, () => atEnd, onForwardSwipe)).toBe(true);
  expect(attachEpubRenderedDocumentSwipe(view, attachedDocuments, () => atEnd, onForwardSwipe)).toBe(false);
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

  expect(onForwardSwipe).toHaveBeenCalledTimes(1);
  expect(document.addEventListener).toHaveBeenCalledTimes(2);
});
