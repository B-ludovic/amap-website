/* Les deux réponses de l'équipe à une commande épicerie. Acceptée : le numéro,
   le producteur et son adresse, le total, chaque règlement avec son montant et
   son échéance selon le moyen (libellé et coordonnées pour un virement), le
   détail par livraison et les précisions de l'adhérent, échappées. Refusée :
   aucun motif, une invitation à renvoyer. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { commandeEpicerie } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const NBSP = ' ';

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

describe('Commande acceptée', () => {
  it('donne le numéro, le total et les 2 chèques avec montant et échéance', async () => {
    await emails.sendExtraContractOrderAccepted(commandeEpicerie);
    const { to, subject, html } = dernierMessage();

    expect(to).toBe(commandeEpicerie.user.email);
    expect(subject).toBe('Contrat épicerie : votre commande est acceptée');
    expect(html).toContain('<strong>N° :</strong> EPI-2027-001');
    expect(html).toContain(`<strong>Total :</strong> 18,00${NBSP}€`);
    expect(html).toContain(`<strong>Règlement :</strong> 2 chèques à l'ordre de «${NBSP}Ferme du test${NBSP}»${NBSP}: 9,00${NBSP}€, encaissé à votre première livraison, le 2 juin 2027, puis 9,00${NBSP}€, encaissé le 15 juillet 2027.</p>`);
    expect(html).not.toContain('Libellé');
  });

  it('donne 1 chèque du total, à la première livraison', async () => {
    await emails.sendExtraContractOrderAccepted({
      ...commandeEpicerie,
      paymentCount: 1,
      payments: [{ id: 'r1', amountCents: 1800, status: 'EXPECTED', dueDate: new Date('2027-06-01T22:00:00.000Z') }],
    });

    expect(dernierMessage().html).toContain(`<strong>Règlement :</strong> 1 chèque de 18,00${NBSP}€ à l'ordre de «${NBSP}Ferme du test${NBSP}», encaissé à votre première livraison, le 2 juin 2027.</p>`);
  });

  it('dit les virements sur le compte du bénéficiaire, avec le numéro pour libellé et les coordonnées données par l\'équipe', async () => {
    await emails.sendExtraContractOrderAccepted({ ...commandeEpicerie, paymentMethod: 'TRANSFER' });
    const { html } = dernierMessage();

    expect(html).toContain(`<strong>Règlement :</strong> 2 virements sur le compte de «${NBSP}Ferme du test${NBSP}»${NBSP}: 9,00${NBSP}€, attendu pour votre première livraison, le 2 juin 2027, puis 9,00${NBSP}€, attendu pour le 15 juillet 2027.</p>`);
    expect(html).toContain('<p>Libellé à indiquer : <strong>EPI-2027-001</strong>.</p>');
    expect(html).toContain('<p>L\'équipe vous communique les coordonnées bancaires de ce compte.</p>');
    // Le thème du courriel nomme les chèques dans un commentaire CSS : seul un nombre de chèques compte.
    expect(html).not.toMatch(/\d chèques? /);
  });

  it('dit 1 virement du total, attendu pour la première livraison', async () => {
    await emails.sendExtraContractOrderAccepted({
      ...commandeEpicerie,
      paymentMethod: 'TRANSFER',
      paymentCount: 1,
      payments: [{ id: 'r1', amountCents: 1800, status: 'EXPECTED', dueDate: new Date('2027-06-01T22:00:00.000Z') }],
    });
    const { html } = dernierMessage();

    expect(html).toContain(`<strong>Règlement :</strong> 1 virement de 18,00${NBSP}€ sur le compte de «${NBSP}Ferme du test${NBSP}», attendu pour votre première livraison, le 2 juin 2027.</p>`);
    expect(html).toContain('<p>Libellé à indiquer : <strong>EPI-2027-001</strong>.</p>');
  });

  it('nomme le producteur, partie au contrat, avec son adresse et son courriel', async () => {
    await emails.sendExtraContractOrderAccepted(commandeEpicerie);
    const { html } = dernierMessage();

    expect(html).toContain('<strong>Producteur :</strong><br>Les Champs du Test<br>3 chemin du Test<br>45300 Testville<br>champs@example.invalid</p>');
  });

  it('dit que l\'équipe accepte au nom de la ferme, avec qui le contrat est conclu', async () => {
    await emails.sendExtraContractOrderAccepted(commandeEpicerie);

    expect(dernierMessage().html).toContain('est acceptée par l\'équipe, au nom de la ferme : c\'est votre contrat avec elle.</p>');
  });

  it('n\'écrit pas de ligne vide pour ce que la fiche du producteur ne donne pas', async () => {
    const producer = { name: 'Les Champs du Test', address: null, postalCode: null, city: 'Testville', email: 'champs@example.invalid' };
    await emails.sendExtraContractOrderAccepted({ ...commandeEpicerie, season: { ...commandeEpicerie.season, producer } });

    expect(dernierMessage().html).toContain('<strong>Producteur :</strong><br>Les Champs du Test<br>Testville<br>champs@example.invalid</p>');
  });

  it('détaille chaque livraison à sa date de Paris, avec son total', async () => {
    await emails.sendExtraContractOrderAccepted(commandeEpicerie);
    const { html } = dernierMessage();

    const juin = html.indexOf('Livraison du 2 juin 2027');
    const septembre = html.indexOf('Livraison du 1er septembre 2027');
    expect(juin).toBeGreaterThan(-1);
    expect(septembre).toBeGreaterThan(juin);
    expect(html).toContain(`2 × 4,50${NBSP}€`);
    expect(html).toContain('<span class="cell-muted">Confitures · </span>Confiture de test');
    expect(html.slice(juin, septembre)).toContain(`<strong>9,00${NBSP}€</strong>`);
  });

  it('échappe ce que l\'adhérent et l\'équipe ont écrit, et garde les retours à la ligne des précisions', async () => {
    await emails.sendExtraContractOrderAccepted({
      ...commandeEpicerie,
      notes: '<script>alert(1)</script>\nfusilli',
      season: {
        ...commandeEpicerie.season,
        label: 'Épicerie <b>2027</b>',
        chequePayee: 'Ferme "du" test',
        producer: { ...commandeEpicerie.season.producer, name: 'Ferme <i>test</i>' },
      },
      lines: [{ ...commandeEpicerie.lines[0], label: '<img src=x>' }],
    });
    const { html } = dernierMessage();

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toContain('<b>2027</b>');
    expect(html).not.toContain('<i>test</i>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;<br>fusilli');
    expect(html).toContain(`«${NBSP}Ferme &quot;du&quot; test${NBSP}»`);
  });

  it('n\'écrit pas de bloc de précisions quand l\'adhérent n\'en a pas donné', async () => {
    await emails.sendExtraContractOrderAccepted({ ...commandeEpicerie, notes: null });

    expect(dernierMessage().html).not.toContain('Vos précisions');
  });
});

describe('Commande refusée', () => {
  it('ne donne aucun motif et invite à renvoyer une commande depuis l\'espace adhérent', async () => {
    await emails.sendExtraContractOrderRejected({
      ...commandeEpicerie,
      number: null,
      status: 'REJECTED',
      adminNotes: 'Note interne de l\'équipe',
    });
    const { subject, html } = dernierMessage();

    expect(subject).toBe('Contrat épicerie : votre commande n\'a pas été retenue');
    expect(html).toContain('n\'a pas été retenue');
    expect(html).toContain('href="https://auxptitspois.test/compte"');
    expect(html).not.toContain('Note interne');
    expect(html).not.toContain('Ferme du test');
    expect(html).not.toContain('Les Champs du Test');
  });
});
