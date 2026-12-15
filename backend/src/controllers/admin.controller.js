import { AuditAction } from '@prisma/client';
import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import {
  HttpNotFoundError,
  HttpBadRequestError,
  HttpConflictError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { ProducerSchema, UpdateProducerSchema, ProductSchema, UpdateProductSchema, BasketTypeSchema, BlogPostSchema } from '../utils/validation.schemas.js';
import { logAudit } from '../services/audit.service.js';
import { confirmPassword } from '../services/reauth.service.js';
import { announceWithdrawal, releaseUpcomingShifts } from '../services/shiftRelease.service.js';
import { revokeProducerAccess } from '../services/producerAccess.service.js';
import { runningContracts } from '../services/runningContract.service.js';
import emailService from '../services/email.service.js';
import { DELETED_ACCOUNT_RETENTION_DAYS } from '../jobs/dataRetention.job.js';
import { normalizeTitleCase, normalizeProductName } from '../utils/normalize.js';
import { getUtcDayBounds } from '../utils/closurePeriod.js';

// Refus d'un geste admin qui protège un rattachement producteur ou une demande de suppression.
const refusAdmin = (req, cible, geste, motif) =>
  logAudit(req, 'FAILED_PRODUCER_ADMIN_WRITE', 'IMPORTANT', cible, { motif, geste }, motif);

// GESTION DES PRODUCTEURS //

/* Champs de la fiche de ferme : le formulaire admin renvoie « » pour ce qui
   n'a pas été rempli, on stocke null plutôt qu'une chaîne vide. */
const farmFields = (data) => ({
  city: data.city || null,
  postalCode: data.postalCode || null,
  distanceKm: data.distanceKm ?? null,
  certification: data.certification || 'NONE',
  farmDetailLabel: data.farmDetailLabel || null,
  farmDetail: data.farmDetail || null,
  partnerSince: data.partnerSince ?? null,
  website: data.website || null,
  address: data.address || null,
  representative: data.representative || null,
  siret: data.siret || null,
});

// Une seule ferme principale : en cocher une décoche l'autre, dans la même transaction.
const releaseMainPartner = (tx, keepId) =>
  tx.producer.updateMany({
    where: { isMainPartner: true, ...(keepId && { id: { not: keepId } }) },
    data: { isMainPartner: false },
  });

// CRÉER UN PRODUCTEUR
const createProducer = asyncHandler(async (req, res) => {
  const parsed = ProducerSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { name, description, email, phone, specialty, image, isMainPartner } = parsed.data;

  // Vérifier que l'email n'existe pas déjà
  const existingProducer = await prisma.producer.findUnique({
    where: { email }
  });

  if (existingProducer) {
    throw new HttpConflictError('Cet email est déjà utilisé');
  }

  const producer = await prisma.$transaction(async (tx) => {
    if (isMainPartner) await releaseMainPartner(tx);

    return tx.producer.create({
      data: {
        name: normalizeTitleCase(name),
        description,
        email,
        phone,
        specialty,
        image,
        isMainPartner: isMainPartner ?? false,
        ...farmFields(parsed.data)
      }
    });
  });

  await logAudit(req, 'CREATE_PRODUCER', 'IMPORTANT', { type: 'PRODUCER', id: producer.id, label: producer.name });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Producteur créé avec succès',
    data: { producer }
  });
});

// MODIFIER UN PRODUCTEUR
const updateProducer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = UpdateProducerSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { name, description, email, phone, specialty, image, isActive, isMainPartner } = parsed.data;

  const producer = await prisma.producer.findUnique({
    where: { id }
  });

  if (!producer) {
    throw new HttpNotFoundError('Producteur introuvable');
  }

  // Si l'email change, vérifier qu'il n'est pas déjà utilisé
  if (email && email !== producer.email) {
    const existingProducer = await prisma.producer.findUnique({
      where: { email }
    });

    if (existingProducer) {
      throw new HttpConflictError('Cet email est déjà utilisé');
    }
  }

  /* Verrou partagé avec l'approbation d'un accès : une fiche ne se désactive pas
     pendant qu'on y rattache un compte. */
  const updatedProducer = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Producer" WHERE id = ${id} FOR UPDATE`;

    if (isActive === false && await tx.user.count({ where: { producerId: id } }) > 0) {
      return null;
    }

    if (isMainPartner) await releaseMainPartner(tx, id);

    return tx.producer.update({
      where: { id },
      data: {
        name: name ? normalizeTitleCase(name) : undefined,
        description,
        email,
        phone,
        specialty,
        image,
        isActive,
        isMainPartner,
        ...farmFields(parsed.data)
      }
    });
  });

  if (!updatedProducer) {
    await refusAdmin(req, { type: 'PRODUCER', id, label: producer.name }, 'UPDATE_PRODUCER', 'FICHE_RATTACHEE');
    throw new HttpConflictError(
      'Impossible de désactiver ce producteur car un compte producteur y est rattaché. ' +
      'Veuillez d\'abord révoquer son accès.'
    );
  }

  await logAudit(req, 'UPDATE_PRODUCER', 'IMPORTANT', {
    type: 'PRODUCER',
    id,
    label: producer.name
  }, {
    before: { name: producer.name, isActive: producer.isActive, isMainPartner: producer.isMainPartner },
    after: { name: updatedProducer.name, isActive: updatedProducer.isActive, isMainPartner: updatedProducer.isMainPartner }
  });

  res.json({
    success: true,
    message: 'Producteur modifié avec succès',
    data: { producer: updatedProducer }
  });
});

