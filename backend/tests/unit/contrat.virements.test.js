/* Le contrat ne connaît que le chèque : pour un payeur par virement, aucune case
   de modalité n'est cochée et la note solidaire parle de virements. Le texte du
   gabarit ne change pas. */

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

const casesCochees = (html) => (html.match(/class="checkbox checked"/g) ?? []).length;

describe('Contrat d\'un payeur par virement', () => {
  it('ne coche aucune modalité de chèque', () => {
    const donnees = contractService.prepareContractData(ABONNEMENT, ADHERENT, '4', 'TRANSFER');

    expect(donnees).toMatchObject({ isPayment1: false, isPayment2: false, isPayment4: false });
  });

  it('écrit la part solidaire en virements', () => {
    const html = gabarit(contractService.prepareContractData(ABONNEMENT, ADHERENT, '4', 'TRANSFER'));

    expect(html).toMatch(/à régler en 3 virements de 47,00\s?€ et 1 virement de 45,20\s?€/);
    expect(html).not.toMatch(/à régler en \d+ chèques?/);
  });

  it('laisse le payeur par chèque comme avant', () => {
    const donnees = contractService.prepareContractData(ABONNEMENT, ADHERENT, '4');
    const html = gabarit(donnees);

    expect(donnees).toMatchObject({ isPayment1: false, isPayment2: false, isPayment4: true });
    expect(html).toMatch(/à régler en 3 chèques de 47,00\s?€ et 1 chèque de 45,20\s?€/);
  });

  it('coche une case de moins pour le virement que pour le chèque', () => {
    const cheque = gabarit(contractService.prepareContractData(ABONNEMENT, ADHERENT, '4'));
    const virement = gabarit(contractService.prepareContractData(ABONNEMENT, ADHERENT, '4', 'TRANSFER'));

    expect(casesCochees(cheque) - casesCochees(virement)).toBe(1);
  });
});
