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
  });

  it('à l\'écran des courriels', () => {
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_ACCEPTED:    'Commande acceptée (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_ORDER_REJECTED:    'Commande refusée (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_DELIVERY_NOTICE:   'Avis de livraison (autres contrats)'");
    expect(courriels).toContain("EXTRA_CONTRACT_PAYMENT_NOTICE:    'Avis de règlement (autres contrats)'");
  });

  it('sans plus aucune mention des seuls œufs et épicerie', () => {
    expect(journal).not.toContain('œufs, épicerie');
    expect(courriels).not.toContain('œufs, épicerie');
  });
});
