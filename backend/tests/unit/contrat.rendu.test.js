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
  deliveredWeeks: 49,
  pricingGrid: { smallWeeklyPrice: 19, largeWeeklyPrice: 29.8 },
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

const rendre = (utilisateur, abonnement = ABONNEMENT) =>
  gabarit(contractService.prepareContractData(abonnement, utilisateur, '1'));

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

  it('met les chèques à l\'ordre de « Les Trois Parcelles »', () => {
    expect(html).toContain('Les chèques sont à libeller à l\'ordre de « Les Trois Parcelles ». Merci de noter le mois concerné par le');
    expect(html).not.toMatch(/ordre de « Aux P'tits Pois/);
  });

  it('laisse les échéances à la ferme, pas à l\'AMAP', () => {
    const texte = html.replace(/\s+/g, ' ');

    expect(texte).toContain('en une seule fois, si possible, le paiement unique permettant à la ferme des trois parcelles d\'alléger');
    expect(texte).toContain('Toutefois, le∙la paysan∙ne partenaire accepte des échéances');
    expect(texte).not.toContain('l\'AMAP accepte des échéances');
  });

  it('fait conserver le contrat par le paysan et le représentant de l\'AMAP', () => {
    expect(html).toContain('Votre contrat qui sera conservé par le∙la paysan∙ne partenaire et le.la représentant.e de l\'AMAP.');
  });

  it('signe la case du paysan au nom de la ferme', () => {
    const debut = html.indexOf('<div class="farmer-signature">');
    const caseDuPaysan = html.slice(debut, html.indexOf('</div>', debut)).replace(/\s+/g, ' ');

    expect(caseDuPaysan).toContain('<strong>Les Trois Parcelles / Simon Ronceray</strong>');
    expect(caseDuPaysan).toContain('14, rue du Château 45300 Yèvre-la-Ville');
    expect(caseDuPaysan).toContain('lestroisparcelles@gmail.com');
    expect(caseDuPaysan).toContain('Siret 815 169 974 000 12');
    expect(caseDuPaysan).not.toMatch(/Aux P'tits Pois|auxptitspois@gmail\.com/);
  });

  // Sans cette règle, le tableau « Si contrat partagé » se coupait entre deux pages.
  it('ne coupe aucun tableau entre deux pages', () => {
    expect(html).toMatch(/\n\s*table \{[^}]*break-inside: avoid;[^}]*\}/);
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

describe('Contrat — prix du panier', () => {
  const ESPACE = '\u00A0';
  const camille = { firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr' };

  it('imprime les prix de la grille d\'origine', () => {
    const html = rendre(camille);

    expect(html).toContain('petit panier / 19,00 €');
    expect(html).toContain('grand panier / 29,80 €');
  });

  it('imprime la grille rattachée au contrat, totaux compris', () => {
    const html = rendre(camille, {
      ...ABONNEMENT,
      price: 1029,
      pricingGrid: { smallWeeklyPrice: 21, largeWeeklyPrice: 32 },
    });

    expect(html).toContain('petit panier / 21,00 €');
    expect(html).toContain('grand panier / 32,00 €');
    expect(html).toContain(`1 chèque de 1${ESPACE}029,00${ESPACE}€`);
    expect(html).toContain(`1 chèque de 1${ESPACE}568,00${ESPACE}€`);
  });

  it('imprime le nombre de paniers du contrat, pas celui de la formule pleine', () => {
    const html = rendre(camille, { ...ABONNEMENT, price: 703, deliveredWeeks: 37 });

    expect(html).toContain('comporte 37 paniers livrés');
    expect(html).toContain(`1 chèque de 703,00${ESPACE}€`);
    expect(html).toContain(`1 chèque de 1${ESPACE}102,60${ESPACE}€`);
    expect(html).toMatch(/>37<\/td>/);
    expect(html).not.toMatch(/>49<\/td>/);
  });
});

describe('Contrat — permanences', () => {
  const camille = { firstName: 'Camille', lastName: 'Martin', email: 'camille@example.fr' };

  it('engage l\'annuel à quatre permanences, en lettres et en gras comme son PDF', () => {
    expect(rendre(camille)).toContain(
      'Effectuer <strong>quatre permanences</strong> les jours de la livraison pendant la saison'
    );
  });

  it('engage la découverte à une permanence, au singulier', () => {
    const html = rendre(camille, { ...ABONNEMENT, type: 'DISCOVERY' });

    expect(html).toContain(
      'Effectuer <strong>une permanence</strong> les jours de la livraison pendant la saison'
    );
  });
});
