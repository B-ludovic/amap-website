import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import {
  HttpBadRequestError,
  HttpConflictError,
  HttpNotFoundError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { confirmPassword } from '../services/reauth.service.js';
import { PricingGridSchema, PricingGridPricesSchema } from '../utils/validation.schemas.js';
import { parisMidnight, parisLongDate } from '../utils/parisDate.js';
import { getPricingGrid } from '../utils/subscriptionPricing.js';
import { latestInForce } from '../services/pricingGrid.service.js';

const cibleDe = (grid) => ({ type: 'PRICING_GRID', id: grid.id, label: parisLongDate(grid.effectiveFrom) });

const valider = (schema, body) => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  return parsed.data;
};

// Refus d'un admin qui a passé le mot de passe : consigné, motif en code.
async function refuser(req, cible, geste, motif, erreur) {
  await logAudit(req, 'FAILED_PRICING_GRID_WRITE', 'IMPORTANT', cible, { motif, geste }, motif);
  throw erreur;
}

const contrats = (n) => `${n} contrat${n > 1 ? 's' : ''}`;
const demandes = (n) => `${n} demande${n > 1 ? 's' : ''} d'abonnement`;

// « 2 contrats et 1 demande d'abonnement l'utilisent »
function usages(subscriptions, requests) {
  const parts = [subscriptions && contrats(subscriptions), requests && demandes(requests)].filter(Boolean);
  return `${parts.join(' et ')} l'utilise${subscriptions + requests > 1 ? 'nt' : ''}`;
}

const USAGES = { _count: { select: { subscriptions: true, subscriptionRequests: true } } };

// LISTE (ADMIN) : de la plus récente à l'origine, avec les formules de chacune.
export const listPricingGrids = asyncHandler(async (_req, res) => {
  const now = new Date();

  const grids = await prisma.pricingGrid.findMany({
    orderBy: { effectiveFrom: 'desc' },
    include: USAGES
  });

  const enVigueur = latestInForce(grids, now);

  res.json({
    success: true,
    data: {
      grids: grids.map(({ _count, ...grid }) => ({
        ...grid,
        status: grid.effectiveFrom > now ? 'UPCOMING' : grid.id === enVigueur?.id ? 'CURRENT' : 'PAST',
        subscriptionsCount: _count.subscriptions,
        requestsCount: _count.subscriptionRequests,
        formulas: getPricingGrid(grid)
      }))
    }
  });
});

// APERÇU (ADMIN) : les formules qu'une grille donnerait, sans rien enregistrer.
export const previewPricingGrid = asyncHandler(async (req, res) => {
  const prices = valider(PricingGridPricesSchema, req.body);

  res.json({
    success: true,
    data: { formulas: getPricingGrid(prices) }
  });
});

// AJOUT (ADMIN) : une grille à venir, jamais une date passée ni le jour même.
export const createPricingGrid = asyncHandler(async (req, res) => {
  const { smallWeeklyPrice, largeWeeklyPrice, effectiveFrom: jour } = valider(PricingGridSchema, req.body);
  const effectiveFrom = parisMidnight(jour);
  const cible = { type: 'PRICING_GRID', label: parisLongDate(effectiveFrom) };
  const geste = 'CREATE_PRICING_GRID';

  await confirmPassword(req, req.body?.password, {
    cible,
    details: { geste, smallWeeklyPrice, largeWeeklyPrice },
    refus: 'les nouveaux prix n\'ont pas été enregistrés'
  });

  // Aujourd'hui compris : un contrat créé ce matin garde l'ancienne grille.
  if (effectiveFrom <= new Date()) {
    await refuser(req, cible, geste, 'DATE_PASSEE',
      new HttpBadRequestError('La date d\'effet doit être postérieure à aujourd\'hui'));
  }

  let grid;
  try {
    grid = await prisma.pricingGrid.create({
      data: { smallWeeklyPrice, largeWeeklyPrice, effectiveFrom }
    });
  } catch (erreur) {
    if (erreur?.code !== 'P2002') throw erreur;
    await refuser(req, cible, geste, 'DATE_DEJA_PRISE',
      new HttpConflictError(`Une grille prend déjà effet le ${cible.label}`));
  }

  await logAudit(req, geste, 'CRITICAL', cibleDe(grid), {
    smallWeeklyPrice,
    largeWeeklyPrice,
    effectiveFrom
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: `Nouveaux prix enregistrés : ils s'appliquent aux contrats qui commencent à partir du ${cible.label}, y compris ceux demandés dès aujourd'hui. Une demande déjà envoyée garde ses prix.`,
    data: grid
  });
});

// RETRAIT (ADMIN) : seulement une grille à venir qu'aucun contrat ni aucune demande n'utilise.
export const deletePricingGrid = asyncHandler(async (req, res) => {
  const grid = await prisma.pricingGrid.findUnique({
    where: { id: req.params.id },
    include: USAGES
  });

  if (!grid) {
    throw new HttpNotFoundError('Grille tarifaire introuvable');
  }

  const cible = cibleDe(grid);
  const geste = 'DELETE_PRICING_GRID';

  await confirmPassword(req, req.body?.password, {
    cible,
    details: { geste },
    refus: 'la grille n\'a pas été retirée'
  });

  if (grid.effectiveFrom <= new Date()) {
    await refuser(req, cible, geste, 'GRILLE_EN_VIGUEUR',
      new HttpConflictError('Cette grille est déjà entrée en vigueur : elle reste dans l\'historique'));
  }

  const refusRattachee = ({ subscriptions, subscriptionRequests }) => refuser(req, cible, geste, 'GRILLE_RATTACHEE',
    new HttpConflictError(`Cette grille ne peut plus être retirée : ${usages(subscriptions, subscriptionRequests)}`));

  if (grid._count.subscriptions + grid._count.subscriptionRequests > 0) {
    await refusRattachee(grid._count);
  }

  try {
    await prisma.pricingGrid.delete({ where: { id: grid.id } });
  } catch (erreur) {
    // Contrat ou demande rattachés entre la lecture et la suppression : la clé étrangère tranche.
    if (erreur?.code !== 'P2003') throw erreur;
    await refusRattachee((await prisma.pricingGrid.findUnique({ where: { id: grid.id }, include: USAGES }))._count);
  }

  await logAudit(req, geste, 'CRITICAL', cible, {
    smallWeeklyPrice: grid.smallWeeklyPrice,
    largeWeeklyPrice: grid.largeWeeklyPrice,
    effectiveFrom: grid.effectiveFrom
  });

  res.json({
    success: true,
    message: `La grille du ${cible.label} est retirée`
  });
});
