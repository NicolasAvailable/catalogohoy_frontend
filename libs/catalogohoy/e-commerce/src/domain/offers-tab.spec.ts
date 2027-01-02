import { OFFERS_CATEGORY_ID, withOffersTab } from './offers-tab';

describe('withOffersTab', () => {
  const cats = [
    { id: '1', name: 'Ver todos', isViewAll: true },
    { id: '2', name: 'Bujías' },
  ];
  it('sin ofertas no cambia la lista', () => {
    expect(withOffersTab(cats, false)).toBe(cats);
  });
  it('va justo después de "Ver todos"', () => {
    expect(withOffersTab(cats, true).map((c) => c.id)).toEqual(['1', OFFERS_CATEGORY_ID, '2']);
  });
  it('sin "Ver todos" va primero', () => {
    expect(withOffersTab([cats[1]], true).map((c) => c.id)).toEqual([OFFERS_CATEGORY_ID, '2']);
  });
});
