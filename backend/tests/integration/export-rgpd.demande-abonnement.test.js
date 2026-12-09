/* L'export RGPD restitue chaque demande d'abonnement avec le message écrit par
   l'adhérent et les coordonnées copiées de son profil à l'envoi, sans la note
   interne de l'admin. Par le vrai routeur, contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';

const MARQUE = `export-demande-${randomUUID()}`;
const MDP = 'Export-Demande-2026!';
const MESSAGE = `Je préfère retirer mon panier le jeudi. ${MARQUE}`;
const NOTE_INTERNE = `note-interne-${MARQUE}`;

let adherent;
let serveur;
let base;

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const texte = await res.text();
  const jeton = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  return { statut: res.status, texte, jeton };
}

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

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

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  if (adherent) {
    await prisma.auditLog.deleteMany({ where: { adminId: adherent.id } });
    await prisma.subscriptionRequest.deleteMany({ where: { userId: adherent.id } });
    await prisma.user.delete({ where: { id: adherent.id } });
  }
  await prisma.$disconnect();
});

describe('Export RGPD des demandes d\'abonnement', () => {
  it('donne le message et les coordonnées copiées à l\'envoi, sans la note de l\'admin', async () => {
    adherent = await prisma.user.create({
      data: {
        email: `${MARQUE}@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Camille',
        lastName: 'Export',
        phone: '06 11 11 11 11',
        role: 'MEMBER',
        emailVerified: true,
      },
    });
    const grille = await prisma.pricingGrid.findFirst();

    // Le profil a changé depuis l'envoi : la demande garde les anciennes valeurs.
    const demande = await prisma.subscriptionRequest.create({
      data: {
        userId: adherent.id,
        firstName: 'Camille-Ancien',
        lastName: 'Export-Ancien',
        email: `ancien-${MARQUE}@example.invalid`,
        phone: '06 22 22 22 22',
        type: 'ANNUAL',
        basketSize: 'SMALL',
        paymentType: '3',
        contractStart: new Date('2027-01-07T00:00:00Z'),
        contractEnd: new Date('2027-12-16T00:00:00Z'),
        deliveredWeeks: 49,
        pricingGridId: grille.id,
        message: MESSAGE,
        status: 'IN_PROGRESS',
        adminNotes: NOTE_INTERNE,
        createdAt: new Date('2026-12-04T10:00:00Z'),
      },
    });

    const { jeton } = await appel('POST', '/auth/login', { body: { email: adherent.email, password: MDP } });
    expect(jeton).toBeDefined();

    const { statut, texte } = await appel('GET', '/auth/me/export', { cookie: jeton });
    expect(statut).toBe(200);
    expect(texte).not.toContain(NOTE_INTERNE);

    const { data } = JSON.parse(texte);
    expect(data.subscriptionRequests).toEqual([
      {
        firstName: 'Camille-Ancien',
        lastName: 'Export-Ancien',
        email: `ancien-${MARQUE}@example.invalid`,
        phone: '06 22 22 22 22',
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        paymentType: '3',
        paymentMethod: 'CHEQUE',
        message: MESSAGE,
        status: 'IN_PROGRESS',
        createdAt: demande.createdAt.toISOString(),
      },
    ]);
  });
});
