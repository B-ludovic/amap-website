/* Les deux messages de la signature d'un autre contrat. À l'adhérent : le
   contrat validé, en attente de paiement, avec l'heure de sa signature, le
   récapitulatif complet et le lien vers son espace. À la boîte de l'AMAP : qui
   a signé quoi, quand, comment il paiera, la page des commandes de la saison,
   « Répondre » vers l'adhérent. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { contratSigne } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const NBSP = ' ';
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

describe('Contrat validé, à l\'adhérent', () => {
  it('dit la signature et son heure, le statut, puis le contrat en entier', async () => {
    await emails.sendExtraContractOrderSigned(contratSigne);
    const { to, subject, html } = dernierMessage();

    expect(to).toBe('camille@example.org');
    expect(subject).toBe('Contrat épicerie : votre contrat est validé');
    expect(html).toContain('Votre contrat est validé');
    expect(html).toContain('<p>Vous avez signé votre contrat pour <strong>Épicerie 2027</strong> le 13 décembre 2026 à 21:05 : il est validé, c\'est votre contrat avec la ferme.</p>');
    expect(html).toContain(`<h3>Votre contrat</h3>
              <p><strong>Statut :</strong> Validé, en attente de paiement</p>
              <p><strong>N° :</strong> EPI-2027-001</p>`);
    expect(html).toContain(`<strong>Règlement :</strong> 2 chèques à l'ordre de «${NBSP}Ferme du test${NBSP}»${NBSP}: 9,00${NBSP}€, encaissé à votre première livraison, le 2 juin 2027, puis 9,00${NBSP}€, encaissé le 2 juillet 2027.</p>`);
    expect(html).toContain('Les Champs du Test<br>3 chemin du Test<br>45300 Testville<br>champs@example.invalid');
    expect(html).toContain('<h3>Livraison du 2 juin 2027</h3>');
    expect(html).toContain('<h3>Livraison du 1er septembre 2027</h3>');
    expect(html).toContain('Pâtes : fusilli<br>et coquillettes');
    expect(html).toContain(`href="${SITE}/compte"`);
    expect(html).toContain('Voir mon contrat');
    expect(html).toContain(`Pour modifier votre contrat, écrivez-nous à <a href="mailto:${AMAP}">${AMAP}</a>.`);
    expect(html).toContain('suite à la signature de votre contrat');
    expect(html).not.toContain('acceptée par l\'équipe');
  });

  it('en virement : le numéro pour libellé et les coordonnées données par l\'équipe', async () => {
    await emails.sendExtraContractOrderSigned({ ...contratSigne, paymentMethod: 'TRANSFER' });
    const { html } = dernierMessage();

    expect(html).toContain('<p>Libellé à indiquer : <strong>EPI-2027-001</strong>.</p>');
    expect(html).toContain('attendu pour le 2 juillet 2027.</p>');
  });

  it('le courriel de l\'acceptation par l\'équipe, pour une commande d\'avant la signature, ne dit pas de statut', async () => {
    await emails.sendExtraContractOrderAccepted(contratSigne);
    const { html } = dernierMessage();

    expect(html).toContain('<h3>Votre contrat</h3>\n              <p><strong>N° :</strong> EPI-2027-001</p>');
    expect(html).not.toContain('Statut');
  });
});

describe('Contrat signé, à la boîte de l\'AMAP', () => {
  it('dit qui a signé, le numéro, le total, le règlement et l\'heure ; ouvre les commandes de la saison', async () => {
    await emails.sendExtraContractOrderNotice(contratSigne);
    const { to, replyTo, subject, html } = dernierMessage();

    expect(to).toBe(AMAP);
    expect(replyTo).toBe('camille@example.org');
    expect(subject).toBe('[Contrats] Contrat signé : Contrat épicerie, n° EPI-2027-001');
    expect(html).toContain('Autres contrats');
    expect(html).toContain(`<p><strong>Camille Renard</strong> a signé son contrat pour «${NBSP}Épicerie 2027${NBSP}». Il est validé, en attente de paiement.</p>`);
    expect(html).toContain('<p><strong>N° :</strong> EPI-2027-001</p>');
    expect(html).toContain('<p><strong>Adhérent :</strong> Camille Renard</p>');
    expect(html).toContain('<a href="mailto:camille@example.org">camille@example.org</a>');
    expect(html).toContain(`<p><strong>Total :</strong> 18,00${NBSP}€</p>`);
    expect(html).toContain('<p><strong>Règlement :</strong> 2 chèques</p>');
    expect(html).toContain('<p><strong>Signé le :</strong> 13 décembre 2026 à 21:05</p>');
    expect(html).toContain('Pointez ses règlements à leur réception depuis la page des commandes de la saison.');
    expect(html).toContain(`href="${SITE}/admin/contrats/saisons/saison-de-test-0001/commandes"`);
    expect(html).toContain('Ouvrir les commandes');
    expect(html).toContain('Répondre à cet email écrit directement à l\'adhérent.');
  });

  it('nomme le moyen et le nombre de règlements', async () => {
    const reglement = async (paymentMethod, paymentCount) => {
      await emails.sendExtraContractOrderNotice({ ...contratSigne, paymentMethod, paymentCount });
      return dernierMessage().html.match(/<strong>Règlement :<\/strong> ([^<]*)</)[1];
    };

    expect(await reglement('CHEQUE', 1)).toBe('1 chèque');
    expect(await reglement('TRANSFER', 1)).toBe('1 virement');
    expect(await reglement('TRANSFER', 2)).toBe('2 virements');
  });
});