// SUPPRIMER UN PRODUCTEUR 
const deleteProducer = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const producer = await prisma.producer.findUnique({
    where: { id },
    include: {
      products: true,
      _count: { select: { accounts: true } }
    }
  });

  if (!producer) {
    throw new HttpNotFoundError('Producteur introuvable');
  }

  // Vérifier si le producteur a des produits
  if (producer.products.length > 0) {
    throw new HttpConflictError(
      'Impossible de supprimer ce producteur car il a des produits associés. ' +
      'Veuillez d\'abord supprimer ou réassigner ses produits.'
    );
  }

  if (producer._count.accounts > 0) {
    await refusAdmin(req, { type: 'PRODUCER', id, label: producer.name }, 'DELETE_PRODUCER', 'FICHE_RATTACHEE');
    throw new HttpConflictError(
      'Impossible de supprimer ce producteur car un compte producteur y est rattaché. ' +
      'Veuillez d\'abord révoquer son accès.'
    );
  }

  await prisma.producer.delete({
    where: { id }
  });

  await logAudit(req, 'DELETE_PRODUCER', 'IMPORTANT', { type: 'PRODUCER', id, label: producer.name });

  res.json({
    success: true,
    message: 'Producteur supprimé avec succès'
  });
});

// RÉCUPÉRER TOUS LES PRODUCTEURS
const getAllProducers = asyncHandler(async (req, res) => {
  const producers = await prisma.producer.findMany({
    orderBy: {
      name: 'asc'
    },
    include: {
      _count: {
        select: { products: true }
      }
    }
  });

  res.json({
    success: true,
    data: producers
  });
});

// GESTION DES PRODUITS //

// CRÉER UN PRODUIT
const createProduct = asyncHandler(async (req, res) => {
  const parsed = ProductSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { name: rawName, producerId, category, description, isExample, isActive, seasons, basketSizes } = parsed.data;
  const name = normalizeProductName(rawName);

  const producer = await prisma.producer.findUnique({
    where: { id: producerId }
  });

  if (!producer) {
    throw new HttpNotFoundError('Producteur introuvable');
  }

  const existing = await prisma.product.findFirst({
    where: { name, producerId }
  });
  if (existing) {
    throw new HttpBadRequestError(`"${name}" existe déjà pour ce producteur`);
  }

  const product = await prisma.product.create({
    data: {
      name,
      producerId,
      category,
      description,
      isExample: isExample || false,
      isActive: isActive ?? true,
      seasons,
      basketSizes
    },
    include: {
      producer: true
    }
  });

  await logAudit(req, 'CREATE_PRODUCT', 'IMPORTANT', { type: 'PRODUCT', id: product.id, label: product.name });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Produit créé avec succès',
    data: { product }
  });
});

