/* Ce que la carte « Œufs et épicerie » de l'espace adhérent montre dans chaque
   état. La phrase qui nomme le Secours Catholique n'est jamais écrite à une
   personne que le serveur reconnaît. */

import { describe, it, expect } from 'vitest';
import { extraContractsView, CONTACT_PHRASE, SUPPORT_NOTE, LOAD_ERROR, ARCHIVED_NOTE } from '../../src/lib/extraContracts.js';

const EMAIL = 'contact@auxptitspois.test';

const contrat = (kind, label, champs = {}) => ({
  kind, label, status: 'SOON', contactRequired: false, myRequest: null, ...champs,
});

const deux = (champs = {}, champsOeufs = {}) => [
  contrat('EGGS', 'Contrat œufs', { ...champs, ...champsOeufs }),
  contrat('GROCERY', 'Contrat épicerie', champs),
];

describe('Carte des contrats œufs et épicerie', () => {
  it('sans intérêt : les deux contrats bientôt disponibles, un bouton chacun, la phrase pour tous', () => {
    const vue = extraContractsView(deux(), EMAIL);

    expect(vue.failed).toBe(false);
    expect(vue.items).toEqual([
      { kind: 'EGGS', label: 'Contrat œufs', availability: 'Bientôt disponible', action: 'INTEREST', text: null },
      { kind: 'GROCERY', label: 'Contrat épicerie', availability: 'Bientôt disponible', action: 'INTEREST', text: null },
    ]);
    expect(vue.support).toEqual({
      text: SUPPORT_NOTE,
      mailto: `mailto:${EMAIL}?subject=Contrats%20%C5%93ufs%20et%20%C3%A9picerie`,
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

  it('échec de l\'API : un message, aucun contrat, et pas la phrase qui nomme le partenaire', () => {
    expect(extraContractsView(null, EMAIL)).toEqual({ failed: true, message: LOAD_ERROR, items: [], support: null });
  });
});
