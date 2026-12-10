/* Les courriels de l'API arrivent dans la boîte de Mailpit, d'où un parcours les
   lit : le formulaire de contact écrit au collectif sans qu'aucun compte existe. */

import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { attendreCourriel } from '../helpers/courriels.js';
import { prisma } from '../helpers/base.js';

const MARQUE = `courriels-${randomUUID()}`;
const VISITEUR = `${MARQUE}@example.invalid`;

test.afterAll(async () => {
  await prisma.contactMessage.deleteMany({ where: { email: VISITEUR } });
  await prisma.emailLog.deleteMany({ where: { subject: { contains: MARQUE } } });
  await prisma.$disconnect();
});

test('le message du formulaire de contact arrive dans la boîte du collectif', async ({ page }) => {
  await page.goto('/contact');
  await page.getByLabel(/^Nom complet/).fill('Visiteur Parcours');
  await page.getByLabel(/^Email/).fill(VISITEUR);
  await page.getByLabel(/^Sujet/).fill(`Essai ${MARQUE}`);
  await page.getByLabel(/^Message/).fill('Bonjour, ceci est un essai.');
  await page.getByRole('button', { name: 'Envoyer le message' }).click();
  await expect(page.getByText('Message envoyé')).toBeVisible();

  const courriel = await attendreCourriel({ a: 'contact@auxptitspois.test', objet: MARQUE });
  expect(courriel.Subject).toBe(`[Contact] Essai ${MARQUE}`);
  expect(courriel.ReplyTo.map((destinataire) => destinataire.Address)).toEqual([VISITEUR]);
  expect(courriel.Text).toContain('Bonjour, ceci est un essai.');
});
