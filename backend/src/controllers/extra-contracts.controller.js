import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import { HttpBadRequestError, HttpForbiddenError, HttpNotFoundError, httpStatusCodes } from '../utils/httpErrors.js';
import {
  ExtraContractKindSchema,
  ExtraContractFiltersSchema,
  ExtraContractStatusSchema,
} from '../utils/validation.schemas.js';
import { EXTRA_CONTRACTS } from '../config/extraContracts.js';
import { CONTACT_EMAIL } from '../config/association.js';
import { needsContact, usersNeedingContact } from '../services/extraContract.service.js';

const MA_DEMANDE = { kind: true, status: true, createdAt: true };

const sorteDemandee = (req) => {
  const parsed = ExtraContractKindSchema.safeParse(req.params.kind);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  return parsed.data;
};

// Chaque contrat, son état et la demande de l'adhérent : le navigateur n'a rien à décider.
export const getMyExtraContracts = asyncHandler(async (req, res) => {
  const [contactRequired, demandes] = await Promise.all([
    needsContact(req.user.id, new Date()),
    prisma.extraContractRequest.findMany({ where: { userId: req.user.id }, select: MA_DEMANDE }),
  ]);

  const data = Object.entries(EXTRA_CONTRACTS).map(([kind, { label, status }]) => {
    const demande = demandes.find((d) => d.kind === kind);
    return {
      kind,
      label,
      status,
      contactRequired,
      myRequest: demande ? { status: demande.status, createdAt: demande.createdAt } : null,
    };
  });

  res.json({ success: true, data });
});

export const expressInterest = asyncHandler(async (req, res) => {
  const kind = sorteDemandee(req);
  const userId = req.user.id;

  if (!req.user.emailVerified) {
    throw new HttpForbiddenError('Confirmez votre adresse email avant de vous déclarer intéressé·e.');
  }
  // Ton neutre : la réponse ne nomme jamais le partenaire.
  if (await needsContact(userId, new Date())) {
    throw new HttpForbiddenError(
      `Pour ce contrat, l'équipe fait le point avec vous : écrivez-nous à ${CONTACT_EMAIL}.`,
      'CONTACT_REQUIRED'
    );
  }

  try {
    const demande = await prisma.extraContractRequest.create({ data: { userId, kind }, select: MA_DEMANDE });
    res.status(httpStatusCodes.CREATED).json({ success: true, data: demande, message: 'Intérêt enregistré.' });
  } catch (error) {
    if (error.code !== 'P2002') throw error;
    // Un intérêt archivé se redéclare : retour en attente à la date du jour, note de l'équipe gardée.
    const { count } = await prisma.extraContractRequest.updateMany({
      where: { userId, kind, status: 'ARCHIVED' },
      data: { status: 'PENDING', processedAt: null, processedBy: null, createdAt: new Date() },
    });
    const demande = await prisma.extraContractRequest.findUnique({
      where: { userId_kind: { userId, kind } },
      select: MA_DEMANDE,
    });
    res.json({ success: true, data: demande, message: count ? 'Intérêt enregistré.' : 'Intérêt déjà enregistré.' });
  }
});

export const withdrawInterest = asyncHandler(async (req, res) => {
  const kind = sorteDemandee(req);

  await prisma.extraContractRequest.deleteMany({ where: { userId: req.user.id, kind } });

  res.json({ success: true, message: 'Intérêt retiré.' });
});

// Les intérêts d'un compte supprimé attendent la purge : l'équipe ne les voit plus.
const COMPTE_VIVANT = { user: { deletedAt: null } };

export const getAllExtraContractRequests = asyncHandler(async (req, res) => {
  const parsed = ExtraContractFiltersSchema.safeParse(req.query);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { kind, status } = parsed.data;

  const [lignes, enCours] = await Promise.all([
    prisma.extraContractRequest.findMany({
      where: { ...COMPTE_VIVANT, ...(kind && { kind }), ...(status && { status }) },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        kind: true,
        status: true,
        adminNotes: true,
        processedAt: true,
        createdAt: true,
        userId: true,
        user: { select: { firstName: true, lastName: true, email: true, phone: true } },
      },
    }),
    prisma.extraContractRequest.groupBy({
      by: ['kind'],
      where: { ...COMPTE_VIVANT, status: { in: ['PENDING', 'IN_PROGRESS'] } },
      _count: { _all: true },
    }),
  ]);

  const solidaires = await usersNeedingContact([...new Set(lignes.map((ligne) => ligne.userId))], new Date());

  const requests = lignes.map(({ userId, user, ...ligne }) => ({ ...ligne, ...user, solidarity: solidaires.has(userId) }));
  const contracts = Object.entries(EXTRA_CONTRACTS).map(([kind, { label }]) => ({
    kind,
    label,
    interested: enCours.find((groupe) => groupe.kind === kind)?._count._all ?? 0,
  }));

  res.json({ success: true, data: { contracts, requests } });
});

export const updateExtraContractRequestStatus = asyncHandler(async (req, res) => {
  const corps = req.body ?? {};
  const parsed = ExtraContractStatusSchema.safeParse(corps);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { status, adminNotes } = parsed.data;

  const demande = await prisma.extraContractRequest.findUnique({ where: { id: req.params.id } });
  if (!demande) throw new HttpNotFoundError('Intérêt introuvable');

  // Le tampon se pose au premier geste de l'équipe et s'efface au retour en attente.
  const traite = status !== 'PENDING';

  try {
    const data = await prisma.extraContractRequest.update({
      where: { id: demande.id },
      data: {
        status,
        // Un champ vidé efface la note ; un champ absent la garde.
        ...('adminNotes' in corps && { adminNotes: adminNotes ?? null }),
        processedAt: traite ? (demande.processedAt ?? new Date()) : null,
        processedBy: traite ? (demande.processedBy ?? req.user.id) : null,
      },
      select: { id: true, status: true, adminNotes: true, processedAt: true },
    });
    res.json({ success: true, data, message: 'Intérêt mis à jour.' });
  } catch (error) {
    // Retiré par l'adhérent entre la lecture et l'écriture.
    if (error.code === 'P2025') throw new HttpNotFoundError('Intérêt introuvable');
    throw error;
  }
});
