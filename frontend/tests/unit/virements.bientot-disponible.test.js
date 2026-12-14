/* Virement fermé aux adhérents : le bouton reste grisé, « bientôt disponible »,
   sur la demande d'abonnement comme sur la commande d'un contrat de ferme, et
   aucun chemin ne le présélectionne. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { TRANSFER_OPEN, openMethod } from '../../src/lib/payments.js';
import { readPrefill } from '../../src/lib/subscriptionCalendar.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Moyen proposé', () => {
  it('le virement est fermé', () => {
    expect(TRANSFER_OPEN).toBe(false);
  });

  it('un virement laisse le moyen à choisir, le chèque et le vide passent', () => {
    expect(openMethod('TRANSFER')).toBe('');
    expect(openMethod('CHEQUE')).toBe('CHEQUE');
    expect(openMethod('')).toBe('');
  });

  it('le lien de renouvellement d\'un payeur par virement garde la modalité, pas le moyen', () => {
    expect(readPrefill(new URLSearchParams('type=ANNUAL&size=LARGE&payment=4&method=TRANSFER'))).toEqual({
      type: 'ANNUAL', basketSize: 'LARGE', paymentType: '4', paymentMethod: '',
    });
  });
});

describe.each([
  ['Demande d\'abonnement', 'src/app/demande-abonnement/page.js'],
  ['Commande d\'un contrat de ferme', 'src/app/compte/contrats/[slug]/page.js'],
])('%s', (_, chemin) => {
  const page = lire(chemin);

  it('grise le bouton Virement et l\'annonce bientôt disponible', () => {
    expect(page).toContain("disabled={value === 'TRANSFER' && !TRANSFER_OPEN}");
    expect(page).toContain('{!TRANSFER_OPEN && <p className="subrequest-method-soon">Virement bientôt disponible</p>}');
  });
});

describe('Chemins qui présélectionnaient le virement', () => {
  it('la demande gardée pendant la connexion', () => {
    expect(lire('src/app/demande-abonnement/page.js'))
      .toContain("setFormData(prev => ({ ...prev, ...data, paymentMethod: openMethod(data.paymentMethod ?? '') }));");
  });

  it('la commande retirée pour être modifiée', () => {
    expect(lire('src/app/compte/contrats/[slug]/page.js')).toContain('setPaymentMethod(openMethod(order.paymentMethod));');
  });
});

describe('Style', () => {
  const css = lire('src/styles/public/subscription-request.css');

  it('le bouton grisé ne réagit plus au survol', () => {
    expect(css).toContain('.subrequest-method-btn:hover:not(:disabled) {');
    expect(css).toContain('.subrequest-method-btn:disabled { opacity: 0.6; cursor: not-allowed; }');
  });
});
