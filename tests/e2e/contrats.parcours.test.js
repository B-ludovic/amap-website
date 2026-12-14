/* L'écran « Contrats » de l'équipe : un contrat créé éteint, son adresse
   proposée depuis le nom, une saison qui prend sa ferme, puis le contrat montré,
   que l'adhérent découvre alors dans son espace : introuvable tant qu'il est
   éteint, il a ensuite sa page à son nom, se remplit quand la saison s'ouvre et
   donne son contrat PDF une fois relu et signé ; l'équipe le renvoie en
   correction, l'adhérent le signe à nouveau sous son numéro, puis l'équipe
   l'annule. L'ancienne adresse de l'écran redirige vers la nouvelle. Second
   test : la demande, de la carte de l'adhérent au panneau de l'équipe. */

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { prisma } from '../helpers/base.js';
import { MOT_DE_PASSE, creerCompte, ouvrirSession } from '../helpers/comptes.js';
import { attendreCourriel } from '../helpers/courriels.js';
import { parisIsoDay, parisMidnight } from '../../backend/src/utils/parisDate.js';

const MARQUE = `parcours-contrats-${randomUUID()}`;
const COURT = MARQUE.slice(-6);
const comptes = { email: { startsWith: MARQUE } };
// Trois lettres tirées de la marque : un préfixe que rien d'autre ne porte.
const PREFIXE = [...MARQUE.slice(-3)].map((c) => String.fromCharCode(65 + (parseInt(c, 16) % 26))).join('');
const NOM = `Contrat pommes ${COURT}`;
const ADRESSE = `pommes-${COURT}`;
// Second contrat, pour la demande : un autre préfixe, décalé d'une lettre s'il retombe sur le premier.
const NOM_DEMANDE = `Contrat miel ${COURT}`;
const ADRESSE_DEMANDE = `miel-${COURT}`;
const SAISON_DEMANDE = `Miel ${COURT} 2027`;
const lettres = (texte, decalage = 0) => [...texte].map((c) => String.fromCharCode(65 + ((parseInt(c, 16) + decalage) % 26))).join('');
const PREFIXE_DEMANDE = lettres(MARQUE.slice(-6, -3)) === PREFIXE ? lettres(MARQUE.slice(-6, -3), 1) : lettres(MARQUE.slice(-6, -3));
const AMAP = 'contact@auxptitspois.test';
const dansJours = (jours) => parisMidnight(parisIsoDay(new Date(Date.now() + jours * 24 * 60 * 60 * 1000)));

let admin;
let adherente;
let ferme;

test.beforeAll(async () => {
  admin = await creerCompte({ email: `${MARQUE}-equipe@example.invalid`, prenom: 'Equipe', nom: 'Contrats', role: 'ADMIN' });
  adherente = await creerCompte({ email: `${MARQUE}-adherente@example.invalid`, prenom: 'Lou', nom: 'Contrats' });
  ferme = await prisma.producer.create({ data: { name: `Verger ${COURT}`, email: `${MARQUE}-ferme@example.invalid` } });
});

test.afterAll(async () => {
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: comptes } });
  for (const slug of [ADRESSE, ADRESSE_DEMANDE]) {
    const contrat = await prisma.extraContract.findUnique({ where: { slug } });
    if (!contrat) continue;
    await prisma.extraContractRequest.deleteMany({ where: { contractId: contrat.id } });
    await prisma.extraContractSeason.deleteMany({ where: { contractId: contrat.id } });
    await prisma.extraContract.delete({ where: { id: contrat.id } });
  }
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.emailLog.deleteMany({ where: { to: AMAP, kind: 'EXTRA_CONTRACT_REQUEST_NOTICE', subject: { contains: NOM_DEMANDE } } });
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

