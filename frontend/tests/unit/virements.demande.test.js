/* Virements choisis par l'adhérent : la demande propose chèque ou virement, ses
   textes suivent le moyen, la FAQ cite les deux, et l'équipe voit le règlement
   demandé, présélectionné quand elle garde le même moyen. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { requestedPayment } from '../../src/lib/payments.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Formulaire de demande', () => {
  const page = lire('src/app/demande-abonnement/page.js');

  it('fait choisir chèque ou virement, puis le nombre dit dans ce moyen', () => {
    expect(page).toContain("const MOYENS = { CHEQUE: 'Chèque', TRANSFER: 'Virement' };");
    expect(page).toContain('aria-pressed={formData.paymentMethod === value}');
    expect(page).toContain("TRANSFER: { 1: '1 virement — règlement intégral', 2: '2 virements — 2 mois d’intervalle', 4: '4 virements — 2 mois d’intervalle' },");
    expect(page).toContain('{parVirement ? displayedInstallments.transferText : displayedInstallments.text}');
  });

  it('exige le moyen et l\'envoie avec la demande', () => {
    expect(page).toContain("if (!formData.paymentMethod) newErrors.paymentMethod = 'Veuillez choisir un moyen de règlement';");
    expect(page).toContain('paymentType: formData.paymentType, paymentMethod: formData.paymentMethod, message: formData.message, street: address.street,');
    expect(page).toContain('paymentType: formData.paymentType, paymentMethod: formData.paymentMethod, message: formData.message };');
  });

  it('dit le compte de la ferme et le libellé pour un virement', () => {
    expect(page).toContain('Le règlement se fait après validation de votre demande, par virement sur le compte de la ferme Les Trois Parcelles. L’équipe vous communique ses coordonnées bancaires&nbsp;; votre numéro de contrat sert de libellé.');
    expect(page).toContain('Le règlement se fait après validation de votre demande, par chèque à l’ordre de «&nbsp;Les Trois Parcelles&nbsp;».');
  });

  it('annonce l\'étape du règlement selon le moyen, une fois la demande envoyée', () => {
    expect(page).toContain("{parVirement ? 'Vous mettez en place vos virements, avec votre numéro de contrat en libellé.' : 'Vous remettez votre règlement par chèque.'}");
  });
});

describe('FAQ', () => {
  const REPONSE = "Par chèque à l'ordre de « Les Trois Parcelles », la ferme partenaire, ou par virement sur son compte. Lors de la validation de votre abonnement, vous remettez vos chèques directement à l'équipe de l'AMAP au point de retrait ; pour un virement, l'équipe vous communique les coordonnées bancaires de la ferme, et votre numéro de contrat sert de libellé. Vous pouvez régler en 1, 2 ou 4 fois, à deux mois d'intervalle. Les modalités exactes vous seront précisées à la validation de votre contrat.";

  it.each(['src/app/faq/page.js', 'src/app/faq/layout.js'])('%s cite le chèque et le virement', (chemin) => {
    const source = lire(chemin);

    expect(source).toContain(REPONSE);
    expect(source).not.toMatch(/uniquement par chèque|mensuels ou trimestriels/);
  });
});

describe('Écrans de l\'équipe', () => {
  it('écrit la modalité demandée en clair', () => {
    expect(requestedPayment({ paymentType: '4', paymentMethod: 'TRANSFER' })).toBe('4 virements');
    expect(requestedPayment({ paymentType: '1', paymentMethod: 'CHEQUE' })).toBe('1 chèque');
  });

  it('montre le règlement demandé sur la demande', () => {
    const demandes = lire('src/app/admin/demandes-abonnements/page.js');

    expect(demandes).toContain('<dt className="def-label">Règlement demandé</dt> <dd className="def-value">{requestedPayment(request)}</dd>');
    expect(demandes).toContain('<span className="admin-field-label">Règlement demandé</span> <div className="admin-fact-value">{requestedPayment(selected)}</div>');
  });

  it('le montre sur la fiche tant que rien n\'est enregistré, et le présélectionne pour le même moyen', () => {
    const fiche = lire('src/app/admin/abonnements/page.js');
    const modale = lire('src/components/admin/ChequesModal.js');

    expect(fiche).toContain('{remiseAFaire && selected.request && ( <div className="def-row"> <dt className="def-label">Règlement demandé</dt>');
    expect(fiche).toContain("initialPaymentType={selected.request?.paymentMethod === reglementOuvert ? selected.request.paymentType : ''}");
    expect(modale).toContain('const [paymentType, setPaymentType] = useState(initialPaymentType);');
  });
});
