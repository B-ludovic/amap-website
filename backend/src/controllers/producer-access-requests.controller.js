import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import { HttpBadRequestError, HttpConflictError, HttpForbiddenError, HttpNotFoundError, httpStatusCodes } from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { confirmPassword } from '../services/reauth.service.js';
import { revokeProducerAccess } from '../services/producerAccess.service.js';
import emailService from '../services/email.service.js';
import { formatDateFR } from '../services/closure.service.js';
import {
  ProducerAccessRequestSchema,
  ApproveProducerAccessSchema,
  RejectProducerAccessSchema,
} from '../utils/validation.schemas.js';

// Après un refus ou une révocation, avant une nouvelle demande.
const DELAI_REDEPOT_MS = 30 * 24 * 60 * 60 * 1000;
const redepotApres = (fermeture) => new Date(fermeture.getTime() + DELAI_REDEPOT_MS);

const REFUS = {
  EMAIL_NON_VERIFIE:  () => new HttpForbiddenError('Confirmez votre adresse email avant de demander un accès producteur.'),
  COMPTE_ADMIN:       () => new HttpForbiddenError('Un compte administrateur ne peut pas être rattaché à une ferme.'),
  DEJA_RATTACHE:      () => new HttpConflictError('Votre compte est déjà rattaché à une ferme.'),
  DEMANDE_EN_ATTENTE: () => new HttpConflictError('Vous avez déjà une demande en attente.'),
  REFUS_RECENT:       (redepot) => new HttpConflictError(`Votre dernière demande a été refusée. Vous pourrez en déposer une nouvelle à partir du ${formatDateFR(redepot)}.`),
  REVOCATION_RECENTE: (redepot) => new HttpConflictError(`Votre accès producteur a été retiré. Vous pourrez déposer une nouvelle demande à partir du ${formatDateFR(redepot)}.`),
};

const journaliserEchec = (req, motif) =>
  logAudit(req, 'FAILED_PRODUCER_ACCESS_REQUEST', 'IMPORTANT', { type: 'USER', id: req.user.id }, { motif }, motif);

/* La réponse ne dépend jamais de farmClaim : aucune fiche Producer n'est lue
   ici, rien ne dit donc au demandeur si la ferme existe en base. */
export const submitAccessRequest = asyncHandler(async (req, res) => {
  const parsed = ProducerAccessRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    await journaliserEchec(req, 'VALIDATION');
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { farmClaim } = parsed.data;
  const userId = req.user.id;

  let issue;
  try {
    /* Le verrou sur la ligne du compte range les dépôts simultanés à la file :
       le second voit la demande du premier et ne crée pas de doublon. */
    issue = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true, emailVerified: true, producerId: true },
      });

      if (!user.emailVerified) return { motif: 'EMAIL_NON_VERIFIE' };
      if (user.role === 'ADMIN') return { motif: 'COMPTE_ADMIN' };
      if (user.role === 'PRODUCER' || user.producerId) return { motif: 'DEJA_RATTACHE' };

      const enAttente = await tx.producerAccessRequest.findFirst({
        where: { userId, status: 'PENDING' },
        select: { id: true },
      });
      if (enAttente) return { motif: 'DEMANDE_EN_ATTENTE' };

      const seuil = new Date(Date.now() - DELAI_REDEPOT_MS);
      const fermetures = await tx.producerAccessRequest.findMany({
        where: {
          userId,
          OR: [
            { status: 'REJECTED', processedAt: { gt: seuil } },
            { status: 'REVOKED', revokedAt: { gt: seuil } },
          ],
        },
        select: { status: true, processedAt: true, revokedAt: true },
      });
      const derniere = fermetures
        .map((d) => ({ status: d.status, date: d.status === 'REVOKED' ? d.revokedAt : d.processedAt }))
        .sort((a, b) => b.date - a.date)[0];
      if (derniere) {
        return {
          motif: derniere.status === 'REVOKED' ? 'REVOCATION_RECENTE' : 'REFUS_RECENT',
          redepot: redepotApres(derniere.date),
        };
      }

      const request = await tx.producerAccessRequest.create({
        data: { userId, farmClaim },
        select: { id: true, farmClaim: true, createdAt: true },
      });
      return { request };
    });
  } catch (error) {
    await journaliserEchec(req, 'ERREUR_TECHNIQUE');
    throw error;
  }

  if (issue.motif) {
    await journaliserEchec(req, issue.motif);
    throw REFUS[issue.motif](issue.redepot);
  }

  await logAudit(req, 'CREATE_PRODUCER_ACCESS_REQUEST', 'IMPORTANT', {
    type: 'PRODUCER_ACCESS_REQUEST',
    id: issue.request.id,
    label: issue.request.farmClaim,
  });

  await emailService.sendProducerAccessRequestNotice(issue.request, req.user);

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Votre demande a bien été reçue. Un administrateur la vérifiera.',
  });
});

