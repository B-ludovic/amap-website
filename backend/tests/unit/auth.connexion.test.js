/* Un compte supprimé reste en base jusqu'à sa purge, quatre-vingt-dix jours
   plus tard. Pendant ce temps, la connexion ne doit rien laisser deviner de
   lui : ni qu'il a existé, ni si le mot de passe essayé était le bon. Un compte
   actif apprend s'il a accepté les CGU en vigueur. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { appeler } from '../helpers/expressFactice.js';
import { attendreQue } from '../helpers/attente.js';
import { CGU_VERSION } from '../../src/config/cgu.js';

const { base } = vi.hoisted(() => ({ base: { adherente: null, cgu: [], rehaussements: [] } }));

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    user: {
      findUnique: async ({ where }) => {
        const cible = base.adherente;

        return cible && cible.email === where.email ? { ...cible } : null;
      },
      updateMany: async (requete) => {
        base.rehaussements.push(requete);

        return { count: 1 };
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
const HACHAGE_COUT_12 = bcrypt.hashSync(MOT_DE_PASSE, 12);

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
  base.rehaussements = [];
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

// Sans ce calcul, un refus arriverait plus tôt pour une adresse sans compte, ou pour un hachage ancien.
describe('Tout refus coûte le travail d\'un hachage au coût en vigueur', () => {
  // bcrypt double son travail à chaque unité de coût : 2^coût par comparaison.
  const travailDuRefus = async (email, password = 'Persil-2025?') => {
    const comparaison = vi.spyOn(bcrypt, 'compare');
    const { statut } = await connexion({ email, password });
    const hachages = comparaison.mock.calls.map(([, hachage]) => hachage);
    comparaison.mockRestore();

    expect(statut).toBe(401);
    return hachages.reduce((total, hachage) => total + 2 ** bcrypt.getRounds(hachage), 0);
  };

  it('adresse inconnue', async () => {
    expect(await travailDuRefus('inconnu@example.org')).toBe(2 ** 12);
  });

  it('compte supprimé', async () => {
    base.adherente.deletedAt = new Date();

    expect(await travailDuRefus('camille@example.org', MOT_DE_PASSE)).toBe(2 ** 12);
  });

  it('compte haché au coût 10, complété aux coûts 10 et 11', async () => {
    expect(await travailDuRefus('camille@example.org')).toBe(2 ** 12);
  });

  it('compte haché au coût 12, sans complément', async () => {
    base.adherente.password = HACHAGE_COUT_12;

    expect(await travailDuRefus('camille@example.org')).toBe(2 ** 12);
  });

  it('refuse un mot de passe qui n\'est pas une chaîne avant toute recherche', async () => {
    const { statut } = await connexion({ email: 'inconnu@example.org', password: 12345678 });

    expect(statut).toBe(400);
  });
});

describe('Un hachage ancien passe au coût en vigueur à la connexion', () => {
  it('rehausse le hachage, seulement s\'il n\'a pas changé entre-temps', async () => {
    await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE });
    await attendreQue(() => base.rehaussements.length === 1, { intitule: 'le rehaussement' });

    const [{ where, data }] = base.rehaussements;
    expect(where).toEqual({ id: 'user-0001', password: HACHAGE });
    expect(bcrypt.getRounds(data.password)).toBe(12);
    expect(await bcrypt.compare(MOT_DE_PASSE, data.password)).toBe(true);
  });

  it('ne touche à rien sur un mot de passe faux, ni sur un hachage déjà au coût', async () => {
    await connexion({ email: 'camille@example.org', password: 'Persil-2025?' });
    base.adherente.password = HACHAGE_COUT_12;
    await connexion({ email: 'camille@example.org', password: MOT_DE_PASSE });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(base.rehaussements).toHaveLength(0);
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
