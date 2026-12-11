/* Les routes publiques qui coûtent plus qu'une lecture bornée ont un limiteur
   à elles, et /api/admin passe par adminLimiter. Un limiteur est monté avant son
   routeur : monté après, il ne verrait passer aucune requête. Les montages se
   lisent dans le texte d'app.js : l'importer chargerait toutes les routes, et
   avec elles le client de la base. */

import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../src/app.js', import.meta.url), 'utf8');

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
    ['post', '/api/producer-inquiries', 'producerInquiriesRoutes', 'publicLimiter'],
    ['post', '/api/extra-contracts/oeufs/interest', 'extraContractsRoutes', 'publicLimiter'],
    ['delete', '/api/extra-contracts/epicerie/interest', 'extraContractsRoutes', 'publicLimiter'],
    ['get', '/api/extra-contracts/me/orders/42/contract', 'extraContractsRoutes', 'pdfLimiter'],
    ['get', '/api/extra-contract-seasons/42/orders/43/contract', 'extraContractSeasonsRoutes', 'pdfLimiter'],
  ])('%s %s passe par %s puis %s', (verbe, url, routeur, limiteur) => {
    expect(limiteursAvant(verbe, url, routeur)).toContain(limiteur);
  });

  it('la lecture des contrats œufs et épicerie n\'entame pas le compteur des formulaires', () => {
    expect(limiteursAvant('get', '/api/extra-contracts/me', 'extraContractsRoutes')).not.toContain('publicLimiter');
  });

  // Ces routes sont celles de l'admin : sous le compteur des formulaires, une dizaine de gestes bloquait la liste.
  it.each([
    ['get', '/api/producer-inquiries'],
    ['get', '/api/producer-inquiries/42'],
    ['put', '/api/producer-inquiries/42/status'],
    ['delete', '/api/producer-inquiries/42'],
  ])('%s %s n\'entame pas le compteur des formulaires', (verbe, url) => {
    expect(limiteursAvant(verbe, url, 'producerInquiriesRoutes')).not.toContain('publicLimiter');
  });
});

// Les autres routeurs le portent dans leurs routes : limiteurs.routes-admin.
describe('Plafond admin monté devant /api/admin', () => {
  it.each([
    ['get', '/api/admin/users'],
    ['post', '/api/admin/products'],
  ])('%s %s passe par adminLimiter', (verbe, url) => {
    expect(limiteursAvant(verbe, url, 'adminRoutes')).toContain('adminLimiter');
  });
});
