import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import { HttpBadRequestError, HttpForbiddenError, httpStatusCodes } from '../utils/httpErrors.js';
import { ExtraContractKindSchema } from '../utils/validation.schemas.js';
import { EXTRA_CONTRACTS } from '../config/extraContracts.js';
import { CONTACT_EMAIL } from '../config/association.js';
import { needsContact } from '../services/extraContract.service.js';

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
    const demande = await prisma.extraContractRequest.findUnique({
      where: { userId_kind: { userId, kind } },
      select: MA_DEMANDE,
    });
    res.json({ success: true, data: demande, message: 'Intérêt déjà enregistré.' });
  }
});

export const withdrawInterest = asyncHandler(async (req, res) => {
  const kind = sorteDemandee(req);

  await prisma.extraContractRequest.deleteMany({ where: { userId: req.user.id, kind } });

  res.json({ success: true, message: 'Intérêt retiré.' });
});
