/* Le job de rétention : un message de contact ouvert est effacé un an après sa
   réception, un message jamais ouvert est gardé ; une candidature producteur
   traitée, acceptée comprise, est effacée deux ans après la réponse. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { runRetentionJob } from '../../src/jobs/dataRetention.job.js';

const MARQUE = `retention-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;
const ilYA = (jours) => new Date(Date.now() - jours * JOUR);

let debut;
const messages = {};
const candidatures = {};

const message = (nom, status, createdAt) => prisma.contactMessage.create({
  data: {
    name: `${MARQUE} ${nom}`,
    email: `${MARQUE}-${nom}@example.invalid`,
    subject: 'Rétention',
    message: 'Sans objet',
    status,
    createdAt,
  },
});

const candidature = (nom, status, respondedAt, createdAt = ilYA(800)) => prisma.producerInquiry.create({
  data: {
    firstName: 'Rétention',
    lastName: nom,
    email: `${MARQUE}-${nom}@example.invalid`,
    phone: '0600000000',
    farmName: `${MARQUE} ${nom}`,
    address: '1 rue des Essais',
    city: 'Essai',
    postalCode: '45000',
    products: 'Légumes',
    status,
    respondedAt,
    createdAt,
  },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  debut = new Date();

  messages.nonLuAncien = await message('non-lu-ancien', 'UNREAD', ilYA(366));
  messages.luAncien = await message('lu-ancien', 'READ', ilYA(366));
  messages.luRecent = await message('lu-recent', 'READ', ilYA(300));

  candidatures.accepteeAncienne = await candidature('acceptee-ancienne', 'ACCEPTED', ilYA(731));
  candidatures.accepteeRecente = await candidature('acceptee-recente', 'ACCEPTED', ilYA(700));
  candidatures.enAttenteAncienne = await candidature('en-attente-ancienne', 'PENDING', null);

  await runRetentionJob();
});

afterAll(async () => {
  await prisma.contactMessage.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.producerInquiry.deleteMany({ where: { email: { startsWith: MARQUE } } });
  if (debut) {
    await prisma.auditLog.deleteMany({
      where: { adminId: null, action: { in: ['PURGE_USER_DATA', 'RETENTION_JOB_RUN'] }, createdAt: { gte: debut } },
    });
  }
  await prisma.$disconnect();
});

const existe = (table, ligne) => prisma[table].findUnique({ where: { id: ligne.id } }).then(Boolean);

describe('Messages de contact : un an après la réception, sauf s\'ils n\'ont jamais été ouverts', () => {
  it('garde un message jamais lu, même de plus d\'un an', async () => {
    expect(await existe('contactMessage', messages.nonLuAncien)).toBe(true);
  });

  it('efface un message lu de plus d\'un an', async () => {
    expect(await existe('contactMessage', messages.luAncien)).toBe(false);
  });

  it('garde un message lu de moins d\'un an', async () => {
    expect(await existe('contactMessage', messages.luRecent)).toBe(true);
  });
});

describe('Candidatures producteurs : deux ans après la réponse', () => {
  it('efface une candidature acceptée il y a plus de deux ans', async () => {
    expect(await existe('producerInquiry', candidatures.accepteeAncienne)).toBe(false);
  });

  it('garde une candidature acceptée il y a moins de deux ans', async () => {
    expect(await existe('producerInquiry', candidatures.accepteeRecente)).toBe(true);
  });

  it('garde une candidature jamais traitée, même ancienne', async () => {
    expect(await existe('producerInquiry', candidatures.enAttenteAncienne)).toBe(true);
  });
});