// MODIFIER UN PRODUIT
const updateProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const parsed = UpdateProductSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { name: rawName, producerId, category, description, isExample, isActive, seasons, basketSizes } = parsed.data;
  const name = normalizeProductName(rawName);

  if (producerId) {
    const producer = await prisma.producer.findUnique({
      where: { id: producerId }
    });

    if (!producer) {
      throw new HttpNotFoundError('Producteur introuvable');
    }
  }

  // Sous verrou : une demande de suppression du producteur ne passe pas entre la lecture et l'écriture.
  const issue = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;

    const product = await tx.product.findUnique({
      where: { id }
    });

    if (!product) {
      throw new HttpNotFoundError('Produit introuvable');
    }

    if (isActive === true && product.deletionRequestedAt) {
      return { suppressionDemandee: true, product };
    }

    const nextName = name ?? product.name;
    const nextProducerId = producerId ?? product.producerId;
    if (nextName !== product.name || nextProducerId !== product.producerId) {
      const doublon = await tx.product.findFirst({
        where: { name: nextName, producerId: nextProducerId, id: { not: id } },
        select: { id: true }
      });
      if (doublon) {
        throw new HttpBadRequestError(`"${nextName}" existe déjà pour ce producteur`);
      }
    }

    const updatedProduct = await tx.product.update({
      where: { id },
      data: {
        name,
        producerId,
        category,
        description,
        isExample,
        isActive,
        seasons,
        basketSizes
      },
      include: {
        producer: true
      }
    });

    return { product, updatedProduct };
  });

  if (issue.suppressionDemandee) {
    await refusAdmin(req, { type: 'PRODUCT', id, label: issue.product.name }, 'UPDATE_PRODUCT', 'SUPPRESSION_DEMANDEE');
    throw new HttpConflictError('Suppression demandée par le producteur : ce produit ne peut pas être réactivé tant que la demande est en cours.');
  }
  const { product, updatedProduct } = issue;

  await logAudit(req, 'UPDATE_PRODUCT', 'IMPORTANT', {
    type: 'PRODUCT',
    id,
    label: product.name
  }, {
    before: { name: product.name, isActive: product.isActive, isExample: product.isExample },
    after: { name: updatedProduct.name, isActive: updatedProduct.isActive, isExample: updatedProduct.isExample }
  });

  res.json({
    success: true,
    message: 'Produit modifié avec succès',
    data: { product: updatedProduct }
  });
});

// SUPPRIMER UN PRODUIT
const deleteProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      weeklyBasketItems: true
    }
  });

  if (!product) {
    throw new HttpNotFoundError('Produit introuvable');
  }

  if (product.weeklyBasketItems.length > 0) {
    throw new HttpConflictError(
      'Impossible de supprimer ce produit car il est utilisé dans des paniers. ' +
      'Veuillez d\'abord le retirer des paniers.'
    );
  }

  await prisma.product.delete({
    where: { id }
  });

  await logAudit(req, 'DELETE_PRODUCT', 'IMPORTANT', { type: 'PRODUCT', id, label: product.name });

  res.json({
    success: true,
    message: 'Produit supprimé avec succès'
  });
});

// RÉCUPÉRER TOUS LES PRODUITS
const getAllProducts = asyncHandler(async (req, res) => {
  const products = await prisma.product.findMany({
    /* Même filtre que le décompte du tableau de bord : sans lui, un produit
       retiré resterait listé ici alors qu'il n'est plus compté ailleurs. */
    where: { deletedAt: null },
    orderBy: {
      name: 'asc'
    },
    include: {
      producer: true
    }
  });

  res.json({
    success: true,
    data: products
  });
});

// CRÉER UN TYPE DE PANIER 
const createBasketType = asyncHandler(async (req, res) => {
  const parsed = BasketTypeSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { name, description, price, image } = parsed.data;
  const { products } = req.body;

  // Créer le panier avec ses produits
  const basketType = await prisma.basketType.create({
    data: {
      name,
      description,
      price,
      image,
      products: {
        create: products?.map(p => ({
          productId: p.productId,
          quantity: p.quantity
        })) || []
      }
    },
    include: {
      products: {
        include: {
          product: {
            include: {
              producer: true
            }
          }
        }
      }
    }
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Type de panier créé avec succès',
    data: { basketType }
  });
});

// MODIFIER UN TYPE DE PANIER 
const updateBasketType = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, description, price, image, isActive, products } = req.body;

  const basketType = await prisma.basketType.findUnique({
    where: { id }
  });

  if (!basketType) {
    throw new HttpNotFoundError('Type de panier introuvable');
  }

  if (price && price <= 0) {
    throw new HttpBadRequestError('Le prix doit être supérieur à 0');
  }

  // Si on met à jour les produits, on supprime les anciens et on recrée
  if (products) {
    await prisma.basketTypeProduct.deleteMany({
      where: { basketTypeId: id }
    });
  }

  const updatedBasketType = await prisma.basketType.update({
    where: { id },
    data: {
      name,
      description,
      price,
      image,
      isActive,
      ...(products && {
        products: {
          create: products.map(p => ({
            productId: p.productId,
            quantity: p.quantity
          }))
        }
      })
    },
    include: {
      products: {
        include: {
          product: {
            include: {
              producer: true
            }
          }
        }
      }
    }
  });

  res.json({
    success: true,
    message: 'Type de panier modifié avec succès',
    data: { basketType: updatedBasketType }
  });
});

// RÉCUPÉRER TOUS LES TYPES DE PANIERS
const getAllBasketTypes = asyncHandler(async (req, res) => {
  const basketTypes = await prisma.basketType.findMany({
    include: {
      availabilities: {
        include: {
          weeklyBasket: true
        }
      }
    },
    orderBy: {
      size: 'asc'
    }
  });

  res.json({
    success: true,
    basketTypes
  });
});

