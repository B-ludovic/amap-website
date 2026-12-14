/* Un seul Chromium à la fois : l'instance Render plafonne à 512 Mo pour le
   serveur et ses Chromium réunis, et deux rendus simultanés la faisaient tuer.
   Chromium remplacé par un faux navigateur qui compte ceux qui tournent. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const etat = vi.hoisted(() => ({ ouverts: 0, maximum: 0, lancements: [] }));

vi.mock('puppeteer', () => ({
  default: {
    launch: async (options) => {
      etat.lancements.push(options);
      etat.ouverts += 1;
      etat.maximum = Math.max(etat.maximum, etat.ouverts);
      const page = {
        setDefaultTimeout: () => {},
        setContent: async (html) => {
          if (html === 'casse') throw new Error('rendu impossible');
        },
        pdf: async () => Buffer.from('%PDF-factice'),
      };
      return {
        pages: async () => [page],
        newPage: async () => page,
        close: async () => { etat.ouverts -= 1; },
      };
    },
  },
}));

const { renderPdf } = await import('../../src/services/contract.service.js');

beforeEach(() => {
  Object.assign(etat, { ouverts: 0, maximum: 0, lancements: [] });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('renderPdf', () => {
  it('rend trois contrats demandés ensemble un par un, jamais deux Chromium ouverts', async () => {
    const rendus = Promise.all([renderPdf('a'), renderPdf('b'), renderPdf('c')]);
    await vi.runAllTimersAsync();

    expect(await rendus).toHaveLength(3);
    expect(etat.lancements).toHaveLength(3);
    expect(etat.maximum).toBe(1);
    expect(etat.ouverts).toBe(0);
  });

  it('un rendu raté rend son erreur à son appelant et laisse passer le suivant', async () => {
    const rate = renderPdf('casse');
    const suivant = renderPdf('b');
    // Rattrapée tout de suite : la rejection n'est lue qu'après l'avance des minuteurs.
    rate.catch(() => {});
    await vi.runAllTimersAsync();

    await expect(rate).rejects.toThrow('rendu impossible');
    await expect(suivant).resolves.toEqual(Buffer.from('%PDF-factice'));
    expect(etat.ouverts).toBe(0);
  });

  it('lance chrome-headless-shell, pas Chrome complet', async () => {
    const rendu = renderPdf('a');
    await vi.runAllTimersAsync();
    await rendu;

    expect(etat.lancements[0].headless).toBe('shell');
  });
});