test('l\'équipe crée un contrat éteint, lui donne une saison puis le montre ; l\'adhérente le voit alors, le signe et télécharge son contrat', async ({ browser }) => {
  const equipe = await ouvrir(browser, admin);
  const lou = await ouvrir(browser, adherente);

  await equipe.goto('/admin/contrats');
  await equipe.getByRole('button', { name: 'Nouveau contrat' }).click();
  const creation = equipe.getByRole('dialog', { name: 'Nouveau contrat' });
  await creation.getByLabel('Nom *', { exact: true }).fill(NOM);
  await expect(creation.getByText(`Page des adhérents : auxptitspois.fr/compte/contrats/${ADRESSE}.`)).toBeVisible();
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
  await lou.goto(`/compte/contrats/${ADRESSE}`);
  await expect(lou.getByRole('heading', { name: 'Contrat introuvable.' })).toBeVisible();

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
  await expect(lou.getByRole('heading', { name: 'Pas de commande en cours.' })).toBeVisible();
  await expect(lou.getByText(NOM, { exact: true })).toBeVisible();
  await lou.goto('/compte');
  const ligne = lou.locator('.account-extra', { hasText: NOM });
  await expect(ligne).toContainText('Bientôt disponible');

  // Dates et produits posés en base, comme dans le parcours épicerie.
  const saisonPommes = await prisma.extraContractSeason.findFirstOrThrow({ where: { contract: { slug: ADRESSE } } });
  await prisma.extraContractSeason.update({
    where: { id: saisonPommes.id },
    data: {
      status: 'OPEN',
      dates: { create: [{ date: dansJours(20) }] },
      products: { create: [{ family: 'Pommes', label: 'Pommes de test', unitPriceCents: 450, position: 0 }] },
    },
  });
  await prisma.extraContractRequest.create({
    data: { userId: adherente.id, contractId: saisonPommes.contractId, status: 'APPROVED', seasonId: saisonPommes.id },
  });

  await lou.reload();
  await expect(ligne).toContainText('Commandes ouvertes');
  await ligne.getByRole('link', { name: `Remplir mon contrat — ${NOM}` }).click();
  await lou.waitForURL(`**/compte/contrats/${ADRESSE}`);
  await expect(lou.getByText(`${NOM} · ${ferme.name}`, { exact: true })).toBeVisible();
  await lou.locator('summary', { hasText: 'Pommes' }).click();
  await lou.getByRole('textbox', { name: 'Pommes de test, quantité' }).fill('2');
  await lou.getByRole('button', { name: 'Chèque', exact: true }).click();
  await lou.getByRole('button', { name: 'Relire mon contrat' }).click();
  await expect(lou.frameLocator('iframe[title="Aperçu de votre contrat"]').getByText('Pommes de test')).toBeVisible();
  await lou.getByLabel('J’ai lu le contrat et je l’accepte').check();
  await lou.getByRole('button', { name: 'M’engager à payer cette commande' }).click();
  await expect(lou.getByRole('heading', { name: 'C’est signé.' })).toBeVisible();

  // Validé à la signature : l'équipe le trouve parmi les contrats validés, sans rien à accepter.
  await equipe.goto(`/admin/contrats/saisons/${saisonPommes.id}/commandes`);
  await expect(equipe.getByRole('button', { name: 'Voir — Lou Contrats' })).toBeVisible();
  await expect(equipe.getByText('Validée', { exact: true })).toBeVisible();
  await expect(equipe.getByText('En attente de paiement', { exact: true })).toBeVisible();

  await lou.goto('/compte');
  await expect(ligne).toContainText('Contrat validé, en attente de paiement');
  const [telechargement] = await Promise.all([
    lou.waitForEvent('download'),
    ligne.getByRole('button', { name: `Télécharger mon contrat — ${NOM}` }).click(),
  ]);
  expect(telechargement.suggestedFilename()).toMatch(new RegExp(`^contrat-${PREFIXE}-\\d{4}-001\\.pdf$`));
  const pdf = await readFile(await telechargement.path());
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

  // L'équipe renvoie le contrat en correction ; l'adhérente le corrige et le signe à nouveau, sous le même numéro.
  const { number } = await prisma.extraContractOrder.findFirstOrThrow({ where: { userId: adherente.id }, select: { number: true } });
  await equipe.getByRole('button', { name: 'Voir — Lou Contrats' }).click();
  await equipe.getByRole('button', { name: 'Renvoyer en correction' }).click();
  const renvoi = equipe.getByRole('dialog', { name: 'Renvoyer ce contrat en correction ?' });
  await renvoi.getByLabel('Votre mot de passe').fill(MOT_DE_PASSE);
  await renvoi.getByRole('button', { name: 'Renvoyer en correction' }).click();
  const renvoye = equipe.getByRole('dialog', { name: 'Contrat renvoyé en correction' });
  await expect(renvoye).toContainText(`Contrat renvoyé en correction : n° ${number}.`);
  await renvoye.getByRole('button', { name: 'OK' }).click();
  await expect(equipe.getByText(/^En correction depuis le .+$/)).toBeVisible();
  await expect(equipe.getByRole('button', { name: 'Renvoyer en correction' })).toHaveCount(0);
  await expect(equipe.getByRole('button', { name: 'Annuler le contrat' })).toBeVisible();

  const aCorriger = await attendreCourriel({ a: adherente.email, objet: 'votre contrat est à corriger' });
  expect(aCorriger.Subject).toBe(`${NOM} : votre contrat est à corriger`);
  expect(aCorriger.Text).toContain(`L'équipe vous renvoie votre contrat n° ${number} pour`);

  await lou.reload();
  await expect(ligne).toContainText('Contrat à corriger');
  await expect(ligne).toContainText(`Votre contrat n° ${number} vous est renvoyé en correction : modifiez-le, puis signez-le à nouveau.`);
  await ligne.getByRole('link', { name: `Corriger mon contrat — ${NOM}` }).click();
  await lou.waitForURL(`**/compte/contrats/${ADRESSE}`);
  await expect(lou.getByText(`Votre contrat n° ${number} vous est renvoyé en correction : vos quantités sont reprises.`, { exact: false })).toBeVisible();
  await lou.locator('summary', { hasText: 'Pommes' }).click();
  const quantite = lou.getByRole('textbox', { name: 'Pommes de test, quantité' });
  await expect(quantite).toHaveValue('2');
  await quantite.fill('3');
  await lou.getByRole('button', { name: 'Relire mon contrat' }).click();
  await lou.getByLabel('J’ai lu le contrat et je l’accepte').check();
  await lou.getByRole('button', { name: 'M’engager à payer cette commande' }).click();
  await expect(lou.getByRole('heading', { name: 'C’est signé.' })).toBeVisible();
  await expect(lou.getByText(`Votre contrat n° ${number}, de 13,50`, { exact: false })).toBeVisible();
  await lou.goto('/compte');

  await equipe.reload();
  await expect(equipe.getByText('Validée', { exact: true })).toBeVisible();
  expect(await prisma.extraContractOrder.count({ where: { userId: adherente.id } })).toBe(1);

  // Le chèque pointé en main, le contrat est payé, pour l'équipe comme pour l'adhérente.
  await equipe.getByRole('button', { name: 'Voir — Lou Contrats' }).click();
  await equipe.getByRole('button', { name: 'En main', exact: true }).click();
  await expect(equipe.getByText(/^Validée le .+, payée$/)).toBeVisible();
  await lou.reload();
  await expect(ligne).toContainText('Contrat payé');

  // L'équipe annule avec son mot de passe : le chèque en main reste en main, l'adhérente refera une demande.
  await equipe.getByRole('button', { name: 'Annuler le contrat' }).click();
  const annulation = equipe.getByRole('dialog', { name: 'Annuler ce contrat ?' });
  await annulation.getByLabel('Votre mot de passe').fill(MOT_DE_PASSE);
  await annulation.getByRole('button', { name: 'Annuler le contrat' }).click();
  const annule = equipe.getByRole('dialog', { name: 'Contrat annulé' });
  await expect(annule).toContainText(`Contrat annulé : n° ${number}.`);
  await annule.getByRole('button', { name: 'OK' }).click();
  await expect(equipe.getByText(/^Annulée le .+$/)).toBeVisible();
  await expect(equipe.getByText('En main', { exact: true })).toBeVisible();
  await expect(equipe.getByRole('button', { name: 'Annuler le contrat' })).toHaveCount(0);

  const courriel = await attendreCourriel({ a: adherente.email, objet: 'votre contrat est annulé' });
  expect(courriel.Subject).toBe(`${NOM} : votre contrat est annulé`);
  expect(courriel.Text).toContain(`Votre contrat n° ${number} pour`);

  await lou.reload();
  await expect(ligne).toContainText(`Votre contrat n° ${number} a été annulé. Vous pouvez faire une nouvelle demande.`);
  await expect(ligne.getByRole('button', { name: /Je suis intéressé·e/ })).toBeVisible();

  await equipe.goto('/admin/contrats-oeufs-epicerie');
  await equipe.waitForURL('**/admin/contrats');
  await expect(equipe.getByRole('link', { name: `Gérer — ${NOM}` })).toBeVisible();
});