// SUPPRIMER UN TYPE DE PANIER 
const deleteBasketType = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const basketType = await prisma.basketType.findUnique({
    where: { id },
    include: {
      availabilities: true
    }
  });

  if (!basketType) {
    throw new HttpNotFoundError('Type de panier introuvable');
  }

  // Vérifier s'il y a des disponibilités associées
  if (basketType.availabilities.length > 0) {
    throw new HttpConflictError(
      'Impossible de supprimer ce type de panier car il a des disponibilités associées. ' +
      'Veuillez d\'abord les supprimer.'
    );
  }

  await prisma.basketType.delete({
    where: { id }
  });

  res.json({
    success: true,
    message: 'Type de panier supprimé avec succès'
  });
});


// GESTION DES UTILISATEURS //

// RÉCUPÉRER UN UTILISATEUR PAR EMAIL

// Les valeurs de l'enum UserRole : un filtre hors liste partirait en erreur Prisma.
const USER_ROLES = ['MEMBER', 'VOLUNTEER', 'PRODUCER', 'ADMIN'];

// RÉCUPÉRER TOUS LES UTILISATEURS
const getAllUsers = asyncHandler(async (req, res) => {
  const { role, search, page = 1, limit = 20 } = req.query;
  if (role && !USER_ROLES.includes(role)) {
    throw new HttpBadRequestError(`Rôle invalide. Valeurs autorisées : ${USER_ROLES.join(', ')}`);
  }
  const parsedPage = Math.max(parseInt(page) || 1, 1);
  const parsedLimit = Math.min(parseInt(limit) || 20, 100);

  const skip = (parsedPage - 1) * parsedLimit;

  /* La recherche porte sur le nom, le prénom et l'email. Elle doit passer par
     la base et non par un filtre côté navigateur : la liste est paginée, un
     filtre local ne verrait que la page affichée. */
  const trimmedSearch = typeof search === 'string' ? search.trim() : '';

  const where = {
    deletedAt: null, // Exclure les soft deleted
    ...(role && { role }),
    ...(trimmedSearch && {
      OR: [
        { firstName: { contains: trimmedSearch, mode: 'insensitive' } },
        { lastName: { contains: trimmedSearch, mode: 'insensitive' } },
        { email: { contains: trimmedSearch, mode: 'insensitive' } }
      ]
    })
  };

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: parsedLimit,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        emailVerified: true,
        totpEnabledAt: true,
        createdAt: true,
        updatedAt: true,
        producer: { select: { id: true, name: true } },
        _count: {
          select: {
            subscriptions: true,
            shiftVolunteers: true
          }
        },
        subscriptions: {
          select: {
            _count: { select: { pickups: true } }
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    }),
    prisma.user.count({ where })
  ]);

  const mappedUsers = users.map(({ subscriptions, ...rest }) => ({
    ...rest,
    _count: {
      ...rest._count,
      pickups: subscriptions.reduce((sum, s) => sum + s._count.pickups, 0)
    }
  }));

  res.json({
    success: true,
    data: {
      users: mappedUsers,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit)
      }
    }
  });
});

// ANNUAIRE DES COMPTES (ADMIN)
// Tous les comptes actifs, sans pagination : la recherche se fait dans le navigateur, accents compris.
const getUserDirectory = asyncHandler(async (req, res) => {
  const users = await prisma.user.findMany({
    where: { deletedAt: null },
    select: { id: true, firstName: true, lastName: true, email: true },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }]
  });

  res.json({ success: true, data: users });
});

