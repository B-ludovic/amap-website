import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import { HttpBadRequestError, HttpConflictError, HttpNotFoundError, httpStatusCodes } from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { CATALOG_PRODUCER_EMAIL } from '../config/catalogue.js';
import { validateAbsencePeriod, absenceSelect, describeAbsence } from '../services/producerAbsence.service.js';
import {
  OwnFarmSchema,
  OwnProductSchema,
  UpdateOwnProductSchema,
  OwnAbsenceSchema,
  UpdateProducerAbsenceSchema,
} from '../utils/validation.schemas.js';
import { normalizeProductName } from '../utils/normalize.js';

/* Espace producteur, derrière producerOnly. La ferme vient toujours de
   req.producerId, posé depuis le compte : jamais du corps ni de l'URL. */

const laFerme = (req) => ({ type: 'PRODUCER', id: req.producerId });
const lAbsence = (req) => ({ type: 'PRODUCER_ABSENCE', id: req.params.id });

// Lu seulement à l'échec, pour que le journal nomme le produit. Une lecture ratée n'empêche pas la ligne.
async function leProduit(req) {
  const id = req.params.id;
  try {
    const produit = await prisma.product.findUnique({ where: { id }, select: { name: true } });
    return { type: 'PRODUCT', id, ...(produit && { label: produit.name }) };
  } catch {
    return { type: 'PRODUCT', id };
  }
}

// Refus métier : son motif suit l'erreur jusqu'au journal.
const avecMotif = (motif, erreur) => Object.assign(erreur, { motif });

// Refus de cloison, journalisé sur-le-champ : l'erreur rendue ne l'est pas une seconde fois.
async function refuserPortee(req, cible, motif, erreur, extra = {}) {
  await logAudit(req, 'FAILED_PRODUCER_SCOPE_CHECK', 'CRITICAL', cible, {
    motif,
    method: req.method,
    path: req.originalUrl?.split('?')[0],
    ...extra,
  }, motif);
  return Object.assign(erreur, { journalise: true });
}

// Chaque écriture laisse une ligne en échec : le motif du refus, sinon ERREUR_TECHNIQUE.
const ecriture = (geste, cible, travail) => asyncHandler(async (req, res) => {
  try {
    await travail(req, res);
  } catch (erreur) {
    if (!erreur.journalise) {
      const motif = erreur.motif ?? 'ERREUR_TECHNIQUE';
      await logAudit(req, 'FAILED_PRODUCER_SPACE_WRITE', 'IMPORTANT', await cible(req), { motif, geste }, motif);
    }
    throw erreur;
  }
});

// Une clé hors du schéma est refusée, jamais ignorée : le front de l'espace ne l'envoie pas.
async function lireCorps(req, schema, cible) {
  const corps = req.body ?? {};
  if (typeof corps !== 'object' || Array.isArray(corps)) {
    throw avecMotif('VALIDATION', new HttpBadRequestError('Requête invalide'));
  }

  const interdits = Object.keys(corps).filter((cle) => !Object.hasOwn(schema.shape, cle));
  if (interdits.length) {
    throw await refuserPortee(req, await cible(req), 'CHAMP_INTERDIT', new HttpBadRequestError('Requête refusée : champ non modifiable.'), {
      champs: interdits.slice(0, 20).map((cle) => cle.slice(0, 64)),
    });
  }

  const parsed = schema.safeParse(corps);
  if (!parsed.success) throw avecMotif('VALIDATION', new HttpBadRequestError(parsed.error.issues[0].message));
  return parsed.data;
}

const videEnNull = (data) =>
  Object.fromEntries(Object.entries(data).map(([cle, valeur]) => [cle, valeur === '' ? null : valeur]));

// FICHE

const ficheSelect = {
  id: true,
  name: true,
  description: true,
  specialty: true,
  image: true,
  phone: true,
  city: true,
  postalCode: true,
  distanceKm: true,
  certification: true,
  farmDetailLabel: true,
  farmDetail: true,
  partnerSince: true,
  isActive: true,
};

