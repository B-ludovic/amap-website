/* Modifier son profil et son adresse email, par le vrai routeur contre la base de
   test. L'email ne change qu'au clic sur le lien envoyé à la nouvelle adresse ;
   une adresse déjà prise reçoit la même réponse, sans courriel. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { attendreQue } from '../helpers/attente.js';

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendEmailChangeConfirmation: vi.fn(async () => ({ success: true })),
    sendEmailChanged: vi.fn(async () => ({ success: true })),
  },
}));

const emailService = (await import('../../src/services/email.service.js')).default;
const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;

const MARQUE = `modification-profil-${randomUUID()}`;
const MDP = 'Modification-Profil-2026!';
const EMPREINTE = bcrypt.hashSync(MDP, 4);
const DEMANDE = 'Si cette adresse n\'est pas déjà celle d\'un autre compte, un lien de confirmation vient d\'y être envoyé. Votre compte garde l\'adresse actuelle jusqu\'au clic sur ce lien, valable 24 heures.';
const LIEN_INVALIDE = 'Lien invalide ou expiré : refaites la demande depuis votre espace adhérent.';
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let debut;
let rang = 0;

const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;

const adherent = async (donnees = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: adresse(`adherent${rang}`),
      password: EMPREINTE,
      firstName: 'Profil',
      lastName: `Adherent${rang}`,
      phone: '06 00 00 00 00',
      address: '1 Rue Du Test, 75001 Paris',
      role: 'MEMBER',
      emailVerified: true,
      ...donnees,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const appel = async (chemin, { method = 'POST', cookie, body } = {}) => {
  const res = await fetch(`${base}/auth${chemin}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
};

const modifier = (user, body) => appel('/me', { method: 'PATCH', cookie: user?.cookie, body });
// Le lien part après la réponse : on laisse finir ce travail avant de regarder.
const laisserFiler = () => new Promise((resolve) => setTimeout(resolve, 200));
const demander = async (user, email, password = MDP) => {
  const reponse = await appel('/me/email', { cookie: user.cookie, body: { email, password } });
  await laisserFiler();
  return reponse;
};
const confirmer = (token) => appel(`/confirm-email-change/${token}`);
const relire = (user) => prisma.user.findUnique({ where: { id: user.id } });

// Le jeton en clair n'existe que dans le courriel : on le reprend de l'appel simulé.
const jetonEnvoye = () => emailService.sendEmailChangeConfirmation.mock.calls.at(-1)[2];

beforeAll(async () => {
  debut = new Date();
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterAll(async () => {
  const users = await prisma.user.findMany({ where: comptes, select: { id: true } });
  await prisma.auditLog.deleteMany({ where: { targetId: { in: users.map((u) => u.id) }, createdAt: { gte: debut } } });
  await prisma.user.deleteMany({ where: comptes });
  await new Promise((resolve) => serveur.close(resolve));
});

describe('PATCH /auth/me', () => {
  it('enregistre les noms, le téléphone et l\'adresse sous la forme de l\'inscription et de la demande', async () => {
    const jade = await adherent();
    const { statut, corps } = await modifier(jade, {
      firstName: 'jade', lastName: 'martin', phone: '+33 6 61 19 17 37',
      street: '12 rue des fleurs', postalCode: '92140', city: 'clamart',
    });

    expect(statut).toBe(200);
    expect(corps.message).toBe('Vos informations sont enregistrées.');
    expect(corps.data.user).toMatchObject({
      firstName: 'Jade', lastName: 'MARTIN', phone: '06 61 19 17 37',
      address: '12 Rue Des Fleurs, 92140 Clamart', email: jade.email, cguAccepted: false,
    });
    expect(corps.data.user.password).toBeUndefined();
    expect(await relire(jade)).toMatchObject({ firstName: 'Jade', address: '12 Rue Des Fleurs, 92140 Clamart' });
  });

  it('efface l\'adresse quand ses trois champs sont vides', async () => {
    const tom = await adherent();
    const { statut } = await modifier(tom, { firstName: 'Tom', lastName: 'Petit', phone: '0600000000', street: '', postalCode: '', city: '' });

    expect(statut).toBe(200);
    expect((await relire(tom)).address).toBeNull();
  });

  it('refuse une adresse incomplète sans rien changer', async () => {
    const zoe = await adherent();
    const { statut, corps } = await modifier(zoe, { firstName: 'Zoé', lastName: 'Roux', phone: '0600000000', street: '3 rue', postalCode: '', city: '' });

    expect(statut).toBe(400);
    expect(corps.error.message).toMatch(/^Adresse incomplète/);
    expect(await relire(zoe)).toMatchObject({ firstName: 'Profil', address: '1 Rue Du Test, 75001 Paris' });
  });

  it('ne touche ni à l\'email ni au rôle, même envoyés', async () => {
    const lea = await adherent();
    await modifier(lea, { firstName: 'Léa', lastName: 'Blanc', phone: '0600000000', email: adresse('pirate'), role: 'ADMIN' });

    expect(await relire(lea)).toMatchObject({ email: lea.email, role: 'MEMBER' });
  });

  it('demande une session', async () => {
    expect((await modifier(null, { firstName: 'Anonyme' })).statut).toBe(401);
  });
});

describe('POST /auth/me/email', () => {
  it('refuse un mauvais mot de passe sans rien mettre en attente', async () => {
    const jade = await adherent();
    const { statut } = await demander(jade, adresse('jade-nouvelle'), 'Mauvais-Mot-De-Passe-1');

    expect(statut).toBe(403);
    expect((await relire(jade)).pendingEmail).toBeNull();
    expect(emailService.sendEmailChangeConfirmation).not.toHaveBeenCalled();
  });

  it('refuse l\'adresse du compte lui-même', async () => {
    const tom = await adherent();
    const { statut, corps } = await demander(tom, tom.email.toUpperCase());

    expect(statut).toBe(400);
    expect(corps.error.message).toBe('C\'est déjà l\'adresse de votre compte.');
  });

  it('répond pareil pour une adresse déjà prise, sans courriel ni attente', async () => {
    const autre = await adherent();
    const zoe = await adherent();
    const { statut, corps } = await demander(zoe, autre.email);

    expect(statut).toBe(200);
    expect(corps.message).toBe(DEMANDE);
    expect((await relire(zoe)).pendingEmail).toBeNull();
    expect(emailService.sendEmailChangeConfirmation).not.toHaveBeenCalled();
  });

  it('met la nouvelle adresse en attente et lui envoie un lien, le compte garde l\'ancienne', async () => {
    const lea = await adherent();
    const { statut, corps } = await demander(lea, `  ${adresse('Lea-Nouvelle').toUpperCase()} `);

    expect(statut).toBe(200);
    expect(corps.message).toBe(DEMANDE);
    const apres = await relire(lea);
    expect(apres).toMatchObject({ email: lea.email, pendingEmail: adresse('lea-nouvelle') });
    expect(emailService.sendEmailChangeConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({ id: lea.id }), adresse('lea-nouvelle'), expect.any(String)
    );
    expect(apres.pendingEmailToken).toBe(createHash('sha256').update(jetonEnvoye()).digest('hex'));
    expect(apres.pendingEmailTokenExpiry.getTime()).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
  });
});

describe('Le délai de réponse ne dit pas si l\'adresse est prise', () => {
  it('répond sans attendre l\'envoi du lien', async () => {
    const mia = await adherent();
    let ouvrir;
    emailService.sendEmailChangeConfirmation.mockImplementationOnce(
      () => new Promise((resolve) => { ouvrir = () => resolve({ success: true }); })
    );

    const { statut } = await appel('/me/email', { cookie: mia.cookie, body: { email: adresse('mia-nouvelle'), password: MDP } });

    expect(statut).toBe(200);
    await attendreQue(() => emailService.sendEmailChangeConfirmation.mock.calls.length === 1, { intitule: 'l\'envoi retenu' });
    ouvrir();
  });
});

describe('POST /auth/confirm-email-change/:token', () => {
  it('fait la bascule, coupe les liens de réinitialisation et prévient l\'ancienne adresse', async () => {
    const jade = await adherent({ resetToken: `${MARQUE}-reset`, resetTokenExpiry: new Date(Date.now() + 60 * 60 * 1000) });
    await demander(jade, adresse('jade-bascule'));
    const { statut, corps } = await confirmer(jetonEnvoye());

    expect(statut).toBe(200);
    expect(corps.message).toBe('Adresse email confirmée : la connexion et nos emails passent désormais par cette adresse.');
    expect(await relire(jade)).toMatchObject({
      email: adresse('jade-bascule'), emailVerified: true,
      pendingEmail: null, pendingEmailToken: null, pendingEmailTokenExpiry: null,
      resetToken: null, resetTokenExpiry: null,
    });
    expect(emailService.sendEmailChanged).toHaveBeenCalledWith(expect.objectContaining({ email: jade.email, firstName: 'Profil' }));
  });

  it('ne sert qu\'une fois', async () => {
    const tom = await adherent();
    await demander(tom, adresse('tom-bascule'));
    const jeton = jetonEnvoye();
    await confirmer(jeton);

    expect(await confirmer(jeton)).toMatchObject({ statut: 400, corps: { error: { message: LIEN_INVALIDE } } });
  });

  it('refuse un lien expiré ou celui d\'un compte supprimé', async () => {
    const zoe = await adherent();
    await demander(zoe, adresse('zoe-bascule'));
    await prisma.user.update({ where: { id: zoe.id }, data: { pendingEmailTokenExpiry: new Date(Date.now() - 1000) } });
    expect((await confirmer(jetonEnvoye())).statut).toBe(400);

    const lea = await adherent();
    await demander(lea, adresse('lea-bascule'));
    await prisma.user.update({ where: { id: lea.id }, data: { deletedAt: new Date() } });
    expect((await confirmer(jetonEnvoye())).statut).toBe(400);
    expect((await relire(lea)).email).toBe(lea.email);
  });

  it('refuse une adresse prise entre la demande et le clic, et vide l\'attente', async () => {
    const jade = await adherent();
    await demander(jade, adresse('convoitee'));
    await adherent({ email: adresse('convoitee') });

    expect(await confirmer(jetonEnvoye())).toMatchObject({ statut: 400, corps: { error: { message: LIEN_INVALIDE } } });
    expect(await relire(jade)).toMatchObject({ email: jade.email, pendingEmail: null, pendingEmailToken: null });
    expect(emailService.sendEmailChanged).not.toHaveBeenCalled();
  });
});
