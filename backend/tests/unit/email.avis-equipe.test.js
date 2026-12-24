/* Les quatre avis à la boîte de l'AMAP quand un dépôt attend l'équipe :
   abonnement, candidature de ferme, accès producteur, permanence. « Répondre »
   écrit à la personne, le bouton ouvre le bon écran, l'objet ne nomme personne. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage, registreEmails } from '../helpers/boiteDEnvoi.js';
import { adherente, depots, permanence } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const AMAP = 'contact@auxptitspois.test';
const ADMIN = 'https://auxptitspois.test/admin';
const proposer = (user = adherente) => emails.sendShiftProposalNotice(permanence, user, { proposalId: 'proposition-1', confirmedCount: 1 });

beforeEach(() => {
  viderBoite();
  viderRegistre();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('Avis à l\'équipe', () => {
  it.each([
    {
      cas: 'demande d\'abonnement', envoyer: () => emails.sendSubscriptionRequestNotice(depots.abonnement),
      kind: 'SUBSCRIPTION_REQUEST_NOTICE', ref: depots.abonnement.id, auteur: 'camille@example.org',
      objet: '[Abonnements] Nouvelle demande : annuel, petit panier', ecran: 'demandes-abonnements',
      contenu: ['<strong>De :</strong> Camille Renard', 'Petit panier (2-4 kg)', 'du 1er janvier 2027 au 31 décembre 2027', '24 décembre 2026 à 22:05', 'sous 48 heures'],
    },
    {
      cas: 'candidature de ferme', envoyer: () => emails.sendProducerInquiryNotice(depots.candidature),
      kind: 'PRODUCER_INQUIRY_NOTICE', ref: depots.candidature.id, auteur: 'nadia@example.net',
      objet: '[Fermes] Nouvelle candidature', ecran: 'demandes-producteurs',
      contenu: ['<strong>De :</strong> Nadia Benali', '<strong>Exploitation :</strong> Ferme des Trois Chênes', '91490 Milly-la-Forêt', '24 décembre 2026 à 22:05', 'sous 48 heures'],
    },
    {
      cas: 'demande d\'accès producteur', envoyer: () => emails.sendProducerAccessRequestNotice(depots.acces, adherente),
      kind: 'PRODUCER_ACCESS_REQUEST_NOTICE', ref: depots.acces.id, auteur: 'camille@example.org',
      objet: '[Fermes] Demande d\'accès à l\'espace producteur', ecran: 'acces-producteurs',
      contenu: ['<strong>De :</strong> Camille Renard', 'Ferme des Trois Chênes, à Milly', '24 décembre 2026 à 22:05', 'travaille bien pour cette ferme'],
    },
    {
      cas: 'proposition de permanence', envoyer: () => proposer(),
      kind: 'SHIFT_PROPOSAL_NOTICE', ref: 'proposition-1', auteur: 'camille@example.org',
      objet: '[Permanences] Proposition : mercredi 2 septembre 2026', ecran: 'permanences',
      contenu: ['<strong>De :</strong> Camille Renard', '18h00 - 19h30', '<strong>Bénévoles confirmés :</strong> 1 sur 2'],
    },
  ])('$cas', async ({ envoyer, kind, ref, auteur, objet, ecran, contenu }) => {
    await envoyer();
    const { to, replyTo, subject, html } = dernierMessage();

    expect(to).toBe(AMAP);
    expect(replyTo).toBe(auteur);
    expect(subject).toBe(objet);
    for (const attendu of contenu) expect(html).toContain(attendu);
    expect(html).toContain(`<a href="mailto:${auteur}">${auteur}</a>`);
    expect(html).toContain(`<a href="${ADMIN}/${ecran}" class="button">`);
    expect(registreEmails).toMatchObject([{ kind, ref, to: AMAP, status: 'SENT' }]);
  });

  it('distingue la Découverte et le grand panier', async () => {
    await emails.sendSubscriptionRequestNotice({ ...depots.abonnement, type: 'DISCOVERY', basketSize: 'LARGE' });
    const { subject, html } = dernierMessage();

    expect(subject).toBe('[Abonnements] Nouvelle demande : découverte, grand panier');
    expect(html).toContain('Abonnement Découverte (3 mois)');
    expect(html).toContain('Grand panier (6-8 kg)');
  });

  it('échappe tout ce qu\'une personne a saisi', async () => {
    const piege = '<img src=x>';
    const auteur = { firstName: piege, lastName: piege, email: 'a<b>@example.org' };

    await emails.sendProducerInquiryNotice({ ...depots.candidature, ...auteur, farmName: piege, city: piege });
    const candidature = dernierMessage().html;
    await emails.sendProducerAccessRequestNotice({ ...depots.acces, farmClaim: piege }, auteur);
    const acces = dernierMessage().html;

    for (const html of [candidature, acces]) {
      expect(html).not.toContain(piege);
      expect(html).toContain('mailto:a&lt;b&gt;@example.org');
    }
  });
});
