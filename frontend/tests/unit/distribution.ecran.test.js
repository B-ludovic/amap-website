/* L'écran de distribution émarge sur le panier de la prochaine distribution,
   publié ou non, et dit quand ce panier n'est pas encore publié. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

const ecran = lire('src/app/admin/distribution/page.js');
const api = lire('src/lib/api.js');

describe('Écran de distribution', () => {
  it('prend le panier de la distribution, pas le panier publié de la page publique', () => {
    expect(ecran).toContain('await api.distribution.getBasket();');
    expect(ecran).not.toContain('weeklyBaskets.getCurrent');
    expect(api).toContain("getBasket: async () => fetchAPI('/distribution/basket', { requiresAuth: true }),");
  });

  it('dit où créer le panier quand il n\'y en a pas', () => {
    expect(ecran).toContain('Aucune distribution en cours');
    expect(ecran).toContain('Aucun panier n’est prévu pour la prochaine distribution. Créez-le dans Panier hebdomadaire pour ouvrir l’émargement.');
    expect(ecran).not.toContain('Publiez un panier hebdomadaire');
  });

  it('prévient, pour un brouillon seulement, que les adhérents ne le voient pas', () => {
    expect(ecran).toContain('{!currentBasket.isPublished && ( <p className="admin-distribution-draft"> Ce panier n’est pas encore publié : les adhérents ne le voient pas sur le site. </p> )}');
  });
});
