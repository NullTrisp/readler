import type { ReaderHandle, ReaderProps } from '../types';

const mockUseState = jest.fn();
const mockUseEffect = jest.fn();
const mockUseMemo = jest.fn((factory: () => unknown) => factory());
const mockUseCallback = jest.fn((callback: unknown) => callback);
const mockUseImperativeHandle = jest.fn((ref: { current: unknown }, create: () => unknown) => {
  ref.current = create();
});
const mockGestureBuilders: Record<string, jest.Mock>[] = [];
const mockScheduleOnRN = jest.fn((callback: (...args: unknown[]) => void, ...args: unknown[]) => callback(...args));
const mockEffectCallbacks: (() => (() => void) | void)[] = [];
const mockDirectoryEntries = new Map<string, unknown[]>();
const mockExistingDirectories = new Set<string>();

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  forwardRef: (render: unknown) => ({ render }),
  memo: (component: unknown) => component,
  useState: (...args: unknown[]) => mockUseState(...args),
  useEffect: (...args: unknown[]) => mockUseEffect(...args),
  useMemo: (factory: () => unknown) => mockUseMemo(factory),
  useCallback: (callback: unknown) => mockUseCallback(callback),
  useImperativeHandle: (ref: { current: unknown }, create: () => unknown) => mockUseImperativeHandle(ref, create),
}));

jest.mock('expo-file-system', () => ({
  Directory: class Directory {
    uri: string;
    name: string;

    constructor(...parts: string[]) {
      this.uri = parts.join('/');
      this.name = parts.at(-1) ?? '';
    }

    get exists() { return mockExistingDirectories.has(this.uri); }
    create() { mockExistingDirectories.add(this.uri); }
    list() { return mockDirectoryEntries.get(this.uri) ?? []; }
    delete() {
      mockExistingDirectories.delete(this.uri);
      mockDirectoryEntries.delete(this.uri);
    }
  },
  Paths: { cache: 'cache', availableDiskSpace: 1024 * 1024 * 1024 },
}));

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Platform: {
    OS: 'ios',
    select: (specifics: Record<string, unknown>) => specifics.ios ?? specifics.native ?? specifics.default,
  },
  StyleSheet: { create: (styles: unknown) => styles },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  View: 'View',
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));

jest.mock('react-native-gesture-handler', () => {
  const createGesture = () => {
    const builder: Record<string, jest.Mock> = {};
    for (const method of ['onBegin', 'onUpdate', 'onEnd', 'onFinalize', 'enabled', 'maxPointers', 'activeOffsetX', 'failOffsetY', 'maxDistance', 'numberOfTaps']) {
      builder[method] = jest.fn((...args: unknown[]) => {
        if (['onBegin', 'onUpdate', 'onEnd', 'onFinalize'].includes(method)) builder[`handler:${method}`] = args[0] as jest.Mock;
        return builder;
      });
    }
    mockGestureBuilders.push(builder);
    return builder;
  };
  return {
    Gesture: {
      Pinch: createGesture,
      Pan: createGesture,
      Tap: createGesture,
      Simultaneous: (...gestures: unknown[]) => ({ gestures }),
      Exclusive: (...gestures: unknown[]) => ({ gestures }),
    },
    GestureDetector: 'GestureDetector',
  };
});

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useAnimatedStyle: (factory: () => unknown) => factory(),
  useSharedValue: (value: unknown) => ({ value }),
  withTiming: (value: unknown) => value,
}));

jest.mock('react-native-worklets', () => ({ scheduleOnRN: mockScheduleOnRN }));
jest.mock('react-native-zip-archive', () => ({ getUncompressedSize: jest.fn(), isPasswordProtected: jest.fn(), unzip: jest.fn() }));
jest.mock('expo-image', () => ({ Image: 'Image' }));

type RenderableReader = { render: (props: ReaderProps & { itemId: string; rtl: boolean }, ref: { current: ReaderHandle | null }) => unknown };
const { CbzReader: renderReader } = jest.requireActual('../cbz-reader') as { CbzReader: RenderableReader };

