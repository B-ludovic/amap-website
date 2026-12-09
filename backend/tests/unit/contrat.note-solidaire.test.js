/* La note solidaire du contrat imprime la part réelle de l'adhérent, sans le
   partage 20 % / 80 % que la cliente a retiré de ses textes. */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import handlebars from 'handlebars';
import contractService from '../../src/services/contract.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gabarit = handlebars.compile(
  fs.readFileSync(path.join(__dirname, '../../templates/contract.html'), 'utf8')
);

const ABONNEMENT = {
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'SOLIDARITY',
  price: 186.2,
  deliveredWeeks: 49,
  pricingGrid: { smallWeeklyPrice: 19, largeWeeklyPrice: 29.8 },
  subscriptionNumber: 'SUB-2026-002',
  startDate: new Date('2026-01-07T12:00:00Z'),
  endDate: new Date('2026-12-30T12:00:00Z'),
  pickupLocation: { name: 'Point', address: '1 rue', postalCode: '92140', city: 'Clamart', schedule: 'mercredi' },
};
const ADHERENT = { firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr' };

const rendre = (abonnement) => gabarit(contractService.prepareContractData(abonnement, ADHERENT, '4'));

describe('Note solidaire du contrat', () => {
  it('imprime la part de l\'adhérent et ses échéances', () => {
    expect(rendre(ABONNEMENT)).toMatch(/votre\s+part s'élève à\s+<strong>186,20\s?€<\/strong>, à régler en 3 chèques/);
  });

  it('n\'annonce plus le partage avec le Secours Catholique', () => {
    const html = rendre(ABONNEMENT);

    expect(html).not.toMatch(/\d+\s?% payés/);
    expect(html).not.toMatch(/pris en charge par le Secours Catholique/);
  });

  it('n\'apparaît pas sur un contrat au tarif normal', () => {
    expect(rendre({ ...ABONNEMENT, pricingType: 'NORMAL', price: 931 })).not.toMatch(/Tarif solidaire/);
  });
});