// CHANGER LE RÔLE D'UN UTILISATEUR
const changeUserRole = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const { role, password } = req.body;

  const validRoles = ['MEMBER', 'VOLUNTEER', 'ADMIN'];

  if (!role || !validRoles.includes(role)) {
    throw new HttpBadRequestError(`Rôle invalide. Valeurs autorisées : ${validRoles.join(', ')}`);
  }

  if (userId === req.user.id) {
    throw new HttpBadRequestError('Vous ne pouvez pas modifier votre propre rôle');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true }
  });

  if (!user) {
    throw new HttpNotFoundError('Utilisateur introuvable');
  }

  const cible = { type: 'USER', id: userId, label: user.email };

  await confirmPassword(req, password, {
    cible,
    details: { geste: 'CHANGE_USER_ROLE', oldRole: user.role, newRole: role },
    refus: 'le rôle n\'a pas été modifié'
  });

  // Compte relu sous verrou, comme dans l'approbation : la lecture d'avant le mot de passe peut être périmée.
  const issue = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const courant = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, producerId: true, deletedAt: true }
    });

    if (!courant) {
      throw new HttpNotFoundError('Utilisateur introuvable');
    }

    if (courant.deletedAt) {
      throw new HttpBadRequestError('Cet utilisateur est supprimé');
    }

    // Rôle et rattachement ne se retirent qu'ensemble, par la révocation.
    if (courant.role === 'PRODUCER' || courant.producerId) {
      return { rattache: true };
    }

    if (courant.role === 'ADMIN' && role !== 'ADMIN') {
      const admins = await tx.user.count({
        where: { role: 'ADMIN', deletedAt: null }
      });

      if (admins <= 1) {
        throw new HttpBadRequestError('Impossible de rétrograder le dernier administrateur');
      }
    }

    const updatedUser = await tx.user.update({
      where: { id: userId },
      data: { role },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true
      }
    });

    return { updatedUser, ancienRole: courant.role };
  });

  if (issue.rattache) {
    await refusAdmin(req, cible, 'CHANGE_USER_ROLE', 'COMPTE_PRODUCTEUR');
    throw new HttpConflictError('Ce compte est rattaché à une ferme : retirez d\'abord son accès producteur depuis l\'écran Accès espace producteur.');
  }

  const { updatedUser, ancienRole } = issue;

  await logAudit(req, 'CHANGE_USER_ROLE', 'CRITICAL', cible, { oldRole: ancienRole, newRole: role });

  /* Le rôle est relu en base à chaque requête : l'accès s'ouvre ou se ferme
     sur-le-champ, sans reconnexion. Sans message, la personne concernée
     découvre un écran apparu ou disparu sans explication. */
  if (ancienRole !== role) {
    await emailService.sendRoleChanged(updatedUser, { role, ancienRole });
  }

  res.json({
    success: true,
    message: 'Rôle modifié avec succès',
    data: { user: updatedUser }
  });
});

/* RETIRER LE SECOND FACTEUR D'UN AUTRE COMPTE
   Téléphone perdu, ou téléphone d'un intrus attaché au compte. Le sien se retire
   depuis « Mon compte », où le code est demandé : sinon un mot de passe volé
   suffirait à l'enlever. */
const resetUserTotp = asyncHandler(async (req, res) => {
  const { userId } = req.params;

  if (userId === req.user.id) {
    throw new HttpBadRequestError('Retirez votre propre double authentification depuis « Mon compte » : le code de votre application y est demandé.');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true, totpSecret: true, totpEnabledAt: true }
  });

  if (!user) {
    throw new HttpNotFoundError('Utilisateur introuvable');
  }

  if (!user.totpEnabledAt && !user.totpSecret) {
    throw new HttpConflictError('Ce compte n\'a pas de double authentification.');
  }

  const cible = { type: 'USER', id: userId, label: user.email };

  await confirmPassword(req, req.body?.password, {
    cible,
    details: { geste: 'TOTP_RESET_BY_ADMIN' },
    refus: 'la double authentification n\'a pas été retirée'
  });

  // Les sessions tombent avec le facteur : celle d'un intrus comprise.
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, tokenVersion: { increment: 1 } }
    }),
    prisma.totpRecoveryCode.deleteMany({ where: { userId } })
  ]);

  await logAudit(req, 'TOTP_RESET_BY_ADMIN', 'CRITICAL', cible);
  if (user.totpEnabledAt) {
    await emailService.sendTotpChanged(user, { actif: false, par: req.user });
  }

  res.json({ success: true, message: 'Double authentification retirée' });
});

