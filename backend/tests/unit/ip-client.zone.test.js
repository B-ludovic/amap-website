/* L'adresse du client derrière Cloudflare : seule la règle de la zone la donne,
   avec le secret qui prouve que la requête l'a traversée. Le serveur de test
   joue la zone en posant lui-même les deux en-têtes. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { porteDeLaZone, EN_TETE_IP, EN_TETE_SECRET } from '../../src/config/proxy.js';
import { limiteur } from '../../src/middlewares/rateLimit.middleware.js';

const SECRET = 'secret-de-la-zone-pour-les-tests-0123456789';

let serveur;
let base;

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const app = express();
  app.set('trust proxy', 1);
  app.use(porteDeLaZone(SECRET));
  app.get('/api/health', (_req, res) => res.json({ status: 'OK' }));
  app.get('/ip', (req, res) => res.json({ ip: req.ip }));
  app.get('/plafond', limiteur('test', { windowMs: 60_000, max: 1, message: { error: 'trop' } }), (_req, res) => res.json({ ok: true }));
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}`;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
});

const appel = (chemin, entetes = {}) => fetch(`${base}${chemin}`, { headers: entetes });
const parLaZone = (ip, autres = {}) => ({ [EN_TETE_SECRET]: SECRET, [EN_TETE_IP]: ip, ...autres });

describe('Requête passée par la zone', () => {
  it.each([
    ['en IPv4', '203.0.113.7'],
    ['en IPv6', '2001:db8::1'],
  ])('prend l\'adresse posée par la règle, %s', async (_, ip) => {
    expect(await (await appel('/ip', parLaZone(ip))).json()).toEqual({ ip });
  });

  it('ignore X-Forwarded-For, qu\'un Worker écrit comme il veut depuis une adresse Cloudflare', async () => {
    const reponse = await appel('/ip', parLaZone('2a06:98c0:3600::103', { 'x-forwarded-for': '6.6.6.6, 2a06:98c0:3600::103' }));

    expect(await reponse.json()).toEqual({ ip: '2a06:98c0:3600::103' });
  });

  it('donne à chaque client son propre compteur', async () => {
    const premier = await appel('/plafond', parLaZone('203.0.113.7'));
    const autreClient = await appel('/plafond', parLaZone('203.0.113.8'));
    const premierEncore = await appel('/plafond', parLaZone('203.0.113.7', { 'x-forwarded-for': '198.51.100.1' }));

    expect([premier.status, autreClient.status, premierEncore.status]).toEqual([200, 200, 429]);
  });
});

describe('Requête qui n\'est pas passée par la zone', () => {
  it.each([
    ['sans secret', { [EN_TETE_IP]: '203.0.113.7' }],
    ['avec un autre secret', { [EN_TETE_SECRET]: `${SECRET}-faux`, [EN_TETE_IP]: '203.0.113.7' }],
    ['avec un secret tronqué', { [EN_TETE_SECRET]: SECRET.slice(0, -1), [EN_TETE_IP]: '203.0.113.7' }],
    ['avec le secret mais sans adresse', { [EN_TETE_SECRET]: SECRET }],
    ['avec le secret et une adresse qui n\'en est pas une', { [EN_TETE_SECRET]: SECRET, [EN_TETE_IP]: '203.0.113.7, 6.6.6.6' }],
    ['avec seulement X-Forwarded-For', { 'x-forwarded-for': '203.0.113.7' }],
  ])('est refusée %s', async (_, entetes) => {
    const reponse = await appel('/ip', entetes);

    expect(reponse.status).toBe(403);
    expect(await reponse.json()).toEqual({ success: false, error: { message: 'Accès refusé.' } });
  });

  it('laisse passer la sonde de santé de Render', async () => {
    expect((await appel('/api/health')).status).toBe(200);
  });
});

describe('En production', () => {
  it('la porte passe avant tout autre middleware', async () => {
    const source = await readFile(new URL('../../src/app.js', import.meta.url), 'utf8');
    const premiers = [...source.matchAll(/^\s*app\.use\((\w+)/gm)].map(([, nom]) => nom);

    expect(premiers[0]).toBe('porteDeLaZone');
  });

  // Sans secret, la porte refuserait tout le trafic : mieux vaut un déploiement qui échoue.
  it.each([
    ['sans secret', '', 1],
    ['avec un secret trop court', 'court', 1],
    ['avec un secret de 32 caractères', 'x'.repeat(32), 0],
  ])('le serveur %s : sortie %i', (_, secret, sortie) => {
    const { status } = spawnSync(process.execPath, ['-e', "await import('./src/config/env.js')", '--input-type=module'], {
      cwd: new URL('../..', import.meta.url),
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://localhost/inutile',
        JWT_SECRET: 'inutile',
        FRONTEND_URL: 'https://auxptitspois.fr',
        BREVO_SMTP_USER: 'inutile',
        BREVO_SMTP_KEY: 'inutile',
        TOTP_ENCRYPTION_KEY: 'a'.repeat(64),
        BREVO_WEBHOOK_SECRET: 'inutile',
        JOBS_SECRET: 'inutile',
        CLOUDFLARE_ZONE_SECRET: secret,
      },
      encoding: 'utf8',
    });

    expect(status).toBe(sortie);
  });
});
