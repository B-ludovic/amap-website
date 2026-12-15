import { asyncHandler } from '../middlewares/error.middleware.js';
import emailService from '../services/email.service.js';
import { prisma } from '../config/database.js';
import { HttpBadRequestError, HttpNotFoundError, httpStatusCodes } from '../utils/httpErrors.js';
import { ContactSchema } from '../utils/validation.schemas.js';
import { logAudit } from '../services/audit.service.js';
import { avisDeContactRetenu } from '../services/publicEmailGuard.service.js';

// POST /api/contact — Envoi d'un message de contact (public)
const sendContactMessage = asyncHandler(async (req, res) => {
  const parsed = ContactSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpBadRequestError(parsed.error.issues[0].message);
  }
  const { name, email, subject, message } = parsed.data;

  // 1. Sauvegarder en base
  const contactMessage = await prisma.contactMessage.create({
    data: { name, email, subject, message, status: 'UNREAD' }
  });

  // 2. Envoyer l'email à l'AMAP
  if (!(await avisDeContactRetenu())) {
    await emailService.sendContactMessage({ name, email, subject, message });
  }

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Message envoyé avec succès.',
    data: { id: contactMessage.id }
  });
});

// GET /api/admin/contact — Liste des messages (admin)
/* Les messages s'accumulent sans jamais être purgés : sans plafond, cette route
   renvoyait un jour l'intégralité de la boîte de réception en une réponse.
   Le compte des non-lus est calculé ici, indépendamment du filtre courant, pour
   que les pastilles de l'en-tête et du menu n'aient plus à rapatrier toute la
   liste pour la compter. */
const getAllContactMessages = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;

  const parsedPage = Math.max(parseInt(page) || 1, 1);
  const parsedLimit = Math.min(parseInt(limit) || 20, 100);
  const where = status ? { status } : {};

  const [messages, total, unread] = await Promise.all([
    prisma.contactMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (parsedPage - 1) * parsedLimit,
      take: parsedLimit
    }),
    prisma.contactMessage.count({ where }),
    prisma.contactMessage.count({ where: { status: 'UNREAD' } })
  ]);

  res.json({
    success: true,
    data: {
      messages,
      unread,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit)
      }
    }
  });
});

// PUT /api/admin/contact/:id/status — Mettre à jour le statut (admin)
const updateContactMessageStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const allowedStatuses = ['UNREAD', 'READ', 'ARCHIVED'];
  if (!allowedStatuses.includes(status)) {
    throw new HttpBadRequestError('Statut invalide. Valeurs acceptées : UNREAD, READ, ARCHIVED.');
  }

  const existing = await prisma.contactMessage.findUnique({ where: { id } });
  if (!existing) {
    throw new HttpNotFoundError('Message non trouvé.');
  }

  const updated = await prisma.contactMessage.update({
    where: { id },
    data: { status }
  });

  res.json({ success: true, data: { message: updated } });
});

// DELETE /api/admin/contact/:id — Supprimer un message (admin)
const deleteContactMessage = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.contactMessage.findUnique({ where: { id } });
  if (!existing) {
    throw new HttpNotFoundError('Message non trouvé.');
  }

  await prisma.contactMessage.delete({ where: { id } });

  await logAudit(req, 'DELETE_CONTACT_MESSAGE', 'IMPORTANT', {
    type: 'CONTACT_MESSAGE',
    id,
    label: existing.subject
  });

  res.json({ success: true, message: 'Message supprimé.' });
});

export {
  sendContactMessage,
  getAllContactMessages,
  updateContactMessageStatus,
  deleteContactMessage
};
