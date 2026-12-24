/* Messages qu'un inconnu fait partir sans session : au plus un par type, par
   adresse et par heure, et un plafond quotidien pour l'ensemble. Par les vrais
   routeurs, contre la base de test ; EmailLog est semé à la main. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import { prisma } from '../../src/config/database.js';
import { CGU_VERSION } from '../../src/config/cgu.js';
import { parisIsoDay, parisMidnight } from '../../src/utils/parisDate.js';
import { attendreQue } from '../helpers/attente.js';

const { envois, noter, relais } = vi.hoisted(() => {
  const envois = [];
  // relais.porte : une promesse posée par un test retient tout envoi jusqu'à sa résolution.
  const relais = { porte: null };
  const noter = (kind) => async (cible) => {
    await relais.porte;
    envois.push({ kind, to: cible.email });
    return { success: true };
  };
  return { envois, noter, relais };
});

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendEmailVerification: noter('EMAIL_VERIFICATION'),
    sendAccountAlreadyExists: noter('ACCOUNT_ALREADY_EXISTS'),
    sendPasswordResetEmail: noter('PASSWORD_RESET'),
    sendProducerInquiryConfirmation: noter('PRODUCER_INQUIRY_CONFIRMATION'),
    // L'avis à l'équipe a son propre plafond : avis-equipe.depots.test.js.
    sendProducerInquiryNotice: async () => ({ success: true }),
  },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;
const producerInquiriesRoutes = (await import('../../src/routes/producer-inquiries.routes.js')).default;
const { KINDS_PUBLICS } = await import('../../src/services/publicEmailGuard.service.js');

const MARQUE = `envois-publics-${randomUUID()}`;
const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;
const MINUTE = 60 * 1000;
const jeton = (nom) => `${MARQUE}-jeton-${nom}`;

let serveur;
let base;

const poster = async (chemin, corps) => {
  const res = await fetch(`${base}${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corps),
  });
  return { statut: res.status, corps: await res.json() };
};

const compte = (nom, champs = {}) => prisma.user.create({
  data: {
    email: adresse(nom),
    password: 'sans-objet',
    firstName: 'Camille',
    lastName: nom,
    role: 'MEMBER',
    emailVerified: true,
    ...champs,
  },
});

const trace = (to, kind, { ilYa = 10 * MINUTE, status = 'SENT' } = {}) => prisma.emailLog.create({
  data: { to, kind, status, subject: 'semé par le test', sentAt: new Date(Date.now() - ilYa) },
});

const inscription = (email) => ({
  email,
  password: 'Envois-Publics-2026!',
  firstName: 'Camille',
  lastName: 'Renard',
  phone: '06 12 34 56 78',
  cguVersion: CGU_VERSION,
});

const candidature = (email) => ({
  firstName: 'Nadia',
  lastName: 'Benali',
  email,
  phone: '06 12 34 56 78',
  farmName: 'Ferme des Trois Chênes',
  address: '4 chemin des Prés',
  city: 'Milly-la-Forêt',
  postalCode: '91490',
  products: 'Légumes de saison',
  isBio: false,
});

// Le lien de réinitialisation part après la réponse : rien à attendre quand rien ne doit partir.
const laisserFiler = () => new Promise((resolve) => setTimeout(resolve, 200));
const attendreEnvois = (n) => attendreQue(() => envois.length === n, { intitule: `${n} envoi(s)` });

const envoyesDuJour = () => prisma.emailLog.count({
  where: { status: 'SENT', kind: { in: KINDS_PUBLICS }, sentAt: { gte: parisMidnight(parisIsoDay()) } },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/producer-inquiries', producerInquiriesRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

beforeEach(() => {
  envois.length = 0;
  process.env.PUBLIC_EMAIL_DAILY_CAP = '1000000';
});

afterEach(() => {
  delete process.env.PUBLIC_EMAIL_DAILY_CAP;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.producerInquiry.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

describe('Mot de passe oublié', () => {
  it('ne renvoie rien dans l\'heure, et le lien déjà reçu reste valable', async () => {
    const user = await compte('oubli-recent', { resetToken: jeton('oubli-recent') });
    await trace(user.email, 'PASSWORD_RESET');

    const { statut } = await poster('/auth/forgot-password', { email: user.email });
    await laisserFiler();

    expect(statut).toBe(200);
    expect(envois).toHaveLength(0);
    expect((await prisma.user.findUnique({ where: { id: user.id } })).resetToken).toBe(jeton('oubli-recent'));
  });

  it('renvoie une fois l\'heure passée', async () => {
    const user = await compte('oubli-ancien', { resetToken: jeton('oubli-ancien') });
    await trace(user.email, 'PASSWORD_RESET', { ilYa: 61 * MINUTE });

    await poster('/auth/forgot-password', { email: user.email });
    await attendreEnvois(1);

    expect(envois).toEqual([{ kind: 'PASSWORD_RESET', to: user.email }]);
    expect((await prisma.user.findUnique({ where: { id: user.id } })).resetToken).not.toBe(jeton('oubli-ancien'));
  });

  it('renvoie quand l\'envoi précédent a échoué', async () => {
    const user = await compte('oubli-echec');
    await trace(user.email, 'PASSWORD_RESET', { status: 'FAILED' });

    await poster('/auth/forgot-password', { email: user.email });

    await attendreEnvois(1);
  });

  it('renvoie quand seul un autre type est parti dans l\'heure', async () => {
    const user = await compte('oubli-autre-type');
    await trace(user.email, 'ACCOUNT_ALREADY_EXISTS');

    await poster('/auth/forgot-password', { email: user.email });

    await attendreEnvois(1);
  });

  it('répond sans attendre l\'envoi, comme pour une adresse inconnue', async () => {
    const user = await compte('oubli-sans-attente');
    let ouvrir;
    relais.porte = new Promise((resolve) => { ouvrir = resolve; });

    try {
      const connue = await poster('/auth/forgot-password', { email: user.email });
      const inconnue = await poster('/auth/forgot-password', { email: adresse('oubli-jamais-inscrite') });

      expect(envois).toHaveLength(0);
      expect(connue).toEqual(inconnue);
    } finally {
      ouvrir();
      relais.porte = null;
    }

    await attendreEnvois(1);
    expect(envois).toEqual([{ kind: 'PASSWORD_RESET', to: user.email }]);
  });
});

describe('Inscription sur une adresse déjà prise', () => {
  it('répond comme d\'habitude sans réécrire dans l\'heure', async () => {
    const user = await compte('deja-pris');
    await trace(user.email, 'ACCOUNT_ALREADY_EXISTS');

    const { statut, corps } = await poster('/auth/register', inscription(user.email));
    await laisserFiler();

    expect(statut).toBe(201);
    expect(corps.success).toBe(true);
    expect(envois).toHaveLength(0);
  });
});

describe('Inscription : même délai, adresse libre ou prise', () => {
  it('répond avant de créer le compte comme avant de prévenir le titulaire', async () => {
    const prise = await compte('inscription-prise');
    let ouvrir;
    relais.porte = new Promise((resolve) => { ouvrir = resolve; });

    try {
      const libre = await poster('/auth/register', inscription(adresse('inscription-libre')));
      expect(await prisma.user.findUnique({ where: { email: adresse('inscription-libre') } })).toBeNull();

      const dejaPrise = await poster('/auth/register', inscription(prise.email));
      expect(dejaPrise).toEqual(libre);
      expect(envois).toHaveLength(0);
    } finally {
      ouvrir();
      relais.porte = null;
    }

    await attendreQue(() => envois.length === 2, { delaiMs: 5000, intitule: 'les deux envois' });
  });
});

describe('Renvoi du lien de confirmation', () => {
  it('ne renvoie rien dans l\'heure, et le jeton reste celui déjà reçu', async () => {
    const user = await compte('renvoi', {
      emailVerified: false,
      emailVerifyToken: jeton('renvoi'),
      emailVerifyTokenExpiry: new Date(Date.now() + 23 * 60 * MINUTE),
    });
    await trace(user.email, 'EMAIL_VERIFICATION', { ilYa: 30 * MINUTE });

    const { statut } = await poster('/auth/resend-confirmation', { email: user.email });
    await laisserFiler();

    expect(statut).toBe(200);
    expect(envois).toHaveLength(0);
    expect((await prisma.user.findUnique({ where: { id: user.id } })).emailVerifyToken).toBe(jeton('renvoi'));
  });
});

describe('Candidature producteur', () => {
  it('compte l\'adresse sans tenir compte des majuscules', async () => {
    await trace(adresse('candidate'), 'PRODUCER_INQUIRY_CONFIRMATION');

    const { statut } = await poster('/producer-inquiries', candidature(adresse('candidate').toUpperCase()));

    expect(statut).toBe(201);
    expect(envois).toHaveLength(0);
    const enregistree = await prisma.producerInquiry.findFirst({ where: { email: adresse('candidate') } });
    expect(enregistree).not.toBeNull();
  });
});

describe('Plafond du jour', () => {
  it('ne laisse plus rien partir une fois atteint, et le signale une seule fois', async () => {
    await trace(adresse('plafond-seme'), 'EMAIL_VERIFICATION', { ilYa: 0 });
    process.env.PUBLIC_EMAIL_DAILY_CAP = String(await envoyesDuJour());
    const avertissement = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const premier = await poster('/auth/register', inscription(adresse('plafond-1')));
    await poster('/auth/register', inscription(adresse('plafond-2')));
    await attendreQue(() => avertissement.mock.calls.length > 0, { delaiMs: 5000, intitule: 'l\'avertissement' });
    await laisserFiler();

    expect(premier.statut).toBe(201);
    expect(await prisma.user.findUnique({ where: { email: adresse('plafond-1') } })).not.toBeNull();
    expect(envois).toHaveLength(0);
    expect(avertissement).toHaveBeenCalledTimes(1);
    avertissement.mockRestore();
  });

  it('laisse partir tant qu\'il n\'est pas atteint', async () => {
    process.env.PUBLIC_EMAIL_DAILY_CAP = String(await envoyesDuJour() + 1);

    await poster('/auth/register', inscription(adresse('sous-plafond')));
    await attendreQue(() => envois.length === 1, { delaiMs: 5000, intitule: 'l\'envoi' });

    expect(envois).toEqual([{ kind: 'EMAIL_VERIFICATION', to: adresse('sous-plafond') }]);
  });
});