// SUPPRIMER UN UTILISATEUR (SOFT DELETE) 
const deleteUser = asyncHandler(async (req, res) => {
  const { userId } = req.params;

  const user = await prisma.user.findUnique({
    where: { id: userId }
  });

  if (!user) {
    throw new HttpNotFoundError('Utilisateur introuvable');
  }

  if (user.deletedAt) {
    throw new HttpBadRequestError('Cet utilisateur est déjà supprimé');
  }

  // Ne pas permettre de se supprimer soi-même
  if (userId === req.user.id) {
    throw new HttpBadRequestError('Vous ne pouvez pas supprimer votre propre compte');
  }

  const { abonnements, commandes } = await runningContracts(userId);
  if (abonnements + commandes > 0) {
    const aFaire = [
      abonnements && `résiliez ${abonnements > 1 ? 'ses abonnements' : 'son abonnement'} depuis « Abonnements »`,
      commandes && `annulez ${commandes > 1 ? 'ses contrats' : 'son contrat'} depuis « Contrats », dans les commandes de la saison`,
    ].filter(Boolean).join(', et ');
    throw new HttpConflictError(`Ce compte porte un contrat en cours : ${aFaire}, puis supprimez le compte.`);
  }

  await confirmPassword(req, req.body?.password, {
    cible: { type: 'USER', id: userId, label: user.email },
    details: { geste: 'DELETE_USER' },
    refus: 'le compte n\'a pas été supprimé'
  });

  const { placesLiberees, revocation } = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { deletedAt: new Date() }
    });
    const revocation = await revokeProducerAccess(tx, userId, req.user.id);
    return { placesLiberees: await releaseUpcomingShifts(tx, userId), revocation };
  });

  await logAudit(req, 'DELETE_USER', 'CRITICAL', { type: 'USER', id: userId, label: user.email }, {
    releasedShifts: placesLiberees.length
  });

  if (revocation) {
    await logAudit(req, 'REVOKE_PRODUCER_ACCESS', 'CRITICAL', { type: 'USER', id: userId, label: user.email }, {
      cause: 'DELETE_USER', requestId: revocation.requestId, producerId: revocation.producerId
    });
  }

  await Promise.all(placesLiberees.map((place) => announceWithdrawal(place, { accountDeleted: true, actorId: req.user.id })));

  const effaceLe = new Date();
  effaceLe.setDate(effaceLe.getDate() + DELETED_ACCOUNT_RETENTION_DAYS);
  await emailService.sendAccountDeleted(user, { effaceLe, permanencesLiberees: placesLiberees.length, parLEquipe: true });

  res.json({
    success: true,
    message: 'Utilisateur supprimé avec succès',
    releasedShifts: placesLiberees.length
  });
});

// GESTION DU BLOG //

// CRÉER UN ARTICLE DE BLOG 
const createBlogPost = asyncHandler(async (req, res) => {
  const parsed = BlogPostSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { title, slug, content, excerpt, image, isPublished } = parsed.data;
  const authorId = req.user.id;

  // Vérifier que le slug n'existe pas déjà
  if (slug) {
    const existingPost = await prisma.blogPost.findUnique({
      where: { slug }
    });

    if (existingPost) {
      throw new HttpConflictError('Ce slug est déjà utilisé');
    }
  }

  const post = await prisma.blogPost.create({
    data: {
      title,
      slug: slug || title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, ''),
      content,
      excerpt,
      image,
      authorId,
      isPublished: isPublished || false,
      publishedAt: isPublished ? new Date() : null
    },
    include: {
      author: {
        select: {
          id: true,
          firstName: true,
          lastName: true
        }
      }
    }
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Article créé avec succès',
    data: { post }
  });
});

// MODIFIER UN ARTICLE DE BLOG 
const updateBlogPost = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { title, slug, content, excerpt, image, isPublished } = req.body;

  const post = await prisma.blogPost.findUnique({
    where: { id }
  });

  if (!post) {
    throw new HttpNotFoundError('Article introuvable');
  }

  // Si le slug change, vérifier qu'il n'est pas déjà utilisé
  if (slug && slug !== post.slug) {
    const existingPost = await prisma.blogPost.findUnique({
      where: { slug }
    });

    if (existingPost) {
      throw new HttpConflictError('Ce slug est déjà utilisé');
    }
  }

  const updatedPost = await prisma.blogPost.update({
    where: { id },
    data: {
      title,
      slug,
      content,
      excerpt,
      image,
      isPublished,
      ...(isPublished && !post.publishedAt && { publishedAt: new Date() })
    },
    include: {
      author: {
        select: {
          id: true,
          firstName: true,
          lastName: true
        }
      }
    }
  });

  res.json({
    success: true,
    message: 'Article modifié avec succès',
    data: { post: updatedPost }
  });
});

// SUPPRIMER UN ARTICLE DE BLOG 
const deleteBlogPost = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const post = await prisma.blogPost.findUnique({
    where: { id }
  });

  if (!post) {
    throw new HttpNotFoundError('Article introuvable');
  }

  await prisma.blogPost.delete({
    where: { id }
  });

  res.json({
    success: true,
    message: 'Article supprimé avec succès'
  });
});

// STATISTIQUES //

/* Tableau de bord : tout ce que la vue affiche vient d'ici, en une requête.
   Les montants sont renvoyés bruts en euros — le formatage se fait côté
   navigateur, à la main, pour éviter les écarts d'espaces entre Node et le
   client qui casseraient l'hydratation. */
