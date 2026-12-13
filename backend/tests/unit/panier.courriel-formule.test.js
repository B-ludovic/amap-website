/* Le courriel du panier : chaque abonné reçoit la liste de sa formule, sous son
   titre, et l'aperçu ne compte que ses produits. Une adresse qui porte les deux
   formules reçoit les deux listes ; une formule vide n'a pas de liste. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { boiteDEnvoi, viderBoite, viderRegistre } from '../helpers/boiteDEnvoi.js';
import { adherente } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const panier = {
  id: 'panier-formules-0001',
  distributionDate: '2026-12-23T12:00:00.000Z',
  items: [
    { product: { name: 'Poireau' }, basketSizes: ['SMALL', 'LARGE'] },
    { product: { name: 'Chou kale' }, basketSizes: ['LARGE'] },
    { customProductName: 'Miel', basketSizes: ['LARGE'] },
  ],
};

const envoyer = async (basketSizes, basket = panier) => {
  await emails.sendWeeklyBasketNotification(basket, [{ ...adherente, basketSizes }]);
  return boiteDEnvoi.at(-1).html;
};

const listes = (html) => [...html.matchAll(/<p class="basket-title">([^<]+)<\/p>\s*<ul class="product-list">([\s\S]*?)<\/ul>/g)]
  .map(([, titre, ul]) => [titre, [...ul.matchAll(/<li>([^<]+)<\/li>/g)].map(([, nom]) => nom)]);

const apercu = (html) => html.split('<div class="wrapper">')[0];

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

describe('Le courriel du panier suit la formule de l\'abonné', () => {
  it('le petit panier ne liste que ses produits', async () => {
    const html = await envoyer(['SMALL']);

    expect(listes(html)).toEqual([['Contenu de votre petit panier', ['Poireau']]]);
    expect(apercu(html)).toContain('1 produit de saison vous attendent');
  });

  it('le grand panier ne liste que les siens', async () => {
    const html = await envoyer(['LARGE']);

    expect(listes(html)).toEqual([['Contenu de votre grand panier', ['Poireau', 'Chou kale', 'Miel']]]);
    expect(apercu(html)).toContain('3 produits de saison vous attendent');
  });

  it('une adresse aux deux formules reçoit les deux listes, et l\'aperçu compte chaque produit une fois', async () => {
    const html = await envoyer(['LARGE', 'SMALL']);

    expect(listes(html)).toEqual([
      ['Contenu de votre petit panier', ['Poireau']],
      ['Contenu de votre grand panier', ['Poireau', 'Chou kale', 'Miel']],
    ]);
    expect(apercu(html)).toContain('3 produits de saison vous attendent');
  });

  it('une formule vide n\'a pas de liste', async () => {
    const html = await envoyer(['SMALL', 'LARGE'], { ...panier, items: panier.items.slice(1) });

    expect(listes(html)).toEqual([['Contenu de votre grand panier', ['Chou kale', 'Miel']]]);
  });

  it('sans formule connue, les deux listes', async () => {
    const html = await envoyer(undefined);

    expect(listes(html).map(([titre]) => titre)).toEqual(['Contenu de votre petit panier', 'Contenu de votre grand panier']);
  });

  it('n\'écrit plus « Contenu du panier »', async () => {
    expect(await envoyer(['LARGE'])).not.toContain('Contenu du panier');
  });
});
