/* L'entrée sur le site : un visiteur s'inscrit, se heurte à son adresse non
   confirmée, confirme par le lien reçu et se connecte ; un compte d'avant les
   CGU en vigueur doit les accepter avant d'entrer, l'écran du site étant le
   seul à l'arrêter. */

import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma } from '../helpers/base.js';
import { MOT_DE_PASSE, creerCompte, envoyerConnexion, seConnecter } from '../helpers/comptes.js';
import { attendreCourriel } from '../helpers/courriels.js';
import { CGU_VERSION } from '../../backend/src/config/cgu.js';

const MARQUE = `parcours-inscription-${randomUUID()}`;

test.afterAll(async () => {
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

test('un visiteur s\'inscrit, confirme son adresse par le lien reçu et se connecte', async ({ page }) => {
  const email = `${MARQUE}-visiteur@example.invalid`;

  await page.goto('/auth/register');
  await page.getByLabel(/^Prénom/).fill('Adèle');
  await page.getByLabel(/^Nom/).fill('Inscription');
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel(/^Téléphone/).fill('0612345678');
  await page.getByLabel(/^Mot de passe/).fill(MOT_DE_PASSE);
  await page.getByLabel(/^Confirmer le mot de passe/).fill(MOT_DE_PASSE);
  await page.getByRole('checkbox', { name: /accepte les conditions générales/ }).check();
  await expect(page.getByRole('checkbox', { name: /lettre d'information/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifiez votre boîte mail.' })).toBeVisible();
  // Le compte se crée après la réponse : un robot le devancerait.
  await expect.poll(() => prisma.user.count({ where: { email } })).toBe(1);

  // Pressé, il essaie de se connecter avant d'avoir ouvert le courriel.
  await page.goto('/auth/login');
  await envoyerConnexion(page, email);
  await expect(page.getByText('Cette adresse n\'est pas encore confirmée.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'faites-vous en renvoyer un' })).toBeVisible();

  const courriel = await attendreCourriel({ a: email, objet: 'Confirmez votre adresse email' });
  const lien = new URL(courriel.HTML.match(/href="([^"]*\/auth\/confirm-email\/[^"]+)"/)[1]);
  await page.goto(lien.pathname);
  await page.getByRole('button', { name: 'Confirmer mon adresse' }).click();
  await expect(page.getByRole('heading', { name: 'Email confirmé !' })).toBeVisible();

  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL('**/auth/login');
  await envoyerConnexion(page, email);
  await page.waitForURL((url) => url.pathname === '/');
  await page.goto('/compte');
  await expect(page.getByRole('heading', { name: 'Mon compte.' })).toBeVisible();

  const compte = await prisma.user.findUnique({ where: { email }, include: { cguAcceptances: true } });
  expect(compte.emailVerified).toBe(true);
  expect(compte.newsletterOptIn).toBe(false);
  expect(compte.cguAcceptances.map((acceptation) => acceptation.version)).toEqual([CGU_VERSION]);
});

test('un compte d\'avant les CGU en vigueur doit les accepter avant d\'entrer', async ({ page }) => {
  const email = `${MARQUE}-ancien@example.invalid`;
  await creerCompte({ email, prenom: 'Basile', nom: 'Ancien', cgu: false });

  await seConnecter(page, email, '/compte');
  await expect(page.getByRole('heading', { name: 'Conditions générales d’utilisation' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mon compte.' })).toHaveCount(0);

  await page.getByRole('checkbox', { name: /accepte les conditions générales/ }).check();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: 'Mon compte.' })).toBeVisible();

  const acceptations = await prisma.cguAcceptance.findMany({ where: { user: { email } } });
  expect(acceptations.map((acceptation) => acceptation.version)).toEqual([CGU_VERSION]);
});
