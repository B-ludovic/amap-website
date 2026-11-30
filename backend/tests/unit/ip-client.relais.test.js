/* L'adresse du client derrière Cloudflare puis le proxy de Render. Le serveur
   de test écoute sur 127.0.0.1, qui tient le rôle du proxy de Render ; la chaîne
   X-Forwarded-For simule ce que les relais ont ajouté avant lui. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import express from 'express';
import { relaisDeConfiance } from '../../src/config/proxy.js';
import { limiteur } from '../../src/middlewares/rateLimit.middleware.js';

let serveur;
let base;

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const app = express();
  app.set('trust proxy', relaisDeConfiance);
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

const appel = (chemin, xff) => fetch(`${base}${chemin}`, { headers: xff ? { 'x-forwarded-for': xff } : {} });
const ipVue = async (xff) => (await (await appel('/ip', xff)).json()).ip;

describe('Adresse du client', () => {
  it.each([
    ['passée par Cloudflare', '203.0.113.7, 172.70.1.2', '203.0.113.7'],
    ['passée par deux nœuds Cloudflare', '203.0.113.7, 172.70.1.2, 104.23.5.6', '203.0.113.7'],
    ['avec un relais interne de Render', '203.0.113.7, 172.70.1.2, 10.0.0.5', '203.0.113.7'],
    ['déjà écrite seule par le proxy', '203.0.113.7', '203.0.113.7'],
    ['en IPv6, passée par Cloudflare', '2001:db8::1, 2606:4700::10', '2001:db8::1'],
  ])('%s', async (_, xff, attendue) => {
    expect(await ipVue(xff)).toBe(attendue);
  });

  it.each([
    ['via Cloudflare, après une adresse inventée', '6.6.6.6, 203.0.113.7, 172.70.1.2', '203.0.113.7'],
    ['en direct, sans passer par Cloudflare', '6.6.6.6, 198.51.100.9', '198.51.100.9'],
    ['en direct, déguisé en Cloudflare', '6.6.6.6, 172.70.1.2, 198.51.100.9', '198.51.100.9'],
  ])('ne se laisse pas inventer : %s', async (_, xff, attendue) => {
    expect(await ipVue(xff)).toBe(attendue);
  });

  it('donne à chaque client son propre compteur, même derrière le même nœud Cloudflare', async () => {
    const premier = await appel('/plafond', '203.0.113.7, 172.70.1.2');
    const autreClient = await appel('/plafond', '203.0.113.8, 172.70.1.2');
    const premierEncore = await appel('/plafond', '203.0.113.7, 172.70.1.2');

    expect([premier.status, autreClient.status, premierEncore.status]).toEqual([200, 200, 429]);
  });
});