export const getOwnFarm = asyncHandler(async (req, res) => {
  const producer = await prisma.producer.findUnique({ where: { id: req.producerId }, select: ficheSelect });
  if (!producer) throw new HttpNotFoundError('Fiche introuvable');

  res.json({ success: true, data: { producer } });
});

export const updateOwnFarm = ecriture('MODIFIER_FICHE', laFerme, async (req, res) => {
  const data = videEnNull(await lireCorps(req, OwnFarmSchema, laFerme));

  // Le front renvoie toute la fiche : seul ce qui change est écrit et consigné.
  const { avant, producer, champs } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Producer" WHERE id = ${req.producerId} FOR UPDATE`;
    const avant = await tx.producer.findUnique({ where: { id: req.producerId }, select: ficheSelect });
    if (!avant) throw avecMotif('INTROUVABLE', new HttpNotFoundError('Fiche introuvable'));

    const champs = Object.keys(data).filter((cle) => avant[cle] !== data[cle]);
    if (!champs.length) return { avant, producer: avant, champs };

    const producer = await tx.producer.update({ where: { id: req.producerId }, data, select: ficheSelect });
    return { avant, producer, champs };
  });

  if (!champs.length) {
    return res.json({ success: true, message: 'Aucune modification', data: { producer } });
  }

  const details = champs.includes('image')
    ? { champs, before: { image: avant.image }, after: { image: producer.image } }
    : { champs };

  await logAudit(req, 'UPDATE_PRODUCER', 'IMPORTANT', {
    type: 'PRODUCER',
    id: producer.id,
    label: producer.name,
  }, details, 'FICHE_MODIFIEE');

  res.json({ success: true, message: 'Fiche mise à jour', data: { producer } });
});

// PRODUITS

const produitSelect = {
  id: true,
  name: true,
  category: true,
  description: true,
  isActive: true,
  seasons: true,
  basketSizes: true,
  deletionRequestedAt: true,
  createdAt: true,
  updatedAt: true,
};

const refusDoublon = (name) => avecMotif('DOUBLON', new HttpBadRequestError(`"${name}" existe déjà dans votre catalogue`));

/* La lecture préalable ne voit pas un envoi simultané : la contrainte
   (producerId, name) tranche. Sous l'adapter pg, Prisma ne remplit pas
   meta.target ; Product n'a pas d'autre unicité que celle-là. */
const traduireDoublon = (name) => (erreur) => {
  throw erreur?.code === 'P2002' && erreur.meta?.modelName === 'Product' ? refusDoublon(name) : erreur;
};

/* Modification, demande et annulation de suppression passent sous le verrou de
   la ligne : la ferme et la demande en cours sont relues avant d'écrire. */
async function ecrireProduit(req, id, travail) {
  const issue = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;

    const avant = await tx.product.findUnique({
      where: { id },
      select: { ...produitSelect, producerId: true, deletedAt: true },
    });
    if (!avant) return { introuvable: true };
    if (avant.producerId !== req.producerId) return { autreFerme: true, nom: avant.name };
    if (avant.deletedAt) return { introuvable: true };

    return travail(tx, avant);
  });

  if (issue.autreFerme) {
    throw await refuserPortee(req, { type: 'PRODUCT', id, label: issue.nom }, 'PRODUIT_AUTRE_FERME', new HttpNotFoundError('Produit introuvable'));
  }
  if (issue.introuvable) throw avecMotif('INTROUVABLE', new HttpNotFoundError('Produit introuvable'));
  if (issue.refus) throw issue.refus;
  return issue;
}

export const getOwnProducts = asyncHandler(async (req, res) => {
  const products = await prisma.product.findMany({
    where: { producerId: req.producerId, deletedAt: null },
    select: produitSelect,
    orderBy: { name: 'asc' },
  });

  res.json({ success: true, data: { products, count: products.length } });
});

const catalogueSelect = { name: true, category: true, description: true, seasons: true, basketSizes: true };

// Gabarits que la ferme copie à la création : la ligne du porteur ne change jamais de ferme.
export const getCatalogue = asyncHandler(async (req, res) => {
  const products = await prisma.product.findMany({
    where: { producer: { email: CATALOG_PRODUCER_EMAIL }, deletedAt: null, isExample: false },
    select: catalogueSelect,
    orderBy: { name: 'asc' },
  });

  res.json({ success: true, data: { products, count: products.length } });
});

