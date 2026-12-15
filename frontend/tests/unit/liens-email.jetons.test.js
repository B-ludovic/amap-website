import { describe, it, expect } from 'vitest';
import nextConfig from '../../next.config.mjs';
import { isTokenPage } from '../../src/lib/tokenPages.js';

// Les chemins tels que les emails les fabriquent (email.service.js, unsubscribeToken.js).
const PAGES_A_JETON = [
  '/auth/reset-password',
  '/auth/confirm-email/3f9b17fe91864a1300ad',
  '/auth/confirm-email-change/3f9b17fe91864a1300ad',
  '/desabonnement',
];

const PAGES_SANS_JETON = [
  '/',
  '/auth/login',
  '/auth/forgot-password',
  '/auth/renvoyer-confirmation',
  '/auth/confirm-email',
  '/auth/confirm-email/abc/autre',
  '/desabonnements',
  '/cookies',
  '/compte',
];

describe('Liens d\'email porteurs d\'un jeton', () => {
  it.each(PAGES_A_JETON)('%s est reconnue comme page à jeton', (chemin) => {
    expect(isTokenPage(chemin)).toBe(true);
  });

  it.each(PAGES_SANS_JETON)('%s reste mesurable', (chemin) => {
    expect(isTokenPage(chemin)).toBe(false);
  });

  it('ces pages ne transmettent pas leur adresse en référent, et la règle passe après la globale', async () => {
    const regles = await nextConfig.headers();
    const globale = regles.findIndex(regle => regle.source === '/:path*');

    for (const chemin of PAGES_A_JETON) {
      const index = regles.findIndex(regle =>
        regle.source !== '/:path*'
        && new RegExp(`^${regle.source.replace(/:\w+/g, '[^/]+')}$`).test(chemin));

      expect(index, chemin).toBeGreaterThan(globale);
      expect(regles[index].headers).toContainEqual({ key: 'Referrer-Policy', value: 'no-referrer' });
    }
  });
});
