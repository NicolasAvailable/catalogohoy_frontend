import { photoLimitOf, withTenantLimits } from './plan-limits';
import { Plan } from './plan.model';

const basico: Plan = {
  id: 'basico',
  name: 'Básico',
  description: '',
  price: 11.99,
  maxProducts: 100,
  maxCatalogs: 1,
  maxTeamMembers: 1,
  maxVariants: 3,
  maxAddons: 5,
  maxPhotos: 10,
  isFree: false,
  position: 1,
};

describe('plan limits', () => {
  it('usa los límites de la tienda (a medida) sobre los del plan', () => {
    const plan = withTenantLimits(basico, {
      max_products: 100,
      max_photos: 50,
      max_variants: 20,
      max_addons: 5,
      is_custom: true,
    });
    expect(plan.maxPhotos).toBe(50);
    expect(plan.maxVariants).toBe(20);
    expect(plan.hasCustomLimits).toBe(true);
    expect(plan.id).toBe('basico');
  });

  it('miembros de equipo: el límite es el del plan + los adicionales', () => {
    const row = { max_products: 100, max_photos: 10, max_variants: 3, max_addons: 5, is_custom: false };
    const withExtras = withTenantLimits({ ...basico, maxTeamMembers: 3 }, { ...row, extra_team_members: 2 });
    expect(withExtras.maxTeamMembers).toBe(5);
    expect(withExtras.planTeamMembers).toBe(3);
    expect(withExtras.extraTeamMembers).toBe(2);

    const noExtras = withTenantLimits({ ...basico, maxTeamMembers: 3 }, row);
    expect(noExtras.maxTeamMembers).toBe(3);
    expect(noExtras.extraTeamMembers).toBe(0);
  });

  it('sin fila de límites quedan los del plan', () => {
    expect(withTenantLimits(basico, null)).toBe(basico);
  });

  it('fotos: usa max_photos y si falta, el valor por defecto del plan', () => {
    expect(photoLimitOf(basico)).toBe(10);
    expect(photoLimitOf({ id: 'pro', maxPhotos: undefined })).toBe(20);
    expect(photoLimitOf({ id: 'enterprise', maxPhotos: undefined })).toBe(0);
    expect(photoLimitOf(null)).toBe(3);
  });
});
