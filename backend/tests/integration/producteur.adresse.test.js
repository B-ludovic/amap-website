/* La rue, l'exploitant·e et le SIRET d'une ferme, de l'écran de l'équipe à la
   base : saisis, effacés par un champ vide, jamais servis par l'API publique
   des producteurs. Le SIRET s'enregistre sans espaces, 14 chiffres ou rien. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const adminRoutes = (await import('../../src/routes/admin.routes.js')).default;
const producersRoutes = (await import('../../src/routes/producers.routes.js')).default;

const MARQUE = `producteur-adresse-${randomUUID()}`;

let serveur;
let base;
let admin;

async function appel(methode, chemin, body) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie: admin.cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

const fiche = {
  name: 'Ferme de la rue',
  description: 'Farines et lentilles',
  email: `${MARQUE}@example.invalid`,
  city: 'Testville',
  postalCode: '45300',
  address: '  3 chemin du Test  ',
};

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/admin', adminRoutes);
  app.use('/api/producers', producersRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-admin@example.invalid`,
      password: 'inutilise',
      firstName: 'Adresse',
      lastName: 'Admin',
      phone: '06 00 00 00 00',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  admin = { ...user, cookie: `authToken=${jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET)}` };
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.producer.deleteMany({ where: { email: fiche.email } });
  if (admin) {
    await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
    await prisma.user.delete({ where: { id: admin.id } });
  }
  await prisma.$disconnect();
});

describe('Rue de la ferme', () => {
  it('s\'enregistre à la création, s\'efface d\'un champ vide et reste hors de l\'API publique', async () => {
    const creation = await appel('POST', '/admin/producers', fiche);
    expect(creation.statut).toBe(201);
    const { id } = creation.corps.data.producer;
    expect((await prisma.producer.findUnique({ where: { id } })).address).toBe('3 chemin du Test');

    const fichePublique = (await fetch(`${base}/producers/${id}`).then((res) => res.json())).data.producer;
    const liste = (await fetch(`${base}/producers`).then((res) => res.json())).data.producers;
    const dansLaListe = liste.find((producer) => producer.id === id);
    for (const publique of [fichePublique, dansLaListe]) {
      expect(publique).toMatchObject({ city: 'Testville' });
      expect(publique).not.toHaveProperty('address');
    }

    expect((await appel('PUT', `/admin/producers/${id}`, { ...fiche, address: '' })).statut).toBe(200);
    expect((await prisma.producer.findUnique({ where: { id } })).address).toBeNull();
  });
});

describe('Exploitant·e et SIRET de la ferme', () => {
  const legale = { representative: '  Camille Exemple  ', siret: '123 456 789 00012' };

  it('s\'enregistrent, le SIRET sans ses espaces, s\'effacent d\'un champ vide et restent hors de l\'API publique', async () => {
    const { id } = (await prisma.producer.findUniqueOrThrow({ where: { email: fiche.email } }));
    expect((await appel('PUT', `/admin/producers/${id}`, { ...fiche, ...legale })).statut).toBe(200);
    expect(await prisma.producer.findUnique({ where: { id }, select: { representative: true, siret: true } }))
      .toEqual({ representative: 'Camille Exemple', siret: '12345678900012' });

    const fichePublique = (await fetch(`${base}/producers/${id}`).then((res) => res.json())).data.producer;
    const dansLaListe = (await fetch(`${base}/producers`).then((res) => res.json())).data.producers.find((producer) => producer.id === id);
    for (const publique of [fichePublique, dansLaListe]) {
      expect(publique).not.toHaveProperty('representative');
      expect(publique).not.toHaveProperty('siret');
    }

    expect((await appel('PUT', `/admin/producers/${id}`, { ...fiche, representative: '', siret: '' })).statut).toBe(200);
    expect(await prisma.producer.findUnique({ where: { id }, select: { representative: true, siret: true } }))
      .toEqual({ representative: null, siret: null });
  });

  it('refuse un SIRET qui n\'a pas 14 chiffres, sans toucher à la fiche', async () => {
    const { id } = (await prisma.producer.findUniqueOrThrow({ where: { email: fiche.email } }));
    await appel('PUT', `/admin/producers/${id}`, { ...fiche, ...legale });

    for (const siret of ['123 456 789', '1234567890001A']) {
      const refus = await appel('PUT', `/admin/producers/${id}`, { ...fiche, ...legale, siret });
      expect(refus.statut).toBe(400);
      expect(refus.corps.message ?? refus.corps.error?.message).toBe('SIRET : 14 chiffres');
    }
    expect((await prisma.producer.findUnique({ where: { id } })).siret).toBe('12345678900012');
  });
});
