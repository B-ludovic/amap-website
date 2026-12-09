/* Changement d'adresse email : le lien part vers la nouvelle adresse, l'avis vers
   l'ancienne une fois la bascule faite. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage, piedDePage, tracesDe } from '../helpers/boiteDEnvoi.js';
import { adherente } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const texte = (html) => String(html).replace(/\s+/g, ' ');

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

describe('Confirmation de la nouvelle adresse', () => {
  it('part vers la nouvelle adresse avec le lien de la page de confirmation', async () => {
    await emails.sendEmailChangeConfirmation(adherente, 'camille.nouvelle@example.org', 'jeton-de-test');
    const { to, subject, html } = dernierMessage();

    expect(to).toBe('camille.nouvelle@example.org');
    expect(subject).toBe('Confirmez votre nouvelle adresse email');
    expect(html).toContain(`${process.env.FRONTEND_URL}/auth/confirm-email-change/jeton-de-test`);
    expect(texte(html)).toContain('Vous avez demandé que votre compte Aux P\'tits Pois utilise désormais cette adresse.');
    expect(texte(html)).toContain('Ce lien est valable 24 heures.</strong> Passé ce délai, refaites la demande depuis votre espace adhérent.');
    expect(texte(html)).toContain('ignorez cet email : cette adresse ne sera pas rattachée au compte.');
    expect(piedDePage(html)).toContain('envoyé à camille.nouvelle@example.org car cette adresse vient d\'être proposée pour un compte');
    expect(tracesDe('EMAIL_CHANGE_CONFIRMATION')).toHaveLength(1);
  });
});

describe('Avis de changement', () => {
  it('part vers l\'ancienne adresse et dit quoi faire si ce n\'était pas l\'adhérent', async () => {
    await emails.sendEmailChanged(adherente, new Date('2026-12-09T17:42:00Z'));
    const { to, subject, html } = dernierMessage();

    expect(to).toBe(adherente.email);
    expect(subject).toBe('L\'adresse email de votre compte a été modifiée');
    expect(texte(html)).toContain('a été remplacée le 9 décembre 2026');
    expect(texte(html)).toContain('La connexion et nos emails passent désormais par la nouvelle adresse ; celle-ci ne recevra plus rien.');
    expect(texte(html)).toContain('quelqu\'un connaît votre mot de passe. Écrivez-nous sans attendre');
    expect(piedDePage(html)).not.toContain('/compte');
    expect(tracesDe('EMAIL_CHANGED')).toHaveLength(1);
  });
});
