import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import {
  HttpBadRequestError,
  HttpConflictError,
  HttpNotFoundError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { ExtraContractSchema, UpdateExtraContractSchema } from '../utils/validation.schemas.js';

const valider = (schema, body) => {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  return parsed.data;
};

const FICHE = {
  id: true,
  slug: true,
  label: true,
  productLabel: true,
  numberPrefix: true,
  producerId: true,
  isVisible: true,
  createdAt: true,
  producer: { select: { id: true, name: true } },
};

const cible = (contrat) => ({ type: 'EXTRA_CONTRACT', id: contrat.id, label: contrat.label });

// Avant et après des seuls champs envoyés qui changent.
function ecart(avant, envoye) {
  const champs = Object.keys(envoye).filter((cle) => envoye[cle] !== undefined && envoye[cle] !== avant[cle]);
  return {
    before: Object.fromEntries(champs.map((cle) => [cle, avant[cle]])),
    after: Object.fromEntries(champs.map((cle) => [cle, envoye[cle]])),
  };
}

async function contratOu404(slug) {
  const contrat = await prisma.extraContract.findUnique({ where: { slug }, select: FICHE });
  if (!contrat) throw new HttpNotFoundError('Contrat introuvable');
  return contrat;
}

async function fermeExistante(producerId) {
  const ferme = await prisma.producer.findUnique({ where: { id: producerId }, select: { id: true } });
  if (!ferme) throw new HttpBadRequestError('Ferme introuvable');
}

async function prefixeLibre(numberPrefix, saufId = null) {
  const pris = await prisma.extraContract.findFirst({
    where: { numberPrefix, ...(saufId && { id: { not: saufId } }) },
    select: { label: true },
  });
  if (pris) throw new HttpConflictError(`Le préfixe ${numberPrefix} est déjà celui du « ${pris.label} »`);
}

// Course entre deux enregistrements : la contrainte unique tranche.
const doublon = (erreur) => {
  if (erreur?.code !== 'P2002') throw erreur;
  throw new HttpConflictError('Nom ou préfixe déjà pris par un autre contrat');
};

/* Ce que les commandes figent : la ferme dès la première, le type de produits
   imprimé et le préfixe dès la première acceptée, qui reçoit le numéro. */
async function verrous(contractId) {
  const duContrat = { season: { contractId } };
  const commandes = await prisma.extraContractOrder.count({ where: duContrat });
  const numerotees = await prisma.extraContractOrder.count({ where: { ...duContrat, number: { not: null } } });
  return { producer: commandes > 0, productLabel: numerotees > 0, numberPrefix: numerotees > 0 };
}

// CRÉATION (ADMIN) : éteinte, l'équipe la prépare avant de la montrer.
export const createContract = asyncHandler(async (req, res) => {
  const data = valider(ExtraContractSchema, req.body);
  if (data.producerId) await fermeExistante(data.producerId);

  const adresse = await prisma.extraContract.findUnique({ where: { slug: data.slug }, select: { label: true } });
  if (adresse) throw new HttpConflictError(`« ${adresse.label} » a déjà cette page : changez le nom, par exemple en y ajoutant la ferme`);
  await prefixeLibre(data.numberPrefix);

  const contrat = await prisma.extraContract.create({ data, select: FICHE }).catch(doublon);

  await logAudit(req, 'CREATE_EXTRA_CONTRACT', 'IMPORTANT', cible(contrat), {
    slug: contrat.slug,
    numberPrefix: contrat.numberPrefix,
    productLabel: contrat.productLabel,
    producerId: contrat.producerId,
    isVisible: contrat.isVisible,
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: contrat.isVisible
      ? `Contrat « ${contrat.label} » créé et montré aux adhérents`
      : `Contrat « ${contrat.label} » créé, pas encore montré aux adhérents`,
    data: contrat,
  });
});

const saisonOuverte = (contractId) => prisma.extraContractSeason.findFirst({
  where: { contractId, status: 'OPEN' },
  select: { id: true, label: true },
});

// FICHE (ADMIN) : avec ce que les commandes ont figé et la saison ouverte, qui empêche d'éteindre.
export const getContract = asyncHandler(async (req, res) => {
  const contrat = await contratOu404(req.params.slug);
  const saisons = await prisma.extraContractSeason.count({ where: { contractId: contrat.id } });

  res.json({
    success: true,
    data: { ...contrat, seasonsCount: saisons, openSeason: await saisonOuverte(contrat.id), locks: await verrous(contrat.id) },
  });
});

// MODIFICATION (ADMIN) : l'adresse ne change jamais, le reste tant que les commandes le permettent.
export const updateContract = asyncHandler(async (req, res) => {
  const envoye = valider(UpdateExtraContractSchema, req.body);
  if (Object.values(envoye).every((valeur) => valeur === undefined)) throw new HttpBadRequestError('Rien à modifier');

  const avant = await contratOu404(req.params.slug);
  const change = (champ) => envoye[champ] !== undefined && envoye[champ] !== avant[champ];
  const fige = await verrous(avant.id);

  if (change('producerId')) {
    if (fige.producer) {
      throw new HttpConflictError('Des commandes existent pour ce contrat : sa ferme ne change plus. Pour une autre ferme, créez un nouveau contrat.');
    }
    await fermeExistante(envoye.producerId);
  }
  if (change('productLabel') && fige.productLabel) {
    throw new HttpConflictError('Une commande est acceptée : le type de produits imprimé sur le contrat ne change plus.');
  }
  if (change('numberPrefix')) {
    if (fige.numberPrefix) throw new HttpConflictError('Des contrats portent déjà ce préfixe : il ne change plus.');
    await prefixeLibre(envoye.numberPrefix, avant.id);
  }
  // Éteint, le contrat ôterait aux adhérents de la saison ouverte l'accès à leur commande.
  if (envoye.isVisible === false && avant.isVisible) {
    const ouverte = await saisonOuverte(avant.id);
    if (ouverte) throw new HttpConflictError(`La saison « ${ouverte.label} » est ouverte aux commandes : fermez-la avant d'éteindre le contrat.`);
  }

  // Les saisons gardent la copie de la ferme du contrat.
  const [contrat] = await prisma.$transaction([
    prisma.extraContract.update({ where: { id: avant.id }, data: envoye, select: FICHE }),
    ...(change('producerId')
      ? [prisma.extraContractSeason.updateMany({ where: { contractId: avant.id }, data: { producerId: envoye.producerId } })]
      : []),
  ]).catch(doublon);

  const changement = ecart(avant, envoye);
  if (Object.keys(changement.after).length) {
    await logAudit(req, 'UPDATE_EXTRA_CONTRACT', 'IMPORTANT', cible(contrat), changement);
  }

  res.json({ success: true, message: 'Contrat modifié', data: contrat });
});

// SUPPRESSION (ADMIN) : seulement un contrat qui n'a encore servi à rien.
export const deleteContract = asyncHandler(async (req, res) => {
  const contrat = await contratOu404(req.params.slug);
  const message = 'Ce contrat a des saisons ou des intérêts : éteignez-le plutôt, rien ne sera effacé.';

  const saisons = await prisma.extraContractSeason.count({ where: { contractId: contrat.id } });
  const interets = await prisma.extraContractRequest.count({ where: { contractId: contrat.id } });
  if (saisons || interets) throw new HttpConflictError(message);

  try {
    await prisma.extraContract.delete({ where: { id: contrat.id } });
  } catch (erreur) {
    if (erreur?.code !== 'P2003') throw erreur;
    throw new HttpConflictError(message);
  }

  await logAudit(req, 'DELETE_EXTRA_CONTRACT', 'IMPORTANT', cible(contrat), { slug: contrat.slug });

  res.json({ success: true, message: `Contrat « ${contrat.label} » supprimé` });
});
