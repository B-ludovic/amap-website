/* L'avis d'un message de contact part à l'équipe tant que le plafond du jour
   n'est pas atteint ; au-delà, le message est enregistré sans avis. Par le vrai
   routeur, contre la base de test ; EmailLog est semé à la main. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { prisma } from '../../src/config/database.js';
import { parisIsoDay, parisMidnight } from '../../src/utils/parisDate.js';

const { avis } = vi.hoisted(() => ({ avis: [] }));

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendContactMessage: async (contenu) => {
      avis.push(contenu.email);
      return { success: true };
    },
  },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const contactRoutes = (await import('../../src/routes/contact.routes.js')).default;

const MARQUE = `contact-plafond-${randomUUID()}`;
const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;
const HEURE = 60 * 60 * 1000;

let serveur;
let base;

const ecrire = async (nom) => {
  const res = await fetch(`${base}/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Camille Renard', email: adresse(nom), subject: 'Une question', message: 'Bonjour, une question sur les paniers.' }),
  });
  return { statut: res.status, corps: await res.json() };
};

const trace = ({ ilYa = 0, status = 'SENT' } = {}) => prisma.emailLog.create({
  data: { to: adresse('trace'), kind: 'CONTACT_MESSAGE', status, subject: 'semé par le test', sentAt: new Date(Date.now() - ilYa) },
});

const avisDuJour = () => prisma.emailLog.count({
  where: { status: 'SENT', kind: 'CONTACT_MESSAGE', sentAt: { gte: parisMidnight(parisIsoDay()) } },
});

const enregistre = (nom) => prisma.contactMessage.findFirst({ where: { email: adresse(nom) } });

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use('/api/contact', contactRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

beforeEach(() => {
  avis.length = 0;
});

afterEach(() => {
  delete process.env.CONTACT_EMAIL_DAILY_CAP;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.contactMessage.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

describe('Plafond des avis de contact', () => {
  it('laisse partir l\'avis tant qu\'il n\'est pas atteint', async () => {
    process.env.CONTACT_EMAIL_DAILY_CAP = String(await avisDuJour() + 1);

    const { statut } = await ecrire('sous-plafond');

    expect(statut).toBe(201);
    expect(avis).toEqual([adresse('sous-plafond')]);
  });

  it('une fois atteint, enregistre le message sans avis, répond comme d\'habitude et le signale une seule fois', async () => {
    await trace();
    process.env.CONTACT_EMAIL_DAILY_CAP = String(await avisDuJour());
    const avertissement = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const premier = await ecrire('plafond-1');
    const second = await ecrire('plafond-2');

    expect(premier.statut).toBe(201);
    expect(premier.corps.message).toBe('Message envoyé avec succès.');
    expect(second.statut).toBe(201);
    expect(await enregistre('plafond-1')).not.toBeNull();
    expect(await enregistre('plafond-2')).not.toBeNull();
    expect(avis).toHaveLength(0);
    expect(avertissement).toHaveBeenCalledTimes(1);
    avertissement.mockRestore();
  });

  it('ne compte ni les avis d\'hier ni les avis en échec', async () => {
    process.env.CONTACT_EMAIL_DAILY_CAP = String(await avisDuJour() + 1);
    await trace({ ilYa: 25 * HEURE });
    await trace({ status: 'FAILED' });

    await ecrire('hier-et-echec');

    expect(avis).toEqual([adresse('hier-et-echec')]);
  });
});
