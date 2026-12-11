/* Quelles fermes manquent à l'appel un mercredi donné : les deux bornes d'une
   absence sont comprises, et l'heure portée par la date ne change rien. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const { etat } = vi.hoisted(() => ({ etat: { absences: [] } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    producerAbsence: {
      findMany: async ({ where }) => etat.absences
        .filter((absence) => absence.startDate <= where.startDate.lte && absence.endDate >= where.endDate.gte)
        .map((absence) => ({ producerId: absence.producerId })),
    },
  },
}));

const { findAbsentProducerIds } = await import('../../src/services/producerAbsence.service.js');

const MERCREDI = new Date(Date.UTC(2026, 7, 19, 12));

// Comme en base : les périodes sont à minuit UTC.
const absence = (producerId, jourDebut, jourFin) => ({
  producerId,
  startDate: new Date(Date.UTC(2026, 7, jourDebut)),
  endDate: new Date(Date.UTC(2026, 7, jourFin)),
});

beforeEach(() => {
  etat.absences = [];
});

describe('Fermes absentes un jour donné', () => {
  it('trouve la ferme absente ce jour-là', async () => {
    etat.absences = [absence('ferme-loiret', 17, 21)];

    expect(await findAbsentProducerIds(MERCREDI)).toEqual(['ferme-loiret']);
  });

  it('ne compte plus la ferme dont l\'absence a fini la veille', async () => {
    etat.absences = [absence('ferme-loiret', 10, 18)];

    expect(await findAbsentProducerIds(MERCREDI)).toEqual([]);
  });

  it('compte la ferme dès le premier jour de son absence', async () => {
    etat.absences = [absence('ferme-loiret', 19, 25)];

    expect(await findAbsentProducerIds(MERCREDI)).toEqual(['ferme-loiret']);
  });

  it('compte la ferme le dernier jour de son absence', async () => {
    etat.absences = [absence('ferme-loiret', 12, 19)];

    expect(await findAbsentProducerIds(MERCREDI)).toEqual(['ferme-loiret']);
  });

  it('ne nomme qu\'une fois une ferme qui a deux absences ce jour-là', async () => {
    etat.absences = [absence('ferme-loiret', 17, 21), absence('ferme-loiret', 19, 19), absence('ferme-voisine', 19, 30)];

    expect((await findAbsentProducerIds(MERCREDI)).sort()).toEqual(['ferme-loiret', 'ferme-voisine']);
  });

  it('ne trouve personne quand aucune absence n\'est déclarée', async () => {
    expect(await findAbsentProducerIds(MERCREDI)).toEqual([]);
  });
});
