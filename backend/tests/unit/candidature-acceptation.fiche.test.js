/* Accepter une candidature crée la fiche de la ferme : tout ce que la fiche
   sait porter est recopié, repassé par les normaliseurs, et la fiche naît
   masquée. Ce qui était adressé à l'AMAP reste dans la candidature. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { etat } = vi.hoisted(() => ({ etat: { candidature: null, ficheExistante: null, creees: [] } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    producerInquiry: {
      findUnique: async () => etat.candidature,
      update: async ({ data }) => ({ ...etat.candidature, ...data }),
    },
    producer: {
      findUnique: async () => etat.ficheExistante,
      create: async ({ data }) => {
        etat.creees.push(data);
        return { id: 'fiche-creee-0001', ...data };
      },
    },
  },
}));
vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendProducerInquiryAccepted: async () => ({ success: true }),
    sendProducerInquiryRejected: async () => ({ success: true }),
  },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

const { updateInquiryStatus } = await import('../../src/controllers/producer-inquiries.controller.js');

// Une candidature ancienne, enregistrée avant la normalisation à l'arrivée.
const enBase = {
  id: 'candidature-0001',
  status: 'IN_PROGRESS',
  firstName: 'nadia',
  lastName: 'benali',
  email: ' Nadia@Example.NET ',
  phone: '0612345678',
  farmName: 'ferme des trois chênes',
  address: '4 chemin des prés',
  city: 'milly-la-forêt',
  postalCode: ' 91490 ',
  distance: 45,
  products: '  Légumes de saison, œufs\n',
  isBio: true,
  certifications: 'AB, Demeter',
  message: 'Je vous écris pour rejoindre l’AMAP.',
  availability: 'Les matins en semaine',
  respondedAt: null,
  respondedBy: null,
};

const accepter = (body = { status: 'ACCEPTED', createProducer: true }) =>
  appeler(updateInquiryStatus, { params: { id: enBase.id }, body, user: { id: 'admin-0001' } });

beforeEach(() => {
  etat.candidature = { ...enBase };
  etat.ficheExistante = null;
  etat.creees.length = 0;
});

describe('Accepter une candidature', () => {
  it('crée une fiche masquée qui reprend tout ce qu’elle sait porter, normalisé', async () => {
    const { statut } = await accepter();

    expect(statut).toBe(200);
    expect(etat.creees).toEqual([{
      name: 'Ferme Des Trois Chênes',
      email: 'nadia@example.net',
      phone: '06 12 34 56 78',
      description: 'Légumes de saison, œufs',
      address: '4 Chemin Des Prés',
      city: 'Milly-la-forêt',
      postalCode: '91490',
      distanceKm: 45,
      representative: 'Nadia BENALI',
      certification: 'ORGANIC',
      isActive: false,
    }]);
  });

  it('laisse la certification à NONE et la distance vide quand la candidature ne les donne pas', async () => {
    etat.candidature = { ...enBase, isBio: false, distance: null };

    await accepter();

    expect(etat.creees[0]).toMatchObject({ certification: 'NONE', distanceKm: null });
  });

  it('ne recopie ni le message ni les certifications en texte ni les disponibilités', async () => {
    await accepter();

    const valeurs = Object.values(etat.creees[0]);
    expect(valeurs).not.toContain(enBase.message);
    expect(valeurs).not.toContain(enBase.certifications);
    expect(valeurs).not.toContain(enBase.availability);
    expect(etat.creees[0]).not.toHaveProperty('specialty');
  });

  it('reprend telle quelle une fiche qui porte déjà cet email', async () => {
    etat.ficheExistante = { id: 'fiche-existante-0001', email: 'nadia@example.net', isActive: true };

    const { corps } = await accepter();

    expect(etat.creees).toHaveLength(0);
    expect(corps.data.producer).toEqual(etat.ficheExistante);
  });

  it('ne crée aucune fiche sans la demande de création', async () => {
    await accepter({ status: 'ACCEPTED' });

    expect(etat.creees).toHaveLength(0);
  });
});
