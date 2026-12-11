/* Ce que la carte « Autres contrats » de l'espace adhérent montre dans chaque
   état, commande comprise, pour chaque contrat de la table. La phrase qui nomme
   le Secours Catholique n'est jamais écrite à une personne que le serveur reconnaît. */

import { describe, it, expect } from 'vitest';
import { extraContractsView, CONTACT_PHRASE, SUPPORT_NOTE, LOAD_ERROR, ARCHIVED_NOTE } from '../../src/lib/extraContracts.js';
import { euroCents } from '../../src/lib/extraContractSeasons.js';

const EMAIL = 'contact@auxptitspois.test';

const contrat = (slug, label, champs = {}) => ({
  slug, label, contactRequired: false, myRequest: null, ...champs,
});

const deux = (champs = {}, champsOeufs = {}) => [
  contrat('oeufs', 'Contrat œufs', { ...champs, ...champsOeufs }),
  contrat('epicerie', 'Contrat épicerie', champs),
];

describe('Carte des autres contrats', () => {
  it('sans intérêt : les deux contrats bientôt disponibles, un bouton chacun, la phrase pour tous', () => {
    const vue = extraContractsView(deux(), EMAIL);

    expect(vue.failed).toBe(false);
    expect(vue.items).toEqual([
      { slug: 'oeufs', label: 'Contrat œufs', availability: 'Bientôt disponible', action: 'INTEREST', text: null },
      { slug: 'epicerie', label: 'Contrat épicerie', availability: 'Bientôt disponible', action: 'INTEREST', text: null },
    ]);
    expect(vue.support).toEqual({
      text: SUPPORT_NOTE,
      mailto: `mailto:${EMAIL}?subject=Autres%20contrats`,
    });
  });

  it('intérêt enregistré : sa date et le retrait, l\'autre contrat garde son bouton', () => {
    const vue = extraContractsView(
      deux({}, { myRequest: { status: 'PENDING', createdAt: '2026-12-08T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items.map(({ action, text }) => ({ action, text }))).toEqual([
      { action: 'WITHDRAW', text: 'Intérêt enregistré le 8 décembre 2026.' },
      { action: 'INTEREST', text: null },
    ]);
    expect(vue.support).not.toBeNull();
  });

  it('intérêt contacté : la même carte qu\'un intérêt reçu', () => {
    const vue = extraContractsView(
      deux({}, { myRequest: { status: 'IN_PROGRESS', createdAt: '2026-12-08T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items[0]).toMatchObject({ action: 'WITHDRAW', text: 'Intérêt enregistré le 8 décembre 2026.' });
  });

  it('intérêt archivé : le suivi clos est annoncé et le bouton revient pour le redire', () => {
    const vue = extraContractsView(
      deux({}, { myRequest: { status: 'ARCHIVED', createdAt: '2026-12-08T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items.map(({ action, text }) => ({ action, text }))).toEqual([
      { action: 'INTEREST', text: ARCHIVED_NOTE },
      { action: 'INTEREST', text: null },
    ]);
  });

  it('contact requis : aucun bouton, la phrase neutre et un courriel au nom du contrat, sans nommer le partenaire', () => {
    const vue = extraContractsView(deux({ contactRequired: true }), EMAIL);

    expect(vue.items.map(({ action, text, mailto }) => ({ action, text, mailto }))).toEqual([
      { action: 'CONTACT', text: CONTACT_PHRASE, mailto: `mailto:${EMAIL}?subject=Contrat%20%C5%93ufs` },
      { action: 'CONTACT', text: CONTACT_PHRASE, mailto: `mailto:${EMAIL}?subject=Contrat%20%C3%A9picerie` },
    ]);
    expect(vue.support).toBeNull();
    expect(decodeURIComponent(JSON.stringify(vue))).not.toMatch(/secours|solidaire/i);
  });

  it('contact requis l\'emporte sur un intérêt enregistré avant', () => {
    const vue = extraContractsView(
      deux({ contactRequired: true }, { myRequest: { status: 'PENDING', createdAt: '2026-12-01T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items.map((item) => item.action)).toEqual(['CONTACT', 'CONTACT']);
  });

  describe('Commande de l\'adhérent', () => {
    const ouverte = { id: 's1', label: 'Contrat épicerie 2027' };
    const commande = (status, champs = {}) => ({
      id: 'c1',
      number: status === 'ACCEPTED' ? 'EPI-2027-001' : null,
      status,
      paymentCount: 2,
      paymentMethod: 'CHEQUE',
      totalCents: 1805,
      createdAt: '2026-12-08T10:00:00.000Z',
      season: { id: 's1', label: 'Contrat épicerie 2027', chequePayee: 'Ferme du test' },
      lines: [{ productId: 'p1', dateId: 'd1', quantity: 1, unitPriceCents: 1805, date: '2027-06-02T22:00:00.000Z', family: 'Miels', label: 'Miel' }],
      ...champs,
    });

    it('en attente : son résumé, le lien vers la page et le détail, devant le contact requis', () => {
      const enAttente = commande('PENDING');
      const vue = extraContractsView(
        [contrat('epicerie', 'Contrat épicerie', { season: ouverte, contactRequired: true, myOrder: enAttente })],
        EMAIL,
      );

      expect(vue.items[0]).toEqual({
        slug: 'epicerie',
        label: 'Contrat épicerie',
        availability: 'Commande envoyée',
        action: 'PENDING',
        text: 'Contrat épicerie 2027',
        href: '/compte/contrats/epicerie',
        order: { summary: `Commande du 8 décembre 2026 · ${euroCents(1805)} · attend l’équipe`, lines: enAttente.lines },
      });
    });

    it('acceptée, saison fermée : numéro, total, chèques et contrat PDF ; l\'autre contrat garde le lien vers sa commande', () => {
      const acceptee = commande('ACCEPTED');
      const vue = extraContractsView([
        contrat('oeufs', 'Contrat œufs', { myOrder: commande('PENDING', { season: { id: 's2', label: 'Œufs 2027' } }) }),
        contrat('epicerie', 'Contrat épicerie', { myOrder: acceptee }),
      ], EMAIL);

      expect(vue.items[0]).toMatchObject({ action: 'PENDING', text: 'Œufs 2027', href: '/compte/contrats/oeufs' });
      expect(vue.items[0]).not.toHaveProperty('contract');
      expect(vue.items[1]).toEqual({
        slug: 'epicerie',
        label: 'Contrat épicerie',
        availability: 'Contrat accepté',
        action: 'ACCEPTED',
        text: 'Contrat épicerie 2027',
        order: {
          summary: `Contrat n° EPI-2027-001 · ${euroCents(1805)} · 2 chèques à l’ordre de « Ferme du test »`,
          lines: acceptee.lines,
        },
        contract: { id: 'c1', number: 'EPI-2027-001' },
      });

      expect(vue.items[1]).not.toHaveProperty('href');
    });

    it('un contrat créé par l\'équipe : son formulaire à son adresse, puis sa commande et son PDF', () => {
      const pommes = (champs) => contrat('pommes', 'Contrat pommes', champs);
      const saisonPommes = { id: 's3', label: 'Pommes 2027' };
      const dePommes = (status, champs = {}) => commande(status, { id: 'c3', season: { id: 's3', label: 'Pommes 2027', chequePayee: 'Verger' }, ...champs });

      expect(extraContractsView([pommes({ season: saisonPommes })], EMAIL).items[0]).toEqual({
        slug: 'pommes',
        label: 'Contrat pommes',
        availability: 'Commandes ouvertes',
        action: 'ORDER',
        text: 'Pommes 2027',
        href: '/compte/contrats/pommes',
      });
      expect(extraContractsView([pommes({ season: saisonPommes, myOrder: dePommes('PENDING') })], EMAIL).items[0])
        .toMatchObject({ action: 'PENDING', href: '/compte/contrats/pommes' });
      expect(extraContractsView([pommes({ myOrder: dePommes('ACCEPTED', { number: 'POM-2027-001' }) })], EMAIL).items[0])
        .toMatchObject({ action: 'ACCEPTED', contract: { id: 'c3', number: 'POM-2027-001' } });
    });

    it('acceptée en virement : le résumé nomme le compte de la ferme, pas l\'ordre d\'un chèque', () => {
      const [epicerie] = extraContractsView(
        [contrat('epicerie', 'Contrat épicerie', { myOrder: commande('ACCEPTED', { paymentMethod: 'TRANSFER', paymentCount: 1 }) })],
        EMAIL,
      ).items;

      expect(epicerie.order.summary).toBe(`Contrat n° EPI-2027-001 · ${euroCents(1805)} · 1 virement sur le compte de « Ferme du test »`);
    });

    it('refusée, saison ouverte : annoncée au-dessus du formulaire ; le contact requis l\'emporte, sans annonce', () => {
      const refusee = commande('REJECTED');
      const vue = extraContractsView([contrat('epicerie', 'Contrat épicerie', { season: ouverte, myOrder: refusee })], EMAIL);
      expect(vue.items[0]).toMatchObject({
        action: 'ORDER',
        href: '/compte/contrats/epicerie',
        rejected: 'Votre commande du 8 décembre 2026 n’a pas été retenue.',
      });

      const contact = extraContractsView(
        [contrat('epicerie', 'Contrat épicerie', { season: ouverte, contactRequired: true, myOrder: refusee })],
        EMAIL,
      );
      expect(contact.items[0].action).toBe('CONTACT');
      expect(contact.items[0]).not.toHaveProperty('rejected');
    });
  });

  it('échec de l\'API : un message, aucun contrat, et pas la phrase qui nomme le partenaire', () => {
    expect(extraContractsView(null, EMAIL)).toEqual({ failed: true, message: LOAD_ERROR, items: [], support: null });
    expect(LOAD_ERROR).toBe('Les autres contrats n’ont pas pu être chargés. Réessayez dans un instant.');
  });
});
