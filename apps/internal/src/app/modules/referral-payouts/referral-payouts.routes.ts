import { Route } from '@angular/router';

export const referralPayoutsRoutes: Route[] = [
  {
    path: '',
    loadComponent: () => import('./referral-payouts').then((m) => m.ReferralPayouts),
  },
];
