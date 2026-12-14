/* La signature d'un autre contrat : la grille mène à la relecture du contrat
   rempli, dans un cadre isolé ; la case « J'ai lu le contrat et je l'accepte »
   précède le bouton qui engage à payer, et c'est la commande relue qui se
   signe. Chaque écran dit le contrat validé à la signature, avec la ferme. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const page = readFileSync(
  fileURLToPath(new URL('../../src/app/compte/contrats/[slug]/page.js', import.meta.url)),
  'utf8'
).replace(/\s+/g, ' ');

describe('Autre contrat, signature', () => {
  it('la grille mène à la relecture, qui seule porte le bouton d’engagement', () => {
    expect(page).toContain("{sending ? 'Préparation du contrat…' : 'Relire mon contrat'}");
    expect(page).toContain("{sending ? 'Signature en cours…' : 'M’engager à payer cette commande'}");
    expect(page.match(/M’engager à payer cette commande/g)).toHaveLength(1);
    expect(page).toContain('<form id={FORM_ID} onSubmit={preview} noValidate>');
    expect(page).not.toContain('Envoyer ma commande');
  });

  it('montre le contrat rempli dans un cadre sans script ni accès à la page', () => {
    expect(page).toContain('<iframe title="Aperçu de votre contrat" className="extra-order-preview" sandbox="" srcDoc={review.html} />');
  });

  it('demande la case avant de signer la commande relue, telle quelle', () => {
    expect(page).toContain("const AGREEMENT = 'J’ai lu le contrat et je l’accepte';");
    expect(page).toContain('if (!agreed) { setFeedback(UNCHECKED); return; }');
    expect(page).toContain('api.extraContracts.createOrder(slug, { ...review.order, signed: true })');
    expect(page.indexOf('<span>{AGREEMENT}</span>')).toBeLessThan(page.indexOf('onClick={sign}'));
  });

  it('remonte en haut de la page à la relecture et à la confirmation', () => {
    expect(page).toContain('setReview({ html: response.data.html, order }); window.scrollTo(0, 0);');
    expect(page).toContain('setSent(response.data); window.scrollTo(0, 0);');
  });

  it('dit le contrat validé à la signature, avec la ferme, sans plus d’acceptation par l’équipe', () => {
    expect(page).toContain('Vous relisez ensuite votre contrat rempli avant de le signer : il est validé à la signature, c’est votre contrat avec la ferme.');
    expect(page).toContain('<Panel eyebrow="Contrat validé" title="C’est signé."');
    expect(page).toContain('{standing} : c’est votre contrat avec la ferme, {terms} en {paymentTerms(order, order.season.chequePayee)}.');
    expect(page).not.toMatch(/au nom de la ferme|l’équipe l’accepte|C’est envoyé/);
  });
});