/* La dernière demande du compte, pour la page de demande d'accès. Jamais
   adminNotes : le refus reste muet. Une demande ne naît qu'après la fermeture
   de la précédente et son délai, la plus récente porte donc la date utile. */
export const getMyAccessRequest = asyncHandler(async (req, res) => {
  const derniere = await prisma.producerAccessRequest.findFirst({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'desc' },
    select: { status: true, farmClaim: true, createdAt: true, processedAt: true, revokedAt: true },
  });

  if (!derniere) {
    return res.json({ success: true, data: { request: null } });
  }

  const fermeture = derniere.status === 'REJECTED' ? derniere.processedAt
    : derniere.status === 'REVOKED' ? derniere.revokedAt
      : null;
  const redepot = fermeture ? redepotApres(fermeture) : null;

  res.json({
    success: true,
    data: {
      request: {
        status: derniere.status,
        farmClaim: derniere.farmClaim,
        createdAt: derniere.createdAt,
        nextRequestAt: redepot && redepot > new Date() ? redepot : null,
      },
    },
  });
});

// TRAITEMENT PAR L'ADMIN

const STATUTS = ['PENDING', 'APPROVED', 'REJECTED', 'REVOKED'];

const ERREURS = {
  DEMANDE_INTROUVABLE:  () => new HttpNotFoundError('Demande introuvable.'),
  DEMANDE_DEJA_TRAITEE: () => new HttpConflictError('Cette demande a déjà été traitée.'),
  COMPTE_SUPPRIME:      () => new HttpConflictError('Ce compte a été supprimé.'),
  COMPTE_ADMIN:         () => new HttpConflictError('Un compte administrateur ne peut pas être rattaché à une ferme.'),
  DEJA_RATTACHE:        () => new HttpConflictError('Ce compte est déjà rattaché à une ferme.'),
  FICHE_INTROUVABLE:    () => new HttpNotFoundError('Fiche producteur introuvable.'),
  FICHE_EXEMPLE:        () => new HttpBadRequestError('Une fiche d\'exemple ne peut pas recevoir de compte.'),
  FICHE_INACTIVE:       () => new HttpConflictError('Une fiche désactivée ne peut pas recevoir de compte.'),
  ACCES_NON_ACTIF:      () => new HttpConflictError('Cet accès n\'est pas actif.'),
  MEME_FICHE:           () => new HttpConflictError('Ce compte est déjà rattaché à cette fiche.'),
  DEMANDE_NON_REVOQUEE: () => new HttpConflictError('Cet accès n\'est pas révoqué.'),
  DEMANDE_NON_REFUSEE:  () => new HttpConflictError('Cette demande n\'est pas refusée.'),
  DELAI_DEPASSE:        () => new HttpConflictError('Les trente jours sont passés : le demandeur peut déposer une nouvelle demande.'),
  DEMANDE_PLUS_RECENTE: () => new HttpConflictError('Ce compte a une demande plus récente : c\'est elle qu\'il faut traiter.'),
};