const getStats = asyncHandler(async (req, res) => {
  // Récupérer différentes stats une par une pour identifier laquelle échoue
  const totalUsers = await prisma.user.count({
    where: { deletedAt: null }
  });

  const volunteers = await prisma.user.count({
    where: { deletedAt: null, role: 'VOLUNTEER' }
  });

  const totalProducers = await prisma.producer.count({
    where: { isActive: true }
  });

  const totalProducts = await prisma.product.count({
    where: { isActive: true, deletedAt: null }
  });

  const totalSubscriptions = await prisma.subscription.count();

  const activeSubscriptions = await prisma.subscription.count({
    where: { status: 'ACTIVE' }
  });

  const in30Days = new Date();
  in30Days.setDate(in30Days.getDate() + 30);
  const expiringSoon = await prisma.subscription.count({
    where: { status: 'ACTIVE', endDate: { gte: new Date(), lte: in30Days } }
  });

  const pendingRequests = await prisma.subscriptionRequest.count({
    where: { status: 'PENDING' }
  });

  const producerInquiries = await prisma.producerInquiry.count({
    where: { status: 'PENDING' }
  });

  const producerAccessRequests = await prisma.producerAccessRequest.count({
    where: { status: 'PENDING' }
  });

  const unreadMessages = await prisma.contactMessage.count({
    where: { status: 'UNREAD' }
  });

  /* Règlements : `paidAmount` compte les chèques reçus, en main ou remis à la
     ferme ; le reste dû est l'écart au prix du contrat. Seuls les contrats
     vivants entrent dans le calcul. */
  const engagedStatuses = ['ACTIVE', 'PAUSED'];
  const amounts = await prisma.subscription.aggregate({
    where: { status: { in: engagedStatuses } },
    _sum: { price: true, paidAmount: true }
  });

  const solidarityCount = await prisma.subscription.count({
    where: { status: { in: engagedStatuses }, pricingType: 'SOLIDARITY' }
  });

  const withoutPayment = await prisma.subscription.count({
    where: { status: { in: engagedStatuses }, paidAmount: { lte: 0 } }
  });

  const collected = amounts._sum.paidAmount || 0;
  const engagedTotal = amounts._sum.price || 0;

  /* Prochaine distribution : le panier à venir, publié ou non, avec la même
     bascule au jour que l'émargement. La permanence associée n'existe que si
     un créneau a été créé pour ce jour-là — sinon on ne renvoie rien plutôt
     qu'un « 0 / 2 » qui laisserait croire qu'un créneau attend des bénévoles. */
  const nextBasket = await prisma.weeklyBasket.findFirst({
    where: { distributionDate: { gte: getUtcDayBounds(new Date()).start } },
    select: { id: true, distributionDate: true, weekNumber: true, year: true, isPublished: true },
    orderBy: { distributionDate: 'asc' }
  });

  let nextShift = null;
  if (nextBasket) {
    const dayStart = new Date(nextBasket.distributionDate);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const shift = await prisma.shift.findFirst({
      where: { distributionDate: { gte: dayStart, lt: dayEnd } },
      select: {
        volunteersNeeded: true,
        _count: { select: { volunteers: { where: { status: 'CONFIRMED' } } } }
      }
    });

    if (shift) {
      nextShift = {
        needed: shift.volunteersNeeded,
        registered: shift._count.volunteers
      };
    }
  }

  const recentActivities = await prisma.subscription.findMany({
    take: 10,
    orderBy: { createdAt: 'desc' },
    include: {
      user: {
        select: {
          firstName: true,
          lastName: true,
          email: true
        }
      },
      pickupLocation: {
        select: {
          name: true
        }
      }
    }
  });

  res.json({
    success: true,
    data: {
      stats: {
        users: totalUsers,
        volunteers: volunteers,
        producers: totalProducers,
        products: totalProducts,
        subscriptions: totalSubscriptions,
        activeSubscriptions: activeSubscriptions,
        expiringSoon: expiringSoon,
        pendingRequests: pendingRequests,
        producerInquiries: producerInquiries,
        producerAccessRequests: producerAccessRequests,
        unreadMessages: unreadMessages,
        collected: collected,
        outstanding: Math.max(0, engagedTotal - collected),
        solidarity: solidarityCount,
        withoutPayment: withoutPayment
      },
      nextDistribution: nextBasket
        ? {
            id: nextBasket.id,
            date: nextBasket.distributionDate,
            weekNumber: nextBasket.weekNumber,
            year: nextBasket.year,
            isPublished: nextBasket.isPublished,
            shift: nextShift
          }
        : null,
      recentActivities: recentActivities
    }
  });
});

// RECHERCHE GLOBALE //

