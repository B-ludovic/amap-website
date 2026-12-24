/* Le rappel de permanence, du job à la base, avec le vrai service d'emails :
   trois jours avant et à partir de 9 h, aux seuls confirmés, une seule fois ;
   rien si la confirmation vient de partir ; un nouveau si le jour change. */

import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { boiteDEnvoi, viderBoite, simulerRefusSmtp, retablirSmtp } from '../helpers/boiteDEnvoi.js';
import { appeler } from '../helpers/expressFactice.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const { checkShiftReminders } = await import('../../src/jobs/shiftReminder.job.js');
const { updateShift } = await import('../../src/controllers/shifts.controller.js');

const MARQUE = `rappels-permanence-${randomUUID()}`;

/* Mercredi 3 avril 2097. Le dimanche du rappel est celui du passage à l'heure
   d'été : 9 h à Paris y tombe à 7 h UTC, contre 8 h la veille. */
const MERCREDI = '2097-04-03';
const DIMANCHE_9H = new Date('2097-03-31T07:00:00Z');

const permanences = [];
const adresses = [];
let rang = 0;

const compte = async (champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Camille',
      lastName: `Rappel${rang}`,
      emailVerified: true,
      ...champs,
    },
  });
  adresses.push(user.email);
  return user;
};

const permanence = async (jour = MERCREDI, champs = {}) => {
  const shift = await prisma.shift.create({
    data: { distributionDate: new Date(jour), startTime: '18:15', endTime: '19:15', volunteersNeeded: 2, ...champs },
  });
  permanences.push(shift.id);
  return shift;
};

const inscrire = async (shift, { status = 'CONFIRMED', user = null, ...champs } = {}) => {
  const benevole = user ?? await compte();
  const ligne = await prisma.shiftVolunteer.create({ data: { shiftId: shift.id, userId: benevole.id, status, ...champs } });
  return { ...ligne, email: benevole.email };
};

const drapeau = async ({ id }) => (await prisma.shiftVolunteer.findUnique({ where: { id } })).reminderSentAt;
const trace = (kind, shift, { email }, sentAt, status = 'SENT') => prisma.emailLog.create({
  data: { kind, ref: shift.id, to: email, subject: 'Permanence', status, sentAt: new Date(sentAt) },
});
const confirmation = (...args) => trace('SHIFT_CONFIRMATION', ...args);
const destinataires = () => boiteDEnvoi.map(({ to }) => to).sort();

beforeEach(() => {
  viderBoite();
  for (const canal of ['log', 'warn', 'error']) vi.spyOn(console, canal).mockImplementation(() => {});
});

afterEach(async () => {
  retablirSmtp();
  vi.restoreAllMocks();
  await prisma.shift.deleteMany({ where: { id: { in: permanences } } });
});

