/* Le parcours d'un contrat épicerie, de la signature à la remise à la ferme :
   l'adhérent remplit son contrat, le relit, coche la case et s'engage, ce qui
   le valide ; l'équipe pointe les règlements, l'adhérent en lit l'état dans son
   espace. Une fois en chèques, jusqu'à la remise et au contrat PDF ; une fois en
   virement. L'ancienne adresse de la page mène à la nouvelle. Les sessions sont
   posées en cookie : l'écran de connexion est éprouvé par les autres parcours. */

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { prisma } from '../helpers/base.js';
import { creerCompte, ouvrirSession } from '../helpers/comptes.js';
import { attendreCourriel } from '../helpers/courriels.js';
import { parisIsoDay, parisMidnight } from '../../backend/src/utils/parisDate.js';
import { addMonths } from '../../backend/src/utils/extraContractPayments.js';
import { TRANSFER_OPEN } from '../../frontend/src/lib/payments.js';

const MARQUE = `parcours-epicerie-${randomUUID()}`;
const comptes = { email: { startsWith: MARQUE } };
const JOUR = 24 * 60 * 60 * 1000;
const BENEFICIAIRE = 'Ferme du parcours';
const CASE = 'J’ai lu le contrat et je l’accepte';

const dansJours = (jours) => parisMidnight(parisIsoDay(new Date(Date.now() + jours * JOUR)));

// « 2 juin 2027 », « 1er juin 2027 » : la date longue de l'espace adhérent.
const dateLongue = (date) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' })
  .format(date)
  .replace(/^1 /, '1er ');

let admin;
let ferme;
let saison;
let livraisons;

