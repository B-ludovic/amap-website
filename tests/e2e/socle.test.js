/* Le site construit parle à l'API assemblée par app.js, et l'API à la base :
   une connexion refusée fait l'aller et le retour sans créer de compte. */

import { test, expect } from '@playwright/test';

test('une connexion refusée revient de la base jusqu\'à l\'écran', async ({ page }) => {
  await page.goto('/auth/login');
  await page.getByLabel('Email', { exact: true }).fill('personne@example.invalid');
  await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-faux');
  await page.getByRole('button', { name: 'Se connecter' }).click();

  const fenetre = page.getByRole('dialog', { name: 'Erreur de connexion' });
  await expect(fenetre).toContainText('Email ou mot de passe incorrect.');
});
