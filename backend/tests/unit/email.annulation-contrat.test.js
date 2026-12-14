/* Le courriel de l'annulation d'un contrat signé par l'équipe : le contrat et sa
   saison, aucun motif, rien à remettre pour les règlements attendus, l'adresse
   de l'AMAP pour ceux déjà remis, sans rien promettre ; la nouvelle demande à
   faire depuis l'espace adhérent. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { contratSigne } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const SITE = 'https://auxptitspois.test';
const AMAP = 'contact@auxptitspois.test';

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

describe('Contrat annulé, à l\'adhérent', () => {
  it('dit le contrat annulé par l\'équipe, le sort des règlements et la demande à refaire', async () => {
    await emails.sendExtraContractOrderCancelled({ ...contratSigne, status: 'CANCELLED' });
    const { to, subject, html, text } = dernierMessage();

    expect(to).toBe('camille@example.org');
    expect(subject).toBe('Contrat épicerie : votre contrat est annulé');
    expect(html).toContain('Votre contrat est annulé');
    expect(html).toContain('<p>Bonjour Camille,</p>');
    expect(html).toContain('<p>Votre contrat n° EPI-2027-001 pour <strong>Épicerie 2027</strong> est annulé par l\'équipe.</p>');
    expect(html).toContain(`<p>Les règlements encore attendus sont annulés : vous n'avez rien à remettre. Pour un règlement déjà remis ou reçu, écrivez-nous à <a href="mailto:${AMAP}">${AMAP}</a>.</p>`);
    expect(html).toContain('<p>Pour un nouveau contrat, faites une nouvelle demande depuis votre espace adhérent.</p>');
    expect(html).toContain(`href="${SITE}/compte"`);
    expect(html).toContain('Ouvrir mon espace');
    expect(html).toContain('À bientôt,<br>L\'équipe Aux P\'tits Pois');
    expect(html).toContain('suite à l\'annulation de votre contrat');
    expect(text).toContain('Votre contrat n° EPI-2027-001 pour Épicerie 2027 est annulé par l\'équipe.');
  });

  it('ne donne ni motif, ni montant, ni promesse de remboursement', async () => {
    await emails.sendExtraContractOrderCancelled({ ...contratSigne, status: 'CANCELLED' });
    const { text } = dernierMessage();

    expect(text).not.toMatch(/motif|raison|rembours/i);
    expect(text).not.toContain('€');
    expect(text).not.toContain('Livraison du');
  });

  it('échappe le prénom, le numéro et la saison', async () => {
    await emails.sendExtraContractOrderCancelled({
      ...contratSigne,
      number: '<b>1</b>',
      user: { ...contratSigne.user, firstName: '<i>Cam</i>' },
      season: { ...contratSigne.season, label: '<s>Saison</s>' },
    });
    const { html } = dernierMessage();

    expect(html).not.toMatch(/<b>1<\/b>|<i>Cam<\/i>|<s>Saison<\/s>/);
    expect(html).toContain('&lt;i&gt;Cam&lt;/i&gt;');
  });
});
