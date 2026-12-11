/* La fiche d'une ferme côté équipe : sa rue, son exploitant·e et son SIRET se
   saisissent dans la section « Contrats », et enregistrer la fiche garde la rue
   qu'elle avait. */

import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma } from '../helpers/base.js';
import { creerCompte, ouvrirSession } from '../helpers/comptes.js';

const MARQUE = `parcours-fermes-${randomUUID()}`;
const comptes = { email: { startsWith: MARQUE } };
const NOM = `Ferme ${MARQUE.slice(-6)}`;

let admin;
let ferme;

test.beforeAll(async () => {
  admin = await creerCompte({ email: `${MARQUE}-equipe@example.invalid`, prenom: 'Equipe', nom: 'Fermes', role: 'ADMIN' });
  ferme = await prisma.producer.create({
    data: {
      name: NOM,
      email: `${MARQUE}-ferme@example.invalid`,
      description: 'Farines et lentilles',
      address: '3 chemin du Parcours',
      postalCode: '45300',
      city: 'Testville',
    },
  });
});

test.afterAll(async () => {
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

test('l\'équipe donne à la ferme son exploitant·e et son SIRET ; sa rue reste', async ({ browser }) => {
  const contexte = await browser.newContext();
  await ouvrirSession(contexte, admin);
  const equipe = await contexte.newPage();

  await equipe.goto('/admin/producteurs');
  await equipe.getByLabel('Rechercher un producteur').fill(NOM);
  await equipe.locator('.admin-table-row', { hasText: NOM }).getByRole('button', { name: 'Modifier' }).click();

  const fiche = equipe.getByRole('dialog', { name: 'Producteur' });
  await expect(fiche.getByLabel('Adresse (rue)', { exact: true })).toHaveValue('3 chemin du Parcours');
  await fiche.getByLabel('Exploitant·e', { exact: true }).fill('Camille Exemple');
  await fiche.getByLabel('SIRET', { exact: true }).fill('123 456 789 00012');
  await fiche.getByRole('button', { name: 'Enregistrer' }).click();

  const succes = equipe.getByRole('dialog', { name: 'Producteur modifié' });
  await expect(succes).toBeVisible();
  expect(await prisma.producer.findUnique({ where: { id: ferme.id }, select: { address: true, representative: true, siret: true } }))
    .toEqual({ address: '3 chemin du Parcours', representative: 'Camille Exemple', siret: '12345678900012' });

  await contexte.close();
});
