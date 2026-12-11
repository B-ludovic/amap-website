/* L'écran « Contrats » de l'équipe : un contrat créé éteint, son adresse
   proposée depuis le nom, une saison qui prend sa ferme, puis le contrat montré,
   que l'adhérent découvre alors dans son espace. L'ancienne adresse de l'écran
   redirige vers la nouvelle. */

import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma } from '../helpers/base.js';
import { creerCompte, ouvrirSession } from '../helpers/comptes.js';

const MARQUE = `parcours-contrats-${randomUUID()}`;
const COURT = MARQUE.slice(-6);
const comptes = { email: { startsWith: MARQUE } };
// Trois lettres tirées de la marque : un préfixe que rien d'autre ne porte.
const PREFIXE = [...MARQUE.slice(-3)].map((c) => String.fromCharCode(65 + (parseInt(c, 16) % 26))).join('');
const NOM = `Contrat pommes ${COURT}`;
const ADRESSE = `pommes-${COURT}`;

let admin;
let adherente;
let ferme;

test.beforeAll(async () => {
  admin = await creerCompte({ email: `${MARQUE}-equipe@example.invalid`, prenom: 'Equipe', nom: 'Contrats', role: 'ADMIN' });
  adherente = await creerCompte({ email: `${MARQUE}-adherente@example.invalid`, prenom: 'Lou', nom: 'Contrats' });
  ferme = await prisma.producer.create({ data: { name: `Verger ${COURT}`, email: `${MARQUE}-ferme@example.invalid` } });
});

test.afterAll(async () => {
  const contrat = await prisma.extraContract.findUnique({ where: { slug: ADRESSE } });
  if (contrat) {
    await prisma.extraContractRequest.deleteMany({ where: { contractId: contrat.id } });
    await prisma.extraContractSeason.deleteMany({ where: { contractId: contrat.id } });
    await prisma.extraContract.delete({ where: { id: contrat.id } });
  }
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

async function ouvrir(browser, compte) {
  const contexte = await browser.newContext();
  await ouvrirSession(contexte, compte);
  return contexte.newPage();
}

async function confirmer(page, titre) {
  await page.getByRole('dialog', { name: titre }).getByRole('button', { name: 'OK' }).click();
  const succes = page.getByRole('dialog', { name: 'Contrat' });
  await expect(succes).toBeVisible();
  await succes.getByRole('button', { name: 'OK' }).click();
}

test('l\'équipe crée un contrat éteint, lui donne une saison puis le montre ; l\'adhérente le voit alors', async ({ browser }) => {
  const equipe = await ouvrir(browser, admin);
  const lou = await ouvrir(browser, adherente);

  await equipe.goto('/admin/contrats');
  await equipe.getByRole('button', { name: 'Nouveau contrat' }).click();
  const creation = equipe.getByRole('dialog', { name: 'Nouveau contrat' });
  await creation.getByLabel('Nom *', { exact: true }).fill(NOM);
  await expect(creation.getByLabel('Adresse *', { exact: true })).toHaveValue(ADRESSE);
  await creation.getByLabel('Type de produits *', { exact: true }).fill('pommes');
  await creation.getByLabel('Préfixe des numéros *', { exact: true }).fill(PREFIXE.toLowerCase());
  await creation.getByLabel('Ferme', { exact: true }).selectOption({ label: ferme.name });
  await creation.getByRole('button', { name: 'Créer le contrat, éteint' }).click();

  await equipe.waitForURL(`**/admin/contrats/${ADRESSE}`);
  await expect(equipe.getByRole('heading', { name: NOM })).toBeVisible();
  await expect(equipe.getByText('Éteint', { exact: true })).toBeVisible();
  await expect(equipe.getByText(PREFIXE, { exact: true })).toBeVisible();

  await lou.goto('/compte');
  await expect(lou.getByText('Contrat épicerie', { exact: true })).toBeVisible();
  await expect(lou.getByText(NOM, { exact: true })).toHaveCount(0);

  await equipe.getByRole('button', { name: 'Nouvelle saison' }).click();
  const saison = equipe.getByRole('dialog', { name: 'Nouvelle saison' });
  await saison.getByLabel('Libellé *', { exact: true }).fill(`Pommes ${COURT} 2027`);
  await saison.getByLabel('Bénéficiaire des règlements *', { exact: true }).fill(ferme.name);
  await saison.getByRole('button', { name: 'Créer la saison en brouillon' }).click();
  await equipe.waitForURL('**/admin/contrats/saisons/*');
  await expect(equipe.getByText(ferme.name).first()).toBeVisible();
  await equipe.getByRole('link', { name: `‹ ${NOM}` }).click();

  await equipe.getByRole('button', { name: 'Montrer aux adhérents' }).click();
  await confirmer(equipe, 'Montrer aux adhérents');
  await expect(equipe.getByText('Montré aux adhérents', { exact: true })).toBeVisible();

  await lou.reload();
  await expect(lou.getByText(NOM, { exact: true })).toBeVisible();

  await equipe.goto('/admin/contrats-oeufs-epicerie');
  await equipe.waitForURL('**/admin/contrats');
  await expect(equipe.getByRole('link', { name: `Gérer — ${NOM}` })).toBeVisible();
});
