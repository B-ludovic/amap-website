/* Fermetures et livraisons des autres contrats ne se recouvrent pas, dans un sens
   comme dans l'autre, au jour de Paris près. Supprimer une fermeture annoncée part
   en démenti par le même canal ; celle qui n'a jamais été annoncée part sans bruit.
   Par les vraies routes, contre la base de test. */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { parisIsoDay, parisMidnight } from '../../src/utils/parisDate.js';
import { contratDe } from '../helpers/contrats.js';

const { destinataires, lancerDiffusion } = vi.hoisted(() => ({
  destinataires: vi.fn(),
  lancerDiffusion: vi.fn(),
}));

vi.mock('../../src/services/newsletterAudience.service.js', () => ({
  resolveNewsletterRecipients: destinataires,
  overridesOptOut: (type) => type === 'ALERT',
}));

vi.mock('../../src/services/newsletterDispatch.service.js', async (importOriginal) => ({
  ...await importOriginal(),
  lancerDiffusion,
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const closuresRoutes = (await import('../../src/routes/closures.routes.js')).default;
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;

const MARQUE = `fermetures-${randomUUID()}`;
const DEST = { id: 'adherent-fictif', email: `${MARQUE}-dest@example.invalid`, firstName: 'Colette' };

let serveur;
let base;
let admin;
let adminId;
let ferme;
let oeufs;
let epicerie;
const fermetures = [];

const appel = async (methode, chemin, corps) => {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie: admin },
    ...(corps && { body: JSON.stringify(corps) }),
  });
  const reponse = await res.json();
  return { code: res.status, corps: reponse, message: reponse.error?.message ?? reponse.message };
};

const fermer = async (startDate, endDate, notify = false) => {
  const reponse = await appel('POST', '/closures', { startDate, endDate, notify });
  if (reponse.code === 200) fermetures.push(reponse.corps.data.closure.id);
  return reponse;
};

const saison = async (contrat, ...jours) => prisma.extraContractSeason.create({
  data: {
    contractId: contrat.id,
    label: `${MARQUE}-${randomUUID()}`,
    producerId: ferme.id,
    chequePayee: 'Ferme du test',
    dates: { create: jours.map((jour) => ({ date: parisMidnight(jour) })) },
  },
  include: { dates: true },
});

const annoncee = async (id) => (await prisma.amapClosure.findUnique({ where: { id } })).announcedAt;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/closures', closuresRoutes);
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const user = await prisma.user.create({
    data: { email: `${MARQUE}-admin@example.invalid`, password: 'inutilise', firstName: 'Admin', lastName: 'Fermetures', emailVerified: true, role: 'ADMIN' },
  });
  adminId = user.id;
  admin = `authToken=${jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET)}`;
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  oeufs = await prisma.extraContract.findUnique({ where: { id: await contratDe('oeufs') } });
  epicerie = await prisma.extraContract.findUnique({ where: { id: await contratDe('epicerie') } });
});

beforeEach(() => {
  destinataires.mockReset().mockResolvedValue([DEST]);
  lancerDiffusion.mockReset();
});

