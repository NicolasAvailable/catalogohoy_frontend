import { buyerAuthErrorText, isBuyerProfileComplete, splitBuyerPhone } from './buyer-account';

describe('buyer-account', () => {
  const codes = ['+1', '+57', '+58', '+593'];

  it('splits the checkout phone format', () => {
    expect(splitBuyerPhone('+58 4121234567', codes)).toEqual({ code: '+58', number: '4121234567' });
    expect(splitBuyerPhone('+5934121234', codes)).toEqual({ code: '+593', number: '4121234' });
    expect(splitBuyerPhone('04121234567', codes)).toEqual({ code: null, number: '04121234567' });
    expect(splitBuyerPhone(null, codes)).toEqual({ code: null, number: '' });
  });

  it('needs name and phone to be complete', () => {
    const base = { id: 1, tenantId: 1, email: 'a@b.co', address: null, document: null, createdAt: '' };
    expect(isBuyerProfileComplete({ ...base, name: 'Ana', phone: '+58 412' })).toBe(true);
    expect(isBuyerProfileComplete({ ...base, name: 'Ana', phone: null })).toBe(false);
    expect(isBuyerProfileComplete(null)).toBe(false);
  });

  it('translates error codes with a fallback', () => {
    expect(buyerAuthErrorText('wrong_code')).toBe('El código no es correcto.');
    expect(buyerAuthErrorText('???')).toBe('Algo salió mal. Intenta de nuevo.');
  });
});
