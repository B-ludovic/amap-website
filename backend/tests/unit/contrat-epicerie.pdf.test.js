/* Le contrat épicerie tel que l'imprime le gabarit : texte du contrat de la
   cliente (« APP Contrat épicerie 2026 ») mot pour mot, blancs remplis depuis
   la commande acceptée. Rendu HTML seul : Chromium n'ajoute rien au texte. */

import { describe, it, expect } from 'vitest';
import { prepareExtraContractData, renderExtraContractHtml } from '../../src/services/extraContractPdf.service.js';

const DATES = [
  { id: 'juin', date: new Date('2027-06-01T22:00:00Z') },
  { id: 'sept', date: new Date('2027-08-31T22:00:00Z') },
  { id: 'oct', date: new Date('2027-10-26T22:00:00Z') },
  { id: 'dec', date: new Date('2027-12-14T23:00:00Z') },
];

const produit = (id, position, family, label, description, unitPriceCents) =>
  ({ id, position, family, label, description, unitPriceCents });

const FARINE = produit('farine', 0, 'Farines', '1 kg', 'Sachet de 1 kg', 250);
const SON = produit('son', 1, null, 'Petit son – 500g', null, 250);
const PATES = produit('pates', 2, 'Pâtes sèches', '2 kg', 'au choix', 1400);
const SABLES = produit('sables', 3, 'Biscuits', 'Sablés au sarrasin', null, 600);

const ligne = (p, dateId, quantity, unitPriceCents = p.unitPriceCents) =>
  ({ productId: p.id, dateId, quantity, unitPriceCents, product: p });

const commande = (champs = {}) => ({
  number: 'EPI-2027-001',
  status: 'ACCEPTED',
  paymentCount: 2,
  paymentMethod: 'CHEQUE',
  notes: null,
  totalCents: 6400,
  processedAt: new Date('2027-05-12T10:00:00Z'),
  user: { firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr', phone: '06 00 00 00 00', address: '1 rue des Lilas 92140 Clamart' },
  season: {
    // Saisi au clavier, comme en base : apostrophe droite.
    contract: { productLabel: 'produits d\'épicerie' },
    chequePayee: 'Les trois parcelles',
    maxPaymentCount: 2,
    producer: {
      name: 'Ferme du test', address: '3 chemin du Test', postalCode: '45300', city: 'Testville', email: 'ferme@example.fr', phone: null,
      representative: null, siret: null, certification: 'ORGANIC',
    },
    dates: DATES,
  },
  // Dans le désordre : le tableau suit le rang du catalogue, pas l'ordre des lignes.
  lines: [
    ligne(PATES, 'oct', 2),
    ligne(FARINE, 'juin', 1),
    ligne(FARINE, 'dec', 3),
    ligne(SON, 'sept', 1),
    ligne(SABLES, 'juin', 1),
  ],
  ...champs,
});

const texteDe = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Contrat épicerie — données du gabarit', () => {
  const data = prepareExtraContractData(commande());

  it('date la saison par sa première et sa dernière livraison', () => {
    expect(data.contractYear).toBe(2027);
    expect(data.firstDate).toBe('02/06/2027');
    expect(data.lastDate).toBe('15/12/2027');
    expect(data.dateHeaders).toEqual(['02/06', '01/09', '27/10', '15/12']);
    expect(data.deliveryDays).toEqual(['02 juin', '01 septembre', '27 octobre', '15 décembre']);
  });

  it('compte les livraisons en toutes lettres, au féminin de « fois »', () => {
    expect(data.deliveryCount).toBe('quatre');
    const une = prepareExtraContractData(commande({ season: { ...commande().season, dates: [DATES[0]] }, lines: [ligne(FARINE, 'juin', 1)] }));
    expect(une.deliveryCount).toBe('une');
  });

  it('range les produits commandés par famille, dans l\'ordre du catalogue', () => {
    expect(data.groups.map((g) => [g.family, g.spacer, g.rows.map((r) => r.label)])).toEqual([
      ['Farines', false, ['1 kg']],
      [null, true, ['Petit son – 500g']],
      ['Pâtes sèches', false, ['2 kg']],
      ['Biscuits', false, ['Sablés au sarrasin']],
    ]);
  });

  it('pose chaque quantité sous sa livraison et totalise la ligne au prix copié sur la commande', () => {
    const [farine] = data.groups[0].rows;
    expect(farine.cells).toEqual([1, '', '', 3]);
    expect(farine.unitPrice).toBe('2,50 €');
    expect(farine.total).toBe('10,00 €');

    const autrePrix = prepareExtraContractData(commande({ lines: [ligne(FARINE, 'juin', 2, 300)] }));
    expect(autrePrix.groups[0].rows[0].unitPrice).toBe('3,00 €');
    expect(autrePrix.groups[0].rows[0].total).toBe('6,00 €');
  });

  it('totalise chaque livraison et reprend le total de la commande', () => {
    expect(data.dateTotals).toEqual(['8,50 €', '2,50 €', '28,00 €', '7,50 €']);
    expect(data.grandTotal).toBe('64,00 €');
  });

  it('coche le nombre de chèques choisi parmi ceux que la saison permet', () => {
    expect(data.chequeRange).toBe('1 à 2');
    expect(data.chequeOptions).toEqual([
      { label: '1 chèque', checked: false },
      { label: '2 chèques', checked: true },
    ]);

    const unSeul = prepareExtraContractData(commande({ paymentCount: 1, season: { ...commande().season, maxPaymentCount: 1 } }));
    expect(unSeul.chequeRange).toBe('1');
    expect(unSeul.chequeOptions).toEqual([{ label: '1 chèque', checked: true }]);
  });

  it('ne coche aucune case pour un virement, sans toucher à la phrase des chèques', () => {
    const virement = commande({ paymentMethod: 'TRANSFER' });
    const donnees = prepareExtraContractData(virement);

    expect(donnees.chequeRange).toBe('1 à 2');
    expect(donnees.chequeOptions).toEqual([
      { label: '1 chèque', checked: false },
      { label: '2 chèques', checked: false },
    ]);
    expect(renderExtraContractHtml(virement)).not.toMatch(/class="checkbox checked"/);
    expect(renderExtraContractHtml(commande())).toMatch(/class="checkbox checked"/);
  });

  it('remplit l\'adhérent, la ville tirée de l\'adresse, et date le contrat de son acceptation', () => {
    expect(data.member).toEqual({
      fullName: 'Camille Martin',
      address: '1 rue des Lilas 92140 Clamart',
      city: 'Clamart',
      phone: '06 00 00 00 00',
      email: 'camille@example.fr',
    });
    expect(data.contractCity).toBe('Clamart');
    expect(data.contractDate).toBe('12/05/2027');
  });

  it('laisse les lignes vides quand l\'adhérent n\'a ni adresse ni téléphone', () => {
    const sans = prepareExtraContractData(commande({ user: { ...commande().user, address: null, phone: null } }));
    expect(sans.member).toMatchObject({ address: '', city: '', phone: '' });
    expect(sans.contractCity).toBe('');
  });

  it('laisse le lieu et la date vides tant que le contrat n\'est pas validé : l\'aperçu avant la signature', () => {
    const apercu = prepareExtraContractData(commande({ number: '', processedAt: null }));
    expect(apercu).toMatchObject({ number: '', contractCity: '', contractDate: '' });
    expect(apercu.member.city).toBe('Clamart');
  });
});

