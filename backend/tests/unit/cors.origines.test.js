/* Les pages autorisées à lire les réponses de l'API, cookie compris : le site
   toujours, localhost hors production seulement. */

import { describe, it, expect } from 'vitest';
import { optionsCors } from '../../src/config/cors.js';

const autorise = (env, origine) => new Promise((resolve, reject) => {
  optionsCors(env).origin(origine, (err, accord) => (err ? reject(err) : resolve(accord)));
});

const PRODUCTION = { NODE_ENV: 'production', FRONTEND_URL: 'https://auxptitspois.fr' };
const DEVELOPPEMENT = { NODE_ENV: 'development', FRONTEND_URL: 'http://localhost:3000' };

describe('Origines CORS', () => {
  it.each(['http://localhost:3000', 'http://localhost:3001'])('refuse %s en production', async (origine) => {
    expect(await autorise(PRODUCTION, origine)).toBe(false);
  });

  it.each(['https://auxptitspois.fr', 'https://www.auxptitspois.fr'])('accepte %s en production', async (origine) => {
    expect(await autorise(PRODUCTION, origine)).toBe(true);
  });

  it('accepte FRONTEND_URL en production', async () => {
    const env = { NODE_ENV: 'production', FRONTEND_URL: 'https://amap-website-apercu.vercel.app' };
    expect(await autorise(env, 'https://amap-website-apercu.vercel.app')).toBe(true);
  });

  it.each(['http://localhost:3000', 'http://localhost:3001'])('accepte %s hors production', async (origine) => {
    expect(await autorise(DEVELOPPEMENT, origine)).toBe(true);
    expect(await autorise({ NODE_ENV: 'test' }, origine)).toBe(true);
  });

  it('refuse une origine inconnue, et ne donne aucun accord à un appel sans Origin', async () => {
    expect(await autorise(PRODUCTION, 'https://auxptitspois.fr.example.com')).toBe(false);
    expect(await autorise(PRODUCTION, undefined)).toBe(false);
  });
});
