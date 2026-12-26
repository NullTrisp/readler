import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { EpubReader } from '../epub-reader.web';

const mockEpub = jest.fn();
const mockRenditionHandlers = new Map<string, (...args: unknown[]) => void>();
const mockRendition = {
  on: jest.fn((name: string, handler: (...args: unknown[]) => void) => { mockRenditionHandlers.set(name, handler); }),
  display: jest.fn().mockResolvedValue(undefined),
  destroy: jest.fn(),
};

jest.mock('epubjs', () => ({ __esModule: true, default: (...args: unknown[]) => mockEpub(...args) }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', Text: 'text', View: 'view',
  Platform: { OS: 'web', select: (values: Record<string, unknown>) => values.web ?? values.default ?? values.native },
  StyleSheet: { create: (styles: unknown) => styles },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
}));

const component = (name: string) => name as unknown as React.ElementType;
const onLocation = jest.fn();
const onMetadata = jest.fn();
const onToggleControls = jest.fn();
const onNextPageBoundary = jest.fn();
const originalFetch = globalThis.fetch;
let renderer: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  mockRenditionHandlers.clear();
  const loadedBook = {
    ready: Promise.resolve(),
    locations: { generate: jest.fn().mockResolvedValue(undefined), percentageFromCfi: () => 1, cfiFromPercentage: () => 'end' },
    loaded: { metadata: Promise.resolve({ title: 'Book', creator: 'Reader' }) },
    renderTo: jest.fn(() => mockRendition),
    destroy: jest.fn(),
  };
  mockEpub.mockReturnValue(loadedBook);
  globalThis.fetch = jest.fn().mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(0) }) as typeof fetch;
});

afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  globalThis.fetch = originalFetch;
});

it('attaches one swipe listener to each EPUB view and opens the next book at the end', async () => {
  await act(async () => {
    renderer = create(<EpubReader
      uri="book.epub"
      initialLocator={null}
      onLocation={onLocation}
      onMetadata={onMetadata}
      onToggleControls={onToggleControls}
      onNextPageBoundary={onNextPageBoundary}
    />, { createNodeMock: (element) => element.type === 'div' ? {} : null });
    for (let attempt = 0; attempt < 10 && !mockRenditionHandlers.has('rendered'); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });

  expect(mockRenditionHandlers.has('rendered')).toBe(true);
  const contentDocument = {
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  } as unknown as Document;
  const listeners = new Map<string, EventListenerOrEventListenerObject>();
  (contentDocument.addEventListener as jest.Mock).mockImplementation((name: string, listener: EventListenerOrEventListenerObject) => {
    listeners.set(name, listener);
  });
  mockRenditionHandlers.get('relocated')?.({ atStart: false, atEnd: true, start: { cfi: 'end' } });
  const rendered = mockRenditionHandlers.get('rendered')!;
  rendered(null, { contents: { document: contentDocument } });
  rendered(null, { contents: { document: contentDocument } });
  const fire = (name: string, x: number, y: number) => {
    const handler = listeners.get(name) as (event: TouchEvent) => void;
    handler({ changedTouches: [{ screenX: x, screenY: y }] } as unknown as TouchEvent);
  };
  fire('touchstart', 180, 90);
  fire('touchend', 100, 90);

  expect(mockEpub).toHaveBeenCalledTimes(1);
  expect(onMetadata).toHaveBeenCalledWith({ title: 'Book', author: 'Reader' });
  expect(contentDocument.addEventListener).toHaveBeenCalledTimes(2);
  expect(onNextPageBoundary).toHaveBeenCalledTimes(1);
});
