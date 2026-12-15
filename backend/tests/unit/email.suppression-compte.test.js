/* L'accusé de suppression du compte dit ce qui part à 90 jours et ce qui reste :
   la preuve des contrats, gardée cinq ans, et ce qu'elle contient. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage, piedDePage } from '../helpers/boiteDEnvoi.js';
import { adherente } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

beforeEach(() => {
  viderBoite();
  viderRegistre();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('L\'accusé de suppression du compte', () => {
  it('annonce l\'effacement des données à la date dite', async () => {
    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z') });
    const { text } = dernierMessage();

    expect(text).toContain('Vos données, dont vos retraits de panier et demandes d\'abonnement, seront effacées définitivement le');
    expect(text).toContain('14 novembre 2026');
    expect(text).not.toContain('Vos contrats, règlements');
  });

  it('accuse réception quand l\'adhérent part lui-même, et dit que l\'équipe a agi sinon', async () => {
    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z') });
    const lui = dernierMessage();
    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z'), parLEquipe: true });
    const equipe = dernierMessage();

    expect(lui.text).toContain('Votre compte Aux P\'tits Pois est fermé : la connexion n\'est plus possible');
    expect(piedDePage(lui.html)).toContain('pour accuser réception de la suppression de votre compte');
    expect(equipe.text).toContain('L\'équipe d\'Aux P\'tits Pois a fermé votre compte : la connexion n\'est plus possible');
    expect(piedDePage(equipe.html)).toContain('pour vous informer de la suppression de votre compte');
  });

  it('dit que la preuve des contrats reste cinq ans, et ce qu\'elle contient', async () => {
    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z') });

    expect(dernierMessage().text.replace(/\s+/g, ' ')).toContain(
      'Si vous avez eu un contrat, une preuve en est gardée à part pendant cinq ans après la suppression de votre compte '
      + 'ou la fin de votre dernier contrat : vos nom et courriel, les CGU acceptées, vos contrats et vos règlements. '
      + 'Aucune page du site ne l\'affiche.'
    );
  });
});