const globalSearch = asyncHandler(async (req, res) => {
  const { q } = req.query;
  if (!q || q.trim().length < 2) {
    return res.json({ success: true, data: { users: [], subscriptions: [], messages: [], newsletters: [] } });
  }
  if (q.trim().length > 100) {
    throw new HttpBadRequestError('La recherche ne peut pas dépasser 100 caractères.');
  }

  const term = q.trim();
  const mode = 'insensitive';
  const LIMIT = 4;

  const [users, subscriptions, messages, newsletters] = await Promise.all([
    prisma.user.findMany({
      where: {
        deletedAt: null,
        OR: [
          { firstName: { contains: term, mode } },
          { lastName: { contains: term, mode } },
          { email: { contains: term, mode } },
        ],
      },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
      take: LIMIT,
    }),
    prisma.subscription.findMany({
      where: {
        OR: [
          { subscriptionNumber: { contains: term, mode } },
          { user: { firstName: { contains: term, mode } } },
          { user: { lastName: { contains: term, mode } } },
        ],
      },
      select: { id: true, subscriptionNumber: true, status: true, user: { select: { firstName: true, lastName: true } } },
      take: LIMIT,
    }),
    prisma.contactMessage.findMany({
      where: {
        OR: [
          { name: { contains: term, mode } },
          { email: { contains: term, mode } },
          { subject: { contains: term, mode } },
        ],
      },
      select: { id: true, name: true, email: true, subject: true, status: true },
      take: LIMIT,
    }),
    prisma.newsletter.findMany({
      where: { subject: { contains: term, mode } },
      select: { id: true, subject: true, sentAt: true, sentCount: true },
      take: LIMIT,
    }),
  ]);

  res.json({ success: true, data: { users, subscriptions, messages, newsletters } });
});

// GESTION DES EXEMPLES //

// Récupérer les stats des exemples
const getExampleStats = asyncHandler(async (req, res) => {
  const [
    exampleProducers,
    exampleProducts,
    examplePickupLocations,
    totalProducers,
    totalProducts,
    totalPickupLocations
  ] = await Promise.all([
    prisma.producer.count({ where: { isExample: true } }),
    prisma.product.count({ where: { isExample: true } }),
    prisma.pickupLocation.count({ where: { isExample: true } }),
    prisma.producer.count(),
    prisma.product.count(),
    prisma.pickupLocation.count(),
  ]);

  res.json({
    success: true,
    data: {
      examples: {
        producers: exampleProducers,
        products: exampleProducts,
        pickupLocations: examplePickupLocations,
        total: exampleProducers + exampleProducts + examplePickupLocations
      },
      totals: {
        producers: totalProducers,
        products: totalProducts,
        pickupLocations: totalPickupLocations,
        total: totalProducers + totalProducts + totalPickupLocations
      }
    }
  });
});

// Supprimer tous les exemples
const deleteAllExamples = asyncHandler(async (req, res) => {
  await prisma.$transaction(async (tx) => {
    // 1. Supprimer les Products
    const deletedProducts = await tx.product.deleteMany({
      where: { isExample: true }
    });

    // 2. Supprimer les PickupLocations
    const deletedPickupLocations = await tx.pickupLocation.deleteMany({
      where: { isExample: true }
    });

    // 3. Supprimer les Producers (en dernier car Products dépend d'eux)
    const deletedProducers = await tx.producer.deleteMany({
      where: { isExample: true }
    });

    console.log('Exemples supprimés:', {
      products: deletedProducts.count,
      pickupLocations: deletedPickupLocations.count,
      producers: deletedProducers.count,
    });
  });

  await logAudit(req, 'DELETE_EXAMPLES', 'IMPORTANT');

  res.json({
    success: true,
    message: 'Tous les exemples ont été supprimés avec succès'
  });
});

// JOURNAL D'AUDIT //

const getAuditLogs = asyncHandler(async (req, res) => {
  const { severity, action, page = 1, limit = 50 } = req.query;
  const validSeverities = ['CRITICAL', 'IMPORTANT'];

  if (severity && !validSeverities.includes(severity)) {
    throw new HttpBadRequestError('Sévérité invalide');
  }

  if (action && !Object.hasOwn(AuditAction, action)) {
    throw new HttpBadRequestError('Action invalide');
  }
  const parsedPage = Math.max(parseInt(page) || 1, 1);
  const parsedLimit = Math.min(parseInt(limit) || 50, 200);
  const skip = (parsedPage - 1) * parsedLimit;

  const where = {
    ...(severity && { severity }),
    ...(action && { action }),
  };

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      skip,
      take: parsedLimit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.auditLog.count({ where }),
  ]);

  res.json({
    success: true,
    data: {
      logs,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit),
      },
    },
  });
});

export {
  createProducer,
  updateProducer,
  deleteProducer,
  getAllProducers,
  createProduct,
  updateProduct,
  deleteProduct,
  getAllProducts,
  getAllUsers,
  getUserDirectory,
  changeUserRole,
  resetUserTotp,
  deleteUser,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
  getStats,
  globalSearch,
  getExampleStats,
  deleteAllExamples,
  getAuditLogs
};