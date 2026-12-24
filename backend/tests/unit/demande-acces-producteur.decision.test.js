/* L'admin approuve, refuse ou révoque une demande d'accès producteur. Rôle et
   rattachement se posent et se retirent ensemble ; chaque geste, réussi ou
   refusé, laisse sa ligne au journal ; chaque décision écrit à la personne. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base, journal, verrous, courriels, relais } = vi.hoisted(() => ({
  base: { comptes: [], demandes: [], fiches: [], panne: null },
  journal: [],
  verrous: [],
  courriels: [],
  relais: { enPanne: false },
}));

vi.mock('../../src/services/email.service.js', () => {
  const facteur = (message) => async (user, details) => {
    courriels.push({ message, to: user.email, prenom: user.firstName, ...details });
    return { success: !relais.enPanne };
  };
  return {
    default: {
      sendProducerAccessApproved: facteur('ouvert'),
      sendProducerAccessRejected: facteur('refusé'),
      sendProducerAccessRevoked: facteur('retiré'),
    },
  };
});

const BON_MOT_DE_PASSE = 'mot-de-passe-de-la-session';

vi.mock('../../src/services/audit.service.js', () => ({
  logAudit: async (_req, action, severite, cible, details, code) => {
    journal.push({ action, severite, cible, details, code });
  },
}));

vi.mock('../../src/services/reauth.service.js', async () => {
  const { HttpForbiddenError } = await import('../../src/utils/httpErrors.js');
  return {
    confirmPassword: async (_req, password, { refus }) => {
      if (password === BON_MOT_DE_PASSE) return;
      journal.push({ action: 'FAILED_ACCOUNT_REAUTH' });
      throw new HttpForbiddenError(`Mot de passe incorrect : ${refus}`);
    },
  };
});

const compteDe = (id) => base.comptes.find((c) => c.id === id);
const demandeDe = (id) => base.demandes.find((d) => d.id === id);

vi.mock('../../src/config/database.js', () => {
  const prisma = {
    $transaction: async (travail) => {
      if (base.panne) throw base.panne;
      return travail(prisma);
    },
    $queryRaw: async (morceaux, ...valeurs) => {
      verrous.push({ table: morceaux.join('?').match(/FROM "(\w+)"/)[1], id: valeurs[0] });
      return [];
    },
    user: {
      findUnique: async ({ where }) => {
        const compte = compteDe(where.id);
        return compte ? { ...compte } : null;
      },
      update: async ({ where, data }) => {
        const compte = compteDe(where.id);
        const { tokenVersion, ...champs } = data;
        return Object.assign(compte, champs, tokenVersion ? { tokenVersion: compte.tokenVersion + tokenVersion.increment } : {});
      },
    },
    producerAccessRequest: {
      findUnique: async ({ where }) => {
        const demande = demandeDe(where.id);
        if (!demande) return null;
        const { email, firstName, deletedAt } = compteDe(demande.userId);
        return { ...demande, user: { email, firstName, deletedAt } };
      },
      findFirst: async ({ where, orderBy }) => {
        const trouvees = base.demandes.filter((d) => d.userId === where.userId && (!where.status || d.status === where.status));
        if (orderBy?.createdAt === 'desc') trouvees.sort((a, b) => b.createdAt - a.createdAt);
        return trouvees[0] ?? null;
      },
      findMany: async ({ where }) => base.demandes
        .filter((d) => !where.status || d.status === where.status)
        .map((d) => ({ ...d, user: { ...compteDe(d.userId) } })),
      count: async ({ where }) => base.demandes.filter((d) => !where.status || d.status === where.status).length,
      update: async ({ where, data }) => Object.assign(demandeDe(where.id), data),
      create: async ({ data }) => {
        const demande = { id: `demande-${base.demandes.length + 1}`, ...data };
        base.demandes.push(demande);
        return { id: demande.id };
      },
    },
    producer: {
      findUnique: async ({ where }) => {
        if (!where.id) throw new Error('Prisma refuse une recherche sans identifiant');
        return base.fiches.find((f) => f.id === where.id) ?? null;
      },
      findMany: async ({ where }) => base.fiches.filter((f) => where.id.in.includes(f.id)),
    },
  };

  return { prisma };
});

const {
  getAllAccessRequests,
  approveAccessRequest,
  rejectAccessRequest,
  revokeAccessRequest,
  reassignAccessRequest,
  restoreAccessRequest,
  reopenAccessRequest,
} = await import('../../src/controllers/producer-access-requests.controller.js');

const admin = { id: 'admin-0001', email: 'claire@example.org', role: 'ADMIN' };
const membre = { id: 'user-0001', firstName: 'Camille', email: 'camille@example.org', role: 'MEMBER', producerId: null, deletedAt: null, tokenVersion: 1 };
const fiche = { id: 'ferme-0001', name: 'La Ferme des Lilas', isExample: false, isActive: true };

const geste = (controleur, body, id = 'demande-1', query = {}) => appeler(controleur, {
  params: { id },
  body,
  query,
  user: admin,
  ip: '203.0.113.10',
});

const approuver = (body = { producerId: fiche.id, password: BON_MOT_DE_PASSE }, id) => geste(approveAccessRequest, body, id);
const refuser = (body = {}, id) => geste(rejectAccessRequest, body, id);
const revoquer = (body = { password: BON_MOT_DE_PASSE }, id) => geste(revokeAccessRequest, body, id);
const changerDeFiche = (body = { producerId: 'ferme-bonne', password: BON_MOT_DE_PASSE }, id) => geste(reassignAccessRequest, body, id);
const retablir = (body = { password: BON_MOT_DE_PASSE }, id) => geste(restoreAccessRequest, body, id);
const rouvrir = (body = { password: BON_MOT_DE_PASSE }, id) => geste(reopenAccessRequest, body, id);

const cible = { type: 'PRODUCER_ACCESS_REQUEST', id: 'demande-1', label: membre.email };
const echec = (action, severite, motif) => ({ action, severite, cible, details: { motif }, code: motif });
const refusAdmin = (nomDuGeste, severite, motif) => ({
  action: 'FAILED_PRODUCER_ADMIN_WRITE',
  severite,
  cible,
  details: { motif, geste: nomDuGeste },
  code: motif,
});
const ilYA = (jours) => new Date(Date.now() - jours * 24 * 60 * 60 * 1000);

beforeEach(() => {
  base.comptes = [{ ...membre }];
  base.demandes = [{ id: 'demande-1', userId: membre.id, status: 'PENDING', farmClaim: 'Les Lilas' }];
  base.fiches = [
    { ...fiche },
    { id: 'ferme-exemple', name: 'Ferme d\'exemple', isExample: true, isActive: true },
    { id: 'ferme-inactive', name: 'Ancienne ferme', isExample: false, isActive: false },
  ];
  base.panne = null;
  journal.length = 0;
  verrous.length = 0;
  courriels.length = 0;
  relais.enPanne = false;
});

describe('Approuver une demande d\'accès', () => {
  it('pose rôle et rattachement ensemble, coupe la session, et le consigne', async () => {
    const { statut } = await approuver({ producerId: fiche.id, adminNotes: 'Vu au marché', password: BON_MOT_DE_PASSE });

    expect(statut).toBe(200);
    expect(compteDe(membre.id)).toMatchObject({ role: 'PRODUCER', producerId: fiche.id, tokenVersion: 2 });
    expect(demandeDe('demande-1')).toMatchObject({
      status: 'APPROVED',
      previousRole: 'MEMBER',
      producerId: fiche.id,
      adminNotes: 'Vu au marché',
      processedBy: admin.id,
      processedAt: expect.any(Date),
    });
    expect(verrous).toEqual([
      { table: 'User', id: membre.id },
      { table: 'ProducerAccessRequest', id: 'demande-1' },
      { table: 'Producer', id: fiche.id },
    ]);
    expect(journal).toEqual([{
      action: 'APPROVE_PRODUCER_ACCESS_REQUEST',
      severite: 'CRITICAL',
      cible,
      details: { userId: membre.id, producerId: fiche.id, previousRole: 'MEMBER' },
      code: undefined,
    }]);
  });

  it.each([
    ['une demande déjà traitée', () => { demandeDe('demande-1').status = 'REJECTED'; }, fiche.id, 409, 'DEMANDE_DEJA_TRAITEE'],
    ['un compte supprimé', () => { compteDe(membre.id).deletedAt = new Date(); }, fiche.id, 409, 'COMPTE_SUPPRIME'],
    ['un compte devenu admin', () => { compteDe(membre.id).role = 'ADMIN'; }, fiche.id, 409, 'COMPTE_ADMIN'],
    ['un compte déjà rattaché', () => { compteDe(membre.id).producerId = 'ferme-0002'; }, fiche.id, 409, 'DEJA_RATTACHE'],
    ['une fiche inconnue', () => {}, 'ferme-inconnue', 404, 'FICHE_INTROUVABLE'],
    ['une fiche d\'exemple', () => {}, 'ferme-exemple', 400, 'FICHE_EXEMPLE'],
    ['une fiche désactivée', () => {}, 'ferme-inactive', 409, 'FICHE_INACTIVE'],
  ])('refuse %s, et le consigne', async (_cas, preparer, producerId, statutAttendu, motif) => {
    preparer();
    const avant = { ...compteDe(membre.id) };
    const statutAvant = demandeDe('demande-1').status;

    const { statut } = await approuver({ producerId, password: BON_MOT_DE_PASSE });

    expect(statut).toBe(statutAttendu);
    expect(compteDe(membre.id)).toEqual(avant);
    expect(demandeDe('demande-1').status).toBe(statutAvant);
    expect(journal).toEqual([echec('FAILED_PRODUCER_ACCESS_APPROVAL', 'CRITICAL', motif)]);
  });

  it('refuse sans fiche choisie, avant de demander le mot de passe', async () => {
    const { statut } = await approuver({ password: BON_MOT_DE_PASSE });

    expect(statut).toBe(400);
    expect(compteDe(membre.id).role).toBe('MEMBER');
    expect(journal).toEqual([echec('FAILED_PRODUCER_ACCESS_APPROVAL', 'CRITICAL', 'VALIDATION')]);
  });

  it('refuse une demande introuvable, et le consigne', async () => {
    const { statut } = await approuver(undefined, 'demande-inconnue');

    expect(statut).toBe(404);
    expect(journal).toEqual([{
      ...echec('FAILED_PRODUCER_ACCESS_APPROVAL', 'CRITICAL', 'DEMANDE_INTROUVABLE'),
      cible: { type: 'PRODUCER_ACCESS_REQUEST', id: 'demande-inconnue', label: undefined },
    }]);
  });

  it('redemande le mot de passe de la session', async () => {
    const { statut } = await approuver({ producerId: fiche.id, password: 'une-faute-de-frappe' });

    expect(statut).toBe(403);
    expect(compteDe(membre.id).role).toBe('MEMBER');
    expect(demandeDe('demande-1').status).toBe('PENDING');
    expect(journal).toEqual([{ action: 'FAILED_ACCOUNT_REAUTH' }]);
  });

  it('consigne une panne de base et la laisse remonter', async () => {
    base.panne = new Error('connexion perdue');

    const { erreur } = await approuver();

    expect(erreur.message).toBe('connexion perdue');
    expect(journal).toEqual([echec('FAILED_PRODUCER_ACCESS_APPROVAL', 'CRITICAL', 'ERREUR_TECHNIQUE')]);
  });
});

describe('Refuser une demande d\'accès', () => {
  it('clôt la demande sans toucher au compte, et le consigne', async () => {
    const { statut } = await refuser({ adminNotes: 'Ferme inconnue de l\'association' });

    expect(statut).toBe(200);
    expect(compteDe(membre.id)).toMatchObject({ role: 'MEMBER', producerId: null, tokenVersion: 1 });
    expect(demandeDe('demande-1')).toMatchObject({
      status: 'REJECTED',
      adminNotes: 'Ferme inconnue de l\'association',
      processedBy: admin.id,
      processedAt: expect.any(Date),
    });
    expect(journal).toEqual([{
      action: 'REJECT_PRODUCER_ACCESS_REQUEST',
      severite: 'IMPORTANT',
      cible,
      details: { userId: membre.id },
      code: undefined,
    }]);
  });

  it('refuse une demande déjà traitée', async () => {
    demandeDe('demande-1').status = 'APPROVED';

    const { statut } = await refuser();

    expect(statut).toBe(409);
    expect(demandeDe('demande-1').status).toBe('APPROVED');
    expect(journal).toEqual([echec('FAILED_PRODUCER_ACCESS_REJECTION', 'IMPORTANT', 'DEMANDE_DEJA_TRAITEE')]);
  });

  it('refuse des notes trop longues', async () => {
    const { statut } = await refuser({ adminNotes: 'x'.repeat(2001) });

    expect(statut).toBe(400);
    expect(demandeDe('demande-1').status).toBe('PENDING');
    expect(journal).toEqual([echec('FAILED_PRODUCER_ACCESS_REJECTION', 'IMPORTANT', 'VALIDATION')]);
  });
});

describe('Révoquer un accès producteur', () => {
  beforeEach(() => {
    Object.assign(compteDe(membre.id), { role: 'PRODUCER', producerId: fiche.id, tokenVersion: 5 });
    Object.assign(demandeDe('demande-1'), { status: 'APPROVED', previousRole: 'VOLUNTEER', producerId: fiche.id });
  });

  it('rend le rôle d\'avant, détache la ferme, coupe la session, et le consigne', async () => {
    const { statut } = await revoquer();

    expect(statut).toBe(200);
    expect(compteDe(membre.id)).toMatchObject({ role: 'VOLUNTEER', producerId: null, tokenVersion: 6 });
    expect(demandeDe('demande-1')).toMatchObject({ status: 'REVOKED', revokedBy: admin.id, revokedAt: expect.any(Date) });
    expect(journal).toEqual([{
      action: 'REVOKE_PRODUCER_ACCESS',
      severite: 'CRITICAL',
      cible,
      details: { userId: membre.id, producerId: fiche.id, restoredRole: 'VOLUNTEER' },
      code: undefined,
    }]);
  });

  it('refuse un accès qui n\'est pas actif', async () => {
    demandeDe('demande-1').status = 'PENDING';

    const { statut } = await revoquer();

    expect(statut).toBe(409);
    expect(compteDe(membre.id)).toMatchObject({ role: 'PRODUCER', producerId: fiche.id });
    expect(journal).toEqual([echec('FAILED_PRODUCER_ACCESS_REVOCATION', 'CRITICAL', 'ACCES_NON_ACTIF')]);
  });

  it('redemande le mot de passe de la session', async () => {
    const { statut } = await revoquer({ password: 'une-faute-de-frappe' });

    expect(statut).toBe(403);
    expect(compteDe(membre.id)).toMatchObject({ role: 'PRODUCER', producerId: fiche.id });
    expect(journal).toEqual([{ action: 'FAILED_ACCOUNT_REAUTH' }]);
  });
});

describe('Changer la fiche d\'un accès producteur', () => {
  const refusChangement = (motif) => refusAdmin('REASSIGN_PRODUCER_ACCESS', 'CRITICAL', motif);

  beforeEach(() => {
    base.fiches.push({ id: 'ferme-bonne', name: 'La Ferme du Moulin', isExample: false, isActive: true });
    Object.assign(compteDe(membre.id), { role: 'PRODUCER', producerId: fiche.id, tokenVersion: 5 });
    Object.assign(demandeDe('demande-1'), {
      status: 'APPROVED',
      previousRole: 'VOLUNTEER',
      producerId: fiche.id,
      adminNotes: 'Vu au marché',
      processedAt: new Date('2026-11-02T10:00:00Z'),
    });
  });

  it('déplace le rattachement sans retirer le rôle, coupe la session, et le consigne', async () => {
    const { statut } = await changerDeFiche();

    expect(statut).toBe(200);
    expect(compteDe(membre.id)).toMatchObject({ role: 'PRODUCER', producerId: 'ferme-bonne', tokenVersion: 6 });
    expect(demandeDe('demande-1')).toMatchObject({ status: 'REVOKED', revokedBy: admin.id, revokedAt: expect.any(Date) });
    expect(demandeDe('demande-2')).toEqual({
      id: 'demande-2',
      userId: membre.id,
      farmClaim: 'Les Lilas',
      status: 'APPROVED',
      previousRole: 'VOLUNTEER',
      producerId: 'ferme-bonne',
      adminNotes: 'Vu au marché',
      processedAt: demandeDe('demande-1').revokedAt,
      processedBy: admin.id,
    });
    expect(verrous).toEqual([
      { table: 'User', id: membre.id },
      { table: 'ProducerAccessRequest', id: 'demande-1' },
      { table: 'Producer', id: 'ferme-bonne' },
    ]);
    expect(journal).toEqual([
      {
        action: 'REVOKE_PRODUCER_ACCESS',
        severite: 'CRITICAL',
        cible,
        details: { userId: membre.id, producerId: fiche.id, cause: 'REASSIGN_PRODUCER_ACCESS', replacedBy: 'demande-2' },
        code: undefined,
      },
      {
        action: 'APPROVE_PRODUCER_ACCESS_REQUEST',
        severite: 'CRITICAL',
        cible: { ...cible, id: 'demande-2' },
        details: { userId: membre.id, producerId: 'ferme-bonne', previousRole: 'VOLUNTEER', cause: 'REASSIGN_PRODUCER_ACCESS', replaces: 'demande-1' },
        code: undefined,
      },
    ]);
  });

  it('remplace les notes quand l\'admin en donne de nouvelles', async () => {
    await changerDeFiche({ producerId: 'ferme-bonne', adminNotes: 'Erreur de fiche', password: BON_MOT_DE_PASSE });

    expect(demandeDe('demande-2').adminNotes).toBe('Erreur de fiche');
    expect(demandeDe('demande-1').adminNotes).toBe('Vu au marché');
  });

  it.each([
    ['un accès qui n\'est pas actif', () => { demandeDe('demande-1').status = 'REVOKED'; }, 'ferme-bonne', 409, 'ACCES_NON_ACTIF'],
    ['un compte qui n\'est plus producteur', () => { Object.assign(compteDe(membre.id), { role: 'MEMBER', producerId: null }); }, 'ferme-bonne', 409, 'ACCES_NON_ACTIF'],
    ['la fiche déjà rattachée', () => {}, fiche.id, 409, 'MEME_FICHE'],
    ['une fiche inconnue', () => {}, 'ferme-inconnue', 404, 'FICHE_INTROUVABLE'],
    ['une fiche d\'exemple', () => {}, 'ferme-exemple', 400, 'FICHE_EXEMPLE'],
    ['une fiche désactivée', () => {}, 'ferme-inactive', 409, 'FICHE_INACTIVE'],
  ])('refuse %s, sans rien écrire, et le consigne', async (_cas, preparer, producerId, statutAttendu, motif) => {
    preparer();
    const avant = { ...compteDe(membre.id) };
    const statutAvant = demandeDe('demande-1').status;

    const { statut } = await changerDeFiche({ producerId, password: BON_MOT_DE_PASSE });

    expect(statut).toBe(statutAttendu);
    expect(compteDe(membre.id)).toEqual(avant);
    expect(demandeDe('demande-1').status).toBe(statutAvant);
    expect(base.demandes).toHaveLength(1);
    expect(journal).toEqual([refusChangement(motif)]);
  });

  it('refuse sans fiche choisie, avant de demander le mot de passe', async () => {
    const { statut } = await changerDeFiche({ password: BON_MOT_DE_PASSE });

    expect(statut).toBe(400);
    expect(compteDe(membre.id).producerId).toBe(fiche.id);
    expect(journal).toEqual([refusChangement('VALIDATION')]);
  });

  it('redemande le mot de passe de la session', async () => {
    const { statut } = await changerDeFiche({ producerId: 'ferme-bonne', password: 'une-faute-de-frappe' });

    expect(statut).toBe(403);
    expect(compteDe(membre.id)).toMatchObject({ role: 'PRODUCER', producerId: fiche.id, tokenVersion: 5 });
    expect(base.demandes).toHaveLength(1);
    expect(journal).toEqual([{ action: 'FAILED_ACCOUNT_REAUTH' }]);
  });

  it('consigne une panne de base et la laisse remonter', async () => {
    base.panne = new Error('connexion perdue');

    const { erreur } = await changerDeFiche();

    expect(erreur.message).toBe('connexion perdue');
    expect(journal).toEqual([refusChangement('ERREUR_TECHNIQUE')]);
  });
});

describe('Rétablir un accès révoqué par erreur', () => {
  const refusRetablir = (motif) => refusAdmin('RESTORE_PRODUCER_ACCESS', 'CRITICAL', motif);

  beforeEach(() => {
    Object.assign(compteDe(membre.id), { role: 'VOLUNTEER', producerId: null, tokenVersion: 6 });
    Object.assign(demandeDe('demande-1'), {
      status: 'REVOKED',
      previousRole: 'VOLUNTEER',
      producerId: fiche.id,
      createdAt: ilYA(20),
      revokedAt: ilYA(2),
      revokedBy: admin.id,
    });
  });

  it('rend rôle et rattachement à la même fiche, sans délai, coupe la session, et le consigne', async () => {
    const { statut } = await retablir();

    expect(statut).toBe(200);
    expect(compteDe(membre.id)).toMatchObject({ role: 'PRODUCER', producerId: fiche.id, tokenVersion: 7 });
    expect(demandeDe('demande-1')).toMatchObject({ status: 'APPROVED', previousRole: 'VOLUNTEER', revokedAt: null, revokedBy: null });
    expect(verrous).toEqual([
      { table: 'User', id: membre.id },
      { table: 'ProducerAccessRequest', id: 'demande-1' },
      { table: 'Producer', id: fiche.id },
    ]);
    expect(journal).toEqual([{
      action: 'RESTORE_PRODUCER_ACCESS',
      severite: 'CRITICAL',
      cible,
      details: { userId: membre.id, producerId: fiche.id, previousRole: 'VOLUNTEER' },
      code: undefined,
    }]);
  });

  it('retient le rôle du compte au moment du rétablissement, pour la prochaine révocation', async () => {
    compteDe(membre.id).role = 'MEMBER';

    await retablir();

    expect(demandeDe('demande-1').previousRole).toBe('MEMBER');
  });

  it.each([
    ['une demande qui n\'est pas révoquée', () => { demandeDe('demande-1').status = 'REJECTED'; }, 409, 'DEMANDE_NON_REVOQUEE'],
    ['une révocation de plus de trente jours', () => { demandeDe('demande-1').revokedAt = ilYA(31); }, 409, 'DELAI_DEPASSE'],
    ['une demande dépassée par une plus récente', () => {
      base.demandes.push({ id: 'demande-2', userId: membre.id, status: 'APPROVED', producerId: 'ferme-0002', createdAt: ilYA(2) });
    }, 409, 'DEMANDE_PLUS_RECENTE'],
    ['un compte supprimé', () => { compteDe(membre.id).deletedAt = new Date(); }, 409, 'COMPTE_SUPPRIME'],
    ['un compte rattaché ailleurs', () => { Object.assign(compteDe(membre.id), { role: 'PRODUCER', producerId: 'ferme-0002' }); }, 409, 'DEJA_RATTACHE'],
    ['une fiche supprimée depuis', () => { base.fiches = base.fiches.filter((f) => f.id !== fiche.id); }, 404, 'FICHE_INTROUVABLE'],
    ['une fiche désactivée depuis', () => { base.fiches.find((f) => f.id === fiche.id).isActive = false; }, 409, 'FICHE_INACTIVE'],
  ])('refuse %s, sans rien écrire, et le consigne', async (_cas, preparer, statutAttendu, motif) => {
    preparer();
    const avant = { ...compteDe(membre.id) };

    const { statut } = await retablir();

    expect(statut).toBe(statutAttendu);
    expect(compteDe(membre.id)).toEqual(avant);
    expect(demandeDe('demande-1').revokedBy).toBe(admin.id);
    expect(journal).toEqual([refusRetablir(motif)]);
  });

  it('redemande le mot de passe de la session', async () => {
    const { statut } = await retablir({ password: 'une-faute-de-frappe' });

    expect(statut).toBe(403);
    expect(compteDe(membre.id)).toMatchObject({ role: 'VOLUNTEER', producerId: null });
    expect(demandeDe('demande-1').status).toBe('REVOKED');
    expect(journal).toEqual([{ action: 'FAILED_ACCOUNT_REAUTH' }]);
  });
});

describe('Rouvrir une demande refusée par erreur', () => {
  const refusRouvrir = (motif) => refusAdmin('REOPEN_PRODUCER_ACCESS_REQUEST', 'IMPORTANT', motif);

  beforeEach(() => {
    Object.assign(demandeDe('demande-1'), {
      status: 'REJECTED',
      adminNotes: 'Ferme inconnue',
      createdAt: ilYA(10),
      processedAt: ilYA(3),
      processedBy: admin.id,
    });
  });

  it('remet la demande dans la file sans toucher au compte, et le consigne', async () => {
    const { statut } = await rouvrir();

    expect(statut).toBe(200);
    expect(demandeDe('demande-1')).toMatchObject({ status: 'PENDING', processedAt: null, processedBy: null, adminNotes: 'Ferme inconnue' });
    expect(compteDe(membre.id)).toEqual(membre);
    expect(verrous).toEqual([
      { table: 'User', id: membre.id },
      { table: 'ProducerAccessRequest', id: 'demande-1' },
    ]);
    expect(journal).toEqual([{
      action: 'REOPEN_PRODUCER_ACCESS_REQUEST',
      severite: 'IMPORTANT',
      cible,
      details: { userId: membre.id },
      code: undefined,
    }]);
  });

  it.each([
    ['une demande qui n\'est pas refusée', () => { demandeDe('demande-1').status = 'REVOKED'; }, 'DEMANDE_NON_REFUSEE'],
    ['un refus de plus de trente jours', () => { demandeDe('demande-1').processedAt = ilYA(31); }, 'DELAI_DEPASSE'],
    ['une demande dépassée par une plus récente', () => {
      base.demandes.push({ id: 'demande-2', userId: membre.id, status: 'PENDING', createdAt: ilYA(1) });
    }, 'DEMANDE_PLUS_RECENTE'],
    ['un compte supprimé', () => { compteDe(membre.id).deletedAt = new Date(); }, 'COMPTE_SUPPRIME'],
  ])('refuse %s, sans rien écrire, et le consigne', async (_cas, preparer, motif) => {
    preparer();
    const statutAvant = demandeDe('demande-1').status;

    const { statut } = await rouvrir();

    expect(statut).toBe(409);
    expect(demandeDe('demande-1')).toMatchObject({ status: statutAvant, processedBy: admin.id });
    expect(journal).toEqual([refusRouvrir(motif)]);
  });

  it('redemande le mot de passe de la session', async () => {
    const { statut } = await rouvrir({ password: 'une-faute-de-frappe' });

    expect(statut).toBe(403);
    expect(demandeDe('demande-1').status).toBe('REJECTED');
    expect(journal).toEqual([{ action: 'FAILED_ACCOUNT_REAUTH' }]);
  });
});

describe('Écrire à la personne', () => {
  const JOUR = 24 * 60 * 60 * 1000;
  const destinataire = { to: membre.email, prenom: 'Camille' };

  const enAttente = () => {};
  const accorde = () => {
    Object.assign(compteDe(membre.id), { role: 'PRODUCER', producerId: fiche.id });
    Object.assign(demandeDe('demande-1'), { status: 'APPROVED', previousRole: 'MEMBER', producerId: fiche.id });
  };
  const retire = () => Object.assign(demandeDe('demande-1'), {
    status: 'REVOKED', previousRole: 'MEMBER', producerId: fiche.id, createdAt: ilYA(20), revokedAt: ilYA(2), revokedBy: admin.id,
  });
  const refuse = () => Object.assign(demandeDe('demande-1'), { status: 'REJECTED', createdAt: ilYA(10), processedAt: ilYA(3) });

  beforeEach(() => {
    base.fiches.push({ id: 'ferme-bonne', name: 'La Ferme du Moulin', isExample: false, isActive: true });
  });

  it('accord : l\'espace de la ferme choisie est ouvert', async () => {
    const { corps } = await approuver();

    expect(courriels).toEqual([{ message: 'ouvert', ...destinataire, requestId: 'demande-1', farmName: fiche.name }]);
    expect(corps).toEqual({ success: true, message: 'Accès producteur accordé.', notified: true });
  });

  it('refus : la date de la prochaine demande, trente jours après, et rien des notes internes', async () => {
    const { corps } = await refuser({ adminNotes: 'Ferme inconnue' });

    expect(courriels).toEqual([{
      message: 'refusé', ...destinataire, requestId: 'demande-1',
      nextRequestAt: new Date(demandeDe('demande-1').processedAt.getTime() + 30 * JOUR),
    }]);
    expect(corps).toEqual({ success: true, message: 'Demande refusée.', notified: true });
  });

  it('refus d\'un compte supprimé : rien ne part', async () => {
    compteDe(membre.id).deletedAt = new Date();

    const { statut, corps } = await refuser();

    expect(statut).toBe(200);
    expect(courriels).toEqual([]);
    expect(corps).toEqual({ success: true, message: 'Demande refusée.', notified: false });
  });

  it('retrait : la ferme perdue et la date de la prochaine demande', async () => {
    accorde();

    const { corps } = await revoquer();

    expect(courriels).toEqual([{
      message: 'retiré', ...destinataire, requestId: 'demande-1', farmName: fiche.name,
      nextRequestAt: new Date(demandeDe('demande-1').revokedAt.getTime() + 30 * JOUR),
    }]);
    expect(corps).toEqual({ success: true, message: 'Accès producteur retiré.', notified: true });
  });

  it('retrait d\'un compte producteur sans fiche : le message part sans nom de ferme', async () => {
    accorde();
    compteDe(membre.id).producerId = null;

    await revoquer();

    expect(courriels).toMatchObject([{ message: 'retiré', farmName: null }]);
  });

  it('changement de fiche : un seul message, celui de la nouvelle ferme', async () => {
    accorde();

    const { corps } = await changerDeFiche();

    expect(courriels).toEqual([{ message: 'ouvert', ...destinataire, requestId: 'demande-2', farmName: 'La Ferme du Moulin' }]);
    expect(corps).toEqual({ success: true, message: 'Le compte est rattaché à la nouvelle fiche.', notified: true });
  });

  it('rétablissement : l\'espace de la ferme rendue est ouvert', async () => {
    retire();

    const { corps } = await retablir();

    expect(courriels).toEqual([{ message: 'ouvert', ...destinataire, requestId: 'demande-1', farmName: fiche.name }]);
    expect(corps).toEqual({ success: true, message: 'Accès producteur rétabli.', notified: true });
  });

  it('demande rouverte : rien ne part, une décision suivra', async () => {
    refuse();

    expect((await rouvrir()).statut).toBe(200);
    expect(courriels).toEqual([]);
  });

  it.each([
    ['accord', enAttente, approuver, 'Accès producteur accordé'],
    ['refus', enAttente, refuser, 'Demande refusée'],
    ['retrait', accorde, revoquer, 'Accès producteur retiré'],
    ['changement de fiche', accorde, changerDeFiche, 'Le compte est rattaché à la nouvelle fiche'],
    ['rétablissement', retire, retablir, 'Accès producteur rétabli'],
  ])('%s : un relais en panne n\'annule pas le geste, et l\'admin le sait', async (_cas, preparer, agir, debut) => {
    preparer();
    relais.enPanne = true;

    const { statut, corps } = await agir();

    expect(statut).toBe(200);
    expect(corps).toEqual({
      success: true,
      message: `${debut}, mais l'email n'a pas pu partir : prévenez la personne autrement.`,
      notified: false,
    });
  });

  it.each([
    ['accord', () => { demandeDe('demande-1').status = 'REJECTED'; }, approuver],
    ['refus', () => { demandeDe('demande-1').status = 'APPROVED'; }, refuser],
    ['retrait', enAttente, revoquer],
    ['changement de fiche', enAttente, changerDeFiche],
    ['rétablissement', enAttente, retablir],
  ])('%s refusé par le serveur : rien ne part', async (_cas, preparer, agir) => {
    preparer();

    expect((await agir()).statut).toBe(409);
    expect(courriels).toEqual([]);
  });
});

describe('Lister les demandes d\'accès', () => {
  it('filtre par statut et donne le nom de la ferme rattachée', async () => {
    base.demandes.push({ id: 'demande-2', userId: membre.id, status: 'APPROVED', producerId: fiche.id });

    const { statut, corps } = await geste(getAllAccessRequests, undefined, undefined, { status: 'APPROVED' });

    expect(statut).toBe(200);
    expect(corps.data.requests).toHaveLength(1);
    expect(corps.data.requests[0]).toMatchObject({ id: 'demande-2', producer: { id: fiche.id, name: fiche.name } });
    expect(corps.data.pagination.total).toBe(1);
  });

  it('refuse un statut inconnu', async () => {
    const { statut } = await geste(getAllAccessRequests, undefined, undefined, { status: 'ARCHIVED' });

    expect(statut).toBe(400);
  });
});
