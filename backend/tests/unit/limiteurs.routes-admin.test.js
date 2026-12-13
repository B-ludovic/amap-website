/* Toute route gardée par adminOnly passe ensuite par adminLimiter, et aucune
   autre : placé après adminOnly, il ne compte que l'activité admin, un membre ne
   l'entame jamais. /api/admin le reçoit à son montage dans app.js, ce que
   vérifie limiteurs.montage. */

import { describe, it, expect } from 'vitest';
import { readdir } from 'node:fs/promises';
import { adminOnly } from '../../src/middlewares/role.middleware.js';
import { adminLimiter } from '../../src/middlewares/rateLimit.middleware.js';

const DOSSIER = new URL('../../src/routes/', import.meta.url);
const fichiers = (await readdir(DOSSIER)).filter((f) => f.endsWith('.routes.js') && f !== 'admin.routes.js');

// Un router.use sans chemin s'applique aux routes déclarées après lui.
const routesDe = (fichier, routeur) => {
  const communs = [];
  const routes = [];
  for (const couche of routeur.stack) {
    if (!couche.route) {
      communs.push(couche.handle);
      continue;
    }
    const chaine = [...communs, ...couche.route.stack.map((c) => c.handle)];
    for (const methode of Object.keys(couche.route.methods)) {
      routes.push({ nom: `${fichier} ${methode.toUpperCase()} ${couche.route.path}`, chaine });
    }
  }
  return routes;
};

const routes = [];
for (const fichier of fichiers) {
  const { default: routeur } = await import(new URL(fichier, DOSSIER).href);
  routes.push(...routesDe(fichier, routeur));
}

const admin = routes.filter((r) => r.chaine.includes(adminOnly));
const autres = routes.filter((r) => !r.chaine.includes(adminOnly));

describe('Plafond de l\'activité admin hors de /api/admin', () => {
  it('reconnaît les routes admin et celles de membre qui partagent leur chemin', () => {
    const noms = (liste) => liste.map((r) => r.nom);
    expect(noms(admin)).toEqual(expect.arrayContaining([
      'subscriptions.routes.js PATCH /:id/cheques/:paymentId',
      'shifts.routes.js PUT /:id',
      'newsletters.routes.js POST /:id/send',
      'distribution.routes.js PUT /pickup/:pickupId',
      'distribution.routes.js GET /basket',
      'producer-access-requests.routes.js GET /',
      'weekly-baskets.routes.js GET /',
      'weekly-baskets.routes.js GET /:id',
    ]));
    expect(noms(autres)).toEqual(expect.arrayContaining([
      'subscriptions.routes.js GET /me',
      'shifts.routes.js GET /:id',
      'newsletters.routes.js POST /unsubscribe',
      'producer-access-requests.routes.js GET /me',
    ]));
  });

  it.each(admin.map((r) => [r.nom, r.chaine]))('%s passe par adminLimiter après adminOnly', (_, chaine) => {
    expect(chaine.indexOf(adminLimiter)).toBeGreaterThan(chaine.indexOf(adminOnly));
  });

  it.each(autres.map((r) => [r.nom, r.chaine]))('%s n\'y passe pas', (_, chaine) => {
    expect(chaine).not.toContain(adminLimiter);
  });
});
