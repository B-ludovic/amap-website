import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import {
  HttpBadRequestError,
  HttpConflictError,
  HttpNotFoundError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import emailService from '../services/email.service.js';
import { announceMovedDelivery } from '../jobs/extraContractReminder.job.js';
import { secondDueDate } from '../utils/extraContractPayments.js';
import { parisIsoDay, parisMidnight, parisLongDate } from '../utils/parisDate.js';
import {
  ExtraContractSeasonSchema,
  UpdateExtraContractSeasonSchema,
  ExtraContractSeasonStatusSchema,
  ExtraContractDateSchema,
  ExtraContractProductSchema,
  UpdateExtraContractProductSchema,
  ExtraContractProductOrderSchema
} from '../utils/validation.schemas.js';

const valider = (schema, body) => {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  return parsed.data;
};

const cibleSaison = (saison) => ({ type: 'EXTRA_CONTRACT_SEASON', id: saison.id, label: saison.label });
const cibleDate = (saison, date) => ({
  type: 'EXTRA_CONTRACT_DATE', id: date.id, label: `${saison.label} · ${parisLongDate(date.date)}`
});
const cibleProduit = (saison, produit) => ({
  type: 'EXTRA_CONTRACT_PRODUCT', id: produit.id, label: `${saison.label} · ${produit.label}`
});

// Avant et après des seuls champs envoyés qui changent.
function ecart(avant, envoye) {
  const champs = Object.keys(envoye).filter((cle) => envoye[cle] !== undefined && envoye[cle] !== avant[cle]);
  return {
    before: Object.fromEntries(champs.map((cle) => [cle, avant[cle]])),
    after: Object.fromEntries(champs.map((cle) => [cle, envoye[cle]])),
  };
}

const rienAModifier = (envoye) => Object.values(envoye).every((valeur) => valeur === undefined);

async function saisonOu404(id, client = prisma) {
  const saison = await client.extraContractSeason.findUnique({ where: { id } });
  if (!saison) throw new HttpNotFoundError('Saison introuvable');
  return saison;
}

async function contratExistant(contractId) {
  const contrat = await prisma.extraContract.findUnique({
    where: { id: contractId },
    select: { id: true, label: true, producerId: true },
  });
  if (!contrat) throw new HttpBadRequestError('Contrat introuvable');
  if (!contrat.producerId) throw new HttpBadRequestError('Donnez d\'abord une ferme au contrat');
  return contrat;
}

const CONTRAT = { select: { id: true, slug: true, label: true } };

const AVEC_LIGNES = { _count: { select: { lines: true } } };

async function dateDeLaSaison(saison, dateId) {
  const date = await prisma.extraContractDate.findFirst({ where: { id: dateId, seasonId: saison.id }, include: AVEC_LIGNES });
  if (!date) throw new HttpNotFoundError('Date introuvable dans cette saison');
  return date;
}

async function produitDeLaSaison(saison, productId) {
  const produit = await prisma.extraContractProduct.findFirst({ where: { id: productId, seasonId: saison.id }, include: AVEC_LIGNES });
  if (!produit) throw new HttpNotFoundError('Produit introuvable dans cette saison');
  return produit;
}

const DATE_COMMANDEE = 'Des commandes portent sur cette date : elle peut être déplacée, pas retirée';
const PRODUIT_COMMANDE = 'Des commandes portent sur ce produit : il ne peut plus être retiré';

// Suppression gardée par la clé étrangère : une commande envoyée entre la lecture et la suppression la bloque.
async function retirerSiLibre(suppression, lignes, message) {
  if (lignes > 0) throw new HttpConflictError(message);
  try {
    await suppression();
  } catch (erreur) {
    if (erreur?.code !== 'P2003') throw erreur;
    throw new HttpConflictError(message);
  }
}

// Une saison ouverte garde de quoi remplir le formulaire de commande.
async function garderUnElementSiOuverte(saison, compter, message) {
  if (saison.status === 'OPEN' && (await compter()) <= 1) throw new HttpConflictError(message);
}

const COMMANDES_VIVANTES = { where: { status: 'ACCEPTED' } };

// LISTE (ADMIN)
export const listSeasons = asyncHandler(async (_req, res) => {
  const saisons = await prisma.extraContractSeason.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      contract: CONTRAT,
      producer: { select: { id: true, name: true } },
      _count: { select: { dates: true, products: true, orders: COMMANDES_VIVANTES } },
    },
  });

  res.json({
    success: true,
    data: {
      seasons: saisons.map(({ _count, ...saison }) => ({
        ...saison,
        datesCount: _count.dates,
        productsCount: _count.products,
        ordersCount: _count.orders,
      })),
    },
  });
});

