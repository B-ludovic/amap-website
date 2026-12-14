/* Le parcours d'un abonnement légumes, de la demande au contrat : l'adhérent
   demande l'annuel en 2 règlements, l'équipe accepte puis enregistre le
   règlement, l'adhérent télécharge son contrat. Une fois en chèques, une fois
   en virements. Le prix varie avec le jour (prorata) : il n'est pas écrit en
   dur, chaque écran doit annoncer celui du récapitulatif. */

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { prisma } from '../helpers/base.js';
import { creerCompte, seConnecter } from '../helpers/comptes.js';
import { attendreCourriel } from '../helpers/courriels.js';
import { TRANSFER_OPEN } from '../../frontend/src/lib/payments.js';

const MARQUE = `parcours-legumes-${randomUUID()}`;
const comptes = { email: { startsWith: MARQUE } };

const MOYENS = [
  {
    methode: 'CHEQUE',
    choix: 'Chèque',
    ouvrir: 'Chèques reçus',
    fenetre: 'Chèques reçus',
    deux: '2 chèques',
    enregistrer: 'Enregistrer la remise',
    succes: 'Chèques enregistrés',
  },
  {
    methode: 'TRANSFER',
    choix: 'Virement',
    ouvrir: 'Échéancier de virements',
    fenetre: 'Échéancier de virements',
    deux: '2 virements',
    enregistrer: 'Enregistrer l’échéancier',
    succes: 'Échéancier enregistré',
  },
];

let admin;
let grille;
let point;

test.beforeAll(async () => {
  admin = await creerCompte({ email: `${MARQUE}-equipe@example.invalid`, prenom: 'Equipe', nom: 'Parcours', role: 'ADMIN' });
  grille = await prisma.pricingGrid.create({ data: { smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: new Date() } });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Parcours', city: 'Clamart', postalCode: '92140' },
  });
});

test.afterAll(async () => {
  await prisma.payment.deleteMany({ where: { subscription: { user: comptes } } });
  await prisma.subscription.deleteMany({ where: { user: comptes } });
  await prisma.subscriptionRequest.deleteMany({ where: { user: comptes } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: comptes });
  if (grille) await prisma.pricingGrid.delete({ where: { id: grille.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

for (const moyen of MOYENS) {
  test(`${moyen.choix} : la demande devient un contrat actif dont le PDF se télécharge`, async ({ browser }) => {
    test.skip(moyen.methode === 'TRANSFER' && !TRANSFER_OPEN, 'Virement fermé aux adhérents : TRANSFER_OPEN est faux');
    const email = `${MARQUE}-${moyen.methode.toLowerCase()}@example.invalid`;
    const nom = `Parcours ${moyen.choix}`;
    await creerCompte({ email, prenom: 'Adèle', nom });

    const adherent = await (await browser.newContext()).newPage();
    const equipe = await (await browser.newContext()).newPage();

    // L'adhérent demande l'annuel, petit panier, en 2 règlements.
    await seConnecter(adherent, email, '/demande-abonnement');
    await adherent.getByLabel(/^Type d’abonnement/).selectOption('ANNUAL');
    await adherent.getByLabel(/^Taille du panier/).selectOption('SMALL');
    await adherent.getByRole('button', { name: moyen.choix, exact: true }).click();
    await adherent.getByLabel('Modalité de règlement', { exact: true }).selectOption('2');
    await adherent.getByLabel(/^Adresse/).fill('3 allée des Essais');
    await adherent.getByLabel(/^Code postal/).fill('92140');
    await adherent.getByLabel(/^Ville/).fill('Clamart');

    const prixAffiche = adherent.locator('.subrequest-price-row .split-value');
    await expect(prixAffiche).toHaveText(/€/);
    const prix = (await prixAffiche.textContent()).trim();

    await adherent.getByRole('button', { name: 'Envoyer ma demande' }).click();
    await expect(adherent.getByRole('heading', { name: 'C’est envoyé.' })).toBeVisible();
    await attendreCourriel({ a: email, objet: 'Demande d\'abonnement reçue' });

    // L'équipe accepte la demande au prix annoncé.
    await seConnecter(equipe, admin.email, '/admin/demandes-abonnements');
    const carte = equipe.getByRole('article').filter({ has: equipe.getByRole('heading', { name: `Adèle ${nom}` }) });
    await carte.getByRole('button', { name: 'Traiter la demande' }).click();
    await equipe.getByRole('button', { name: 'Accepter et créer le contrat' }).click();
    const confirmation = equipe.getByRole('dialog', { name: 'Accepter la demande' });
    await expect(confirmation).toContainText(prix);
    await confirmation.getByRole('button', { name: 'OK' }).click();
    const acceptee = equipe.getByRole('dialog', { name: 'Demande acceptée' });
    await expect(acceptee).toBeVisible();
    await acceptee.getByRole('button', { name: 'OK' }).click();
    await attendreCourriel({ a: email, objet: 'Votre abonnement est enregistré' });

    // L'équipe enregistre le règlement demandé, ce qui active le contrat.
    await equipe.goto('/admin/abonnements');
    await equipe.getByLabel('Rechercher un adhérent').fill(email);
    await expect(equipe.getByRole('button', { name: 'Détail' })).toHaveCount(1);
    await equipe.getByRole('button', { name: 'Détail' }).click();
    await equipe.getByRole('button', { name: moyen.ouvrir }).click();
    const reglement = equipe.getByRole('dialog', { name: moyen.fenetre });
    await expect(reglement).toContainText(prix);
    await expect(reglement.getByRole('button', { name: moyen.deux, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await reglement.getByRole('button', { name: moyen.enregistrer }).click();
    await expect(equipe.getByRole('dialog', { name: moyen.succes })).toBeVisible();

    const activation = await attendreCourriel({ a: email, objet: 'Votre abonnement est activé' });
    if (moyen.methode === 'TRANSFER') {
      expect(activation.Text).toContain('sur le compte de la ferme Les Trois Parcelles');
    }

    const contrat = await prisma.subscription.findFirst({ where: { user: { email } }, include: { payments: true } });
    expect(contrat.status).toBe('ACTIVE');
    expect(contrat.payments.map((ligne) => ligne.method)).toEqual([moyen.methode, moyen.methode]);

    // L'adhérent télécharge son contrat.
    await adherent.goto('/compte');
    const [telechargement] = await Promise.all([
      adherent.waitForEvent('download'),
      adherent.getByRole('button', { name: /Télécharger (mon|ce) contrat/ }).click(),
    ]);
    expect(telechargement.suggestedFilename()).toBe(`contrat-${contrat.subscriptionNumber}.pdf`);
    const pdf = await readFile(await telechargement.path());
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    await adherent.context().close();
    await equipe.context().close();
  });
}