describe('Contrat épicerie — texte de la cliente', () => {
  const texte = texteDe(renderExtraContractHtml(commande({ notes: 'Pâtes : <b>fusilli</b>' })));

  it('garde son titre, la période et ses intitulés', () => {
    expect(texte).toContain('AMAP AUX P’TITS POIS - CLAMART');
    expect(texte).toContain('CONTRAT D\'ENGAGEMENT PRODUITS D’ÉPICERIE 2027');
    expect(texte).toContain('Du 02/06/2027 au 15/12/2027');
    expect(texte).toContain('PRODUCTEUR Ferme du test 3 chemin du Test 45300 Testville ferme@example.fr');
    expect(texte).toContain('ADHERENT Nom et Prénom Camille Martin');
  });

  it('reprend ses cinq points mot pour mot', () => {
    expect(texte).toContain('à respecter les principes et engagements définis dans la charte des AMAP (disponible auprès de l\'association ou sur le site du réseau AMAP ile de France : http://amap-idf.org), à savoir :');
    expect(texte).toContain('Engagement de l\'adhérent(e) Pré-financer la production, assurer au moins une permanence de distribution, gérer ses retards et absences (vacances...), reconnaître les aléas possibles de la production et en tant que consommateur accepter les risques liés à ces aléas.');
    expect(texte).toContain('Engagement du producteur partenaire Livrer aux dates définies des produits certifiés BIO, de qualité, frais, issus de sa production, informer les adhérents sur ses savoir-faire, pratiques, contraintes économiques, écologiques et sociales, être transparent sur la gestion de son exploitation et accueillir les adhérents sur son exploitation lors des chantiers AMAP dont toutes les dates sont annoncées en début d’année.');
    expect(texte).toContain('Fréquence et lieu de distribution La distribution des produits d’épicerie se déroulera le mercredi soir quatre fois dans l’année au 340 Avenue du Général De Gaulle, à Clamart, aux dates suivantes (dates soumises à évolution au cours de l’année) : 02 juin 01 septembre 27 octobre 15 décembre');
    expect(texte).toContain('Chaque adhérent s\'organise pour récupérer ou faire récupérer son panier, y compris pendant ses congés, par un autre membre de l’association ou toute autre personne de son choix, et en informe l\'AMAP. Aucun remboursement ne sera effectué.');
    expect(texte).toContain('Modalités de paiement Les chèques sont libellés à l\'ordre « Les trois parcelles » et à remettre à la signature du contrat ou lors de la première distribution. Paiement en 1 à 2 fois possible .');
  });

  it('garde ses colonnes, sa ligne de total et sa formule de fin', () => {
    expect(texte).toContain('DÉTAIL DU CONTRAT Contrat Descriptif de ce que je vais recevoir à la livraison Prix unitaire TTC 02/06 01/09 27/10 15/12 Montant total TTC');
    expect(texte).toContain('Montant total du contrat 8,50');
    expect(texte).toContain('Les parties attestent avoir pris connaissance des principes de fonctionnement de l’AMAP et s\'engagent à les respecter.');
    expect(texte).toContain('Signature de l\'adhérent :');
    expect(texte).toContain('Signature du producteur :');
  });

  it('échappe les précisions de l\'adhérent', () => {
    const html = renderExtraContractHtml(commande({ notes: 'Pâtes : <b>fusilli</b>' }));
    expect(html).toContain('Pâtes : &lt;b&gt;fusilli&lt;/b&gt;');
    expect(html).not.toContain('<b>fusilli</b>');
  });

  it('met libellé et descriptif dans une seule cellule quand le produit n\'a pas de descriptif', () => {
    const html = renderExtraContractHtml(commande());
    expect(html).toMatch(/<td colspan="2">Sablés au sarrasin<\/td>/);
    expect(html).toMatch(/<td>1 kg<\/td>\s*<td>Sachet de 1 kg<\/td>/);
  });
});