test.beforeAll(async () => {
  admin = await creerCompte({ email: `${MARQUE}-equipe@example.invalid`, prenom: 'Equipe', nom: 'Parcours', role: 'ADMIN' });
  ferme = await prisma.producer.create({
    data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid`, address: '3 chemin du Parcours', postalCode: '45300', city: 'Testville' },
  });
  livraisons = [dansJours(20), dansJours(60)];
  const contrat = await prisma.extraContract.findUniqueOrThrow({ where: { slug: 'epicerie' }, select: { id: true } });
  saison = await prisma.extraContractSeason.create({
    data: {
      contractId: contrat.id,
      label: 'Épicerie du parcours',
      producerId: ferme.id,
      maxPaymentCount: 2,
      chequePayee: BENEFICIAIRE,
      status: 'OPEN',
      dates: { create: livraisons.map((date) => ({ date })) },
      products: {
        create: [
          { family: 'Miels', label: 'Miel de test', description: 'Pot de 500 g', unitPriceCents: 1200, position: 0 },
          { family: 'Confitures', label: 'Confiture de test', description: 'Pot de 350 g', unitPriceCents: 650, position: 1 },
        ],
      },
    },
  });
});

test.afterAll(async () => {
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: comptes } });
  await prisma.extraContractRequest.deleteMany({ where: { user: comptes } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

async function ouvrir(browser, compte) {
  const contexte = await browser.newContext();
  await ouvrirSession(contexte, compte);
  return contexte.newPage();
}

// 2 miels à la première livraison, 3 confitures à la seconde : 43,50 €.
// La demande de l'adhérent, acceptée par l'équipe pour la saison du parcours.
const accorder = (membre) => prisma.extraContractRequest.create({
  data: { userId: membre.id, contractId: saison.contractId, status: 'APPROVED', seasonId: saison.id },
});

// Remplir, relire le contrat rempli, cocher la case et s'engager : le contrat est validé.
async function signer(adherent, nom, { moyen, fois }) {
  await adherent.goto('/compte/contrats/epicerie');
  await adherent.locator('summary', { hasText: 'Miels' }).click();
  await adherent.getByRole('textbox', { name: 'Miel de test, quantité' }).first().fill('2');
  await adherent.locator('summary', { hasText: 'Confitures' }).click();
  await adherent.getByRole('textbox', { name: 'Confiture de test, quantité' }).last().fill('3');
  await adherent.getByRole('button', { name: moyen, exact: true }).click();
  await adherent.getByLabel('Nombre de règlements').selectOption(String(fois));
  await adherent.getByRole('button', { name: 'Relire mon contrat' }).click();

  const apercu = adherent.frameLocator('iframe[title="Aperçu de votre contrat"]');
  await expect(apercu.getByText('Miel de test')).toBeVisible();
  await expect(apercu.getByText(`Adèle ${nom}`)).toBeVisible();
  await expect(apercu.getByText('43,50', { exact: false }).last()).toBeVisible();

  const engager = adherent.getByRole('button', { name: 'M’engager à payer cette commande' });
  await engager.click();
  await expect(adherent.getByText(`Cochez « ${CASE} » pour valider votre contrat.`)).toBeVisible();
  await adherent.getByLabel(CASE).check();
  await engager.click();
  await expect(adherent.getByRole('heading', { name: 'C’est signé.' })).toBeVisible();
  return prisma.extraContractOrder.findFirst({ where: { user: { lastName: nom, email: { startsWith: MARQUE } } }, include: { payments: true } });
}

async function ouvrirFiche(equipe, nom, numero) {
  await equipe.goto(`/admin/contrats/saisons/${saison.id}/commandes`);
  await equipe.getByRole('button', { name: /^Validées/ }).click();
  await equipe.getByRole('button', { name: `Voir — Adèle ${nom}` }).click();
  return equipe.getByRole('dialog', { name: `Adèle ${nom} · ${numero}` });
}

const carteContrats = (adherent) => adherent.locator('.account-card', { has: adherent.getByRole('heading', { name: 'Autres contrats' }) });

test('chèques : la commande en 2 fois devient un contrat dont les chèques sont remis à la ferme', async ({ browser }) => {
  const nom = 'Parcours Chèques';
  const email = `${MARQUE}-cheques@example.invalid`;
  const membre = await creerCompte({ email, prenom: 'Adèle', nom });
  await accorder(membre);
  const adherent = await ouvrir(browser, membre);
  const equipe = await ouvrir(browser, admin);

  const commande = await signer(adherent, nom, { moyen: 'Chèque', fois: 2 });
  expect(commande).toMatchObject({ status: 'ACCEPTED', paymentMethod: 'CHEQUE', paymentCount: 2, totalCents: 4350 });
  expect(commande.signedAt).not.toBeNull();

  // 2e règlement un mois après la première livraison, même quantième.
  const deuxieme = addMonths(parisIsoDay(livraisons[0]), 1);
  expect(commande.payments.map(({ amountCents, dueDate }) => [amountCents, dueDate && parisIsoDay(dueDate)]).sort())
    .toEqual([[2150, deuxieme], [2200, null]]);

  // La confirmation dit le numéro et les deux chèques.
  await expect(adherent.getByText(`Votre contrat n° ${commande.number}, de 43,50`, { exact: false })).toBeVisible();
  await expect(adherent.locator('.account-cheques-item')).toHaveCount(2);

  const validation = await attendreCourriel({ a: email, objet: 'votre contrat est validé' });
  expect(validation.Text).toContain(commande.number);
  expect(validation.Text).toContain('22,00');
  expect(validation.Text).toContain('21,50');
  const avis = await attendreCourriel({ a: 'contact@auxptitspois.test', objet: `n° ${commande.number}` });
  expect(avis.Subject).toContain('Contrat signé');

  // L'adhérent remet ses deux chèques : l'équipe les pointe en main.
  const fiche = await ouvrirFiche(equipe, nom, commande.number);
  const enMain = fiche.getByRole('button', { name: 'En main', exact: true });
  await expect(enMain).toHaveCount(2);
  await enMain.first().click();
  await expect(enMain).toHaveCount(1);
  await enMain.first().click();
  await expect(enMain).toHaveCount(0);
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  // La trésorerie remet à la ferme les chèques en main de la saison.
  await equipe.goto('/admin/tresorerie');
  await equipe.getByRole('button', { name: 'Remis à la ferme (2)' }).click();
  const remise = equipe.getByRole('dialog', { name: 'Remis à la ferme' });
  await expect(remise).toContainText(`2 chèques de la saison ${saison.label}, pour 43,50`);
  await remise.getByRole('button', { name: 'OK' }).click();
  const remiseFaite = equipe.getByRole('dialog', { name: 'Remise enregistrée' });
  await expect(remiseFaite).toContainText('2 chèques remis à la ferme.');
  await remiseFaite.getByRole('button', { name: 'OK' }).click();

  const reglements = await prisma.extraContractPayment.findMany({ where: { orderId: commande.id }, orderBy: { amountCents: 'desc' } });
  expect(reglements.map(({ amountCents, status }) => [amountCents, status])).toEqual([[2200, 'REMITTED'], [2150, 'REMITTED']]);

  // L'adhérent lit l'état de ses chèques et télécharge son contrat.
  await adherent.goto('/compte');
  const carte = carteContrats(adherent);
  await expect(carte).toContainText(`2 chèques à l’ordre de « ${BENEFICIAIRE} »`);
  await expect(carte).toContainText('Vos chèques');
  const lignes = carte.locator('.account-cheques-item');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.nth(0)).toContainText('22,00');
  await expect(lignes.nth(0)).toContainText(`remis à la ferme, encaissement le ${dateLongue(livraisons[0])}`);
  await expect(lignes.nth(1)).toContainText('21,50');
  await expect(lignes.nth(1)).toContainText(`remis à la ferme, encaissement le ${dateLongue(parisMidnight(deuxieme))}`);

  const [telechargement] = await Promise.all([
    adherent.waitForEvent('download'),
    carte.getByRole('button', { name: /Télécharger mon contrat/ }).click(),
  ]);
  expect(telechargement.suggestedFilename()).toBe(`contrat-${commande.number}.pdf`);
  const pdf = await readFile(await telechargement.path());
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

  await adherent.context().close();
  await equipe.context().close();
});

test('virement : la commande en 1 fois devient un contrat dont le virement est pointé reçu', async ({ browser }) => {
  test.skip(!TRANSFER_OPEN, 'Virement fermé aux adhérents : TRANSFER_OPEN est faux');
  const nom = 'Parcours Virement';
  const email = `${MARQUE}-virement@example.invalid`;
  const membre = await creerCompte({ email, prenom: 'Adèle', nom });
  await accorder(membre);
  const adherent = await ouvrir(browser, membre);
  const equipe = await ouvrir(browser, admin);

  const commande = await signer(adherent, nom, { moyen: 'Virement', fois: 1 });
  expect(commande).toMatchObject({ status: 'ACCEPTED', paymentMethod: 'TRANSFER', paymentCount: 1, totalCents: 4350 });
  await expect(adherent.getByText(`Libellé à indiquer sur chaque virement : ${commande.number}.`)).toBeVisible();

  const validation = await attendreCourriel({ a: email, objet: 'votre contrat est validé' });
  expect(validation.Text).toContain(`Libellé à indiquer : ${commande.number}.`);

  // La ferme signale le virement : l'équipe le pointe reçu.
  const fiche = await ouvrirFiche(equipe, nom, commande.number);
  await fiche.getByRole('button', { name: 'Reçu', exact: true }).click();
  await expect(fiche.getByRole('button', { name: 'Reçu', exact: true })).toHaveCount(0);
  await expect(fiche).toContainText('Reçu');
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  const [reglement] = await prisma.extraContractPayment.findMany({ where: { orderId: commande.id } });
  expect(reglement).toMatchObject({ amountCents: 4350, status: 'RECEIVED' });

  // L'adhérent lit son virement reçu, avec le libellé, sur sa carte et sur la page du contrat.
  await adherent.goto('/compte');
  const carte = carteContrats(adherent);
  await expect(carte).toContainText(`1 virement sur le compte de « ${BENEFICIAIRE} »`);
  await expect(carte).toContainText('Vos virements');
  const lignes = carte.locator('.account-cheques-item');
  await expect(lignes).toHaveCount(1);
  await expect(lignes.first()).toContainText('43,50');
  await expect(lignes.first()).toContainText(`virement du ${dateLongue(livraisons[0])}, reçu par la ferme`);
  await expect(carte).toContainText(`Libellé à indiquer sur chaque virement : ${commande.number}.`);

  await adherent.goto('/compte/contrat-epicerie');
  await adherent.waitForURL('**/compte/contrats/epicerie');
  await expect(adherent.getByText(`réglé en 1 virement sur le compte de « ${BENEFICIAIRE} »`)).toBeVisible();

  await adherent.context().close();
  await equipe.context().close();
});
