/* Créations simultanées de contrats, contre la base de test : toutes lisent le
   même plus grand numéro, une seule insertion le prend, les autres heurtent
   l'unicité et retentent sur le numéro suivant. Chaque contrat reçoit un numéro
   distinct, à la suite des précédents, sans erreur rendue. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { createSubscriptionWithNumber } from '../../src/services/subscriptionNumber.service.js';
import { parisYear } from '../../src/utils/parisDate.js';

const MARQUE = `numero-${randomUUID()}`;
// Au plus MAX_ATTEMPTS : chaque échec d'un envoi suppose la réussite d'un autre.
const ENVOIS = 4;

let point;
const membres = [];

/* Sans barrière, les créations se sérialisent d'elles-mêmes et la collision
   n'a jamais lieu. Ici chaque lecture du plus grand numéro rend son résultat
   seulement quand toutes ont lu ; les nouveaux essais passent ensuite librement. */
function lecturesSimultanees(n) {
  const transaction = prisma.$transaction.bind(prisma);
  let arrivees = 0;
  let ouvrir;
  const porte = new Promise((resolve) => { ouvrir = resolve; });
  const garde = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`Barrière : ${arrivees} lecture(s) sur ${n}`)), 2000).unref();
  });

  return vi.spyOn(prisma, '$transaction').mockImplementation((travail, options) => transaction((tx) => travail({
    subscription: {
      findMany: async (args) => {
        const resultat = await tx.subscription.findMany(args);
        arrivees += 1;
        if (arrivees === n) ouvrir();
        await Promise.race([porte, garde]);
        return resultat;
      },
      create: (args) => tx.subscription.create(args),
    },
  }), options));
}

const contrat = (membre) => ({
  data: {
    userId: membre.id,
    type: 'ANNUAL',
    basketSize: 'SMALL',
    pricingType: 'NORMAL',
    status: 'PENDING',
    startDate: new Date('2027-01-06'),
    endDate: new Date('2027-12-29'),
    price: 100,
    paidAmount: 0,
    pickupLocationId: point.id,
  },
});

const valeur = (numero) => Number.parseInt(numero.split('-').at(-1), 10);

beforeAll(async () => {
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  for (let i = 0; i < ENVOIS; i += 1) {
    membres.push(await prisma.user.create({
      data: {
        email: `${MARQUE}-${i}@example.invalid`,
        password: 'inutilise',
        firstName: 'Numéro',
        lastName: `Membre ${i}`,
        role: 'MEMBER',
      },
    }));
  }
});

afterAll(async () => {
  const ids = membres.map((m) => m.id);
  await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Plusieurs contrats créés au même instant', () => {
  it('chacun reçoit un numéro distinct, à la suite du plus grand de l\'année', async () => {
    const prefixe = `SUB-${parisYear()}-`;
    const avant = await prisma.subscription.findMany({
      where: { subscriptionNumber: { startsWith: prefixe } },
      select: { subscriptionNumber: true },
    });
    const plusGrand = Math.max(0, ...avant.map((s) => valeur(s.subscriptionNumber)));
    const barriere = lecturesSimultanees(ENVOIS);

    const issues = await Promise.allSettled(membres.map((m) => createSubscriptionWithNumber(contrat(m))));
    barriere.mockRestore();

    expect(issues.filter((i) => i.status === 'rejected').map((i) => i.reason.code)).toEqual([]);
    const numeros = issues.map((i) => i.value.subscriptionNumber);
    expect(numeros.every((n) => n.startsWith(prefixe))).toBe(true);
    expect(numeros.map(valeur).sort((a, b) => a - b))
      .toEqual(Array.from({ length: ENVOIS }, (_, i) => plusGrand + 1 + i));
  });
});