afterEach(async () => {
  await prisma.amapClosure.deleteMany({ where: { id: { in: fermetures.splice(0) } } });
  await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.newsletter.deleteMany({ where: { createdBy: adminId } });
  await prisma.auditLog.deleteMany({ where: { adminId } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

describe('Une fermeture et les livraisons des autres contrats', () => {
  it('refuse la fermeture qui couvre une livraison à venir, au jour près, à la création comme à la modification', async () => {
    await saison(oeufs, '2098-06-10');
    await saison(epicerie, '2098-06-20');

    const une = await fermer('2098-06-10', '2098-06-10');
    expect(une.code).toBe(400);
    expect(une.message).toBe(`Une livraison est prévue pendant cette période : « ${oeufs.label} » le 10 juin 2098. Déplacez-la avant de déclarer la fermeture.`);

    const deux = await fermer('2098-06-09', '2098-06-21');
    expect(deux.message).toBe(`2 livraisons sont prévues pendant cette période : « ${oeufs.label} » le 10 juin 2098, « ${epicerie.label} » le 20 juin 2098. Déplacez-les avant de déclarer la fermeture.`);

    expect((await fermer('2098-06-09', '2098-06-09')).code).toBe(200);
    expect((await fermer('2098-06-11', '2098-06-12')).code).toBe(200);

    const deplacee = await appel('PUT', `/closures/${fermetures[1]}`, { startDate: '2098-06-11', endDate: '2098-06-20' });
    expect(deplacee.code).toBe(400);
    expect(deplacee.message).toContain(`« ${epicerie.label} » le 20 juin 2098`);
  });

  it('laisse passer une livraison déjà passée, pas celle du jour', async () => {
    await saison(oeufs, '2020-01-11');
    expect((await fermer('2020-01-10', '2020-01-12')).code).toBe(200);

    const aujourdhui = parisIsoDay();
    await saison(epicerie, aujourdhui);
    const refus = await fermer(aujourdhui, aujourdhui);
    expect(refus.code).toBe(400);
    expect(refus.message).toContain(`« ${epicerie.label} »`);
  });

  it('refuse une date de livraison ajoutée ou déplacée dans une fermeture, au jour près', async () => {
    await fermer('2098-08-01', '2098-08-07');
    const sais = await saison(oeufs, '2098-07-20');
    const dates = `/extra-contract-seasons/${sais.id}/dates`;

    const ajout = await appel('POST', dates, { date: '2098-08-07' });
    expect(ajout.code).toBe(409);
    expect(ajout.message).toBe('L\'AMAP est fermée du 1 août 2098 au 7 août 2098 : choisissez un autre jour de livraison.');
    expect((await appel('POST', dates, { date: '2098-08-08' })).code).toBe(201);
    expect((await appel('POST', dates, { date: '2098-07-31' })).code).toBe(201);

    const deplacement = await appel('PUT', `${dates}/${sais.dates[0].id}`, { date: '2098-08-01' });
    expect(deplacement.code).toBe(409);
    expect((await prisma.extraContractDate.findUnique({ where: { id: sais.dates[0].id } })).date).toEqual(parisMidnight('2098-07-20'));
  });
});

describe('Supprimer une fermeture', () => {
  it('dément celle qui a été annoncée, par le même canal', async () => {
    const { corps } = await fermer('2098-09-01', '2098-09-03', true);
    const id = corps.data.closure.id;
    expect(await annoncee(id)).toBeInstanceOf(Date);
    expect(lancerDiffusion).toHaveBeenCalledTimes(1);

    const suppression = await appel('DELETE', `/closures/${id}`);

    expect(suppression.code).toBe(200);
    expect(suppression.message).toBe('Fermeture supprimée. Annonce en cours d\'envoi vers 1 abonné(s) : le suivi s\'affiche dans l\'écran Communication.');
    expect(lancerDiffusion).toHaveBeenCalledTimes(2);
    const [{ newsletter, recipients }] = lancerDiffusion.mock.calls[1];
    expect(newsletter).toMatchObject({
      subject: 'Fermeture de l\'AMAP du 1 septembre 2098 au 3 septembre 2098 annulée',
      type: 'ALERT',
      target: 'ACTIVE_SUBSCRIBERS',
    });
    expect(newsletter.content).toContain('La fermeture annoncée du 1 septembre 2098 au 3 septembre 2098 est <strong>annulée</strong> : les distributions ont lieu normalement pendant cette période.');
    expect(recipients).toEqual([DEST]);
    expect(destinataires).toHaveBeenLastCalledWith({ target: 'ACTIVE_SUBSCRIBERS', type: 'ALERT' });
  });

  it('se tait pour celle qui n\'a jamais été annoncée, faute d\'envoi ou faute d\'abonné', async () => {
    const muette = await fermer('2098-10-01', '2098-10-02');
    destinataires.mockResolvedValueOnce([]);
    const sansAbonne = await fermer('2098-10-10', '2098-10-11', true);
    for (const { corps } of [muette, sansAbonne]) expect(await annoncee(corps.data.closure.id)).toBeNull();

    for (const { corps } of [muette, sansAbonne]) {
      const suppression = await appel('DELETE', `/closures/${corps.data.closure.id}`);
      expect(suppression.message).toBe('Fermeture supprimée');
    }
    expect(lancerDiffusion).not.toHaveBeenCalled();
    expect(await prisma.newsletter.count({ where: { createdBy: adminId, subject: { contains: 'octobre 2098 annulée' } } })).toBe(0);
  });

  it('retient l\'annonce faite à la modification', async () => {
    const { corps } = await fermer('2098-11-01', '2098-11-02');
    await appel('PUT', `/closures/${corps.data.closure.id}`, { startDate: '2098-11-03', endDate: '2098-11-04', notify: true });

    expect(await annoncee(corps.data.closure.id)).toBeInstanceOf(Date);
  });
});