afterAll(async () => {
  await prisma.emailLog.deleteMany({ where: { to: { in: adresses } } });
  await prisma.emailSuppression.deleteMany({ where: { email: { in: adresses } } });
  await prisma.auditLog.deleteMany({ where: { targetId: { in: permanences } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
});

describe('Le moment du rappel', () => {
  it('part trois jours avant à 9 h, heure de Paris, et pas une minute plus tôt', async () => {
    const inscription = await inscrire(await permanence());

    await checkShiftReminders(new Date('2097-03-31T06:59:00Z'));
    expect(boiteDEnvoi).toHaveLength(0);

    await checkShiftReminders(DIMANCHE_9H);
    expect(destinataires()).toEqual([inscription.email]);
    expect(await drapeau(inscription)).toEqual(DIMANCHE_9H);
  });

  it.each([
    ['quatre jours avant', '2097-03-30T20:00:00Z', 0],
    ['deux jours avant', '2097-04-01T10:00:00Z', 1],
    ['la veille au soir', '2097-04-02T21:30:00Z', 1],
    ['le jour même', '2097-04-03T10:00:00Z', 0],
    ['le lendemain', '2097-04-04T10:00:00Z', 0],
  ])('%s, sans rappel déjà parti', async (_, instant, attendus) => {
    await inscrire(await permanence());

    await checkShiftReminders(new Date(instant));

    expect(boiteDEnvoi).toHaveLength(attendus);
  });

  it('ne part qu\'une fois, même quand deux passages se croisent', async () => {
    await inscrire(await permanence());

    await Promise.all([checkShiftReminders(DIMANCHE_9H), checkShiftReminders(DIMANCHE_9H)]);
    await checkShiftReminders(new Date('2097-04-01T10:00:00Z'));

    expect(boiteDEnvoi).toHaveLength(1);
  });
});

describe('Les destinataires du rappel', () => {
  it('seuls les confirmés dont le compte est ouvert', async () => {
    const shift = await permanence();
    const confirmee = await inscrire(shift);
    for (const status of ['PENDING', 'REFUSED', 'CANCELLED', 'ABSENT']) await inscrire(shift, { status });
    await inscrire(shift, { user: await compte({ deletedAt: new Date() }) });

    await checkShiftReminders(DIMANCHE_9H);

    expect(destinataires()).toEqual([confirmee.email]);
  });

  it('pas qui vient de recevoir sa confirmation pour cette permanence', async () => {
    const shift = await permanence();
    const autre = await permanence('2097-04-02');
    const recente = await inscrire(shift);
    const ancienne = await inscrire(shift);
    const ratee = await inscrire(shift);
    const ailleurs = await inscrire(shift);
    const voisine = await inscrire(autre);
    await confirmation(shift, recente, '2097-03-30T23:00:00Z');
    await confirmation(shift, ancienne, '2097-03-30T22:59:00Z');
    await confirmation(shift, ratee, '2097-03-31T06:00:00Z', 'FAILED');
    await confirmation(autre, ailleurs, '2097-03-31T06:00:00Z');

    await checkShiftReminders(DIMANCHE_9H);

    expect(destinataires()).toEqual([ancienne.email, ratee.email, ailleurs.email, voisine.email].sort());
    expect(await drapeau(recente)).toBeNull();
  });

  it('l\'annonce d\'un nouveau créneau, elle, ne remplace pas le rappel', async () => {
    const shift = await permanence();
    const inscription = await inscrire(shift);
    await trace('SHIFT_RESCHEDULED', shift, inscription, '2097-03-31T06:00:00Z');

    await checkShiftReminders(DIMANCHE_9H);

    expect(destinataires()).toEqual([inscription.email]);
  });

  it('compte la confirmation récente jusqu\'à la veille', async () => {
    const shift = await permanence();
    await confirmation(shift, await inscrire(shift), '2097-03-31T12:00:00Z');

    await checkShiftReminders(new Date('2097-04-02T10:00:00Z'));

    expect(boiteDEnvoi).toHaveLength(0);
  });

  it('pas une adresse écartée, qui aura son rappel si elle est rétablie à temps', async () => {
    const inscription = await inscrire(await permanence());
    await prisma.emailSuppression.create({ data: { email: inscription.email, reason: 'HARD_BOUNCE' } });

    await checkShiftReminders(DIMANCHE_9H);
    expect(boiteDEnvoi).toHaveLength(0);
    expect(await prisma.emailLog.count({ where: { to: inscription.email } })).toBe(0);

    await prisma.emailSuppression.delete({ where: { email: inscription.email } });
    await checkShiftReminders(new Date('2097-04-01T10:00:00Z'));
    expect(destinataires()).toEqual([inscription.email]);
  });
});

describe('Quand l\'envoi ou la permanence bouge', () => {
  it('un envoi refusé se retente au passage suivant', async () => {
    const inscription = await inscrire(await permanence());

    simulerRefusSmtp();
    await checkShiftReminders(DIMANCHE_9H);
    expect(await drapeau(inscription)).toBeNull();

    retablirSmtp();
    await checkShiftReminders(new Date('2097-03-31T08:00:00Z'));
    expect(destinataires()).toEqual([inscription.email]);
  });

  it('laisse la trace de l\'envoi au nom de l\'inscription', async () => {
    const inscription = await inscrire(await permanence());

    await checkShiftReminders(DIMANCHE_9H);

    expect(await prisma.emailLog.count({ where: { kind: 'SHIFT_REMINDER', status: 'SENT', ref: inscription.id, to: inscription.email } })).toBe(1);
  });

  it.each([
    ['un nouveau jour rouvre le rappel, à toute l\'équipe', { distributionDate: '2097-04-10' }, null],
    ['un nouvel horaire le même jour ne le rouvre pas', { distributionDate: MERCREDI, startTime: '17:00' }, DIMANCHE_9H],
    ['de nouvelles consignes ne le rouvrent pas', { notes: 'Clés chez la gardienne' }, DIMANCHE_9H],
  ])('%s', async (_, body, attendu) => {
    const shift = await permanence();
    const voisine = await inscrire(await permanence(), { reminderSentAt: DIMANCHE_9H });
    const inscription = await inscrire(shift, { reminderSentAt: DIMANCHE_9H });
    const admin = await compte({ role: 'ADMIN' });

    const { statut } = await appeler(updateShift, {
      params: { id: shift.id }, query: {}, body, headers: {}, user: { id: admin.id, email: admin.email, role: 'ADMIN' },
    });

    expect(statut).toBe(200);
    expect(await drapeau(inscription)).toEqual(attendu);
    expect(await drapeau(voisine)).toEqual(DIMANCHE_9H);
  });

  it.each([
    ['déplacée', (shift) => prisma.shift.update({ where: { id: shift.id }, data: { distributionDate: new Date('2097-04-10') } })],
    ['quittée', (shift) => prisma.shiftVolunteer.updateMany({ where: { shiftId: shift.id }, data: { status: 'CANCELLED' } })],
  ])('ne rappelle pas une permanence %s pendant le passage', async (_, changer) => {
    const shift = await permanence();
    const inscription = await inscrire(shift);
    const lireListe = prisma.emailSuppression.findMany.bind(prisma.emailSuppression);
    vi.spyOn(prisma.emailSuppression, 'findMany').mockImplementationOnce(async (requete) => {
      await changer(shift);
      return lireListe(requete);
    });

    await checkShiftReminders(DIMANCHE_9H);

    expect(boiteDEnvoi).toHaveLength(0);
    expect(await drapeau(inscription)).toBeNull();
  });

  it('un bénévole retiré pendant un envoi raté n\'arrête pas les autres', async () => {
    const shift = await permanence();
    const [premiere, seconde] = [await inscrire(shift), await inscrire(shift)].sort((a, b) => (a.id < b.id ? -1 : 1));
    // La trace de l'échec s'écrit juste avant que le job relâche le drapeau.
    simulerRefusSmtp();
    vi.spyOn(prisma.emailLog, 'create').mockImplementationOnce(async () => {
      await prisma.shiftVolunteer.delete({ where: { id: premiere.id } });
      retablirSmtp();
    });

    await checkShiftReminders(DIMANCHE_9H);

    expect(destinataires()).toEqual([seconde.email]);
  });
});
