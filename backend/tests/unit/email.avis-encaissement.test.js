/* L'avis d'encaissement dit le mois où la ferme encaisse le chèque, sans banque
   ni dépôt ; le récapitulatif du trésorier n'existe plus. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { adherente, contrat } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8');

// Minuit à Paris le 1er juin 2027 : encore le 31 mai en UTC.
const cheque = { id: 'cheque-avis-0001', amount: 245, dueDate: '2027-05-31T22:00:00.000Z' };

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  viderBoite();
  viderRegistre();
});

describe('Avis d\'encaissement à l\'adhérent', () => {
  it('annonce le mois d\'encaissement lu à Paris, dans le sujet et le titre', async () => {
    await emails.sendChequeDepositNotice({ payment: cheque, subscription: contrat, user: adherente, rang: 3, total: 4 });
    const { subject, html } = dernierMessage();

    expect(subject).toMatch(/^Votre chèque de 245,00\s?€ sera encaissé en juin 2027$/);
    expect(html).toContain('Un chèque va être encaissé');
  });

  it('dit que la ferme encaisse et ce que coûte un rejet', async () => {
    await emails.sendChequeDepositNotice({ payment: cheque, subscription: contrat, user: adherente, rang: 3, total: 4 });
    const { html } = dernierMessage();

    expect(html).toContain('Un des chèques remis pour votre abonnement sera encaissé par la ferme en <strong>juin 2027</strong>.');
    expect(html).toContain('Merci de vérifier que votre compte est approvisionné pour ce mois-là. Un chèque rejeté oblige la ferme à nous le signaler, et nous à vous recontacter.');
    expect(html).toContain('3e chèque sur 4');
    expect(html).not.toMatch(/banque|déposé|1er juin|frais pour l'association/);
  });
});

describe('Plus de récapitulatif au trésorier', () => {
  it('le service n\'a plus de méthode pour l\'envoyer', () => {
    expect(emails.sendTreasurerChequeDigest).toBeUndefined();
  });

  it('le job n\'écrit qu\'aux adhérents et le démarrage n\'exige plus de boîte du trésorier', () => {
    expect(lire('src/jobs/chequeReminder.job.js')).not.toMatch(/remindTreasurer|treasurerNotifiedAt|TREASURER/);
    expect(lire('src/config/env.js')).not.toContain('TREASURER_EMAIL');
    expect(lire('.env.example')).not.toContain('TREASURER_EMAIL');
  });
});
