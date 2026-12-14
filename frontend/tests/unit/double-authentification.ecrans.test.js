/* Double authentification côté écrans : la connexion passe à l'étape du code
   quand l'API la demande, la carte de « Mon compte » n'apparaît qu'aux ADMIN
   (et à qui l'a encore active), et le journal nomme les nouvelles actions. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { carteDoubleAuthVisible, codeSaisi, fichierCodesSecours, formatSecret } from '../../src/lib/twoFactor.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Carte de « Mon compte »', () => {
  it.each([
    ['un ADMIN', { role: 'ADMIN', totpEnabledAt: null }, true],
    ['un adhérent', { role: 'MEMBER', totpEnabledAt: null }, false],
    ['un compte rétrogradé qui l\'a encore active', { role: 'MEMBER', totpEnabledAt: '2026-12-14T10:00:00Z' }, true],
    ['personne', null, false],
  ])('%s', (_cas, user, visible) => {
    expect(carteDoubleAuthVisible(user)).toBe(visible);
  });

  it('est posée sur la page, sous condition', () => {
    expect(lire('src/app/compte/page.js')).toContain('{carteDoubleAuthVisible(user) && ( <TwoFactorCard');
  });
});

describe('Saisie', () => {
  it('ne garde que six chiffres d\'un code collé', () => {
    expect(codeSaisi('123 456')).toBe('123456');
    expect(codeSaisi('12-34-56-78')).toBe('123456');
    expect(codeSaisi(undefined)).toBe('');
  });

  it('montre la clé par blocs de quatre', () => {
    expect(formatSecret('ABCDEFGHIJKLMN')).toBe('ABCD EFGH IJKL MN');
  });

  it('écrit les codes de secours un par ligne, avec le compte', () => {
    const texte = fichierCodesSecours(['AAAAA-BBBBB', 'CCCCC-DDDDD'], 'awa@example.org');

    expect(texte).toContain('Compte : awa@example.org');
    expect(texte).toContain('\nAAAAA-BBBBB\nCCCCC-DDDDD\n');
  });
});

describe('Connexion', () => {
  const page = lire('src/app/auth/login/page.js');

  it('passe à l\'étape du code quand l\'API la demande', () => {
    expect(page).toContain('if (data.data.totpRequired) {');
    expect(page).toContain('<TotpForm');
  });

  it('reprend au mot de passe quand l\'étape a expiré', () => {
    expect(page).toContain("if (err.code === 'TOTP_STEP_EXPIRED') { setEtapeCode(false);");
  });

  it('laisse le téléphone proposer le code reçu', () => {
    expect(lire('src/components/auth/TotpForm.js')).toContain("autoComplete={secours ? 'off' : 'one-time-code'}");
  });
});

describe('Journal', () => {
  const journal = lire('src/app/admin/journal/page.js');

  it.each(['FAILED_LOGIN', 'ADMIN_LOGIN', 'TOTP_ENABLED', 'TOTP_DISABLED', 'FAILED_TOTP', 'TOTP_RECOVERY_CODE_USED', 'TOTP_RESET_BY_ADMIN'])(
    'nomme %s',
    (action) => {
      expect(journal).toMatch(new RegExp(`${action}: +'`));
    },
  );
});

describe('Fiche utilisateur', () => {
  const fiche = lire('src/app/admin/utilisateurs/page.js');

  it('retire le second facteur d\'un autre compte, jamais du sien', () => {
    expect(fiche).toContain("Boolean(selected?.totpEnabledAt) && selected?.id !== moi?.id");
    expect(fiche).toContain('{totpRetirable && ( <button type="button" className="admin-btn-ghost" onClick={handleResetTotp} disabled={!password}>');
  });

  it('envoie le mot de passe de l\'admin', () => {
    expect(fiche).toContain('api.admin.users.resetTotp(user.id, motDePasse)');
    expect(lire('src/lib/api.js')).toContain("fetchAPI(`/admin/users/${userId}/totp`, { method: 'DELETE', body: { password }, requiresAuth: true, })");
  });
});