describe('Un autre contrat, sur le même texte', () => {
  const oeufs = (productLabel) => commande({
    number: 'OEU-2027-001',
    season: { ...commande().season, contract: { productLabel } },
  });

  it('écrit son type de produits dans le titre et au point 3, et rien de l\'épicerie', () => {
    const texte = texteDe(renderExtraContractHtml(oeufs('œufs')));

    expect(texte).toContain('CONTRAT D\'ENGAGEMENT ŒUFS 2027');
    expect(texte).toContain('Fréquence et lieu de distribution La distribution des œufs se déroulera le mercredi soir quatre fois dans l’année');
    expect(texte).not.toMatch(/picerie/i);
  });

  it('garde l\'apostrophe typographique du texte, en titre comme au point 3', () => {
    const texte = texteDe(renderExtraContractHtml(oeufs('produits de l\'abeille')));

    expect(texte).toContain('CONTRAT D\'ENGAGEMENT PRODUITS DE L’ABEILLE 2027');
    expect(texte).toContain('La distribution des produits de l’abeille se déroulera');
  });
});

describe('La ferme du contrat : exploitant·e, SIRET et mention bio', () => {
  const deLaFerme = (champs) => commande({ season: { ...commande().season, producer: { ...commande().season.producer, ...champs } } });
  const texteAvec = (champs) => texteDe(renderExtraContractHtml(deLaFerme(champs)));

  it('imprime l\'exploitant·e et le SIRET comme le contrat légumes : sous l\'adresse en tête, avec la ferme et sous le courriel à la signature', () => {
    const texte = texteAvec({ representative: 'Camille Exemple', siret: '12345678900012' });

    expect(texte).toContain('PRODUCTEUR Ferme du test 3 chemin du Test 45300 Testville Représenté par Camille Exemple ferme@example.fr ADHERENT');
    expect(texte).toContain('Signature du producteur : Ferme du test / Camille Exemple 3 chemin du Test 45300 Testville ferme@example.fr Siret 123 456 789 000 12');
  });

  it('n\'imprime ni « Représenté par » ni « Siret » pour une ferme qui ne les a pas', () => {
    const texte = texteAvec({});

    expect(texte).toContain('Signature du producteur : Ferme du test 3 chemin du Test 45300 Testville ferme@example.fr');
    expect(texte).not.toMatch(/Représenté par|Siret|Ferme du test \//);
  });

  it('dit « certifiés BIO » pour une ferme certifiée AB, « en conversion bio » pour une ferme en conversion, rien pour les autres', () => {
    const engagement = (certification) => texteAvec({ certification }).match(/Livrer aux dates définies des produits [^,]*(, [^,]*)?, frais/)[0];

    expect(engagement('ORGANIC')).toBe('Livrer aux dates définies des produits certifiés BIO, de qualité, frais');
    expect(engagement('CONVERSION')).toBe('Livrer aux dates définies des produits en conversion bio, de qualité, frais');
    expect(engagement('NONE')).toBe('Livrer aux dates définies des produits de qualité, frais');
    expect(texteAvec({ certification: 'NONE' })).not.toMatch(/BIO|bio/);
  });
});
