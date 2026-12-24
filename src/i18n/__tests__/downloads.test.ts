import i18n from '../index';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));

describe('download folder translations', () => {
  it.each([
    ['en', 1, '1 download', '1 active', '1 failed'],
    ['en', 2, '2 downloads', '2 active', '2 failed'],
    ['es', 1, '1 descarga', '1 activa', '1 fallida'],
    ['es', 2, '2 descargas', '2 activas', '2 fallidas'],
  ])('renders counts in %s for %i downloads', (language, count, downloads, active, failed) => {
    const translate = i18n.getFixedT(language);
    expect(translate('downloadCount', { count })).toBe(downloads);
    expect(translate('activeDownloadCount', { count })).toBe(active);
    expect(translate('failedDownloadCount', { count })).toBe(failed);
  });
});
