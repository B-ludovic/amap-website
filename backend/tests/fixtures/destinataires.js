/* Trois publics, parce que les mentions du pied de page en dépendent :
   l'adhérente qui a un espace, la candidate productrice qui n'en a pas, et
   l'association elle-même. Adresses en .test et .example (RFC 2606). */

export const adherente = {
  id: 'utilisateur-de-test-0001',
  firstName: 'Camille',
  lastName: 'Renard',
  email: 'camille@example.org',
};

export const candidateProductrice = {
  id: 'candidature-de-test-0001',
  firstName: 'Nadia',
  farmName: 'Ferme des Trois Chênes',
  email: 'nadia@example.net',
};

export const contrat = {
  id: 'contrat-de-test-0001',
  subscriptionNumber: 'AMAP-2026-0142',
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
  status: 'ACTIVE',
  price: 931,
  startDate: new Date('2025-12-31T23:00:00.000Z'),
  endDate: new Date('2026-12-31T22:59:59.999Z'),
  deliveredWeeks: 49,
  pickupLocation: {
    name: 'Salle des fêtes',
    address: '2 place de la Mairie, 45300 Yèvre-la-Ville',
  },
};

// Le même contrat au sortir de l'approbation d'une demande : le règlement n'est
// pas encore arrivé, et c'est ce qui décide du texte du message.
export const contratEnAttente = { ...contrat, status: 'PENDING' };

/* La demande d'abonnement porte son userId : c'est ce qui décide de la porte
   proposée dans le pied de page. La variante sans compte est construite dans le
   test lui-même, pour que le contraste se lise sur place. */
export const demandeAbonnement = {
  id: 'demande-de-test-0001',
  userId: adherente.id,
  firstName: adherente.firstName,
  email: adherente.email,
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
};

export const permanence = {
  id: 'permanence-de-test-0001',
  distributionDate: '2026-09-02T16:00:00.000Z',
  startTime: '18h00',
  endTime: '19h30',
  volunteersNeeded: 2,
};

export const cheque = {
  id: 'cheque-de-test-0001',
  amount: 365,
  dueDate: '2026-10-01T00:00:00.000Z',
};

export const panierHebdomadaire = {
  id: 'panier-de-test-0001',
  distributionDate: '2026-09-02T16:00:00.000Z',
  items: [
    { customProductName: 'Courgettes', basketSizes: ['SMALL', 'LARGE'] },
    { product: { name: 'Tomates anciennes' }, basketSizes: ['SMALL', 'LARGE'] },
  ],
};

export const lettreDInformation = {
  id: 'newsletter-de-test-0001',
  subject: 'Les nouvelles du mois',
  type: 'NEWSLETTER',
  content: 'Bonjour à toutes et à tous,\nLa distribution de mercredi est maintenue.',
};

export const annonceDeService = {
  id: 'newsletter-de-test-0002',
  subject: 'Distribution annulée mercredi',
  type: 'ALERT',
  content: '<p>La distribution de mercredi est annulée.</p>',
};

/* Une commande épicerie acceptée, telle que le contrôleur la remet au service :
   lignes aplaties, rangées par livraison. Produits et prix inventés. */
export const commandeEpicerie = {
  id: 'commande-de-test-0001',
  number: 'EPI-2027-001',
  status: 'ACCEPTED',
  paymentCount: 2,
  paymentMethod: 'CHEQUE',
  notes: 'Pâtes : fusilli\net coquillettes',
  totalCents: 1800,
  payments: [
    { id: 'r1', amountCents: 900, status: 'EXPECTED', dueDate: new Date('2027-06-01T22:00:00.000Z') },
    { id: 'r2', amountCents: 900, status: 'EXPECTED', dueDate: new Date('2027-07-14T22:00:00.000Z') },
  ],
  user: adherente,
  season: {
    id: 'saison-de-test-0001',
    label: 'Épicerie 2027',
    chequePayee: 'Ferme du test',
    contract: { label: 'Contrat épicerie', slug: 'epicerie' },
    producer: { name: 'Les Champs du Test', address: '3 chemin du Test', postalCode: '45300', city: 'Testville', email: 'champs@example.invalid' },
  },
  lines: [
    { productId: 'p1', dateId: 'd1', quantity: 2, unitPriceCents: 450, date: new Date('2027-06-01T22:00:00.000Z'), family: 'Confitures', label: 'Confiture de test' },
    { productId: 'p2', dateId: 'd2', quantity: 1, unitPriceCents: 900, date: new Date('2027-08-31T22:00:00.000Z'), family: null, label: 'Miel de test' },
  ],
};

// La même, signée par l'adhérente : validée à la signature, 2e chèque un mois après la 1re livraison.
export const contratSigne = {
  ...commandeEpicerie,
  signedAt: new Date('2026-12-13T20:05:00.000Z'),
  payments: [commandeEpicerie.payments[0], { ...commandeEpicerie.payments[1], dueDate: new Date('2027-07-01T22:00:00.000Z') }],
};

// Une demande pour un autre contrat, acceptée pendant une saison ouverte.
export const demandeContrat = {
  id: 'demande-contrat-de-test-0001',
  createdAt: new Date('2026-12-13T20:05:00.000Z'),
  user: adherente,
  contract: { label: 'Contrat œufs', slug: 'oeufs' },
  season: { id: 'saison-de-test-0002', label: 'Œufs printemps 2027', status: 'OPEN' },
};

// Ce que l'équipe apprend par un avis, tel que la base le rend au dépôt.
export const depots = {
  abonnement: {
    ...demandeAbonnement,
    lastName: adherente.lastName,
    contractStart: new Date('2026-12-31T23:00:00.000Z'),
    contractEnd: new Date('2027-12-31T22:59:59.999Z'),
    createdAt: new Date('2026-12-24T21:05:00.000Z'),
  },
  candidature: {
    ...candidateProductrice,
    lastName: 'Benali',
    postalCode: '91490',
    city: 'Milly-la-Forêt',
    createdAt: new Date('2026-12-24T21:05:00.000Z'),
  },
  acces: { id: 'demande-acces-0001', farmClaim: 'Ferme des Trois Chênes, à Milly', createdAt: new Date('2026-12-24T21:05:00.000Z') },
};
