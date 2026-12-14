/* Secrets et codes de secours du second facteur : un secret retouché en base ne
   se déchiffre pas, une clé absente bloque tout au lieu de chiffrer à vide, et
   un code de secours se reconnaît quelle que soit la façon de le recopier. */

import { describe, it, expect, afterEach, vi } from 'vitest';

vi.mock('../../src/config/database.js', () => ({ prisma: {} }));

const {
  chiffrer,
  dechiffrer,
  empreinteCodeSecours,
  genererCodesSecours,
  nouveauSecret,
  pasDuCode,
} = await import('../../src/services/totp.service.js');

const CLE = process.env.TOTP_ENCRYPTION_KEY;

afterEach(() => {
  process.env.TOTP_ENCRYPTION_KEY = CLE;
});

describe('Chiffrement du secret', () => {
  it('se relit à l\'identique, et chiffre différemment à chaque fois', () => {
    const secret = nouveauSecret();

    expect(dechiffrer(chiffrer(secret))).toBe(secret);
    expect(chiffrer(secret)).not.toBe(chiffrer(secret));
  });

  it('refuse un paquet retouché', () => {
    const [iv, tag, chiffre] = chiffrer(nouveauSecret()).split('.');
    const retouche = Buffer.from(chiffre, 'base64url');
    retouche[0] ^= 1;

    expect(() => dechiffrer([iv, tag, retouche.toString('base64url')].join('.'))).toThrow();
  });

  it('refuse de chiffrer sans clé valide', () => {
    process.env.TOTP_ENCRYPTION_KEY = 'trop-courte';

    expect(() => chiffrer('secret')).toThrow(/TOTP_ENCRYPTION_KEY/);
  });

  it('ne relit pas avec une autre clé', () => {
    const paquet = chiffrer(nouveauSecret());
    process.env.TOTP_ENCRYPTION_KEY = 'f'.repeat(64);

    expect(() => dechiffrer(paquet)).toThrow();
  });
});

describe('Codes', () => {
  it('refuse ce qui n\'a pas six chiffres', () => {
    const secret = nouveauSecret();

    expect(pasDuCode(secret, '12345')).toBeNull();
    expect(pasDuCode(secret, 'abcdef')).toBeNull();
    expect(pasDuCode(secret, undefined)).toBeNull();
  });

  it('fabrique dix codes de secours distincts, lisibles sans ambiguïté', () => {
    const codes = genererCodesSecours();

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  });

  it('reconnaît un code de secours recopié en minuscules, sans tiret ou avec espaces', () => {
    const empreinte = empreinteCodeSecours('ABCDE-FGHJK');

    expect(empreinteCodeSecours('abcdefghjk')).toBe(empreinte);
    expect(empreinteCodeSecours(' abcde fghjk ')).toBe(empreinte);
    expect(empreinteCodeSecours('ABCDE-FGHJM')).not.toBe(empreinte);
  });
});