export const createOwnProduct = ecriture('CREER_PRODUIT', laFerme, async (req, res) => {
  const data = await lireCorps(req, OwnProductSchema, laFerme);
  const name = normalizeProductName(data.name);

  const existing = await prisma.product.findFirst({
    where: { name, producerId: req.producerId },
    select: { id: true },
  });
  if (existing) throw refusDoublon(name);

  const product = await prisma.product.create({
    data: {
      name,
      producerId: req.producerId,
      category: data.category ?? null,
      description: data.description || null,
      isActive: data.isActive ?? true,
      seasons: data.seasons,
      basketSizes: data.basketSizes,
    },
    select: produitSelect,
  }).catch(traduireDoublon(name));

  await logAudit(req, 'CREATE_PRODUCT', 'IMPORTANT', { type: 'PRODUCT', id: product.id, label: product.name });

  res.status(httpStatusCodes.CREATED).json({ success: true, message: 'Produit créé', data: { product } });
});

export const updateOwnProduct = ecriture('MODIFIER_PRODUIT', leProduit, async (req, res) => {
  const { id } = req.params;
  const data = videEnNull(await lireCorps(req, UpdateOwnProductSchema, leProduit));
  if (data.name !== undefined) data.name = normalizeProductName(data.name);

  const { avant, product } = await ecrireProduit(req, id, async (tx, avant) => {
    if (data.isActive === true && avant.deletionRequestedAt) {
      return { refus: avecMotif('SUPPRESSION_DEMANDEE', new HttpConflictError('Suppression demandée : annulez la demande avant de réactiver ce produit.')) };
    }
    if (data.name !== undefined && data.name !== avant.name) {
      const doublon = await tx.product.findFirst({
        where: { name: data.name, producerId: req.producerId, id: { not: id } },
        select: { id: true },
      });
      if (doublon) return { refus: refusDoublon(data.name) };
    }
    const product = await tx.product.update({ where: { id }, data, select: produitSelect });
    return { avant, product };
  }).catch(traduireDoublon(data.name));

  await logAudit(req, 'UPDATE_PRODUCT', 'IMPORTANT', { type: 'PRODUCT', id, label: avant.name }, {
    before: { name: avant.name, isActive: avant.isActive },
    after: { name: product.name, isActive: product.isActive },
  });

  res.json({ success: true, message: 'Produit modifié', data: { product } });
});

// Le produit quitte l'étal dans la même écriture ; l'admin supprime ou refuse.
export const requestProductDeletion = ecriture('DEMANDER_SUPPRESSION', leProduit, async (req, res) => {
  const { id } = req.params;

  const { avant, product } = await ecrireProduit(req, id, async (tx, avant) => {
    if (avant.deletionRequestedAt) {
      return { refus: avecMotif('DEMANDE_DEJA_FAITE', new HttpConflictError('La suppression de ce produit est déjà demandée.')) };
    }
    const product = await tx.product.update({
      where: { id },
      data: { deletionRequestedAt: new Date(), isActive: false },
      select: produitSelect,
    });
    return { avant, product };
  });

  await logAudit(req, 'REQUEST_PRODUCT_DELETION', 'IMPORTANT', { type: 'PRODUCT', id, label: avant.name }, {
    wasActive: avant.isActive,
  });

  res.json({ success: true, message: 'Suppression demandée', data: { product } });
});

// Annuler ne réactive pas le produit.
export const cancelProductDeletion = ecriture('ANNULER_DEMANDE_SUPPRESSION', leProduit, async (req, res) => {
  const { id } = req.params;

  const { avant, product } = await ecrireProduit(req, id, async (tx, avant) => {
    if (!avant.deletionRequestedAt) {
      return { refus: avecMotif('AUCUNE_DEMANDE', new HttpConflictError('Aucune demande de suppression en cours pour ce produit.')) };
    }
    const product = await tx.product.update({
      where: { id },
      data: { deletionRequestedAt: null },
      select: produitSelect,
    });
    return { avant, product };
  });

  await logAudit(req, 'UPDATE_PRODUCT', 'IMPORTANT', { type: 'PRODUCT', id, label: avant.name }, {
    geste: 'ANNULATION_DEMANDE_SUPPRESSION',
  }, 'ANNULATION_DEMANDE_SUPPRESSION');

  res.json({ success: true, message: 'Demande de suppression annulée', data: { product } });
});

