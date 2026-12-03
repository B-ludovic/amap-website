/* La route publique du calendrier lit les vraies fermetures et la vraie grille :
   une fermeture déclarée retire du prorata les mercredis qu'elle couvre. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import subscriptionRequestsRoutes from '../../src/routes/subscription-requests.routes.js';

const MARQUE = `calendrier-${randomUUID()}`;

let serveur;
let base;

const calendrier = async () => {
  const res = await fetch(`${base}/subscription-requests/calendar`);
  return { statut: res.status, offers: (await res.json()).data?.offers };
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2091-03-07T10:00:00Z'));

  const app = express();
  app.use('/api/subscription-requests', subscriptionRequestsRoutes);
  app.use(errorHandler);

  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

afterAll(async () => {
  vi.useRealTimers();
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.amapClosure.deleteMany({ where: { reason: MARQUE } });
});

describe('GET /api/subscription-requests/calendar', () => {
  it('répond sans connexion, avec le prorata de l\'annuel et la Découverte fermée', async () => {
    const { statut, offers } = await calendrier();

    expect(statut).toBe(200);
    expect(offers.ANNUAL).toMatchObject({ open: true, mode: 'PRORATA' });
    expect(offers.ANNUAL.pricing.SMALL.price).toBeCloseTo(offers.ANNUAL.pricing.SMALL.weeklyPrice * offers.ANNUAL.deliveredWeeks, 2);
    expect(offers.DISCOVERY).toEqual({ type: 'DISCOVERY', open: false, opensAt: '2091-08-31T22:00:00.000Z' });
  });

  it('retire les trois mercredis d\'une fermeture de trois semaines', async () => {
    const avant = (await calendrier()).offers.ANNUAL.deliveredWeeks;

    await prisma.amapClosure.create({
      data: { startDate: new Date('2091-08-01'), endDate: new Date('2091-08-21'), reason: MARQUE },
    });

    expect((await calendrier()).offers.ANNUAL.deliveredWeeks).toBe(avant - 3);
  });
});