// DÉTAIL (ADMIN) : dates et produits, chacun marqué s'il est déjà commandé.
export const getSeason = asyncHandler(async (req, res) => {
  const saison = await prisma.extraContractSeason.findUnique({
    where: { id: req.params.id },
    include: {
      contract: CONTRAT,
      producer: { select: { id: true, name: true } },
      dates: { orderBy: { date: 'asc' }, include: AVEC_LIGNES },
      products: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], include: AVEC_LIGNES },
    },
  });
  if (!saison) throw new HttpNotFoundError('Saison introuvable');

  const marquer = ({ _count, ...element }) => ({ ...element, ordered: _count.lines > 0 });

  res.json({
    success: true,
    data: { ...saison, dates: saison.dates.map(marquer), products: saison.products.map(marquer) },
  });
});

// CRÉATION (ADMIN) : toujours en brouillon.
export const createSeason = asyncHandler(async (req, res) => {
  const data = valider(ExtraContractSeasonSchema, req.body);
  const contrat = await contratExistant(data.contractId);

  // La saison garde une copie de la ferme du contrat.
  const saison = await prisma.extraContractSeason.create({
    data: { ...data, producerId: contrat.producerId },
  });

  await logAudit(req, 'CREATE_EXTRA_CONTRACT_SEASON', 'IMPORTANT', cibleSaison(saison), {
    contract: contrat.label,
    producerId: saison.producerId,
    maxPaymentCount: saison.maxPaymentCount,
    chequePayee: saison.chequePayee,
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: `Saison « ${saison.label} » créée en brouillon`,
    data: saison,
  });
});

// MODIFICATION (ADMIN)
export const updateSeason = asyncHandler(async (req, res) => {
  const envoye = valider(UpdateExtraContractSeasonSchema, req.body);
  if (rienAModifier(envoye)) throw new HttpBadRequestError('Rien à modifier');

  const avant = await saisonOu404(req.params.id);

  const saison = await prisma.extraContractSeason.update({ where: { id: avant.id }, data: envoye });

  const changement = ecart(avant, envoye);
  if (Object.keys(changement.after).length) {
    await logAudit(req, 'UPDATE_EXTRA_CONTRACT_SEASON', 'IMPORTANT', cibleSaison(saison), changement);
  }

  res.json({ success: true, message: 'Saison modifiée', data: saison });
});

// « 2 adhérents prévenus par email ; 1 email non parti, voir Suivi des emails »
const bilanDesEnvois = ({ envoyes, echecs }) => [
  envoyes && `${envoyes} ${envoyes > 1 ? 'adhérents prévenus' : 'adhérent prévenu'} par email`,
  echecs && `${echecs} ${echecs > 1 ? 'emails non partis' : 'email non parti'}, voir Suivi des emails`,
].filter(Boolean).join(' ; ');

// Chaque compte ouvert dont l'accord attendait la saison apprend qu'elle est ouverte.
async function prevenirOuverture(saison, rattachees) {
  const [demandes, prochaine] = await Promise.all([
    prisma.extraContractRequest.findMany({
      where: { id: { in: rattachees.map(({ id }) => id) }, user: { deletedAt: null } },
      select: { id: true, user: { select: { email: true, firstName: true } }, contract: { select: { label: true, slug: true } } },
    }),
    prisma.extraContractDate.findFirst({
      where: { seasonId: saison.id, date: { gte: parisMidnight(parisIsoDay(new Date())) } },
      orderBy: { date: 'asc' },
      select: { date: true },
    }),
  ]);

  const bilan = { envoyes: 0, echecs: 0 };
  for (const demande of demandes) {
    const result = await emailService.sendExtraContractSeasonOpened(
      { ...demande, season: saison },
      { prochaineLivraison: prochaine?.date ?? null },
    );
    bilan[result.success ? 'envoyes' : 'echecs']++;
  }
  return bilan;
}

