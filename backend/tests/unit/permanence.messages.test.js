/* Les messages d'une permanence : la confirmation et le rappel disent comment se
   désister et portent les consignes de l'équipe, le refus ne donne aucun motif. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { adherente, permanence } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const ESPACE_ADHERENT = 'https://auxptitspois.test/compte';

beforeEach(() => {
  viderBoite();
  viderRegistre();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('La confirmation de permanence', () => {
  it('donne la date dans l\'objet et dit comment se désister', async () => {
    await emails.sendShiftConfirmation(permanence, adherente);
    const { subject, html } = dernierMessage();

    expect(subject).toContain('2 septembre 2026');
    expect(html).toContain('48 heures');
    expect(html).toContain(ESPACE_ADHERENT);
  });
});

describe('Le rappel de permanence', () => {
  const rappel = (champs = {}) => emails.sendShiftReminder(
    { ...permanence, startTime: '18:15', endTime: '19:00', ...champs }, adherente, { volunteerId: 'inscription-1' }
  );

  it('dit le jour, l\'horaire et comment se désister', async () => {
    await rappel();
    const { to, subject, html, text } = dernierMessage();

    expect(to).toBe(adherente.email);
    expect(subject).toBe('Votre permanence de mercredi');
    expect(text.replace(/\u00a0/g, ' ')).toContain('Vous tenez la permanence du mercredi 2 septembre 2026, de 18 h 15 à 19 h.');
    expect(text).toContain('jusqu\'à 48 heures avant');
    expect(html).toContain(ESPACE_ADHERENT);
  });

  it('lit le jour à l\'heure de Paris', async () => {
    await rappel({ distributionDate: '2026-09-01T22:30:00.000Z' });

    expect(dernierMessage().subject).toBe('Votre permanence de mercredi');
  });
});

describe('Les consignes de l\'équipe', () => {
  const messages = [
    ['la confirmation', (shift) => emails.sendShiftConfirmation(shift, adherente)],
    ['le rappel', (shift) => emails.sendShiftReminder(shift, adherente, { volunteerId: 'inscription-1' })],
  ];

  it.each(messages)('%s les porte, lignes conservées et balises neutralisées', async (_, envoyer) => {
    await envoyer({ ...permanence, notes: 'Clés chez <b>Dominique</b>\nSortir la balance' });
    const { html, text } = dernierMessage();

    expect(html).toContain('<strong>Consignes :</strong> Clés chez &lt;b&gt;Dominique&lt;/b&gt;<br>Sortir la balance</p>');
    expect(text).toMatch(/Consignes : Clés chez <b>Dominique<\/b>\n\s*Sortir la balance/);
  });

  it.each(messages)('%s n\'en parle pas quand il n\'y en a pas', async (_, envoyer) => {
    for (const notes of [null, undefined, '']) {
      await envoyer({ ...permanence, notes });
      expect(dernierMessage().html).not.toContain('Consignes');
    }
  });
});

describe('Le refus d\'une proposition', () => {
  it('nomme la date et renvoie vers l\'espace adhérent', async () => {
    await emails.sendShiftRefusal(permanence, adherente);
    const { html } = dernierMessage();

    expect(html).toContain('2 septembre 2026');
    expect(html).toContain('n\'a pas été retenue');
    expect(html).toContain(ESPACE_ADHERENT);
  });

  /* Le refus est à la discrétion de l'admin : ni la place prise, ni la manière
     de tenir la distribution, ni l'entente avec les amapiens n'y sont évoquées.
     On lit la version texte : le gabarit porte « motif » dans le nom de son image de fond. */
  it('ne donne aucun motif', async () => {
    await emails.sendShiftRefusal(permanence, adherente);
    const { subject, text } = dernierMessage();

    expect(text).toContain('n\'a pas été retenue');
    for (const motif of ['complète', 'motif', 'raison', 'comportement']) {
      expect(text.toLowerCase()).not.toContain(motif);
    }
    expect(subject).not.toMatch(/refus/i);
  });
});

describe('Le retrait de l\'équipe', () => {
  it('nomme la date, dit qu\'il n\'y a pas à venir, sans motif', async () => {
    await emails.sendShiftRemoval(permanence, adherente);
    const { subject, text } = dernierMessage();

    expect(subject).toContain('2 septembre 2026');
    expect(text).toContain('vous n\'avez donc pas à venir');
    expect(text).toContain(ESPACE_ADHERENT);
    for (const motif of ['motif', 'raison', 'comportement']) {
      expect(text.toLowerCase()).not.toContain(motif);
    }
  });
});

