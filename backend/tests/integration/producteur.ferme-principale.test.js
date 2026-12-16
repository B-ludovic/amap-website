/* La ferme principale et le lien d'une ferme, de l'écran de l'équipe à l'API
   publique : une seule ferme principale à la fois, son exploitant·e seul·e
   servi·e au public, un lien accepté en http(s) seulement. */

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

const MARQUE = `ferme-principale-${randomUUID()}`;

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

const fiche = (suffixe) => ({
  name: `Ferme ${suffixe}`,
  description: 'Légumes de saison',
  email: `${MARQUE}-${suffixe.toLowerCase()}@example.invalid`,
  representative: `Exploitant ${suffixe}`,
  siret: '12345678900012',
});

const publique = async (id) =>
  (await fetch(`${base}/producers`).then((res) => res.json())).data.producers.find((producer) => producer.id === id);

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
      firstName: 'Principale',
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
  await prisma.producer.deleteMany({ where: { email: { startsWith: MARQUE } } });
  if (admin) {
    await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
    await prisma.user.delete({ where: { id: admin.id } });
  }
  await prisma.$disconnect();
});

describe('Ferme principale', () => {
  it('une seule à la fois : en cocher une décoche la précédente', async () => {
    const a = (await appel('POST', '/admin/producers', { ...fiche('A'), isMainPartner: true })).corps.data.producer;
    const b = (await appel('POST', '/admin/producers', fiche('B'))).corps.data.producer;
    expect(a.isMainPartner).toBe(true);
    expect(b.isMainPartner).toBe(false);

    expect((await appel('PUT', `/admin/producers/${b.id}`, { ...fiche('B'), isMainPartner: true })).statut).toBe(200);
    expect(await prisma.producer.count({ where: { isMainPartner: true } })).toBe(1);
    expect((await prisma.producer.findUnique({ where: { id: b.id } })).isMainPartner).toBe(true);
  });

  it('modifier une autre fiche sans la case ne retire pas la ferme principale', async () => {
    const [a, b] = await Promise.all(['A', 'B'].map((s) => prisma.producer.findUniqueOrThrow({ where: { email: fiche(s).email } })));
    expect((await appel('PUT', `/admin/producers/${a.id}`, { ...fiche('A'), city: 'Ailleurs' })).statut).toBe(200);
    expect((await prisma.producer.findUnique({ where: { id: b.id } })).isMainPartner).toBe(true);
  });

  it('l\'API publique sert l\'exploitant·e de la ferme principale seule, jamais le SIRET', async () => {
    const [a, b] = await Promise.all(['A', 'B'].map((s) => prisma.producer.findUniqueOrThrow({ where: { email: fiche(s).email } })));

    const principale = await publique(b.id);
    expect(principale).toMatchObject({ isMainPartner: true, representative: 'Exploitant B' });
    expect(principale).not.toHaveProperty('siret');

    const autre = await publique(a.id);
    expect(autre).toMatchObject({ isMainPartner: false });
    expect(autre).not.toHaveProperty('representative');
    expect(autre).not.toHaveProperty('siret');

    const seule = (await fetch(`${base}/producers/${b.id}`).then((res) => res.json())).data.producer;
    expect(seule).toMatchObject({ representative: 'Exploitant B' });
  });
});

describe('Lien de la ferme', () => {
  it('s\'enregistre en https, s\'efface d\'un champ vide et sort sur l\'API publique', async () => {
    const { id } = await prisma.producer.findUniqueOrThrow({ where: { email: fiche('A').email } });

    expect((await appel('PUT', `/admin/producers/${id}`, { ...fiche('A'), website: ' https://ferme-a.example/ ' })).statut).toBe(200);
    expect(await publique(id)).toMatchObject({ website: 'https://ferme-a.example/' });

    expect((await appel('PUT', `/admin/producers/${id}`, { ...fiche('A'), website: '' })).statut).toBe(200);
    expect((await prisma.producer.findUnique({ where: { id } })).website).toBeNull();
  });

  it('refuse ce qui n\'est pas un lien http(s), sans toucher à la fiche', async () => {
    const { id } = await prisma.producer.findUniqueOrThrow({ where: { email: fiche('A').email } });
    await appel('PUT', `/admin/producers/${id}`, { ...fiche('A'), website: 'https://ferme-a.example/' });

    for (const website of ['javascript:alert(1)', 'www.ferme-a.example', 'ftp://ferme-a.example']) {
      const refus = await appel('PUT', `/admin/producers/${id}`, { ...fiche('A'), website });
      expect(refus.statut).toBe(400);
      expect(refus.corps.message ?? refus.corps.error?.message).toBe('Lien invalide : il doit commencer par https://');
    }
    expect((await prisma.producer.findUnique({ where: { id } })).website).toBe('https://ferme-a.example/');
  });
});
