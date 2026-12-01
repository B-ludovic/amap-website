/* Texte du contrat tel que l'imprime le gabarit, comparé au PDF de la cliente
   (« APP contrat légumes 2026_v2 »). Rendu HTML seul : Chromium n'ajoute rien
   au texte. */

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
  pricingType: 'NORMAL',
  price: 931,
  subscriptionNumber: 'SUB-2026-001',
  startDate: new Date('2026-01-07T12:00:00Z'),
  endDate: new Date('2026-12-30T12:00:00Z'),
  pickupLocation: {
    name: 'Paroisse Saint François de Sales',
    address: '340 Avenue du Général De Gaulle',
    postalCode: '92140',
    city: 'Clamart',
    schedule: 'Chaque mercredi entre 18h15 et 19h15',
  },
};

const rendre = (utilisateur) =>
  gabarit(contractService.prepareContractData(ABONNEMENT, utilisateur, '1'));

const lignesDe = (html, titreSection) => {
  const debut = html.indexOf(titreSection);
  const section = html.slice(debut, html.indexOf('</div>\n  </div>', debut));
  return [...section.matchAll(/<span class="form-line"[^>]*>([^<]*)<\/span>/g)].map(([, contenu]) => contenu);
};

describe('Contrat — texte de la cliente', () => {
  const html = rendre({
    firstName: 'Camille',
    lastName: 'Martin',
    email: 'camille@example.fr',
    phone: '06 00 00 00 00',
    address: '1 rue des Lilas 92140 Clamart',
  });

  it('reprend « Représenté par Simon RONCERAY »', () => {
    expect(html).toContain('Représenté par Simon RONCERAY');
    expect(html).not.toContain('Representée');
  });

  it('fait venir chercher sa part chaque mercredi', () => {
    expect(html).toContain('Venir chercher chaque mercredi sa part de récolte');
  });

  it('parle de saison amapienne', () => {
    expect(html).toContain('La saison amapienne du');
    expect(html).not.toContain('La saison AMAP du');
  });
});

describe('Contrat — lignes à remplir à la main', () => {
  it('laisse vierges les quatre lignes du second amapien', () => {
    const html = rendre({ firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr' });
    const lignes = lignesDe(html, 'éventuel∙le second∙e amapien∙ne');

    expect(lignes).toEqual(['', '', '', '']);
  });

  it("n'imprime rien sur les lignes d'un adhérent sans adresse ni téléphone", () => {
    const html = rendre({ firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr' });

    expect(html).not.toMatch(/Non renseign/);
    expect(lignesDe(html, 'Et un∙e amapien∙ne, adhérent∙e')).toEqual([
      'Camille Martin',
      '',
      'camille@example.fr',
      '',
      'SUB-2026-001',
    ]);
    expect(html).toMatch(/<span>Fait à<\/span>\s*<span class="signature-field"><\/span>/);
  });

  it("garde la ville tirée de l'adresse dans « Fait à »", () => {
    const html = rendre({
      firstName: 'Camille',
      lastName: 'Martin',
      email: 'camille@example.fr',
      address: '1 rue des Lilas 92140 Clamart',
    });

    expect(html).toMatch(/<span>Fait à<\/span>\s*<span class="signature-field">Clamart<\/span>/);
  });
});