const cibleDemande = (id, email) => ({ type: 'PRODUCER_ACCESS_REQUEST', id, label: email });

const journaliserRefus = (req, geste, motif) =>
  logAudit(req, geste.echec, geste.severite, geste.cible, { motif, ...geste.details }, motif);

// Transaction d'un geste admin : tout échec, métier ou technique, laisse sa ligne au journal.
async function executer(req, geste, travail) {
  let issue;
  try {
    issue = await prisma.$transaction(travail);
  } catch (error) {
    await journaliserRefus(req, geste, 'ERREUR_TECHNIQUE');
    throw error;
  }

  if (issue.motif) {
    await journaliserRefus(req, geste, issue.motif);
    throw ERREURS[issue.motif]();
  }
  return issue;
}

const lireDemande = (id) => prisma.producerAccessRequest.findUnique({
  where: { id },
  select: { id: true, userId: true, user: { select: { email: true, firstName: true, deletedAt: true } } },
});

const verrouiller = async (tx, userId, requestId) => {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "ProducerAccessRequest" WHERE id = ${requestId} FOR UPDATE`;
};

const motifCompte = (user) => {
  if (user.deletedAt) return 'COMPTE_SUPPRIME';
  if (user.role === 'ADMIN') return 'COMPTE_ADMIN';
  if (user.role === 'PRODUCER' || user.producerId) return 'DEJA_RATTACHE';
  return null;
};

// Dernier des verrous, après compte et demande : la fiche ne se désactive pas pendant le rattachement.
async function motifFiche(tx, producerId) {
  await tx.$queryRaw`SELECT id FROM "Producer" WHERE id = ${producerId} FOR UPDATE`;
  const fiche = await tx.producer.findUnique({ where: { id: producerId }, select: { isExample: true, isActive: true } });
  if (!fiche) return 'FICHE_INTROUVABLE';
  if (fiche.isExample) return 'FICHE_EXEMPLE';
  if (!fiche.isActive) return 'FICHE_INACTIVE';
  return null;
}

// Nom cité dans le courriel ; un compte producteur sans fiche n'en a pas.
const nomDeFerme = async (tx, id) => (id
  ? (await tx.producer.findUnique({ where: { id }, select: { name: true } }))?.name ?? null
  : null);

// Le geste est déjà écrit : un courriel raté se dit à l'admin, il ne l'annule pas.
const repondre = (res, message, envoi) => res.json({
  success: true,
  message: envoi.success ? `${message}.` : `${message}, mais l'email n'a pas pu partir : prévenez la personne autrement.`,
  notified: envoi.success,
});

// Une révocation ou un refus ne se défait que sur la dernière demande du compte, avant la fin du délai de redépôt.
async function motifHorsDelai(tx, userId, id, fermeture) {
  if (fermeture.getTime() + DELAI_REDEPOT_MS <= Date.now()) return 'DELAI_DEPASSE';
  const derniere = await tx.producerAccessRequest.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return derniere.id === id ? null : 'DEMANDE_PLUS_RECENTE';
}

// LISTE DES DEMANDES (ADMIN)
export const getAllAccessRequests = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  if (status && !STATUTS.includes(status)) {
    throw new HttpBadRequestError(`Statut invalide. Valeurs autorisées : ${STATUTS.join(', ')}`);
  }
  const parsedPage = Math.max(parseInt(page) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
  const where = status ? { status } : {};

  const [requests, total] = await Promise.all([
    prisma.producerAccessRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (parsedPage - 1) * parsedLimit,
      take: parsedLimit,
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, role: true, deletedAt: true } },
      },
    }),
    prisma.producerAccessRequest.count({ where }),
  ]);

  // producerId n'a pas de relation : la trace survit à la fiche, le nom se lit à part.
  const ids = [...new Set(requests.map((r) => r.producerId).filter(Boolean))];
  const fiches = ids.length
    ? await prisma.producer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const nomDe = new Map(fiches.map((f) => [f.id, f.name]));

  res.json({
    success: true,
    data: {
      requests: requests.map((r) => ({
        ...r,
        producer: r.producerId ? { id: r.producerId, name: nomDe.get(r.producerId) ?? null } : null,
      })),
      pagination: { page: parsedPage, limit: parsedLimit, total, pages: Math.ceil(total / parsedLimit) },
    },
  });
});

// APPROUVER UNE DEMANDE (ADMIN) — rôle et rattachement dans la même transaction
export const approveAccessRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const demande = await lireDemande(id);
  const geste = {
    echec: 'FAILED_PRODUCER_ACCESS_APPROVAL',
    severite: 'CRITICAL',
    cible: cibleDemande(id, demande?.user.email),
  };

  if (!demande) {
    await journaliserRefus(req, geste, 'DEMANDE_INTROUVABLE');
    throw ERREURS.DEMANDE_INTROUVABLE();
  }

  const parsed = ApproveProducerAccessSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    await journaliserRefus(req, geste, 'VALIDATION');
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { producerId, adminNotes } = parsed.data;

  await confirmPassword(req, req.body?.password, {
    cible: geste.cible,
    details: { geste: 'APPROVE_PRODUCER_ACCESS_REQUEST', userId: demande.userId, producerId },
    refus: 'l\'accès n\'a pas été accordé',
  });

  const { previousRole, farmName } = await executer(req, geste, async (tx) => {
    await verrouiller(tx, demande.userId, id);

    const courante = await tx.producerAccessRequest.findUnique({ where: { id }, select: { status: true } });
    if (!courante) return { motif: 'DEMANDE_INTROUVABLE' };
    if (courante.status !== 'PENDING') return { motif: 'DEMANDE_DEJA_TRAITEE' };

    const user = await tx.user.findUnique({
      where: { id: demande.userId },
      select: { role: true, producerId: true, deletedAt: true },
    });
    const motif = motifCompte(user) ?? await motifFiche(tx, producerId);
    if (motif) return { motif };

    // tokenVersion : la session ouverte avec l'ancien rôle tombe.
    await tx.user.update({
      where: { id: demande.userId },
      data: { role: 'PRODUCER', producerId, tokenVersion: { increment: 1 } },
    });
    await tx.producerAccessRequest.update({
      where: { id },
      data: {
        status: 'APPROVED',
        previousRole: user.role,
        producerId,
        adminNotes,
        processedAt: new Date(),
        processedBy: req.user.id,
      },
    });
    return { previousRole: user.role, farmName: await nomDeFerme(tx, producerId) };
  });

  await logAudit(req, 'APPROVE_PRODUCER_ACCESS_REQUEST', 'CRITICAL', geste.cible, {
    userId: demande.userId,
    producerId,
    previousRole,
  });

  repondre(res, 'Accès producteur accordé', await emailService.sendProducerAccessApproved(demande.user, { requestId: id, farmName }));
});

// REFUSER UNE DEMANDE (ADMIN) — le compte reste un adhérent ordinaire
export const rejectAccessRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const demande = await lireDemande(id);
  const geste = {
    echec: 'FAILED_PRODUCER_ACCESS_REJECTION',
    severite: 'IMPORTANT',
    cible: cibleDemande(id, demande?.user.email),
  };

  if (!demande) {
    await journaliserRefus(req, geste, 'DEMANDE_INTROUVABLE');
    throw ERREURS.DEMANDE_INTROUVABLE();
  }

  const parsed = RejectProducerAccessSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    await journaliserRefus(req, geste, 'VALIDATION');
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { adminNotes } = parsed.data;

  const { processedAt } = await executer(req, geste, async (tx) => {
    await verrouiller(tx, demande.userId, id);

    const courante = await tx.producerAccessRequest.findUnique({ where: { id }, select: { status: true } });
    if (!courante) return { motif: 'DEMANDE_INTROUVABLE' };
    if (courante.status !== 'PENDING') return { motif: 'DEMANDE_DEJA_TRAITEE' };

    const maintenant = new Date();
    await tx.producerAccessRequest.update({
      where: { id },
      data: { status: 'REJECTED', adminNotes, processedAt: maintenant, processedBy: req.user.id },
    });
    return { processedAt: maintenant };
  });

  await logAudit(req, 'REJECT_PRODUCER_ACCESS_REQUEST', 'IMPORTANT', geste.cible, { userId: demande.userId });

  // Un compte supprimé s'est vu promettre de ne plus rien recevoir.
  if (demande.user.deletedAt) {
    return res.json({ success: true, message: 'Demande refusée.', notified: false });
  }

  repondre(res, 'Demande refusée', await emailService.sendProducerAccessRejected(demande.user, {
    requestId: id,
    nextRequestAt: redepotApres(processedAt),
  }));
});

// RÉVOQUER UN ACCÈS (ADMIN) — rôle et rattachement retirés ensemble
export const revokeAccessRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const demande = await lireDemande(id);
  const geste = {
    echec: 'FAILED_PRODUCER_ACCESS_REVOCATION',
    severite: 'CRITICAL',
    cible: cibleDemande(id, demande?.user.email),
  };

  if (!demande) {
    await journaliserRefus(req, geste, 'DEMANDE_INTROUVABLE');
    throw ERREURS.DEMANDE_INTROUVABLE();
  }

  await confirmPassword(req, req.body?.password, {
    cible: geste.cible,
    details: { geste: 'REVOKE_PRODUCER_ACCESS', userId: demande.userId },
    refus: 'l\'accès n\'a pas été retiré',
  });

  const revocation = await executer(req, geste, async (tx) => {
    await verrouiller(tx, demande.userId, id);

    const courante = await tx.producerAccessRequest.findUnique({ where: { id }, select: { status: true } });
    if (!courante) return { motif: 'DEMANDE_INTROUVABLE' };
    if (courante.status !== 'APPROVED') return { motif: 'ACCES_NON_ACTIF' };

    const retrait = await revokeProducerAccess(tx, demande.userId, req.user.id);
    if (!retrait) return { motif: 'ACCES_NON_ACTIF' };
    return { ...retrait, farmName: await nomDeFerme(tx, retrait.producerId) };
  });

  await logAudit(req, 'REVOKE_PRODUCER_ACCESS', 'CRITICAL', geste.cible, {
    userId: demande.userId,
    producerId: revocation.producerId,
    restoredRole: revocation.role,
  });

  repondre(res, 'Accès producteur retiré', await emailService.sendProducerAccessRevoked(demande.user, {
    requestId: id,
    farmName: revocation.farmName,
    nextRequestAt: redepotApres(revocation.revokedAt),
  }));
});

/* CHANGER LA FICHE D'UN ACCÈS (ADMIN) — corrige un rattachement erroné sans le
   délai de la révocation : l'ancienne demande est close et une nouvelle est
   accordée sur la bonne fiche, dans la même transaction. Le compte reste PRODUCER. */
export const reassignAccessRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const demande = await lireDemande(id);
  const geste = {
    echec: 'FAILED_PRODUCER_ADMIN_WRITE',
    severite: 'CRITICAL',
    cible: cibleDemande(id, demande?.user.email),
    details: { geste: 'REASSIGN_PRODUCER_ACCESS' },
  };

  if (!demande) {
    await journaliserRefus(req, geste, 'DEMANDE_INTROUVABLE');
    throw ERREURS.DEMANDE_INTROUVABLE();
  }

  const parsed = ApproveProducerAccessSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    await journaliserRefus(req, geste, 'VALIDATION');
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { producerId, adminNotes } = parsed.data;

  await confirmPassword(req, req.body?.password, {
    cible: geste.cible,
    details: { geste: 'REASSIGN_PRODUCER_ACCESS', userId: demande.userId, producerId },
    refus: 'la fiche n\'a pas été changée',
  });

  const { nouvelleId, ancienneFiche, previousRole, farmName } = await executer(req, geste, async (tx) => {
    await verrouiller(tx, demande.userId, id);

    const courante = await tx.producerAccessRequest.findUnique({
      where: { id },
      select: { status: true, farmClaim: true, previousRole: true, adminNotes: true },
    });
    if (!courante) return { motif: 'DEMANDE_INTROUVABLE' };
    if (courante.status !== 'APPROVED') return { motif: 'ACCES_NON_ACTIF' };

    const user = await tx.user.findUnique({
      where: { id: demande.userId },
      select: { role: true, producerId: true },
    });
    if (user.role !== 'PRODUCER' || !user.producerId) return { motif: 'ACCES_NON_ACTIF' };
    if (user.producerId === producerId) return { motif: 'MEME_FICHE' };
    const motifDeFiche = await motifFiche(tx, producerId);
    if (motifDeFiche) return { motif: motifDeFiche };

    // tokenVersion : un formulaire resté ouvert sur l'ancienne fiche n'écrit pas dans la nouvelle.
    await tx.user.update({
      where: { id: demande.userId },
      data: { producerId, tokenVersion: { increment: 1 } },
    });
    const maintenant = new Date();
    await tx.producerAccessRequest.update({
      where: { id },
      data: { status: 'REVOKED', revokedAt: maintenant, revokedBy: req.user.id },
    });
    const nouvelle = await tx.producerAccessRequest.create({
      data: {
        userId: demande.userId,
        farmClaim: courante.farmClaim,
        status: 'APPROVED',
        previousRole: courante.previousRole,
        producerId,
        adminNotes: adminNotes ?? courante.adminNotes,
        processedAt: maintenant,
        processedBy: req.user.id,
      },
      select: { id: true },
    });
    return {
      nouvelleId: nouvelle.id,
      ancienneFiche: user.producerId,
      previousRole: courante.previousRole,
      farmName: await nomDeFerme(tx, producerId),
    };
  });

  const cause = 'REASSIGN_PRODUCER_ACCESS';
  await logAudit(req, 'REVOKE_PRODUCER_ACCESS', 'CRITICAL', geste.cible, {
    userId: demande.userId,
    producerId: ancienneFiche,
    cause,
    replacedBy: nouvelleId,
  });
  await logAudit(req, 'APPROVE_PRODUCER_ACCESS_REQUEST', 'CRITICAL', cibleDemande(nouvelleId, demande.user.email), {
    userId: demande.userId,
    producerId,
    previousRole,
    cause,
    replaces: id,
  });

  repondre(res, 'Le compte est rattaché à la nouvelle fiche', await emailService.sendProducerAccessApproved(demande.user, {
    requestId: nouvelleId,
    farmName,
  }));
});

/* RÉTABLIR UN ACCÈS RÉVOQUÉ (ADMIN) — défait une révocation faite par erreur,
   sans le délai de redépôt : même fiche, rôle et rattachement rendus ensemble. */
export const restoreAccessRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const demande = await lireDemande(id);
  const geste = {
    echec: 'FAILED_PRODUCER_ADMIN_WRITE',
    severite: 'CRITICAL',
    cible: cibleDemande(id, demande?.user.email),
    details: { geste: 'RESTORE_PRODUCER_ACCESS' },
  };

  if (!demande) {
    await journaliserRefus(req, geste, 'DEMANDE_INTROUVABLE');
    throw ERREURS.DEMANDE_INTROUVABLE();
  }

  await confirmPassword(req, req.body?.password, {
    cible: geste.cible,
    details: { geste: 'RESTORE_PRODUCER_ACCESS', userId: demande.userId },
    refus: 'l\'accès n\'a pas été rétabli',
  });

  const { producerId, previousRole, farmName } = await executer(req, geste, async (tx) => {
    await verrouiller(tx, demande.userId, id);

    const courante = await tx.producerAccessRequest.findUnique({
      where: { id },
      select: { status: true, revokedAt: true, producerId: true },
    });
    if (!courante) return { motif: 'DEMANDE_INTROUVABLE' };
    if (courante.status !== 'REVOKED') return { motif: 'DEMANDE_NON_REVOQUEE' };

    const user = await tx.user.findUnique({
      where: { id: demande.userId },
      select: { role: true, producerId: true, deletedAt: true },
    });
    const motif = await motifHorsDelai(tx, demande.userId, id, courante.revokedAt)
      ?? motifCompte(user)
      ?? await motifFiche(tx, courante.producerId);
    if (motif) return { motif };

    // previousRole : le rôle du compte aujourd'hui, celui qu'une prochaine révocation lui rendra.
    await tx.user.update({
      where: { id: demande.userId },
      data: { role: 'PRODUCER', producerId: courante.producerId, tokenVersion: { increment: 1 } },
    });
    await tx.producerAccessRequest.update({
      where: { id },
      data: { status: 'APPROVED', previousRole: user.role, revokedAt: null, revokedBy: null },
    });
    return {
      producerId: courante.producerId,
      previousRole: user.role,
      farmName: await nomDeFerme(tx, courante.producerId),
    };
  });

  await logAudit(req, 'RESTORE_PRODUCER_ACCESS', 'CRITICAL', geste.cible, {
    userId: demande.userId,
    producerId,
    previousRole,
  });

  repondre(res, 'Accès producteur rétabli', await emailService.sendProducerAccessApproved(demande.user, { requestId: id, farmName }));
});

/* ROUVRIR UNE DEMANDE REFUSÉE (ADMIN) — défait un refus fait par erreur : la
   demande revient dans la file, sans le délai de redépôt. */
export const reopenAccessRequest = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const demande = await lireDemande(id);
  const geste = {
    echec: 'FAILED_PRODUCER_ADMIN_WRITE',
    severite: 'IMPORTANT',
    cible: cibleDemande(id, demande?.user.email),
    details: { geste: 'REOPEN_PRODUCER_ACCESS_REQUEST' },
  };

  if (!demande) {
    await journaliserRefus(req, geste, 'DEMANDE_INTROUVABLE');
    throw ERREURS.DEMANDE_INTROUVABLE();
  }

  await confirmPassword(req, req.body?.password, {
    cible: geste.cible,
    details: { geste: 'REOPEN_PRODUCER_ACCESS_REQUEST', userId: demande.userId },
    refus: 'la demande n\'a pas été rouverte',
  });

  await executer(req, geste, async (tx) => {
    await verrouiller(tx, demande.userId, id);

    const courante = await tx.producerAccessRequest.findUnique({
      where: { id },
      select: { status: true, processedAt: true },
    });
    if (!courante) return { motif: 'DEMANDE_INTROUVABLE' };
    if (courante.status !== 'REJECTED') return { motif: 'DEMANDE_NON_REFUSEE' };

    const user = await tx.user.findUnique({ where: { id: demande.userId }, select: { deletedAt: true } });
    const motif = await motifHorsDelai(tx, demande.userId, id, courante.processedAt)
      ?? (user.deletedAt ? 'COMPTE_SUPPRIME' : null);
    if (motif) return { motif };

    await tx.producerAccessRequest.update({
      where: { id },
      data: { status: 'PENDING', processedAt: null, processedBy: null },
    });
    return {};
  });

  await logAudit(req, 'REOPEN_PRODUCER_ACCESS_REQUEST', 'IMPORTANT', geste.cible, { userId: demande.userId });

  res.json({ success: true, message: 'Demande rouverte : elle attend de nouveau une décision.' });
});