// OUVERTURE ET FERMETURE (ADMIN) : une seule saison ouverte par contrat.
export const updateSeasonStatus = asyncHandler(async (req, res) => {
  const { status } = valider(ExtraContractSeasonStatusSchema, req.body);
  const { contractId } = await saisonOu404(req.params.id);

  const issue = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extra-contract-season-${contractId}`}))`;
    const avant = await saisonOu404(req.params.id, tx);

    if (avant.status === status) return { saison: avant };

    if (status === 'CLOSED' && avant.status !== 'OPEN') {
      throw new HttpConflictError('Seule une saison ouverte peut être fermée');
    }

    if (status === 'OPEN') {
      const ouverte = await tx.extraContractSeason.findFirst({
        where: { contractId, status: 'OPEN', id: { not: avant.id } },
        select: { label: true },
      });
      if (ouverte) {
        throw new HttpConflictError(`La saison « ${ouverte.label} » est déjà ouverte : fermez-la d'abord`);
      }

      const dates = await tx.extraContractDate.count({ where: { seasonId: avant.id } });
      const produits = await tx.extraContractProduct.count({ where: { seasonId: avant.id } });
      if (!dates || !produits) {
        throw new HttpConflictError('Une saison s\'ouvre avec au moins une date et un produit');
      }
    }

    const saison = await tx.extraContractSeason.update({ where: { id: avant.id }, data: { status } });
    // Les accords donnés hors saison valent pour celle qui ouvre.
    const rattachees = status === 'OPEN'
      ? await tx.extraContractRequest.updateManyAndReturn({
        where: { contractId, status: 'APPROVED', seasonId: null },
        data: { seasonId: saison.id },
        select: { id: true },
      })
      : [];
    return { saison, avant, rattachees };
  });

  if (issue.avant) {
    await logAudit(req, status === 'OPEN' ? 'OPEN_EXTRA_CONTRACT_SEASON' : 'CLOSE_EXTRA_CONTRACT_SEASON', 'IMPORTANT',
      cibleSaison(issue.saison), { before: issue.avant.status });
  }

  const prevenus = issue.rattachees?.length ? bilanDesEnvois(await prevenirOuverture(issue.saison, issue.rattachees)) : '';

  res.json({
    success: true,
    message: status === 'OPEN'
      ? `Saison « ${issue.saison.label} » ouverte aux commandes${prevenus ? ` : ${prevenus}` : ''}`
      : `Saison « ${issue.saison.label} » fermée : plus aucune commande ne peut être envoyée`,
    data: issue.saison,
  });
});

const dateDejaPrise = (jour) => (erreur) => {
  if (erreur?.code !== 'P2002') throw erreur;
  throw new HttpConflictError(`Le ${parisLongDate(jour)} est déjà une date de cette saison`);
};

// DATES (ADMIN) : un jour « AAAA-MM-JJ », enregistré à minuit, heure de Paris.
export const addSeasonDate = asyncHandler(async (req, res) => {
  const { date: jour } = valider(ExtraContractDateSchema, req.body);
  const saison = await saisonOu404(req.params.id);
  const date = parisMidnight(jour);

  const creee = await prisma.extraContractDate.create({ data: { seasonId: saison.id, date } }).catch(dateDejaPrise(date));

  await logAudit(req, 'CREATE_EXTRA_CONTRACT_DATE', 'IMPORTANT', cibleDate(saison, creee));

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: `Date du ${parisLongDate(date)} ajoutée`,
    data: creee,
  });
});

/* Le 2e règlement suit la livraison qui porte le 1er tant que l'AMAP le tient :
   attendu, ou chèque dans la pochette du trésorier. Son avis repart sur la nouvelle date. */
async function recalerSecondsReglements(tx, date) {
  const echeance = secondDueDate(date.date);
  const { count } = await tx.extraContractPayment.updateMany({
    where: {
      dateId: null,
      order: { status: 'ACCEPTED', payments: { some: { dateId: date.id } } },
      OR: [{ status: 'EXPECTED' }, { status: 'RECEIVED', order: { paymentMethod: 'CHEQUE' } }],
    },
    data: { dueDate: echeance, reminderSentAt: null },
  });
  return count;
}

// Déplacer une date commandée emporte ses lignes : elles pointent la date, pas le jour.
export const updateSeasonDate = asyncHandler(async (req, res) => {
  const { date: jour } = valider(ExtraContractDateSchema, req.body);
  const saison = await saisonOu404(req.params.id);
  const { _count, ...avant } = await dateDeLaSaison(saison, req.params.dateId);
  const date = parisMidnight(jour);

  if (date.getTime() === avant.date.getTime()) {
    return res.json({ success: true, message: 'Date inchangée', data: avant });
  }

  const { apres, secondPayments } = await prisma.$transaction(async (tx) => {
    const deplacee = await tx.extraContractDate.update({ where: { id: avant.id }, data: { date } });
    return { apres: deplacee, secondPayments: await recalerSecondsReglements(tx, deplacee) };
  }).catch(dateDejaPrise(date));

  await logAudit(req, 'UPDATE_EXTRA_CONTRACT_DATE', 'IMPORTANT', cibleDate(saison, apres), {
    before: avant.date,
    after: apres.date,
    orderLines: _count.lines,
    secondPayments,
  });

  const prevenus = _count.lines
    ? bilanDesEnvois(await announceMovedDelivery({ dateId: apres.id, from: avant.date, to: apres.date }))
    : '';

  res.json({
    success: true,
    message: _count.lines
      ? `Livraison déplacée au ${parisLongDate(date)} : ce qui y était commandé suit${prevenus ? `, ${prevenus}` : ''}`
      : `Livraison déplacée au ${parisLongDate(date)}`,
    data: apres,
  });
});