test('l\'adhérente demande le contrat ; l\'équipe la met à l\'étude, la refuse, puis accepte sa nouvelle demande : elle peut remplir son contrat', async ({ browser }) => {
  const contrat = await prisma.extraContract.create({
    data: { label: NOM_DEMANDE, productLabel: 'miels', slug: ADRESSE_DEMANDE, numberPrefix: PREFIXE_DEMANDE, producerId: ferme.id, isVisible: true },
  });
  await prisma.extraContractSeason.create({
    data: {
      contractId: contrat.id,
      label: SAISON_DEMANDE,
      producerId: ferme.id,
      chequePayee: ferme.name,
      status: 'OPEN',
      dates: { create: [{ date: dansJours(20) }] },
      products: { create: [{ family: 'Miels', label: 'Miel de test', unitPriceCents: 900, position: 0 }] },
    },
  });
  const membre = await creerCompte({ email: `${MARQUE}-demande@example.invalid`, prenom: 'Noé', nom: 'Demande' });
  const noe = await ouvrir(browser, membre);
  const equipe = await ouvrir(browser, admin);

  // Saison ouverte, sans accord : la carte propose la demande.
  await noe.goto('/compte');
  const ligne = noe.locator('.account-extra', { hasText: NOM_DEMANDE });
  await expect(ligne).toContainText(`Commandes ouvertes · ${SAISON_DEMANDE}`);
  await ligne.getByRole('button', { name: `Je suis intéressé·e — ${NOM_DEMANDE}` }).click();
  await expect(noe.getByText(`${NOM_DEMANDE} : demande enregistrée.`)).toBeVisible();
  await expect(ligne.getByRole('button', { name: `Demande en attente — ${NOM_DEMANDE}` })).toBeDisabled();
  await expect(ligne).toContainText(/Demande envoyée le .+\./);
  await expect(ligne.getByRole('button', { name: `Retirer ma demande — ${NOM_DEMANDE}` })).toBeVisible();

  const avis = await attendreCourriel({ a: AMAP, objet: `Nouvelle demande : ${NOM_DEMANDE}` });
  expect(avis.Subject).toBe(`[Contrats] Nouvelle demande : ${NOM_DEMANDE}`);
  expect(avis.ReplyTo.map(({ Address }) => Address)).toEqual([membre.email]);

  // La pastille du menu compte les demandes en attente, celle-ci comprise.
  const pastille = equipe.locator('a.admin-nav-item[href="/admin/contrats"] .admin-nav-count');
  const pastilleAJour = async () => {
    const enAttente = await prisma.extraContractRequest.count({ where: { status: 'PENDING', user: { deletedAt: null } } });
    if (enAttente) await expect(pastille).toHaveText(String(enAttente));
    else await expect(pastille).toHaveCount(0);
  };
  await equipe.goto(`/admin/contrats/${ADRESSE_DEMANDE}`);
  await expect(pastille).toBeVisible();
  await pastilleAJour();

  const panneau = equipe.locator('section', { has: equipe.getByRole('heading', { name: 'Demandes', exact: true }) });
  await expect(panneau).toContainText('1 demande en cours');
  const rangee = panneau.locator('li', { hasText: 'Noé Demande' });
  const traiter = rangee.getByRole('button', { name: 'Traiter — Noé Demande' });
  const fiche = equipe.getByRole('dialog', { name: `${NOM_DEMANDE} · Noé Demande` });
  const reponse = async (message) => {
    const succes = equipe.getByRole('dialog', { name: 'Demande mise à jour' });
    await expect(succes).toContainText(message);
    await succes.getByRole('button', { name: 'OK' }).click();
  };
  await expect(rangee.getByText('En attente', { exact: true })).toBeVisible();

  // À l'étude, sans confirmation : un email à l'adhérente, la demande quitte la pastille.
  await traiter.click();
  await fiche.getByRole('button', { name: 'Mettre à l’étude' }).click();
  await reponse('Demande mise à l\'étude.');
  await expect(rangee.getByText('À l’étude', { exact: true })).toBeVisible();
  await pastilleAJour();

  const etude = await attendreCourriel({ a: membre.email, objet: 'votre demande est à l\'étude' });
  expect(etude.Subject).toBe(`${NOM_DEMANDE} : votre demande est à l'étude`);

  await noe.reload();
  await expect(ligne).toContainText('Demande à l’étude.');
  await expect(ligne.getByRole('button', { name: `Demande à l’étude — ${NOM_DEMANDE}` })).toBeDisabled();

  // Refus confirmé, sans motif : l'adhérente peut en faire une nouvelle.
  await traiter.click();
  await expect(fiche.getByRole('button', { name: 'Mettre à l’étude' })).toHaveCount(0);
  await fiche.getByRole('button', { name: 'Refuser', exact: true }).click();
  await equipe.getByRole('dialog', { name: 'Refuser cette demande ?' }).getByRole('button', { name: 'OK' }).click();
  await reponse('Demande refusée.');
  await expect(rangee.getByText('Refusée', { exact: true })).toBeVisible();

  const refus = await attendreCourriel({ a: membre.email, objet: 'votre demande n\'a pas été retenue' });
  expect(refus.Subject).toBe(`${NOM_DEMANDE} : votre demande n'a pas été retenue`);

  await noe.reload();
  await expect(ligne).toContainText('Votre demande n’a pas été retenue. Vous pouvez en faire une nouvelle.');
  await ligne.getByRole('button', { name: `Je suis intéressé·e — ${NOM_DEMANDE}` }).click();
  await expect(ligne.getByRole('button', { name: `Demande en attente — ${NOM_DEMANDE}` })).toBeDisabled();

  // Acceptation confirmée : l'accord vaut pour la saison ouverte, et la décision ne se change plus.
  await equipe.reload();
  await expect(rangee.getByText('En attente', { exact: true })).toBeVisible();
  await pastilleAJour();
  await traiter.click();
  await fiche.getByRole('button', { name: 'Accepter', exact: true }).click();
  await equipe.getByRole('dialog', { name: 'Accepter cette demande ?' }).getByRole('button', { name: 'OK' }).click();
  await reponse('Demande acceptée.');
  await expect(rangee.getByText('Acceptée', { exact: true })).toBeVisible();
  await traiter.click();
  await expect(fiche).toContainText(SAISON_DEMANDE);
  await expect(fiche).toContainText(/Décision du .+ : elle ne se change plus\./);
  await expect(fiche.getByRole('button', { name: /^(Accepter|Refuser|Mettre à l’étude)$/ })).toHaveCount(0);
  await fiche.getByRole('button', { name: 'Fermer' }).click();

  const accord = await attendreCourriel({ a: membre.email, objet: 'votre demande est acceptée' });
  expect(accord.Subject).toBe(`${NOM_DEMANDE} : votre demande est acceptée`);
  expect(accord.Text).toContain('vous pouvez remplir votre contrat pour');
  expect(accord.Text).toContain(SAISON_DEMANDE);

  await noe.reload();
  await expect(ligne).toContainText(`Commandes ouvertes · ${SAISON_DEMANDE} · Demande acceptée.`);
  await ligne.getByRole('link', { name: `Remplir mon contrat — ${NOM_DEMANDE}` }).click();
  await noe.waitForURL(`**/compte/contrats/${ADRESSE_DEMANDE}`);
  await expect(noe.getByRole('button', { name: 'Relire mon contrat' })).toBeVisible();

  await noe.context().close();
  await equipe.context().close();
});
