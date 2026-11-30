/* Les routes publiques qui coûtent plus qu'une lecture bornée ont un limiteur
   à elles, et les routes admin hors de /api/admin passent par adminLimiter. Un
   limiteur est monté avant son routeur : monté après, il ne verrait passer
   aucune requête. server.js démarre la base et le planificateur à l'import,
   d'où une lecture de son texte plutôt qu'un appel. */

import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../src/server.js', import.meta.url), 'utf8');

const montages = [...source.matchAll(/app\.(use|get|post)\('([^']+)',\s*(\w+)\)/g)]
  .map(([, methode, chemin, nom], rang) => ({ methode, chemin, nom, rang }));

// Comme Express : un paramètre vaut un segment, use couvre les sous-chemins, get et post le chemin seul.
const couvre = ({ methode, chemin }, verbe, url) => {
  if (methode !== 'use' && methode !== verbe) return false;
  const motif = chemin.replace(/:\w+/g, '[^/]+');
  return new RegExp(`^${motif}${methode === 'use' ? '(/|$)' : '/?$'}`).test(url);
};

const limiteursAvant = (verbe, url, routeur) => {
  const montageRouteur = montages.find((m) => m.nom === routeur);
  return montages
    .filter((m) => m.rang < montageRouteur.rang)
    .filter((m) => m.nom.endsWith('Limiter') && m.nom !== 'globalLimiter')
    .filter((m) => couvre(m, verbe, url))
    .map((m) => m.nom);
};

describe('Limiteurs dédiés des routes publiques', () => {
  it.each([
    ['get', '/api/recipes/search', 'recipesRoutes', 'recipeLimiter'],
    ['get', '/api/recipes/ingredients', 'recipesRoutes', 'recipeLimiter'],
    ['get', '/api/recipes/suggestions/weekly-basket/42', 'recipesRoutes', 'recipeLimiter'],
    ['get', '/api/recipes/52772', 'recipesRoutes', 'recipeLimiter'],
    ['get', '/api/auth/confirm/jeton', 'authRoutes', 'publicLimiter'],
    ['post', '/api/producer-access-requests', 'producerAccessRequestsRoutes', 'producerAccessLimiter'],
  ])('%s %s passe par %s puis %s', (verbe, url, routeur, limiteur) => {
    expect(limiteursAvant(verbe, url, routeur)).toContain(limiteur);
  });
});

describe('Routes admin hors de /api/admin', () => {
  it.each([
    ['get', '/api/producer-access-requests'],
    ['post', '/api/producer-access-requests/demande-1/approve'],
    ['post', '/api/producer-access-requests/demande-1/reopen'],
  ])('%s %s passe par adminLimiter', (verbe, url) => {
    expect(limiteursAvant(verbe, url, 'producerAccessRequestsRoutes')).toContain('adminLimiter');
  });

  it.each([
    ['get', '/api/producer-access-requests/me'],
    ['post', '/api/producer-access-requests'],
  ])('%s %s, route de membre, n\'y passe pas', (verbe, url) => {
    expect(limiteursAvant(verbe, url, 'producerAccessRequestsRoutes')).not.toContain('adminLimiter');
  });
});