function renderWithState(values: unknown[], props: Partial<ReaderProps> = {}) {
  let stateIndex = 0;
  const setters: jest.Mock[] = [];
  mockUseState.mockImplementation(() => {
    const setter = jest.fn();
    setters.push(setter);
    return [values[stateIndex++], setter];
  });
  const ref: { current: ReaderHandle | null } = { current: null };
  const onLocation = jest.fn();
  const onToggleControls = jest.fn();
  const onMetadata = jest.fn();
  const tree = renderReader.render({
    uri: 'file:///book.cbz',
    initialLocator: null,
    itemId: 'book-1',
    rtl: false,
    onLocation,
    onToggleControls,
    onMetadata,
    ...props,
  } as ReaderProps & { itemId: string; rtl: boolean }, ref);
  return { tree, ref, onLocation, onToggleControls, onMetadata, setters };
}

beforeEach(() => {
  mockUseState.mockReset();
  mockUseEffect.mockReset();
  mockUseMemo.mockClear();
  mockUseCallback.mockClear();
  mockUseImperativeHandle.mockClear();
  mockScheduleOnRN.mockClear();
  mockGestureBuilders.length = 0;
  mockEffectCallbacks.length = 0;
  mockDirectoryEntries.clear();
  mockExistingDirectories.clear();
  mockUseEffect.mockImplementation((effect: () => (() => void) | void) => mockEffectCallbacks.push(effect));
});

it('keeps the CBZ reader in its loading state until pages are available', () => {
  const { tree } = renderWithState([[], null, 0]);
  expect(tree).toMatchObject({ type: 'View', props: { children: { type: 'ActivityIndicator' } } });
});

it('extracts nested image pages, reads ComicInfo, and clears the cache on cleanup', async () => {
  const { setters, onMetadata } = renderWithState([[], null, 0]);
  const rootUri = 'cache/cbz/book-1';
  const nestedUri = `${rootUri}/Pages`;
  const DirectoryMock = (jest.requireMock('expo-file-system') as { Directory: new (...parts: string[]) => { uri: string; name: string; list(): unknown[] } }).Directory;
  const nestedDirectory = new DirectoryMock('cache', 'cbz', 'book-1', 'Pages');
  mockDirectoryEntries.set(rootUri, [
    { name: 'ComicInfo.xml', text: async () => '<ComicInfo><Title>Test comic</Title></ComicInfo>' },
    nestedDirectory,
    { name: 'notes.txt', uri: `${rootUri}/notes.txt` },
  ]);
  mockDirectoryEntries.set(nestedUri, [
    { name: 'page10.jpg', uri: `${nestedUri}/page10.jpg` },
    { name: 'page2.jpg', uri: `${nestedUri}/page2.jpg` },
    { name: 'cover.webp', uri: `${nestedUri}/cover.webp` },
  ]);

  const zip = jest.requireMock('react-native-zip-archive') as {
    isPasswordProtected: jest.Mock;
    getUncompressedSize: jest.Mock;
    unzip: jest.Mock;
  };
  zip.isPasswordProtected.mockResolvedValue(false);
  zip.getUncompressedSize.mockResolvedValue(1024);
  zip.unzip.mockResolvedValue(undefined);

  const cleanup = mockEffectCallbacks[0]();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(zip.isPasswordProtected).toHaveBeenCalledWith('/book.cbz');
  expect(setters[0]).toHaveBeenCalledWith([
    `${nestedUri}/cover.webp`,
    `${nestedUri}/page2.jpg`,
    `${nestedUri}/page10.jpg`,
  ]);
  expect(onMetadata).toHaveBeenCalledWith(expect.objectContaining({ pageCount: 3, title: 'Test comic' }));
  expect(mockExistingDirectories.has(rootUri)).toBe(true);

  cleanup?.();
  expect(mockExistingDirectories.has(rootUri)).toBe(false);
});

it('reports a protected archive through the reader error state', async () => {
  const { setters } = renderWithState([[], null, 0]);
  const zip = jest.requireMock('react-native-zip-archive') as { isPasswordProtected: jest.Mock };
  zip.isPasswordProtected.mockResolvedValue(true);

  mockEffectCallbacks[0]();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(setters[1]).toHaveBeenCalledWith('Password-protected CBZ files are not supported.');
  expect(renderWithState([[], 'Password-protected', 0]).tree).toMatchObject({ type: 'View' });
});