export const deleteSeasonDate = asyncHandler(async (req, res) => {
  const saison = await saisonOu404(req.params.id);
  const date = await dateDeLaSaison(saison, req.params.dateId);

  await garderUnElementSiOuverte(saison, () => prisma.extraContractDate.count({ where: { seasonId: saison.id } }),
    'Une saison ouverte garde au moins une date : fermez-la d\'abord');
  await retirerSiLibre(() => prisma.extraContractDate.delete({ where: { id: date.id } }), date._count.lines, DATE_COMMANDEE);

  await logAudit(req, 'DELETE_EXTRA_CONTRACT_DATE', 'IMPORTANT', cibleDate(saison, date));

  res.json({ success: true, message: `Date du ${parisLongDate(date.date)} retirée` });
});

// PRODUITS (ADMIN) : un nouveau prix vaut pour les commandes envoyées ensuite.
export const addSeasonProduct = asyncHandler(async (req, res) => {
  const data = valider(ExtraContractProductSchema, req.body);
  const saison = await saisonOu404(req.params.id);

  const { _max } = await prisma.extraContractProduct.aggregate({
    where: { seasonId: saison.id },
    _max: { position: true },
  });
  const produit = await prisma.extraContractProduct.create({
    data: { ...data, seasonId: saison.id, position: (_max.position ?? -1) + 1 },
  });

  await logAudit(req, 'CREATE_EXTRA_CONTRACT_PRODUCT', 'IMPORTANT', cibleProduit(saison, produit), {
    family: produit.family,
    unitPriceCents: produit.unitPriceCents,
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: `« ${produit.label} » ajouté`,
    data: produit,
  });
});

export const updateSeasonProduct = asyncHandler(async (req, res) => {
  const envoye = valider(UpdateExtraContractProductSchema, req.body);
  if (rienAModifier(envoye)) throw new HttpBadRequestError('Rien à modifier');

  const saison = await saisonOu404(req.params.id);
  const { _count, ...avant } = await produitDeLaSaison(saison, req.params.productId);

  const changement = ecart(avant, envoye);
  if (!Object.keys(changement.after).length) {
    return res.json({ success: true, message: 'Produit inchangé', data: avant });
  }

  const produit = await prisma.extraContractProduct.update({ where: { id: avant.id }, data: envoye });
  const prixChange = 'unitPriceCents' in changement.after;

  await logAudit(req, 'UPDATE_EXTRA_CONTRACT_PRODUCT', prixChange ? 'CRITICAL' : 'IMPORTANT',
    cibleProduit(saison, produit), changement);

  res.json({
    success: true,
    message: prixChange && _count.lines
      ? 'Nouveau prix enregistré : il vaut pour les commandes envoyées à partir de maintenant, celles déjà envoyées gardent le leur'
      : 'Produit modifié',
    data: produit,
  });
});

export const deleteSeasonProduct = asyncHandler(async (req, res) => {
  const saison = await saisonOu404(req.params.id);
  const produit = await produitDeLaSaison(saison, req.params.productId);

  await garderUnElementSiOuverte(saison, () => prisma.extraContractProduct.count({ where: { seasonId: saison.id } }),
    'Une saison ouverte garde au moins un produit : fermez-la d\'abord');
  await retirerSiLibre(() => prisma.extraContractProduct.delete({ where: { id: produit.id } }), produit._count.lines, PRODUIT_COMMANDE);

  await logAudit(req, 'DELETE_EXTRA_CONTRACT_PRODUCT', 'IMPORTANT', cibleProduit(saison, produit), {
    family: produit.family,
    unitPriceCents: produit.unitPriceCents,
  });

  res.json({ success: true, message: `« ${produit.label} » retiré` });
});

// RANGEMENT (ADMIN) : la liste complète des produits de la saison, dans le nouvel ordre.
export const reorderSeasonProducts = asyncHandler(async (req, res) => {
  const { productIds } = valider(ExtraContractProductOrderSchema, req.body);
  const saison = await saisonOu404(req.params.id);

  const existants = await prisma.extraContractProduct.findMany({ where: { seasonId: saison.id }, select: { id: true } });
  const attendus = new Set(existants.map((produit) => produit.id));
  const memeListe = productIds.length === attendus.size
    && new Set(productIds).size === productIds.length
    && productIds.every((id) => attendus.has(id));
  if (!memeListe) {
    throw new HttpConflictError('La liste ne correspond plus aux produits de la saison : rechargez la page');
  }

  await prisma.$transaction(productIds.map((id, position) =>
    prisma.extraContractProduct.update({ where: { id }, data: { position } })));

  res.json({ success: true, message: 'Ordre des produits enregistré' });
});
