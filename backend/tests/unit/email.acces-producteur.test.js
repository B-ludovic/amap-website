/* Les trois messages d'un accès producteur : ouvert, refusé, retiré. La ferme
   citée est celle du compte, l'espace n'est promis que pour le panier de la
   semaine, et le refus ne donne pas de motif. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage, tracesDe } from '../helpers/boiteDEnvoi.js';
import { adherente } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const SITE = 'https://auxptitspois.test';
const NBSP = '\u00a0';
// 23 h 30 UTC la veille : à Paris, on est déjà le 1er février.
const REDEPOT = new Date('2027-01-31T23:30:00.000Z');

const ouvrir = (farmName) => emails.sendProducerAccessApproved(adherente, { requestId: 'demande-1', farmName });
const refuser = () => emails.sendProducerAccessRejected(adherente, { requestId: 'demande-1', nextRequestAt: REDEPOT });
const retirer = (farmName) => emails.sendProducerAccessRevoked(adherente, { requestId: 'demande-1', farmName, nextRequestAt: REDEPOT });

beforeEach(() => {
  viderBoite();
  viderRegistre();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('Accès ouvert', () => {
  it.each(['Les Poules de Châteaufort', 'Le Verger de Vauhallan'])('cite la ferme du compte : %s', async (ferme) => {
    await ouvrir(ferme);
    const { to, subject, html } = dernierMessage();

    expect(to).toBe(adherente.email);
    expect(subject).toBe('Votre espace producteur est ouvert');
    expect(html).toContain('<p>Bonjour Camille,</p>');
    expect(html).toContain(`l'espace producteur de la ferme «${NBSP}<strong>${ferme}</strong>${NBSP}».`);
    expect(tracesDe('PRODUCER_ACCESS_APPROVED')).toMatchObject([{ ref: 'demande-1', status: 'SENT' }]);
  });

  it('ne promet que le panier de la semaine, renvoie les contrats à l\'équipe et explique la session fermée', async () => {
    await ouvrir('Les Poules de Châteaufort');
    const { html } = dernierMessage();

    expect(html).toContain('les produits que vous proposez pour le panier de la semaine, et vos absences');
    expect(html).toContain('Les contrats (œufs, pommes, épicerie…) restent gérés par l\'équipe');
    expect(html).toContain('Votre session a été fermée pour activer cet accès : reconnectez-vous.');
    expect(html).toContain(`<a href="${SITE}/espace-producteur" class="button">Ouvrir mon espace producteur</a>`);
  });
});

describe('Demande refusée', () => {
  it('donne la date de la prochaine demande, à l\'heure de Paris, et laisse le compte ouvert', async () => {
    await refuser();
    const { subject, html } = dernierMessage();

    expect(subject).toBe('Réponse à votre demande d\'accès producteur');
    expect(html).toContain('nous ne pouvons pas y donner suite. Votre compte reste ouvert.');
    expect(html).toContain('à partir du <strong>1er février 2027</strong>');
    expect(html).not.toContain('session');
    expect(tracesDe('PRODUCER_ACCESS_REJECTED')).toMatchObject([{ ref: 'demande-1', status: 'SENT' }]);
  });
});

describe('Accès retiré', () => {
  it('cite la ferme, explique la session fermée et donne la date de la prochaine demande', async () => {
    await retirer('Les Poules de Châteaufort');
    const { subject, html } = dernierMessage();

    expect(subject).toBe('Votre accès producteur a été retiré');
    expect(html).toContain(`l'espace producteur de la ferme «${NBSP}<strong>Les Poules de Châteaufort</strong>${NBSP}».`);
    expect(html).toContain('votre session a été fermée : reconnectez-vous');
    expect(html).toContain('à partir du <strong>1er février 2027</strong>');
    expect(tracesDe('PRODUCER_ACCESS_REVOKED')).toMatchObject([{ ref: 'demande-1', status: 'SENT' }]);
  });

  it('reste lisible sans nom de ferme', async () => {
    await retirer(null);

    expect(dernierMessage().html).toContain('Vous n\'avez plus accès à l\'espace producteur. Votre compte');
  });
});

it('échappe le nom de la ferme et le prénom', async () => {
  await emails.sendProducerAccessApproved({ ...adherente, firstName: '<i>Camille</i>' }, { requestId: 'demande-1', farmName: 'Ferme <b>&' });
  const { html } = dernierMessage();

  expect(html).toContain('Bonjour &lt;i&gt;Camille&lt;/i&gt;');
  expect(html).toContain('<strong>Ferme &lt;b&gt;&amp;</strong>');
});