describe('Le changement de créneau', () => {
  const plusTot = { ...permanence, startTime: '17h30' };
  const semaineSuivante = { ...permanence, distributionDate: '2026-09-09T16:00:00.000Z' };

  it('rappelle l\'ancien créneau à côté du nouveau', async () => {
    await emails.sendShiftRescheduled(plusTot, adherente, { before: permanence });
    const { subject, text } = dernierMessage();

    expect(subject).toBe('Nouvel horaire pour la permanence du mercredi 2 septembre 2026');
    expect(text).toContain('mercredi 2 septembre 2026, 18h00 - 19h30');
    expect(text).toContain('mercredi 2 septembre 2026, 17h30 - 19h30');
    expect(text).toContain('Votre inscription est maintenue');
  });

  it('annonce une nouvelle date dans l\'objet', async () => {
    await emails.sendShiftRescheduled(semaineSuivante, adherente, { before: permanence });

    expect(dernierMessage().subject).toBe('Permanence déplacée au mercredi 9 septembre 2026');
  });

  it('dit à une proposition en attente qu\'elle porte sur le nouveau créneau', async () => {
    await emails.sendShiftRescheduled(semaineSuivante, adherente, { before: permanence, pending: true });
    const { text } = dernierMessage();

    expect(text).toContain('pour laquelle vous vous êtes proposé(e)');
    expect(text).toContain('reste en attente de validation');
    expect(text).not.toContain('Votre inscription est maintenue');
  });
});

describe('L\'avis de désistement aux admins', () => {
  it('nomme la personne, la date et ce qu\'il reste à pourvoir', async () => {
    await emails.sendShiftWithdrawalNotice(
      permanence,
      { email: 'claire@example.org', firstName: 'Claire' },
      { volunteer: adherente, confirmedCount: 1 }
    );
    const { to, subject, text, html } = dernierMessage();

    expect(to).toBe('claire@example.org');
    expect(subject).toContain('2 septembre 2026');
    expect(text).toContain('Camille Renard');
    expect(text).toContain('1 sur 2');
    expect(html).toContain('https://auxptitspois.test/admin/permanences');
  });

  it('échappe le nom jusque dans la ligne d\'aperçu', async () => {
    await emails.sendShiftWithdrawalNotice(
      permanence,
      { email: 'claire@example.org', firstName: 'Claire' },
      { volunteer: { ...adherente, firstName: '<img src=x onerror=alert(1)>' }, confirmedCount: 1 }
    );
    const { html } = dernierMessage();

    expect(html).not.toContain('<img src=x');
    expect(html).toMatch(/<div class="preheader"[^>]*>&lt;img src=x onerror=alert\(1\)&gt;/);
  });
});

describe('La place libérée par un compte supprimé', () => {
  it('le dit à l\'équipe sans parler de désistement ni de délai de 48 h', async () => {
    await emails.sendShiftWithdrawalNotice(
      permanence,
      { email: 'claire@example.org', firstName: 'Claire' },
      { volunteer: adherente, confirmedCount: 1, accountDeleted: true }
    );
    const { subject, text } = dernierMessage();

    expect(subject).toBe('Place libérée : mercredi 2 septembre 2026');
    expect(text).toContain('Le compte de Camille Renard a été supprimé');
    expect(text).not.toContain('désisté');
    expect(text).not.toContain('48 heures');
  });

  it('l\'accusé de suppression annonce les inscriptions annulées', async () => {
    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z'), permanencesLiberees: 2 });
    expect(dernierMessage().text).toContain('Vos inscriptions à 2 permanences à venir sont annulées');

    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z'), permanencesLiberees: 1 });
    expect(dernierMessage().text).toContain('Votre inscription à une permanence à venir est annulée');

    await emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z') });
    expect(dernierMessage().text).not.toContain('permanence');
  });
});

describe('Le désistement', () => {
  it('renvoie vers l\'espace adhérent, et non vers une page inexistante', async () => {
    await emails.sendShiftWithdrawal(permanence, adherente);
    const { html } = dernierMessage();

    expect(html).toContain(ESPACE_ADHERENT);
    expect(html).not.toContain('/permanences');
  });
});
