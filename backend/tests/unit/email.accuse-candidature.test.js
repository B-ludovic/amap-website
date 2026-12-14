/* L'accusé de candidature part à l'adresse que saisit n'importe qui : il ne
   recopie aucun texte du formulaire, sans quoi un lien glissé dans un champ
   partirait signé par le domaine de l'AMAP. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { viderBoite, dernierMessage } from '../helpers/boiteDEnvoi.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const piegee = {
  id: 'candidature-de-test-0002',
  email: 'cible@example.net',
  firstName: 'Connectez-vous sur hameconnage.example',
  farmName: 'https://hameconnage.example/connexion',
};

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  vi.restoreAllMocks();
});

describe('Accusé de candidature', () => {
  it('ne recopie ni le prénom ni le nom de ferme saisis', async () => {
    viderBoite();

    await emails.sendProducerInquiryConfirmation(piegee);

    const { to, html, text } = dernierMessage();
    expect(to).toBe('cible@example.net');
    expect(html).not.toContain('hameconnage');
    expect(text).not.toContain('hameconnage');
  });
});