it('moves through pages, seeks by progress, and blocks navigation at the ends', () => {
  const { ref, onLocation } = renderWithState([['one.jpg', 'two.jpg', 'three.jpg'], null, 0]);

  expect(ref.current?.previous()).toBe(false);
  expect(ref.current?.next()).toBe(true);
  expect(onLocation).toHaveBeenCalledWith({ kind: 'page', index: 2, total: 3 }, 2 / 3);

  const middlePage = renderWithState([['one.jpg', 'two.jpg', 'three.jpg'], null, 1]);
  expect(middlePage.ref.current?.previous()).toBe(true);
  expect(middlePage.ref.current?.next()).toBe(true);
  expect(middlePage.onLocation.mock.calls).toEqual([
    [{ kind: 'page', index: 1, total: 3 }, 1 / 3],
    [{ kind: 'page', index: 3, total: 3 }, 1],
  ]);

  const lastPage = renderWithState([['one.jpg', 'two.jpg', 'three.jpg'], null, 2]);
  expect(lastPage.ref.current?.next()).toBe(false);

  const seek = renderWithState([['one.jpg', 'two.jpg', 'three.jpg'], null, 0]);
  seek.ref.current?.seek(0.5);
  expect(seek.onLocation).toHaveBeenCalledWith({ kind: 'page', index: 2, total: 3 }, 2 / 3);
});

it('wires a horizontal swipe to page navigation and a tap to reader controls', () => {
  jest.useFakeTimers();
  const { tree, onLocation, onToggleControls } = renderWithState([['one.jpg', 'two.jpg'], null, 0]);
  const pageElement = (tree as { props: { children: { type: (props: Record<string, unknown>) => unknown; props: Record<string, unknown> } } }).props.children;
  const zoomableTree = pageElement.type(pageElement.props) as { props: { children: unknown; gesture: unknown } };

  const swipe = mockGestureBuilders.find((builder) => builder.maxPointers.mock.calls.length > 0);
  const tap = mockGestureBuilders.find((builder) => builder.maxDistance.mock.calls.length > 0);
  expect(swipe?.['handler:onEnd']).toBeDefined();
  expect(tap?.['handler:onEnd']).toBeDefined();

  swipe?.['handler:onEnd']({ translationX: -80, velocityX: -100 });
  swipe?.['handler:onEnd']({ translationX: 30, velocityX: 200 });
  swipe?.['handler:onEnd']({ translationX: 80, velocityX: 100 });
  tap?.['handler:onEnd']({ x: 100, y: 200 }, true);
  jest.advanceTimersByTime(300);

  expect(onLocation).toHaveBeenCalledWith({ kind: 'page', index: 2, total: 2 }, 1);
  expect(onToggleControls).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
  expect(zoomableTree.props.children).toBeDefined();
});

it('opens the next book when swiping forward past the last CBZ page', () => {
  const onNextPageBoundary = jest.fn();
  const { tree } = renderWithState([['one.jpg', 'two.jpg'], null, 1], { onNextPageBoundary });
  const pageElement = (tree as { props: { children: { type: (props: Record<string, unknown>) => unknown; props: Record<string, unknown> } } }).props.children;
  pageElement.type(pageElement.props);

  const swipe = mockGestureBuilders.find((builder) => builder.maxPointers.mock.calls.length > 0);
  swipe?.['handler:onEnd']({ translationX: -80, velocityX: -100 });

  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});

it('runs pinch, pan, and double-tap gesture handlers', () => {
  const { tree } = renderWithState([['one.jpg'], null, 0]);
  const pageElement = (tree as { props: { children: { type: (props: Record<string, unknown>) => unknown; props: Record<string, unknown> } } }).props.children;
  pageElement.type(pageElement.props);

  const [pinch, pan, , tap] = mockGestureBuilders;
  tap['handler:onEnd']({ x: 100, y: 200 }, true);
  tap['handler:onEnd']({ x: 100, y: 200 }, true);
  pinch['handler:onUpdate']({ scale: 2 });
  pinch['handler:onFinalize']();
  pan['handler:onUpdate']({ translationX: 80, translationY: -40 });
  pan['handler:onFinalize']();

  expect(mockScheduleOnRN).toHaveBeenCalled();
});
