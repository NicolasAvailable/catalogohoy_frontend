import { productThumbUrl } from '../media-type';

describe('productThumbUrl', () => {
  const cdn = 'https://cdn.catalogohoy.com/';

  test('apunta a thumbs/<key>.webp y conserva la key completa', () => {
    expect(productThumbUrl(`${cdn}multimedia/1_a.jpeg`)).toBe(`${cdn}thumbs/multimedia/1_a.jpeg.webp`);
    expect(productThumbUrl(`${cdn}ai/bg_1.png?v=2`)).toBe(`${cdn}thumbs/ai/bg_1.png.webp`);
  });

  test('devuelve null para videos, URLs externas y vacíos', () => {
    expect(productThumbUrl(`${cdn}multimedia/1_a.mp4`)).toBeNull();
    expect(productThumbUrl('https://otra.com/foto.jpg')).toBeNull();
    expect(productThumbUrl('')).toBeNull();
    expect(productThumbUrl(null)).toBeNull();
  });
});
