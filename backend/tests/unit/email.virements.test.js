/* Virements côté adhérent : les courriels disent l'échéancier, le compte de la
   ferme et le libellé, jamais l'ordre d'un chèque. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { adherente, contrat, contratEnAttente } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

// L'échéancier de 931 € en quatre virements, posé sur le calendrier des chèques.
const virements = [1, 3, 5, 7].map((mois, index) => ({
  id: `virement-${index + 1}`,
  method: 'TRANSFER',
  status: 'EXPECTED',
  amount: index === 3 ? 232 : 233,
  dueDate: new Date(Date.UTC(2027, mois, 1, 12)),
}));

const avis = (rang, total) => emails.sendTransferDueNotice({
  payment: virements[rang - 1],
  subscription: contrat,
  user: adherente,
  rang,
  total,
});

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

describe('Le contrat validé, en attente de son échéancier', () => {
  it('dit ce qui l\'activera, sur quel compte et avec quel libellé', async () => {
    await emails.sendSubscriptionConfirmation(contratEnAttente, adherente, { paymentType: '4', paymentMethod: 'TRANSFER' });
    const { html } = dernierMessage();

    expect(html).toMatch(/<strong>Il reste une étape :<\/strong> votre abonnement sera activé dès que l'équipe aura enregistré votre échéancier : 3 virements de 233,00\s?€ et 1 virement de 232,00\s?€ sur le compte de la ferme Les Trois Parcelles, avec en libellé votre numéro de contrat, AMAP-2026-0142\. L'équipe vous communique les coordonnées bancaires de la ferme\. Tant qu'il ne l'est pas, aucun panier ne vous est réservé le mercredi\./);
    expect(html).not.toContain('à l\'ordre de');
  });

  it('garde les chèques à l\'ordre de la ferme pour un payeur par chèque', async () => {
    await emails.sendSubscriptionConfirmation(contratEnAttente, adherente, { paymentType: '4', paymentMethod: 'CHEQUE' });

    expect(dernierMessage().html).toMatch(/activé à réception de votre règlement : 3 chèques de 233,00\s?€ et 1 chèque de 232,00\s?€ à l'ordre de « Les Trois Parcelles », à remettre lors d'une distribution\./);
  });
});

describe('L\'activation par l\'échéancier', () => {
  it('donne les virements, leurs mois et le libellé', async () => {
    await emails.sendSubscriptionConfirmation(contrat, adherente, { transfers: virements });
    const { html } = dernierMessage();

    expect(html).toContain('<h3>Vos virements</h3>');
    expect(html).toMatch(/3 virements de 233,00\s?€ et 1 virement de 232,00\s?€, attendus en février 2027, avril 2027, juin 2027 et août 2027, sur le compte de la ferme Les Trois Parcelles\./);
    expect(html).toContain('Libellé à indiquer sur chaque virement : <strong>AMAP-2026-0142</strong>.');
    expect(html).toContain('Un avis vous est envoyé un mois avant chacun.');
  });

  it('accorde la phrase à un virement unique', async () => {
    await emails.sendSubscriptionConfirmation(contrat, adherente, { transfers: [{ ...virements[0], amount: 931 }] });
    const { html } = dernierMessage();

    expect(html).toMatch(/1 virement de 931,00\s?€, attendu en février 2027, sur le compte/);
    expect(html).toContain('Un avis vous est envoyé un mois avant son échéance.');
  });

  it('ne dit rien du règlement quand ce sont des chèques', async () => {
    await emails.sendSubscriptionConfirmation(contrat, adherente);

    expect(dernierMessage().html).not.toContain('Vos virements');
  });
});

describe('L\'avis avant un virement', () => {
  it('annonce le montant et le mois attendus, le compte et le libellé', async () => {
    await avis(2, 4);
    const { subject, html } = dernierMessage();

    expect(subject).toMatch(/^Votre virement de 233,00\s?€ est attendu en avril 2027$/);
    expect(html).toContain('Un virement est attendu');
    expect(html).toContain('Un des virements de votre abonnement est attendu sur le compte de la ferme Les Trois Parcelles en <strong>avril 2027</strong>.');
    expect(html).toContain('2e virement sur 4, abonnement n° AMAP-2026-0142.');
    expect(html).toContain('Libellé à indiquer : <strong>AMAP-2026-0142</strong>. Si vous avez programmé ce virement, vous n\'avez rien à faire.');
    expect(html).toContain('Une suspension de panier ne le modifie pas : l\'engagement porte sur la saison entière.');
    expect(html).toContain('Voir mes virements');
    expect(html.slice(html.indexOf('<body'))).not.toMatch(/chèque|IBAN/);
  });

  it.each([
    [1, 4, '1er virement sur 4'],
    [4, 4, 'Dernier virement de votre contrat'],
    [1, 1, 'Virement unique de votre contrat'],
  ])('situe le virement %i sur %i', async (rang, total, texte) => {
    await avis(rang, total);

    expect(dernierMessage().html).toContain(`${texte}, abonnement n° AMAP-2026-0142.`);
  });

  it('parle du virement, et non d\'un des virements, quand il est unique', async () => {
    await avis(1, 1);

    expect(dernierMessage().html).toContain('Le virement de votre abonnement est attendu sur le compte');
  });
});

describe('Le renouvellement reprend l\'échéancier enregistré', () => {
  const lien = (suite) => `href="https://auxptitspois.test/demande-abonnement?type=ANNUAL&amp;size=SMALL&amp;${suite}"`;

  it('pré-remplit le moyen et le nombre enregistrés, pas ceux demandés', async () => {
    await emails.sendRenewalReminderEmail({
      ...contrat,
      request: { paymentType: '1', paymentMethod: 'CHEQUE' },
      payments: virements.map(({ method }) => ({ method })),
    }, adherente);

    expect(dernierMessage().html).toContain(lien('payment=4&amp;method=TRANSFER'));
  });

  it('reprend la demande quand rien n\'est enregistré', async () => {
    await emails.sendRenewalReminderEmail({
      ...contrat,
      request: { paymentType: '2', paymentMethod: 'TRANSFER' },
      payments: [],
    }, adherente);

    expect(dernierMessage().html).toContain(lien('payment=2&amp;method=TRANSFER'));
  });
});