// ABSENCES — journalisées en UPDATE_PRODUCER, comme côté admin.

async function absenceDeLaFerme(req, id) {
  const absence = await prisma.producerAbsence.findUnique({ where: { id }, select: absenceSelect });

  if (!absence) throw avecMotif('INTROUVABLE', new HttpNotFoundError('Absence introuvable'));
  if (absence.producerId !== req.producerId) {
    throw await refuserPortee(req, { type: 'PRODUCER_ABSENCE', id }, 'ABSENCE_AUTRE_FERME', new HttpNotFoundError('Absence introuvable'));
  }
  return absence;
}

export const getOwnAbsences = asyncHandler(async (req, res) => {
  const absences = await prisma.producerAbsence.findMany({
    where: { producerId: req.producerId },
    select: absenceSelect,
    orderBy: { startDate: 'desc' },
  });

  res.json({ success: true, data: { absences, count: absences.length } });
});

export const createOwnAbsence = ecriture('DECLARER_ABSENCE', laFerme, async (req, res) => {
  const { startDate, endDate, reason } = await lireCorps(req, OwnAbsenceSchema, laFerme);

  const periodError = validateAbsencePeriod(startDate, endDate);
  if (periodError) throw avecMotif('PERIODE_INVALIDE', new HttpBadRequestError(periodError));

  const absence = await prisma.producerAbsence.create({
    data: {
      producerId: req.producerId,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      reason: reason || null,
    },
    select: absenceSelect,
  });

  await logAudit(req, 'UPDATE_PRODUCER', 'IMPORTANT', {
    type: 'PRODUCER',
    id: req.producerId,
    label: `Absence déclarée : ${describeAbsence(absence)}`,
  }, null, 'ABSENCE_DECLAREE');

  res.status(httpStatusCodes.CREATED).json({ success: true, data: { absence } });
});

export const updateOwnAbsence = ecriture('CORRIGER_ABSENCE', lAbsence, async (req, res) => {
  const { id } = req.params;
  const { startDate, endDate, reason } = await lireCorps(req, UpdateProducerAbsenceSchema, lAbsence);
  const existing = await absenceDeLaFerme(req, id);

  const nextStart = startDate ?? existing.startDate;
  const nextEnd = endDate ?? existing.endDate;
  const periodError = validateAbsencePeriod(nextStart, nextEnd);
  if (periodError) throw avecMotif('PERIODE_INVALIDE', new HttpBadRequestError(periodError));

  const absence = await prisma.producerAbsence.update({
    where: { id, producerId: req.producerId },
    data: {
      startDate: new Date(nextStart),
      endDate: new Date(nextEnd),
      ...(reason !== undefined && { reason: reason || null }),
    },
    select: absenceSelect,
  });

  await logAudit(req, 'UPDATE_PRODUCER', 'IMPORTANT', {
    type: 'PRODUCER',
    id: req.producerId,
    label: `Absence corrigée : ${describeAbsence(absence)}`,
  }, null, 'ABSENCE_CORRIGEE');

  res.json({ success: true, data: { absence } });
});

export const deleteOwnAbsence = ecriture('ANNULER_ABSENCE', lAbsence, async (req, res) => {
  const { id } = req.params;
  const existing = await absenceDeLaFerme(req, id);

  await prisma.producerAbsence.delete({ where: { id, producerId: req.producerId } });

  await logAudit(req, 'UPDATE_PRODUCER', 'IMPORTANT', {
    type: 'PRODUCER',
    id: req.producerId,
    label: `Absence annulée : ${describeAbsence(existing)}`,
  }, null, 'ABSENCE_ANNULEE');

  res.json({ success: true, message: 'Absence annulée' });
});
