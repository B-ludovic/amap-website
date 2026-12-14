/* Le courriel du renvoi en correction d'un contrat signé : le contrat et sa
   saison, les quantités reprises, la nouvelle signature sous le même numéro et
   au prix du jour, les règlements attendus effacés jusque-là, le lien vers la
   page du contrat. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { contratSigne } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const SITE = 'https://auxptitspois.test';
const AMAP = 'contact@auxptitspois.test';
const rouvert = { ...contratSigne, status: 'REOPENED', payments: [] };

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

describe('Contrat renvoyé en correction, à l\'adhérent', () => {
  it('dit le contrat à corriger, la nouvelle signature et le sort des règlements, avec le lien du formulaire', async () => {
    await emails.sendExtraContractOrderReopened(rouvert);
    const { to, subject, html, text } = dernierMessage();

    expect(to).toBe('camille@example.org');
    expect(subject).toBe('Contrat épicerie : votre contrat est à corriger');
    expect(html).toContain('Votre contrat est à corriger');
    expect(html).toContain('<p>Bonjour Camille,</p>');
    expect(html).toContain('<p>L\'équipe vous renvoie votre contrat n° EPI-2027-001 pour <strong>Épicerie 2027</strong> en correction.</p>');
    expect(html).toContain('<p>Vos quantités sont reprises dans le formulaire : modifiez-les, relisez votre contrat, puis signez-le à nouveau. Il garde son numéro et prend les prix du jour.</p>');
    expect(html).toContain('<p>D\'ici là, votre contrat n\'est plus validé : ses règlements attendus sont supprimés, ils seront recréés à votre nouvelle signature.</p>');
    expect(html).toContain(`href="${SITE}/compte/contrats/epicerie"`);
    expect(html).toContain('Corriger mon contrat');
    expect(html).toContain(`<p>Une question ? Écrivez-nous à <a href="mailto:${AMAP}">${AMAP}</a>.</p>`);
    expect(html).toContain('À bientôt,<br>L\'équipe Aux P\'tits Pois');
    expect(html).toContain('suite au renvoi en correction de votre contrat');
    expect(text).toContain('L\'équipe vous renvoie votre contrat n° EPI-2027-001 pour Épicerie 2027 en correction.');
  });

  it('ne donne ni motif, ni montant, ni livraison', async () => {
    await emails.sendExtraContractOrderReopened(rouvert);
    const { text } = dernierMessage();

    expect(text).not.toMatch(/motif|raison|rembours/i);
    expect(text).not.toContain('€');
    expect(text).not.toContain('Livraison du');
  });

  it('échappe le prénom, le numéro, la saison et l\'adresse de la page', async () => {
    await emails.sendExtraContractOrderReopened({
      ...rouvert,
      number: '<b>1</b>',
      user: { ...rouvert.user, firstName: '<i>Cam</i>' },
      season: { ...rouvert.season, label: '<s>Saison</s>', contract: { label: 'Contrat épicerie', slug: 'a"b c' } },
    });
    const { html } = dernierMessage();

    expect(html).not.toMatch(/<b>1<\/b>|<i>Cam<\/i>|<s>Saison<\/s>/);
    expect(html).toContain('&lt;i&gt;Cam&lt;/i&gt;');
    expect(html).toContain(`href="${SITE}/compte/contrats/a%22b%20c"`);
  });
});
