/* Les avis à J-30 des contrats, du job à la base : un avis par livraison commandée
   d'une commande acceptée, puis un pour le 2e règlement ; rien pour ce qui tombait
   à moins de 30 jours de l'acceptation ; la ligne ou le drapeau posé avant
   l'envoi empêche le doublon et retombe si l'envoi échoue. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';

import { contratDe } from '../helpers/contrats.js';
const { courriels } = vi.hoisted(() => ({
  courriels: {
    livraison: vi.fn(),
    reglement: vi.fn(),
  },
}));

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendExtraContractDeliveryNotice: courriels.livraison,
    sendExtraContractPaymentNotice: courriels.reglement,
  },
}));

const { checkExtraContractReminders } = await import('../../src/jobs/extraContractReminder.job.js');

const MARQUE = `rappels-epicerie-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;
const MAINTENANT = new Date('2097-03-01T08:00:00Z');
const dansJours = (n) => new Date(MAINTENANT.getTime() + n * JOUR);

let ferme;
let rang = 0;

const compte = async (champs = {}) => {
  rang += 1;
  return prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Rappel',
      lastName: `Test${rang}`,
      emailVerified: true,
      ...champs,
    },
  });
};

const saison = async (jours, kind = 'GROCERY') => {
  const creee = await prisma.extraContractSeason.create({
    data: { kind, contractId: await contratDe(kind), label: `Épicerie ${MARQUE}-${rang}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  const dates = [];
  for (const jour of jours) {
    dates.push(await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: dansJours(jour) } }));
  }
  const produit = await prisma.extraContractProduct.create({
    data: { seasonId: creee.id, family: 'Confitures', label: 'Confiture de test', unitPriceCents: 450 },
  });
  return { ...creee, dates, produit };
};

// Une commande sur toutes les dates de la saison ; règlements donnés à part.
const commande = async (sais, { status = 'ACCEPTED', accepteeIlYA = 60, paymentMethod = 'CHEQUE', user = null } = {}) => {
  const adherent = user ?? await compte();
  rang += 1;
  return prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: sais.id,
      status,
      number: status === 'ACCEPTED' ? `RAP-${MARQUE}-${rang}` : null,
      paymentCount: 1,
      paymentMethod,
      totalCents: 900 * sais.dates.length,
      processedAt: status === 'PENDING' ? null : dansJours(-accepteeIlYA),
      lines: { create: sais.dates.map((date) => ({ productId: sais.produit.id, dateId: date.id, quantity: 2, unitPriceCents: 450 })) },
    },
  });
};

const avisDe = (cmd) => courriels.livraison.mock.calls.map(([arg]) => arg).filter((arg) => arg.order.id === cmd.id);
const avisReglementDe = (cmd) => courriels.reglement.mock.calls.map(([arg]) => arg).filter((arg) => arg.order.id === cmd.id);
const lignesAvis = (cmd) => prisma.extraContractDeliveryReminder.findMany({ where: { orderId: cmd.id } });

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
});

beforeEach(() => {
  courriels.livraison.mockReset().mockResolvedValue({ success: true });
  courriels.reglement.mockReset().mockResolvedValue({ success: true });
});

afterAll(async () => {
  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: users } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('L\'avis de livraison', () => {
  it('annonce une fois chaque livraison des 30 prochains jours, le 1er règlement avec la sienne', async () => {
    const sais = await saison([10, 20, 45]);
    const cmd = await commande(sais);
    const premier = await prisma.extraContractPayment.create({ data: { orderId: cmd.id, dateId: sais.dates[0].id, amountCents: 1000 } });
    const second = await prisma.extraContractPayment.create({ data: { orderId: cmd.id, dueDate: dansJours(50), amountCents: 1700 } });

    await checkExtraContractReminders(MAINTENANT);

    const envois = avisDe(cmd);
    expect(envois.map((arg) => arg.date)).toEqual([sais.dates[0].date, sais.dates[1].date]);
    expect(envois[0].lignes).toEqual([{ family: 'Confitures', label: 'Confiture de test', quantity: 2, unitPriceCents: 450 }]);
    expect([envois[0].premier?.id, envois[0].second?.id]).toEqual([premier.id, second.id]);
    expect([envois[1].premier, envois[1].second]).toEqual([null, null]);
    const lignes = await lignesAvis(cmd);
    expect(lignes.map((ligne) => ligne.dateId).sort()).toEqual([sais.dates[0].id, sais.dates[1].id].sort());
    expect(envois.map((arg) => arg.ref).sort()).toEqual(lignes.map((ligne) => ligne.id).sort());

    courriels.livraison.mockClear();
    await checkExtraContractReminders(dansJours(1));
    expect(avisDe(cmd)).toEqual([]);
  });

  it('se tait pour une livraison qui tombait à moins de 30 jours de l\'acceptation', async () => {
    const sais = await saison([10, 28]);
    const cmd = await commande(sais, { accepteeIlYA: 5 });

    await checkExtraContractReminders(MAINTENANT);

    expect(avisDe(cmd).map((arg) => arg.date)).toEqual([sais.dates[1].date]);
    expect((await lignesAvis(cmd)).map((ligne) => ligne.dateId)).toEqual([sais.dates[1].id]);
  });

  it('ignore une livraison passée, une commande non acceptée et un compte supprimé', async () => {
    const passee = await commande(await saison([-1]));
    const nonAcceptees = [];
    for (const status of ['PENDING', 'REJECTED', 'WITHDRAWN']) nonAcceptees.push(await commande(await saison([10]), { status }));
    const supprime = await commande(await saison([10]), { user: await compte({ deletedAt: dansJours(-1) }) });

    await checkExtraContractReminders(MAINTENANT);

    for (const cmd of [passee, ...nonAcceptees, supprime]) {
      expect(avisDe(cmd)).toEqual([]);
      expect(await lignesAvis(cmd)).toEqual([]);
    }
  });

  it('annonce aussi la livraison d\'un autre contrat que l\'épicerie', async () => {
    const oeufs = await commande(await saison([10], 'EGGS'));

    await checkExtraContractReminders(MAINTENANT);

    expect(avisDe(oeufs)).toHaveLength(1);
    expect(await lignesAvis(oeufs)).toHaveLength(1);
  });

  it('efface sa ligne quand l\'envoi échoue, et retente au passage suivant', async () => {
    const sais = await saison([10]);
    const cmd = await commande(sais);
    courriels.livraison.mockImplementation(async ({ order }) => (order.id === cmd.id ? { success: false, error: 'refus du relais' } : { success: true }));

    await checkExtraContractReminders(MAINTENANT);
    expect(avisDe(cmd)).toHaveLength(1);
    expect(await lignesAvis(cmd)).toEqual([]);

    courriels.livraison.mockReset().mockResolvedValue({ success: true });
    await checkExtraContractReminders(dansJours(1));
    expect(avisDe(cmd)).toHaveLength(1);
    expect(await lignesAvis(cmd)).toHaveLength(1);
  });

  it('laisse à un passage croisé la livraison qu\'il a prise entre-temps', async () => {
    const sais = await saison([10, 20]);
    const cmd = await commande(sais);
    courriels.livraison.mockImplementation(async ({ order, date }) => {
      if (order.id === cmd.id && date.getTime() === sais.dates[0].date.getTime()) {
        await prisma.extraContractDeliveryReminder.create({ data: { orderId: cmd.id, dateId: sais.dates[1].id } });
      }
      return { success: true };
    });

    await checkExtraContractReminders(MAINTENANT);

    expect(avisDe(cmd).map((arg) => arg.date)).toEqual([sais.dates[0].date]);
    expect(await lignesAvis(cmd)).toHaveLength(2);
  });
});

describe('L\'avis du 2e règlement', () => {
  const deuxFois = async ({ paymentMethod, status, jours = 20, accepteeIlYA = 60 }) => {
    const sais = await saison([-15]);
    const cmd = await commande(sais, { paymentMethod, accepteeIlYA });
    await prisma.extraContractPayment.create({ data: { orderId: cmd.id, dateId: sais.dates[0].id, amountCents: 1000, status: 'RECEIVED' } });
    const second = await prisma.extraContractPayment.create({ data: { orderId: cmd.id, dueDate: dansJours(jours), amountCents: 800, status } });
    return { cmd, second };
  };

  it.each([
    ['CHEQUE', 'RECEIVED'],
    ['CHEQUE', 'REMITTED'],
    ['TRANSFER', 'EXPECTED'],
  ])('annonce une fois le 2e règlement à venir (%s, %s)', async (paymentMethod, status) => {
    const { cmd, second } = await deuxFois({ paymentMethod, status });

    await checkExtraContractReminders(MAINTENANT);

    expect(avisReglementDe(cmd).map((arg) => [arg.payment.id, arg.payment.amountCents, arg.order.number])).toEqual([[second.id, 800, cmd.number]]);
    expect((await prisma.extraContractPayment.findUnique({ where: { id: second.id } })).reminderSentAt).toEqual(MAINTENANT);

    courriels.reglement.mockClear();
    await checkExtraContractReminders(dansJours(1));
    expect(avisReglementDe(cmd)).toEqual([]);
  });

  it.each([
    ['un chèque pas encore remis', { paymentMethod: 'CHEQUE', status: 'EXPECTED' }],
    ['un chèque rejeté', { paymentMethod: 'CHEQUE', status: 'FAILED' }],
    ['un virement reçu', { paymentMethod: 'TRANSFER', status: 'RECEIVED' }],
    ['un virement annulé', { paymentMethod: 'TRANSFER', status: 'RETURNED' }],
    ['une échéance au-delà de 30 jours', { paymentMethod: 'CHEQUE', status: 'RECEIVED', jours: 40 }],
    ['une échéance passée', { paymentMethod: 'TRANSFER', status: 'EXPECTED', jours: -1 }],
    ['une échéance à moins de 30 jours de l\'acceptation', { paymentMethod: 'TRANSFER', status: 'EXPECTED', accepteeIlYA: 5 }],
  ])('se tait pour %s', async (_cas, options) => {
    const { cmd, second } = await deuxFois(options);

    await checkExtraContractReminders(MAINTENANT);

    expect(avisReglementDe(cmd)).toEqual([]);
    expect((await prisma.extraContractPayment.findUnique({ where: { id: second.id } })).reminderSentAt).toBeNull();
  });

  it('laisse à un passage croisé le règlement qu\'il a pris entre-temps', async () => {
    const a = await deuxFois({ paymentMethod: 'CHEQUE', status: 'RECEIVED' });
    const b = await deuxFois({ paymentMethod: 'CHEQUE', status: 'RECEIVED' });
    const ids = [a.second.id, b.second.id];
    let pris = false;
    courriels.reglement.mockImplementation(async ({ payment }) => {
      if (!pris && ids.includes(payment.id)) {
        pris = true;
        await prisma.extraContractPayment.update({ where: { id: ids.find((id) => id !== payment.id) }, data: { reminderSentAt: MAINTENANT } });
      }
      return { success: true };
    });

    await checkExtraContractReminders(MAINTENANT);

    expect([...avisReglementDe(a.cmd), ...avisReglementDe(b.cmd)]).toHaveLength(1);
  });

  it('relâche son drapeau quand l\'envoi échoue', async () => {
    const { cmd, second } = await deuxFois({ paymentMethod: 'TRANSFER', status: 'EXPECTED' });
    courriels.reglement.mockImplementation(async ({ order }) => (order.id === cmd.id ? { success: false, error: 'refus du relais' } : { success: true }));

    await checkExtraContractReminders(MAINTENANT);

    expect(avisReglementDe(cmd)).toHaveLength(1);
    expect((await prisma.extraContractPayment.findUnique({ where: { id: second.id } })).reminderSentAt).toBeNull();
  });
});
