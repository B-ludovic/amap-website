/* Un seul Chromium à la fois : l'instance Render plafonne à 512 Mo pour le
   serveur et ses Chromium réunis, et deux rendus simultanés la faisaient tuer.
   File bornée et un rendu par compte, pour qu'un adhérent ne la remplisse pas ;
   un client parti ne fait plus tourner Chromium pour rien.
   Chromium remplacé par un faux navigateur qui compte ceux qui tournent. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import express from 'express';

const etat = vi.hoisted(() => ({ ouverts: 0, maximum: 0, lancements: [], impressions: 0, gestes: [], filtre: null }));

vi.mock('puppeteer', () => ({
  default: {
    launch: async (options) => {
      etat.lancements.push(options);
      etat.ouverts += 1;
      etat.maximum = Math.max(etat.maximum, etat.ouverts);
      const page = {
        setDefaultTimeout: () => {},
        setJavaScriptEnabled: async (actif) => { etat.gestes.push(`javascript:${actif}`); },
        setRequestInterception: async (actif) => { etat.gestes.push(`interception:${actif}`); },
        on: (evenement, ecouteur) => {
          etat.gestes.push(`on:${evenement}`);
          etat.filtre = ecouteur;
        },
        setContent: async (html) => {
          etat.gestes.push('contenu');
          if (html === 'casse') throw new Error('rendu impossible');
        },
        pdf: async () => {
          etat.impressions += 1;
          return Buffer.from('%PDF-factice');
        },
      };
      return {
        pages: async () => [page],
        newPage: async () => page,
        close: async () => { etat.ouverts -= 1; },
      };
    },
  },
}));

const { renderPdf, default: contractService } = await import('../../src/services/contract.service.js');
const { errorHandler, asyncHandler } = await import('../../src/middlewares/error.middleware.js');
const { signalDAbandon } = await import('../../src/utils/abandon.js');
const { reponseFactice } = await import('../helpers/expressFactice.js');

const PDF = Buffer.from('%PDF-factice');

beforeEach(() => {
  Object.assign(etat, { ouverts: 0, maximum: 0, lancements: [], impressions: 0, gestes: [], filtre: null });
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

  it('coupe JavaScript et intercepte le réseau avant de poser le contrat, et ne laisse passer que data:', async () => {
    const rendu = renderPdf('a');
    await vi.runAllTimersAsync();
    await rendu;

    expect(etat.gestes).toEqual(['javascript:false', 'interception:true', 'on:request', 'contenu']);

    // Pas de vi.fn : il observe la promesse rendue, et masquerait un rejet non rattrapé.
    const requete = (url) => {
      const r = { url: () => url, suite: [] };
      r.continue = async () => { r.suite.push('continue'); };
      r.abort = async () => {
        r.suite.push('abort');
        throw new Error('page fermée');
      };
      return r;
    };
    const logo = requete('data:image/png;base64,AAAA');
    const interne = requete('http://127.0.0.1:4000/api/users');
    const fichier = requete('file:///etc/passwd');
    [logo, interne, fichier].forEach((r) => etat.filtre(r));
    await vi.runAllTimersAsync();

    expect(logo.suite).toEqual(['continue']);
    expect(interne.suite).toEqual(['abort']);
    expect(fichier.suite).toEqual(['abort']);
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

  it('un rendu en attente dont le client est parti ne lance pas Chromium et libère sa place et son compte', async () => {
    const depart = new AbortController();
    const premier = renderPdf('a');
    const abandonne = renderPdf('b', { compte: 'u1', signal: depart.signal });
    abandonne.catch(() => {});
    depart.abort(new Error('client parti'));
    await vi.runAllTimersAsync();

    await expect(premier).resolves.toEqual(PDF);
    await expect(abandonne).rejects.toThrow('client parti');
    expect(etat.lancements).toHaveLength(1);

    const ensuite = renderPdf('c', { compte: 'u1' });
    await vi.runAllTimersAsync();
    await expect(ensuite).resolves.toEqual(PDF);
  });

  it('un rendu en cours dont le client part s\'arrête avant l\'impression et ferme Chromium', async () => {
    const depart = new AbortController();
    const rendu = renderPdf('a', { signal: depart.signal });
    rendu.catch(() => {});
    await vi.advanceTimersByTimeAsync(100);
    expect(etat.ouverts).toBe(1);

    depart.abort(new Error('client parti'));
    await vi.runAllTimersAsync();

    await expect(rendu).rejects.toThrow('client parti');
    expect(etat.impressions).toBe(0);
    expect(etat.ouverts).toBe(0);
  });
});

describe('generateContract', () => {
  const ABONNEMENT = {
    type: 'ANNUAL',
    basketSize: 'SMALL',
    pricingType: 'NORMAL',
    price: 931,
    deliveredWeeks: 49,
    pricingGrid: { smallWeeklyPrice: 19, largeWeeklyPrice: 29.8 },
    subscriptionNumber: 'SUB-2026-001',
    startDate: new Date('2026-01-07T12:00:00Z'),
    endDate: new Date('2026-12-30T12:00:00Z'),
    pickupLocation: { name: 'Paroisse', address: '340 Avenue du Général De Gaulle', postalCode: '92140', city: 'Clamart' },
  };
  const ADHERENT = { firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr', phone: '06 00 00 00 00' };
  const contrat = (options) => contractService.generateContract(ABONNEMENT, ADHERENT, '1', 'CHEQUE', options);

  beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it('passe le compte à la file : un second contrat du même compte est refusé en 429', async () => {
    const premier = contrat({ compte: 'u1' });
    const doublon = contrat({ compte: 'u1' });

    await expect(doublon).rejects.toMatchObject({ statusCode: 429 });
    await vi.runAllTimersAsync();
    await expect(premier).resolves.toEqual(PDF);
  });

  it('passe le signal à la file : un client déjà parti ne lance pas Chromium', async () => {
    const depart = new AbortController();
    depart.abort(new Error('client parti'));
    const rendu = contrat({ signal: depart.signal });
    rendu.catch(() => {});
    await vi.runAllTimersAsync();

    await expect(rendu).rejects.toThrow('client parti');
    expect(etat.lancements).toHaveLength(0);
  });
});

describe('signalDAbandon', () => {
  const reponse = (writableFinished) => Object.assign(new EventEmitter(), { writableFinished });

  it('se lève en 499 quand la connexion se ferme avant la fin de la réponse', () => {
    const res = reponse(false);
    const signal = signalDAbandon(res);
    res.emit('close');

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toMatchObject({ statusCode: 499 });
  });

  it('reste baissé quand la réponse est partie en entier', () => {
    const res = reponse(true);
    const signal = signalDAbandon(res);
    res.emit('close');

    expect(signal.aborted).toBe(false);
  });
});

describe('Client qui raccroche, par HTTP', () => {
  let serveur;

  afterEach(async () => {
    serveur?.closeAllConnections();
    if (serveur) await new Promise((resolve) => serveur.close(resolve));
    vi.restoreAllMocks();
  });

  it('le contrat d\'un client parti pendant l\'attente n\'est jamais rendu, et le serveur continue de répondre', async () => {
    vi.useRealTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const app = express();
    app.get('/pdf/:nom', asyncHandler(async (req, res) => {
      const pdf = await renderPdf(req.params.nom, { compte: req.params.nom, signal: signalDAbandon(res) });
      res.end(pdf);
    }));
    app.use(errorHandler);
    serveur = app.listen(0);
    await new Promise((resolve) => serveur.once('listening', resolve));
    const base = `http://127.0.0.1:${serveur.address().port}`;

    const premier = fetch(`${base}/pdf/a`);
    const depart = new AbortController();
    const abandonne = fetch(`${base}/pdf/b`, { signal: depart.signal }).catch(() => 'parti');
    await new Promise((resolve) => setTimeout(resolve, 100));
    depart.abort();

    expect((await premier).status).toBe(200);
    expect(await abandonne).toBe('parti');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(etat.lancements).toHaveLength(1);

    const ensuite = await fetch(`${base}/pdf/b`);
    expect(ensuite.status).toBe(200);
    expect(etat.lancements).toHaveLength(2);
  });
});
