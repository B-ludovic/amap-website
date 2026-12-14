/* Ce que la carte « Autres contrats » de l'espace adhérent montre dans chaque
   état de la demande et de la commande, pour chaque contrat de la table : le
   contrat ne se remplit qu'avec l'accord de l'équipe. La phrase qui nomme le
   Secours Catholique n'est jamais écrite à une personne que le serveur reconnaît. */

import { describe, it, expect } from 'vitest';
import {
  extraContractsView,
  CONTACT_PHRASE,
  SUPPORT_NOTE,
  LOAD_ERROR,
  APPROVED_WAITING,
  REJECTED_REQUEST,
  acceptedState,
} from '../../src/lib/extraContracts.js';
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

  it('demande en attente : sa date, le bouton grisé et le retrait ; l\'autre contrat garde son bouton', () => {
    const vue = extraContractsView(
      deux({}, { myRequest: { status: 'PENDING', createdAt: '2026-12-08T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items[0]).toEqual({
      slug: 'oeufs',
      label: 'Contrat œufs',
      availability: 'Bientôt disponible',
      action: 'WAITING',
      waiting: 'Demande en attente',
      text: 'Demande envoyée le 8 décembre 2026.',
    });
    expect(vue.items[1]).toMatchObject({ action: 'INTEREST', text: null });
    expect(vue.support).not.toBeNull();
  });

  it('demande à l\'étude : dite à l\'adhérent, toujours retirable', () => {
    const vue = extraContractsView(
      deux({}, { myRequest: { status: 'IN_PROGRESS', createdAt: '2026-12-08T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items[0]).toMatchObject({ action: 'WAITING', waiting: 'Demande à l’étude', text: 'Demande à l’étude.' });
  });

  it('demande non retenue : annoncée, et le bouton revient pour une nouvelle', () => {
    const vue = extraContractsView(
      deux({}, { myRequest: { status: 'REJECTED', createdAt: '2026-12-08T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items.map(({ action, text }) => ({ action, text }))).toEqual([
      { action: 'INTEREST', text: REJECTED_REQUEST },
      { action: 'INTEREST', text: null },
    ]);
    expect(REJECTED_REQUEST).toBe('Votre demande n’a pas été retenue. Vous pouvez en faire une nouvelle.');
  });

  it('demande acceptée sans saison ouverte : annoncée, sans bouton', () => {
    const [oeufs] = extraContractsView(deux({}, { myRequest: { status: 'APPROVED', createdAt: '2026-12-08T10:00:00.000Z' } }), EMAIL).items;

    expect(oeufs).toEqual({ slug: 'oeufs', label: 'Contrat œufs', availability: 'Bientôt disponible', action: 'APPROVED', text: APPROVED_WAITING });
    expect(APPROVED_WAITING).toBe('Demande acceptée : le bouton « Remplir mon contrat » apparaîtra à l’ouverture de la saison.');
  });

  describe('Saison ouverte', () => {
    const ouverte = { id: 's1', label: 'Œufs printemps 2027' };
    const oeufs = (myRequest) => extraContractsView([contrat('oeufs', 'Contrat œufs', { season: ouverte, myRequest })], EMAIL).items[0];
    const demande = (status) => ({ status, createdAt: '2026-12-08T10:00:00.000Z' });

    it('sans demande : la saison s\'annonce, mais le bouton reste celui de la demande', () => {
      expect(oeufs(null)).toEqual({
        slug: 'oeufs', label: 'Contrat œufs', availability: 'Commandes ouvertes', action: 'INTEREST', text: 'Œufs printemps 2027',
      });
    });

    it('demande en attente, à l\'étude ou non retenue : jamais le formulaire', () => {
      expect(oeufs(demande('PENDING'))).toMatchObject({ action: 'WAITING', text: 'Œufs printemps 2027 · Demande envoyée le 8 décembre 2026.' });
      expect(oeufs(demande('IN_PROGRESS'))).toMatchObject({ action: 'WAITING', text: 'Œufs printemps 2027 · Demande à l’étude.' });
      expect(oeufs(demande('REJECTED'))).toMatchObject({ action: 'INTEREST', text: `Œufs printemps 2027 · ${REJECTED_REQUEST}` });
      for (const status of ['PENDING', 'IN_PROGRESS', 'REJECTED']) expect(oeufs(demande(status))).not.toHaveProperty('href');
    });

    it('demande acceptée : le formulaire, à l\'adresse du contrat', () => {
      expect(oeufs(demande('APPROVED'))).toEqual({
        slug: 'oeufs',
        label: 'Contrat œufs',
        availability: 'Commandes ouvertes',
        action: 'ORDER',
        text: 'Œufs printemps 2027 · Demande acceptée.',
        href: '/compte/contrats/oeufs',
      });
    });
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

  it('contact requis l\'emporte sur une demande enregistrée avant, même acceptée', () => {
    const vue = extraContractsView(
      deux({ contactRequired: true }, { myRequest: { status: 'PENDING', createdAt: '2026-12-01T10:00:00.000Z' } }),
      EMAIL,
    );

    expect(vue.items.map((item) => item.action)).toEqual(['CONTACT', 'CONTACT']);
    const acceptee = extraContractsView(
      [contrat('oeufs', 'Contrat œufs', { contactRequired: true, season: { id: 's1', label: 'Œufs' }, myRequest: { status: 'APPROVED' } })],
      EMAIL,
    );
    expect(acceptee.items[0].action).toBe('CONTACT');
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
        availability: 'Contrat validé, en attente de paiement',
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

      expect(extraContractsView([pommes({ season: saisonPommes, myRequest: { status: 'APPROVED' } })], EMAIL).items[0]).toEqual({
        slug: 'pommes',
        label: 'Contrat pommes',
        availability: 'Commandes ouvertes',
        action: 'ORDER',
        text: 'Pommes 2027 · Demande acceptée.',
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

    it('validée : payée quand le serveur le dit, en attente de paiement sinon', () => {
      const carte = (champs) => extraContractsView([contrat('epicerie', 'Contrat épicerie', { myOrder: commande('ACCEPTED', champs) })], EMAIL).items[0];

      expect(carte({ paid: true }).availability).toBe('Contrat payé');
      expect(carte({ paid: false }).availability).toBe('Contrat validé, en attente de paiement');
      expect(carte({}).availability).toBe('Contrat validé, en attente de paiement');
    });

    it('validée, sur la page du contrat : « réglé » une fois payée, « à régler » sinon', () => {
      expect(acceptedState({ paid: true })).toEqual({ availability: 'Contrat payé', standing: 'est validé et payé', terms: 'réglé' });
      expect(acceptedState({ paid: false })).toEqual({
        availability: 'Contrat validé, en attente de paiement',
        standing: 'est validé, en attente de paiement',
        terms: 'à régler',
      });
    });

    it('refusée, saison ouverte : annoncée au-dessus du formulaire ; sans accord, ni formulaire ni annonce ; le contact requis l\'emporte', () => {
      const refusee = commande('REJECTED');
      const accord = { status: 'APPROVED', createdAt: '2026-12-01T10:00:00.000Z' };
      const sansAccord = extraContractsView([contrat('epicerie', 'Contrat épicerie', { season: ouverte, myOrder: refusee })], EMAIL);
      expect(sansAccord.items[0]).toMatchObject({ action: 'INTEREST' });
      expect(sansAccord.items[0]).not.toHaveProperty('rejected');

      const vue = extraContractsView([contrat('epicerie', 'Contrat épicerie', { season: ouverte, myOrder: refusee, myRequest: accord })], EMAIL);
      expect(vue.items[0]).toMatchObject({
        action: 'ORDER',
        href: '/compte/contrats/epicerie',
        rejected: 'Votre commande du 8 décembre 2026 n’a pas été retenue.',
      });

      const contact = extraContractsView(
        [contrat('epicerie', 'Contrat épicerie', { season: ouverte, contactRequired: true, myOrder: refusee, myRequest: accord })],
        EMAIL,
      );
      expect(contact.items[0].action).toBe('CONTACT');
      expect(contact.items[0]).not.toHaveProperty('rejected');
    });

    it('annulée par l\'équipe : l\'accord tombé, la carte dit le contrat annulé et rouvre la demande', () => {
      const annulee = commande('CANCELLED', { number: 'EPI-2027-001' });
      const carte = (myRequest) => extraContractsView(
        [contrat('epicerie', 'Contrat épicerie', { season: ouverte, myRequest, myOrder: annulee })],
        EMAIL,
      ).items[0];

      expect(carte({ status: 'REJECTED', createdAt: '2026-12-08T10:00:00.000Z' })).toEqual({
        slug: 'epicerie',
        label: 'Contrat épicerie',
        availability: 'Commandes ouvertes',
        action: 'INTEREST',
        text: 'Contrat épicerie 2027 · Votre contrat n° EPI-2027-001 a été annulé. Vous pouvez faire une nouvelle demande.',
      });
      expect(carte({ status: 'PENDING', createdAt: '2026-12-15T10:00:00.000Z' }))
        .toMatchObject({ action: 'WAITING', text: 'Contrat épicerie 2027 · Demande envoyée le 15 décembre 2026.' });
      expect(carte({ status: 'APPROVED', createdAt: '2026-12-15T10:00:00.000Z' }))
        .toMatchObject({ action: 'ORDER', href: '/compte/contrats/epicerie' });
      expect(carte({ status: 'APPROVED', createdAt: '2026-12-15T10:00:00.000Z' })).not.toHaveProperty('rejected');
    });

    it('renvoyé en correction, accord tenu : « Contrat à corriger » et le formulaire à rouvrir ; sans accord, la demande', () => {
      const rouverte = commande('REOPENED', { number: 'EPI-2027-001' });
      const carte = (myRequest, season = ouverte) => extraContractsView(
        [contrat('epicerie', 'Contrat épicerie', { season, myRequest, myOrder: rouverte })],
        EMAIL,
      ).items[0];

      expect(carte({ status: 'APPROVED', createdAt: '2026-12-08T10:00:00.000Z' })).toEqual({
        slug: 'epicerie',
        label: 'Contrat épicerie',
        availability: 'Contrat à corriger',
        action: 'REOPENED',
        text: 'Contrat épicerie 2027 · Votre contrat n° EPI-2027-001 vous est renvoyé en correction : modifiez-le, puis signez-le à nouveau.',
        href: '/compte/contrats/epicerie',
      });
      expect(carte({ status: 'REJECTED', createdAt: '2026-12-08T10:00:00.000Z' }))
        .toMatchObject({ action: 'INTEREST', text: 'Contrat épicerie 2027 · Votre demande n’a pas été retenue. Vous pouvez en faire une nouvelle.' });
      expect(carte({ status: 'APPROVED', createdAt: '2026-12-08T10:00:00.000Z' }, null)).toMatchObject({ action: 'APPROVED' });
    });
  });

  it('échec de l\'API : un message, aucun contrat, et pas la phrase qui nomme le partenaire', () => {
    expect(extraContractsView(null, EMAIL)).toEqual({ failed: true, message: LOAD_ERROR, items: [], support: null });
    expect(LOAD_ERROR).toBe('Les autres contrats n’ont pas pu être chargés. Réessayez dans un instant.');
  });
});
