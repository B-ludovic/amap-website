/* Un seul Chromium à la fois : l'instance Render plafonne à 512 Mo pour le
   serveur et ses Chromium réunis, et deux rendus simultanés la faisaient tuer.
   File bornée et un rendu par compte, pour qu'un adhérent ne la remplisse pas.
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
const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const { reponseFactice } = await import('../helpers/expressFactice.js');

const PDF = Buffer.from('%PDF-factice');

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

  it('un rendu en cours et trois en attente : le suivant est refusé en 503, sans lancer Chromium', async () => {
    const acceptes = Promise.all([1, 2, 3, 4].map((n) => renderPdf(`p${n}`)));
    const refuse = renderPdf('p5');

    await expect(refuse).rejects.toMatchObject({ statusCode: 503, retryAfter: 10 });
    await vi.runAllTimersAsync();
    expect(await acceptes).toHaveLength(4);
    expect(etat.lancements).toHaveLength(4);

    const ensuite = renderPdf('p6');
    await vi.runAllTimersAsync();
    await expect(ensuite).resolves.toEqual(PDF);
  });

  it('la réponse au refus porte le 503 et l\'en-tête Retry-After', async () => {
    const acceptes = Promise.all([1, 2, 3, 4].map((n) => renderPdf(`p${n}`)));
    const erreur = await renderPdf('p5').catch((err) => err);
    await vi.runAllTimersAsync();
    await acceptes;

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = reponseFactice();
    errorHandler(erreur, { path: '/api/subscriptions/1/contract', method: 'GET' }, res, () => {});
    vi.restoreAllMocks();

    expect(res.statutHttp).toBe(503);
    expect(res.entetes['Retry-After']).toBe('10');
    expect(res.corps.error.message).toMatch(/Réessayez dans quelques secondes/);
  });

  it('un compte qui a déjà un contrat en préparation est refusé en 429, les autres passent', async () => {
    const premier = renderPdf('a', { compte: 'u1' });
    const doublon = renderPdf('b', { compte: 'u1' });
    const autre = renderPdf('c', { compte: 'u2' });

    await expect(doublon).rejects.toMatchObject({ statusCode: 429 });
    await vi.runAllTimersAsync();
    await expect(premier).resolves.toEqual(PDF);
    await expect(autre).resolves.toEqual(PDF);

    const ensuite = renderPdf('d', { compte: 'u1' });
    await vi.runAllTimersAsync();
    await expect(ensuite).resolves.toEqual(PDF);
  });

  it('des rendus ratés libèrent leur place dans la file et leur compte', async () => {
    const rates = ['u1', 'u2', 'u3', 'u4'].map((compte) => renderPdf('casse', { compte }));
    rates.forEach((rate) => rate.catch(() => {}));
    await vi.runAllTimersAsync();
    await expect(rates[0]).rejects.toThrow('rendu impossible');

    const ensuite = renderPdf('b', { compte: 'u1' });
    await vi.runAllTimersAsync();
    await expect(ensuite).resolves.toEqual(PDF);
  });
});
