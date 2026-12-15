/* Le journal et l'écran des courriels nomment les contrats d'une ferme
   « autres contrats », comme la carte de /compte : il n'y en a plus seulement deux. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = (relatif) => readFileSync(fileURLToPath(new URL(`../../${relatif}`, import.meta.url)), 'utf8');
const journal = source('src/app/admin/journal/page.js');
const courriels = source('src/app/admin/emails/page.js');

describe('Libellés des autres contrats', () => {
  it('au journal', () => {
    expect(journal).toContain("CREATE_EXTRA_CONTRACT_SEASON:      'Saison créée (autres contrats)'");
    expect(journal).toContain("UPDATE_EXTRA_CONTRACT_SEASON:      'Saison modifiée (autres contrats)'");
    expect(journal).toContain("ACCEPT_EXTRA_CONTRACT_ORDER:       'Commande acceptée (autres contrats)'");
    expect(journal).toContain("REJECT_EXTRA_CONTRACT_ORDER:       'Commande refusée (autres contrats)'");
    expect(journal).toContain("UPDATE_EXTRA_CONTRACT_PAYMENT:     'Règlement pointé (autres contrats)'");
    expect(journal).toContain("FAILED_EXTRA_CONTRACT_PAYMENT_REAUTH: 'Mot de passe refusé (règlement, autres contrats)'");
    expect(journal).toContain("ACCEPT_EXTRA_CONTRACT_REQUEST:     'Demande acceptée (autres contrats)'");
    expect(journal).toContain("REJECT_EXTRA_CONTRACT_REQUEST:     'Demande refusée (autres contrats)'");
    expect(journal).toContain("SIGN_EXTRA_CONTRACT_ORDER:         'Contrat signé (autres contrats)'");
    expect(journal).toContain("CANCEL_EXTRA_CONTRACT_ORDER:       'Contrat annulé (autres contrats)'");
    expect(journal).toContain("FAILED_EXTRA_CONTRACT_ORDER_REAUTH: 'Mot de passe refusé (annulation, autres contrats)'");
    expect(journal).toContain("REOPEN_EXTRA_CONTRACT_ORDER:       'Contrat renvoyé en correction (autres contrats)'");
    expect(journal).toContain("FAILED_EXTRA_CONTRACT_REOPEN_REAUTH: 'Mot de passe refusé (correction, autres contrats)'");
  });

  it('à l\'écran des courriels', () => {
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_ACCEPTED:    'Commande acceptée (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_REJECTED:    'Commande refusée (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_CANCELLED:   'Contrat annulé (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_REOPENED:    'Contrat à corriger (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_SEASON_OPENED:     'Saison ouverte (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_DELIVERY_NOTICE:   'Avis de livraison (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_PAYMENT_NOTICE:    'Avis de règlement (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_REQUEST_NOTICE:    'Nouvelle demande (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_REQUEST_IN_PROGRESS: 'Demande à l’étude (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_REQUEST_APPROVED:  'Demande acceptée (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_REQUEST_REJECTED:  'Demande refusée (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_SIGNED:      'Contrat validé (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_NOTICE:      'Contrat signé, avis à l’AMAP (autres contrats)'");
  });

  it('un libellé pour chaque action et chaque courriel du schéma', () => {
    const schema = readFileSync(fileURLToPath(new URL('../../../backend/prisma/schema.prisma', import.meta.url)), 'utf8');
    const valeurs = (nom) => schema.match(new RegExp(`enum ${nom} \\{([^}]*)\\}`))[1]
      .split('\n').map((ligne) => ligne.trim()).filter((ligne) => /^[A-Z_]+$/.test(ligne));

    for (const action of valeurs('AuditAction').filter((a) => a.includes('EXTRA_CONTRACT'))) expect(journal).toContain(`  ${action}:`);
    for (const kind of valeurs('EmailKind').filter((k) => k.includes('EXTRA_CONTRACT'))) expect(courriels).toContain(`  ${kind}:`);
  });

  it('sans plus aucune mention des seuls œufs et épicerie', () => {
    expect(journal).not.toContain('œufs, épicerie');
    expect(courriels).not.toContain('œufs, épicerie');
  });
});
