import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LibraryItem } from '@/domain/models';
import { materializeLocalItem } from '@/services/local-source';
// The Jest native resolver loads .tsx; the web implementation is tested explicitly.
/* eslint-disable import/no-duplicates */
import { BookCover } from '../book-cover';
import { BookCover as WebBookCover } from '../book-cover.web';
/* eslint-enable import/no-duplicates */

jest.mock('expo-image', () => ({ Image: 'image' }));
jest.mock('react-native-pdf-jsi', () => ({ PdfView: 'pdf-view' }));
jest.mock('@/services/local-source', () => ({ materializeLocalItem: jest.fn() }));
jest.mock('react-native', () => ({
  View: 'view', StyleSheet: { create: (styles: unknown) => styles },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
}));
const placeholder = React.createElement('placeholder');
const item = { id: 'one', format: 'cbz', coverUri: 'file://cover', localUri: 'file://book' } as LibraryItem;
let renderer: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

test.each([['native', BookCover], ['web', WebBookCover]] as const)('%s uses a placeholder after a cover image fails', async (_platform, Cover) => {
  await act(async () => { renderer = create(<Cover item={item} placeholder={placeholder} />); });
  const image = renderer.root.findByType('image');
  expect(image.props.source).toEqual({ uri: 'file://cover' });
  await act(async () => { image.props.onError(); });
  expect(renderer.root.findByType('placeholder' as unknown as React.ElementType)).toBeDefined();
  await act(async () => { renderer.update(<Cover item={{ ...item, coverUri: 'file://new' }} placeholder={placeholder} />); });
  expect(renderer.root.findByType('image').props.source.uri).toBe('file://new');
});

test('renders the first PDF page after materialization and falls back on a rendering error', async () => {
  (materializeLocalItem as jest.Mock).mockResolvedValue('file://materialized');
  await act(async () => { renderer = create(<BookCover item={{ ...item, format: 'pdf' }} placeholder={placeholder} />); });
  const pdf = renderer.root.findByType('pdf-view' as unknown as React.ElementType);
  expect(pdf.props.source).toEqual({ uri: 'file://materialized' });
  expect(pdf.props.initialPage).toBe(0);
  expect(pdf.props.singlePage).toBe(true);
  await act(async () => { pdf.props.onError(); });
  expect(renderer.root.findByType('image').props.source.uri).toBe('file://cover');
});

test('falls back to the image if a PDF cannot be materialized', async () => {
  (materializeLocalItem as jest.Mock).mockRejectedValue(new Error('offline'));
  await act(async () => { renderer = create(<BookCover item={{ ...item, format: 'pdf' }} placeholder={placeholder} />); });
  expect(renderer.root.findByType('image').props.source.uri).toBe('file://cover');
});
