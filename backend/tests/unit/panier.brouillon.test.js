/* Le panier de la semaine part d'un brouillon vide que la cliente compose : ni
   tirage ni publication automatique, un seul panier par semaine, daté à midi
   UTC du jour de Paris, et jamais sur une semaine fermée. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { paniers: [], fermetures: [], crees: [], collision: false } }));

vi.mock('../../src/services/weeklyBasketDispatch.service.js', () => ({
  reserverNotification: async () => false,
  destinatairesRestants: async () => [],
  lancerNotification: () => {},
}));

vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

const P2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    weeklyBasket: {
      findUnique: async ({ where }) => {
        const panier = where.id
          ? base.paniers.find((p) => p.id === where.id)
          : base.paniers.find((p) => p.year === where.year_weekNumber.year && p.weekNumber === where.year_weekNumber.weekNumber);
        return panier ? { ...panier, items: panier.items ?? [] } : null;
      },
      create: async ({ data }) => {
        if (base.collision) {
          base.paniers.push({ id: 'panier-concurrent', ...data, items: [] });
          throw P2002();
        }
        const panier = { id: `panier-${base.crees.length + 1}`, ...data, items: [] };
        base.crees.push(data);
        base.paniers.push(panier);
        return panier;
      },
      update: async ({ where, data }) => {
        if (base.collision) throw P2002();
        const panier = base.paniers.find((p) => p.id === where.id);
        Object.assign(panier, data);
        return { ...panier, items: [] };
      },
    },
    amapClosure: {
      findFirst: async ({ where }) => base.fermetures.find(
        (f) => f.startDate <= where.startDate.lte && f.endDate >= where.endDate.gte
      ) ?? null,
    },
  },
}));

const { createWeeklyBasketDraft, distributionDayLabel } = await import('../../src/services/weeklyBasketGenerator.service.js');
const { generateNextWeeklyBasket } = await import('../../src/jobs/weeklyBasketGeneration.job.js');
const { createWeeklyBasket, updateWeeklyBasket, duplicateWeeklyBasket } =
  await import('../../src/controllers/weekly-baskets.controller.js');

const admin = { id: 'admin-0001', email: 'admin@example.org', firstName: 'Sofia' };

// Fermeture du mercredi 18 novembre 2026, bornes à minuit UTC comme en base.
const fermetureDu18 = () => ({ startDate: new Date('2026-11-16T00:00:00Z'), endDate: new Date('2026-11-20T00:00:00Z') });

const panierPose = (champs) => {
  const panier = { id: champs.id, isPublished: false, notes: null, items: [], ...champs };
  base.paniers.push(panier);
  return panier;
};

beforeEach(() => {
  base.paniers = [];
  base.fermetures = [];
  base.crees = [];
  base.collision = false;
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('Le brouillon de la semaine', () => {
  it('naît vide et non publié, daté à midi UTC du jour choisi', async () => {
    const panier = await createWeeklyBasketDraft({ distributionDate: '2026-11-18' });

    expect(panier.items).toEqual([]);
    expect(panier.isPublished).toBe(false);
    expect(base.crees[0]).toMatchObject({
      distributionDate: new Date('2026-11-18T12:00:00Z'),
      year: 2026,
      weekNumber: 47,
      season: 'AUTUMN',
      isPublished: false,
    });
    expect(base.crees[0]).not.toHaveProperty('items');
  });

  it('lit le jour à Paris : minuit et demi à Paris reste le même mercredi', async () => {
    await createWeeklyBasketDraft({ distributionDate: '2026-11-18T00:30:00+01:00' });

    expect(base.crees[0].distributionDate).toEqual(new Date('2026-11-18T12:00:00Z'));
  });

  it('rend tel quel le panier qui existe déjà, sans le publier', async () => {
    panierPose({ id: 'brouillon', year: 2026, weekNumber: 47, distributionDate: new Date('2026-11-18T12:00:00Z') });

    const panier = await createWeeklyBasketDraft({ distributionDate: '2026-11-18' });

    expect(panier.id).toBe('brouillon');
    expect(panier.isPublished).toBe(false);
    expect(base.crees).toHaveLength(0);
  });

  it('rend le panier créé en même temps par une autre requête', async () => {
    base.collision = true;

    const panier = await createWeeklyBasketDraft({ distributionDate: '2026-11-18' });

    expect(panier.id).toBe('panier-concurrent');
  });

  it('écrit le jour avec son nom et le 1er', () => {
    expect(distributionDayLabel('2026-11-18')).toBe('mercredi 18 novembre 2026');
    expect(distributionDayLabel('2026-07-01')).toBe('mercredi 1er juillet 2026');
  });
});

describe('L\'automate du jeudi', () => {
  const JEUDI_3H = new Date('2026-11-12T02:00:00Z');

  it('prépare un brouillon vide pour le mercredi suivant, sans le publier', async () => {
    const panier = await generateNextWeeklyBasket(JEUDI_3H);

    expect(panier.items).toEqual([]);
    expect(base.crees).toHaveLength(1);
    expect(base.crees[0]).toMatchObject({ distributionDate: new Date('2026-11-18T12:00:00Z'), isPublished: false });
  });

  it('ne publie pas le brouillon que la cliente a préparé d\'avance', async () => {
    panierPose({ id: 'prepare', year: 2026, weekNumber: 47, distributionDate: new Date('2026-11-18T12:00:00Z'), items: [{ id: 'item-1' }] });

    const panier = await generateNextWeeklyBasket(JEUDI_3H);

    expect(panier.id).toBe('prepare');
    expect(base.paniers[0].isPublished).toBe(false);
    expect(base.crees).toHaveLength(0);
  });

  it('ne crée rien pour une semaine fermée', async () => {
    base.fermetures = [fermetureDu18()];

    expect(await generateNextWeeklyBasket(JEUDI_3H)).toBeNull();
    expect(base.crees).toHaveLength(0);
  });
});

describe('Créer un panier depuis l\'admin', () => {
  it('crée le brouillon vide de la semaine', async () => {
    const { statut, corps } = await appeler(createWeeklyBasket, { body: { distributionDate: '2026-11-18' }, user: admin });

    expect(statut).toBe(201);
    expect(corps.data.items).toEqual([]);
    expect(corps.data.isPublished).toBe(false);
  });

  it('refuse une semaine fermée, en le disant', async () => {
    base.fermetures = [fermetureDu18()];

    const { statut, message } = await appeler(createWeeklyBasket, { body: { distributionDate: '2026-11-18' }, user: admin });

    expect(statut).toBe(409);
    expect(message).toBe('Le mercredi 18 novembre 2026 est fermé : pas de panier cette semaine.');
    expect(base.crees).toHaveLength(0);
  });

  it('refuse aussi de dupliquer vers une semaine fermée', async () => {
    panierPose({ id: 'origine', year: 2026, weekNumber: 46, notes: 'Le mot de la semaine' });
    base.fermetures = [fermetureDu18()];

    const { statut } = await appeler(duplicateWeeklyBasket, { params: { id: 'origine' }, body: { distributionDate: '2026-11-18' }, user: admin });

    expect(statut).toBe(409);
    expect(base.crees).toHaveLength(0);
  });

  it('duplique vers une semaine ouverte un brouillon qui garde la note', async () => {
    panierPose({ id: 'origine', year: 2026, weekNumber: 46, notes: 'Le mot de la semaine' });

    const { statut } = await appeler(duplicateWeeklyBasket, { params: { id: 'origine' }, body: { distributionDate: '2026-11-25' }, user: admin });

    expect(statut).toBe(201);
    expect(base.crees[0]).toMatchObject({ weekNumber: 48, notes: 'Le mot de la semaine', isPublished: false });
  });
});

describe('Changer la date d\'un panier', () => {
  const panier18 = () => panierPose({ id: 'panier-18', year: 2026, weekNumber: 47, season: 'AUTUMN', distributionDate: new Date('2026-11-18T12:00:00Z') });

  it('recalcule sa semaine et sa saison, à midi UTC', async () => {
    panier18();

    const { statut } = await appeler(updateWeeklyBasket, { params: { id: 'panier-18' }, body: { distributionDate: '2026-12-23' }, user: admin });

    expect(statut).toBe(200);
    expect(base.paniers[0]).toMatchObject({
      distributionDate: new Date('2026-12-23T12:00:00Z'),
      year: 2026,
      weekNumber: 52,
      season: 'WINTER',
    });
  });

  it('refuse une semaine qui a déjà son panier, en disant quoi faire', async () => {
    panier18();
    panierPose({ id: 'panier-25', year: 2026, weekNumber: 48, distributionDate: new Date('2026-11-25T12:00:00Z') });

    const { statut, message } = await appeler(updateWeeklyBasket, { params: { id: 'panier-18' }, body: { distributionDate: '2026-11-25' }, user: admin });

    expect(statut).toBe(409);
    expect(message).toBe('La semaine du mercredi 25 novembre 2026 a déjà son panier : modifiez celui-là, ou supprimez-le d\'abord.');
    expect(base.paniers[0].weekNumber).toBe(47);
  });

  it('accepte un autre jour de sa propre semaine', async () => {
    panier18();

    const { statut } = await appeler(updateWeeklyBasket, { params: { id: 'panier-18' }, body: { distributionDate: '2026-11-19' }, user: admin });

    expect(statut).toBe(200);
    expect(base.paniers[0]).toMatchObject({ weekNumber: 47, distributionDate: new Date('2026-11-19T12:00:00Z') });
  });

  it('refuse de même quand une autre requête prend la semaine entre-temps', async () => {
    panier18();
    base.collision = true;

    const { statut, message } = await appeler(updateWeeklyBasket, { params: { id: 'panier-18' }, body: { distributionDate: '2026-11-25' }, user: admin });

    expect(statut).toBe(409);
    expect(message).toContain('La semaine du mercredi 25 novembre 2026 a déjà son panier');
  });

  it('ne touche pas à la date quand seule la note change', async () => {
    panier18();

    await appeler(updateWeeklyBasket, { params: { id: 'panier-18' }, body: { notes: 'Pensez aux sacs' }, user: admin });

    expect(base.paniers[0]).toMatchObject({ weekNumber: 47, notes: 'Pensez aux sacs', distributionDate: new Date('2026-11-18T12:00:00Z') });
  });
});
