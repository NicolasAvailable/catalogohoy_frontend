import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { findSectionTour, SECTION_TOURS, sectionTourKey } from './section-tours';

describe('section tours', () => {
  it('se dispara solo en la lista de cada sección', () => {
    expect(findSectionTour('/admin/products')?.id).toBe('products');
    expect(findSectionTour('/admin/products?slug=demo')?.id).toBe('products');
    expect(findSectionTour('/admin/orders/')?.id).toBe('orders');
    expect(findSectionTour('/admin/products/create')).toBeUndefined();
    expect(findSectionTour('/admin/orders/edit/12')).toBeUndefined();
    expect(findSectionTour('/admin')?.id).toBe('home');
    expect(findSectionTour('/admin/plans')).toBeUndefined();
    expect(findSectionTour('/pos')).toBeUndefined();
  });

  it('la clave de visto incluye la versión', () => {
    expect(sectionTourKey(SECTION_TOURS[0])).toBe('section_tour_products_v1');
  });

  it('cada paso tiene su clip en public/', () => {
    const pub = join(__dirname, '../../../../../public');
    for (const tour of SECTION_TOURS) {
      expect(tour.steps.length).toBeGreaterThanOrEqual(2);
      for (const s of tour.steps) expect(existsSync(join(pub, s.video))).toBe(true);
    }
  });
});
