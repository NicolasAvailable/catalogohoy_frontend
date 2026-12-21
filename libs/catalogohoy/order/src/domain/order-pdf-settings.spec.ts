import {
  DEFAULT_ORDER_PDF_SETTINGS,
  normalizeOrderPdfSettings,
} from './order-pdf-settings';

describe('normalizeOrderPdfSettings', () => {
  it('sin nada guardado usa los defaults (todo visible)', () => {
    expect(normalizeOrderPdfSettings(null)).toEqual(DEFAULT_ORDER_PDF_SETTINGS);
    expect(normalizeOrderPdfSettings(undefined)).toEqual(DEFAULT_ORDER_PDF_SETTINGS);
    expect(normalizeOrderPdfSettings('x')).toEqual(DEFAULT_ORDER_PDF_SETTINGS);
  });

  it('respeta lo guardado y completa lo que falta', () => {
    expect(normalizeOrderPdfSettings({ showPhotos: false })).toEqual({
      ...DEFAULT_ORDER_PDF_SETTINGS,
      showPhotos: false,
    });
  });

  it('ignora valores que no son booleanos', () => {
    expect(
      normalizeOrderPdfSettings({ showSku: 'no', showLogo: 0, showNotes: false })
    ).toEqual({ ...DEFAULT_ORDER_PDF_SETTINGS, showNotes: false });
  });
});
