/* Un compte supprimé reste en base jusqu'à sa purge, quatre-vingt-dix jours
   plus tard. Pendant ce temps, la connexion ne doit rien laisser deviner de
   lui : ni qu'il a existé, ni si le mot de passe essayé était le bon. Un compte
   actif apprend s'il a accepté les CGU en vigueur. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { appeler } from '../helpers/expressFactice.js';
import { CGU_VERSION } from '../../src/config/cgu.js';

const { base } = vi.hoisted(() => ({ base: { adherente: null, cgu: [] } }));

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    user: {
      findUnique: async ({ where }) => {
        const cible = base.adherente;

        return cible && cible.email === where.email ? { ...cible } : null;
      },
    },
    cguAcceptance: {
      findUnique: async ({ where }) => (base.cgu.includes(where.userId_version.version) && where.userId_version.userId === base.adherente.id
        ? { id: 'acceptation-0001' }
        : null),
    },
  },
}));

const { login } = await import('../../src/controllers/auth.controller.js');

const REFUS = 'Email ou mot de passe incorrect.';
const MOT_DE_PASSE = 'Fenouil-2026!';
const HACHAGE = bcrypt.hashSync(MOT_DE_PASSE, 10);

const connexion = (body) => appeler(login, { body, ip: '203.0.113.10', get: () => undefined });

beforeEach(() => {
  base.adherente = {
    id: 'user-0001',
    email: 'camille@example.org',
    firstName: 'Camille',
    lastName: 'Renard',
    role: 'MEMBER',
    password: HACHAGE,
    emailVerified: true,
    deletedAt: null,
    tokenVersion: 1,
  };
  base.cgu = [];
});

describe('Un compte supprimé répond comme une adresse inconnue', () => {
  it('refuse le bon mot de passe avec le message d\'un mot de passe faux', async () => {
    base.adherente.deletedAt = new Date();

    const { statut, message, erreur } = await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE });

    expect(statut).toBe(401);
    expect(message).toBe(REFUS);
    expect(erreur.code).toBeUndefined();
  });

  it('refuse un mot de passe faux avec ce même message', async () => {
    base.adherente.deletedAt = new Date();

    const { statut, message } = await connexion({ email: 'camille@example.org', password: 'Persil-2025?' });

    expect(statut).toBe(401);
    expect(message).toBe(REFUS);
  });

  it('ne compare jamais à son vrai mot de passe', async () => {
    base.adherente.deletedAt = new Date();
    const comparaison = vi.spyOn(bcrypt, 'compare');

    await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE });

    expect(comparaison.mock.calls.map(([, hachage]) => hachage)).not.toContain(HACHAGE);
    comparaison.mockRestore();
  });

  it('répond comme pour une adresse qui n\'a jamais existé', async () => {
    const inconnue = await connexion({ email: 'inconnu@example.org', password: MOT_DE_PASSE });

    base.adherente.deletedAt = new Date();
    const supprimee = await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE });

    expect(supprimee.statut).toBe(inconnue.statut);
    expect(supprimee.message).toBe(inconnue.message);
  });
});

// Sans ce calcul, la réponse arriverait 200 ms plus tôt et dirait que l'adresse n'a pas de compte.
describe('Une adresse sans compte actif paie le même hachage qu\'un compte', () => {
  const hachagesCompares = async (email) => {
    const comparaison = vi.spyOn(bcrypt, 'compare');
    await connexion({ email, password: MOT_DE_PASSE });
    const hachages = comparaison.mock.calls.map(([, hachage]) => hachage);
    comparaison.mockRestore();

    return hachages;
  };

  it('compare à un hachage factice du coût en vigueur quand l\'adresse est inconnue', async () => {
    const hachages = await hachagesCompares('inconnu@example.org');

    expect(hachages).toHaveLength(1);
    expect(bcrypt.getRounds(hachages[0])).toBe(12);
  });

  it('fait de même pour un compte supprimé', async () => {
    base.adherente.deletedAt = new Date();

    const hachages = await hachagesCompares('camille@example.org');

    expect(hachages).toHaveLength(1);
    expect(bcrypt.getRounds(hachages[0])).toBe(12);
  });

  it('refuse un mot de passe qui n\'est pas une chaîne avant toute recherche', async () => {
    const { statut } = await connexion({ email: 'inconnu@example.org', password: 12345678 });

    expect(statut).toBe(400);
  });
});

describe('Un compte actif se connecte toujours', () => {
  it('accepte le bon mot de passe', async () => {
    const { statut, corps } = await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE });

    expect(statut).toBe(200);
    expect(corps.data.user.email).toBe('camille@example.org');
  });

  it('dit si le compte a accepté les CGU en vigueur, pas une version passée', async () => {
    base.cgu = ['0.9'];
    expect((await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE })).corps.data.user.cguAccepted).toBe(false);

    base.cgu = ['0.9', CGU_VERSION];
    expect((await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE })).corps.data.user.cguAccepted).toBe(true);
  });
});
