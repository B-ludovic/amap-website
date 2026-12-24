/* Le catalogue des messages du site, partagé par les tests.

   Écrit à la main plutôt que dérivé du service : c'est l'écart entre les deux
   que le test de complétude doit voir.

   `public` dit vers quelle porte la mention des droits doit conduire —
   « adherent » l'espace, « candidat » l'adresse de l'association, « interne »
   aucune. */

import {
  adherente,
  candidateProductrice,
  contrat,
  contratEnAttente,
  demandeAbonnement,
  permanence,
  cheque,
  panierHebdomadaire,
  lettreDInformation,
  annonceDeService,
  commandeEpicerie,
  contratSigne,
  demandeContrat,
  depots,
} from './destinataires.js';

export function messagesSortants(emails) {
  return [
    {
      nom: 'bienvenue', methode: 'sendWelcomeEmail', kind: 'WELCOME', public: 'adherent',
      envoyer: () => emails.sendWelcomeEmail(adherente),
    },
    {
      nom: 'vérification d\'adresse', methode: 'sendEmailVerification', kind: 'EMAIL_VERIFICATION', public: 'adherent',
      envoyer: () => emails.sendEmailVerification(adherente, 'jeton-de-test'),
    },
    {
      nom: 'compte déjà existant', methode: 'sendAccountAlreadyExists', kind: 'ACCOUNT_ALREADY_EXISTS', public: 'adherent',
      envoyer: () => emails.sendAccountAlreadyExists(adherente),
    },
    {
      nom: 'mot de passe oublié', methode: 'sendPasswordResetEmail', kind: 'PASSWORD_RESET', public: 'adherent',
      envoyer: () => emails.sendPasswordResetEmail(adherente, 'jeton-de-test'),
    },
    {
      nom: 'mot de passe modifié', methode: 'sendPasswordChanged', kind: 'PASSWORD_CHANGED', public: 'adherent',
      envoyer: () => emails.sendPasswordChanged(adherente),
    },
    {
      nom: 'connexion administrateur', methode: 'sendAdminLoginNotice', kind: 'ADMIN_LOGIN_NOTICE', public: 'adherent',
      envoyer: () => emails.sendAdminLoginNotice(adherente, { ip: '203.0.113.7' }),
    },
    {
      nom: 'tentatives de connexion administrateur', methode: 'sendAdminLoginFailuresNotice', kind: 'ADMIN_LOGIN_FAILURES_NOTICE', public: 'adherent',
      envoyer: () => emails.sendAdminLoginFailuresNotice(adherente, { echecs: 5 }),
    },
    {
      nom: 'double authentification activée', methode: 'sendTotpChanged', kind: 'TOTP_CHANGED', public: 'adherent',
      envoyer: () => emails.sendTotpChanged(adherente, { actif: true }),
    },
    {
      nom: 'double authentification désactivée', methode: 'sendTotpChanged', kind: 'TOTP_CHANGED', public: 'adherent',
      envoyer: () => emails.sendTotpChanged(adherente, { actif: false }),
    },
    {
      nom: 'double authentification retirée par un admin', methode: 'sendTotpChanged', kind: 'TOTP_CHANGED', public: 'adherent',
      envoyer: () => emails.sendTotpChanged(adherente, { actif: false, par: { firstName: 'Awa', lastName: 'Diallo' } }),
    },
    {
      nom: 'nouvelle adresse à confirmer', methode: 'sendEmailChangeConfirmation', kind: 'EMAIL_CHANGE_CONFIRMATION', public: 'adherent',
      envoyer: () => emails.sendEmailChangeConfirmation(adherente, 'camille.nouvelle@example.org', 'jeton-de-test'),
    },
    {
      // L'ancienne adresse n'ouvre plus aucun compte : comme un candidat, elle écrit à l'association.
      nom: 'adresse email modifiée', methode: 'sendEmailChanged', kind: 'EMAIL_CHANGED', public: 'candidat',
      envoyer: () => emails.sendEmailChanged(adherente),
    },
    {
      nom: 'demande d\'abonnement reçue', methode: 'sendSubscriptionRequestConfirmation', kind: 'SUBSCRIPTION_REQUEST_CONFIRMATION', public: 'adherent',
      envoyer: () => emails.sendSubscriptionRequestConfirmation(demandeAbonnement),
    },
    {
      /* Classé « candidat » à dessein : le compte est fermé quand ce message
         part, renvoyer vers l'espace adhérent serait une porte close. */
      nom: 'compte supprimé', methode: 'sendAccountDeleted', kind: 'ACCOUNT_DELETED', public: 'candidat',
      envoyer: () => emails.sendAccountDeleted(adherente, { effaceLe: new Date('2026-11-14T12:00:00Z') }),
    },
    {
      nom: 'rôle modifié', methode: 'sendRoleChanged', kind: 'ROLE_CHANGED', public: 'adherent',
      envoyer: () => emails.sendRoleChanged(adherente, { role: 'ADMIN', ancienRole: 'MEMBER' }),
    },
    {
      nom: 'demande en liste d\'attente', methode: 'sendSubscriptionRequestWaitlisted', kind: 'SUBSCRIPTION_REQUEST_WAITLISTED', public: 'adherent',
      envoyer: () => emails.sendSubscriptionRequestWaitlisted(demandeAbonnement),
    },
    {
      nom: 'demande refusée', methode: 'sendSubscriptionRequestRejected', kind: 'SUBSCRIPTION_REQUEST_REJECTED', public: 'adherent',
      envoyer: () => emails.sendSubscriptionRequestRejected(demandeAbonnement),
    },
    {
      nom: 'contrat activé', methode: 'sendSubscriptionConfirmation', kind: 'SUBSCRIPTION_CONFIRMATION', public: 'adherent',
      envoyer: () => emails.sendSubscriptionConfirmation(contrat, adherente),
    },
    {
      nom: 'contrat enregistré, règlement attendu', methode: 'sendSubscriptionConfirmation', kind: 'SUBSCRIPTION_CONFIRMATION', public: 'adherent',
      envoyer: () => emails.sendSubscriptionConfirmation(contratEnAttente, adherente, { paymentType: '4' }),
    },
    {
      nom: 'contrat arrivé à échéance', methode: 'sendSubscriptionExpired', kind: 'SUBSCRIPTION_EXPIRED', public: 'adherent',
      envoyer: () => emails.sendSubscriptionExpired({ ...contrat, endDate: new Date('2026-12-31T12:00:00Z') }, adherente),
    },
    {
      nom: 'contrat bientôt échu', methode: 'sendRenewalReminderEmail', kind: 'RENEWAL_REMINDER', public: 'adherent',
      envoyer: () => emails.sendRenewalReminderEmail(contrat, adherente),
    },
    {
      nom: 'contrat annulé', methode: 'sendSubscriptionCancellation', kind: 'SUBSCRIPTION_CANCELLATION', public: 'adherent',
      envoyer: () => emails.sendSubscriptionCancellation(contrat, adherente),
    },
    {
      nom: 'chèque bientôt encaissé', methode: 'sendChequeDepositNotice', kind: 'CHEQUE_DEPOSIT_NOTICE', public: 'adherent',
      envoyer: () => emails.sendChequeDepositNotice({ payment: cheque, subscription: contrat, user: adherente, rang: 3, total: 4 }),
    },
    {
      nom: 'virement bientôt attendu', methode: 'sendTransferDueNotice', kind: 'TRANSFER_DUE_NOTICE', public: 'adherent',
      envoyer: () => emails.sendTransferDueNotice({ payment: { ...cheque, method: 'TRANSFER', status: 'EXPECTED' }, subscription: contrat, user: adherente, rang: 2, total: 4 }),
    },
    {
      nom: 'permanence confirmée', methode: 'sendShiftConfirmation', kind: 'SHIFT_CONFIRMATION', public: 'adherent',
      envoyer: () => emails.sendShiftConfirmation(permanence, adherente),
    },
    {
      nom: 'rappel de permanence', methode: 'sendShiftReminder', kind: 'SHIFT_REMINDER', public: 'adherent',
      envoyer: () => emails.sendShiftReminder(permanence, adherente, { volunteerId: 'inscription-de-test-0001' }),
    },
    {
      nom: 'proposition de permanence non retenue', methode: 'sendShiftRefusal', kind: 'SHIFT_REFUSAL', public: 'adherent',
      envoyer: () => emails.sendShiftRefusal(permanence, adherente),
    },
    {
      nom: 'permanence annulée', methode: 'sendShiftCancellation', kind: 'SHIFT_CANCELLATION', public: 'adherent',
      envoyer: () => emails.sendShiftCancellation(permanence, adherente),
    },
    {
      nom: 'désinscription d\'une permanence', methode: 'sendShiftWithdrawal', kind: 'SHIFT_WITHDRAWAL', public: 'adherent',
      envoyer: () => emails.sendShiftWithdrawal(permanence, adherente),
    },
    {
      nom: 'retrait d\'une permanence', methode: 'sendShiftRemoval', kind: 'SHIFT_REMOVAL', public: 'adherent',
      envoyer: () => emails.sendShiftRemoval(permanence, adherente),
    },
    {
      nom: 'permanence déplacée', methode: 'sendShiftRescheduled', kind: 'SHIFT_RESCHEDULED', public: 'adherent',
      envoyer: () => emails.sendShiftRescheduled({ ...permanence, startTime: '17h30' }, adherente, { before: permanence }),
    },
    {
      nom: 'panier de la semaine', methode: 'sendWeeklyBasketNotification', kind: 'WEEKLY_BASKET', public: 'adherent',
      envoyer: () => emails.sendWeeklyBasketNotification(panierHebdomadaire, [{ ...adherente }]),
    },
    {
      nom: 'lettre d\'information', methode: 'sendNewsletter', kind: 'NEWSLETTER', public: 'adherent',
      envoyer: () => emails.sendNewsletter(lettreDInformation, [{ ...adherente }]),
    },
    {
      nom: 'annonce de service', methode: 'sendNewsletter', kind: 'NEWSLETTER', public: 'adherent',
      envoyer: () => emails.sendNewsletter(annonceDeService, [{ ...adherente }]),
    },
    {
      nom: 'candidature reçue', methode: 'sendProducerInquiryConfirmation', kind: 'PRODUCER_INQUIRY_CONFIRMATION', public: 'candidat',
      envoyer: () => emails.sendProducerInquiryConfirmation(candidateProductrice),
    },
    {
      nom: 'candidature acceptée', methode: 'sendProducerInquiryAccepted', kind: 'PRODUCER_INQUIRY_ACCEPTED', public: 'candidat',
      envoyer: () => emails.sendProducerInquiryAccepted(candidateProductrice),
    },
    {
      nom: 'candidature refusée', methode: 'sendProducerInquiryRejected', kind: 'PRODUCER_INQUIRY_REJECTED', public: 'candidat',
      envoyer: () => emails.sendProducerInquiryRejected(candidateProductrice),
    },
    {
      nom: 'message de contact', methode: 'sendContactMessage', kind: 'CONTACT_MESSAGE', public: 'interne',
      envoyer: () => emails.sendContactMessage({ name: 'Paul Girard', email: 'paul@example.org', subject: 'Une question', message: 'Bonjour' }),
    },
    {
      nom: 'désistement signalé à l\'équipe', methode: 'sendShiftWithdrawalNotice', kind: 'SHIFT_WITHDRAWAL_NOTICE', public: 'interne',
      envoyer: () => emails.sendShiftWithdrawalNotice(permanence, adherente, { volunteer: adherente, confirmedCount: 1 }),
    },
    {
      nom: 'contrat signé, à l\'adhérent', methode: 'sendExtraContractOrderSigned', kind: 'EXTRA_CONTRACT_ORDER_SIGNED', public: 'adherent',
      envoyer: () => emails.sendExtraContractOrderSigned(contratSigne),
    },
    {
      nom: 'contrat signé, avis à l\'équipe', methode: 'sendExtraContractOrderNotice', kind: 'EXTRA_CONTRACT_ORDER_NOTICE', public: 'interne',
      envoyer: () => emails.sendExtraContractOrderNotice(contratSigne),
    },
    {
      nom: 'contrat annulé', methode: 'sendExtraContractOrderCancelled', kind: 'EXTRA_CONTRACT_ORDER_CANCELLED', public: 'adherent',
      envoyer: () => emails.sendExtraContractOrderCancelled({ ...contratSigne, status: 'CANCELLED' }),
    },
    {
      nom: 'contrat à corriger', methode: 'sendExtraContractOrderReopened', kind: 'EXTRA_CONTRACT_ORDER_REOPENED', public: 'adherent',
      envoyer: () => emails.sendExtraContractOrderReopened({ ...contratSigne, status: 'REOPENED', payments: [] }),
    },
    {
      nom: 'avis de livraison épicerie', methode: 'sendExtraContractDeliveryNotice', kind: 'EXTRA_CONTRACT_DELIVERY_NOTICE', public: 'adherent',
      envoyer: () => emails.sendExtraContractDeliveryNotice({
        order: commandeEpicerie,
        date: commandeEpicerie.lines[0].date,
        lignes: [commandeEpicerie.lines[0]],
        premier: commandeEpicerie.payments[0],
        second: commandeEpicerie.payments[1],
        ref: 'avis-de-test-0001',
      }),
    },
    {
      nom: 'livraison épicerie déplacée', methode: 'sendExtraContractDeliveryNotice', kind: 'EXTRA_CONTRACT_DELIVERY_NOTICE', public: 'adherent',
      envoyer: () => emails.sendExtraContractDeliveryNotice({
        order: commandeEpicerie,
        date: commandeEpicerie.lines[0].date,
        ancienneDate: new Date('2027-05-25T22:00:00.000Z'),
        lignes: [commandeEpicerie.lines[0]],
        premier: commandeEpicerie.payments[0],
        second: commandeEpicerie.payments[1],
        ref: 'avis-de-test-0002',
      }),
    },
    {
      nom: 'avis de règlement épicerie', methode: 'sendExtraContractPaymentNotice', kind: 'EXTRA_CONTRACT_PAYMENT_NOTICE', public: 'adherent',
      envoyer: () => emails.sendExtraContractPaymentNotice({ order: commandeEpicerie, payment: commandeEpicerie.payments[1] }),
    },
    {
      nom: 'demande de contrat signalée à l\'équipe', methode: 'sendExtraContractRequestNotice', kind: 'EXTRA_CONTRACT_REQUEST_NOTICE', public: 'interne',
      envoyer: () => emails.sendExtraContractRequestNotice(demandeContrat),
    },
    {
      nom: 'demande de contrat à l\'étude', methode: 'sendExtraContractRequestInProgress', kind: 'EXTRA_CONTRACT_REQUEST_IN_PROGRESS', public: 'adherent',
      envoyer: () => emails.sendExtraContractRequestInProgress(demandeContrat),
    },
    {
      nom: 'demande de contrat acceptée', methode: 'sendExtraContractRequestApproved', kind: 'EXTRA_CONTRACT_REQUEST_APPROVED', public: 'adherent',
      envoyer: () => emails.sendExtraContractRequestApproved(demandeContrat),
    },
    {
      nom: 'saison ouverte pour un accord', methode: 'sendExtraContractSeasonOpened', kind: 'EXTRA_CONTRACT_SEASON_OPENED', public: 'adherent',
      envoyer: () => emails.sendExtraContractSeasonOpened(demandeContrat, { prochaineLivraison: new Date('2027-06-01T22:00:00.000Z') }),
    },
    {
      nom: 'demande de contrat refusée', methode: 'sendExtraContractRequestRejected', kind: 'EXTRA_CONTRACT_REQUEST_REJECTED', public: 'adherent',
      envoyer: () => emails.sendExtraContractRequestRejected(demandeContrat),
    },
    {
      nom: 'accès producteur ouvert', methode: 'sendProducerAccessApproved', kind: 'PRODUCER_ACCESS_APPROVED', public: 'adherent',
      envoyer: () => emails.sendProducerAccessApproved(adherente, { requestId: 'demande-acces-0001', farmName: 'Ferme des Trois Chênes' }),
    },
    {
      nom: 'accès producteur refusé', methode: 'sendProducerAccessRejected', kind: 'PRODUCER_ACCESS_REJECTED', public: 'adherent',
      envoyer: () => emails.sendProducerAccessRejected(adherente, { requestId: 'demande-acces-0001', nextRequestAt: new Date('2027-01-23T11:00:00.000Z') }),
    },
    {
      nom: 'accès producteur retiré', methode: 'sendProducerAccessRevoked', kind: 'PRODUCER_ACCESS_REVOKED', public: 'adherent',
      envoyer: () => emails.sendProducerAccessRevoked(adherente, { requestId: 'demande-acces-0001', farmName: 'Ferme des Trois Chênes', nextRequestAt: new Date('2027-01-23T11:00:00.000Z') }),
    },
    {
      nom: 'demande d\'abonnement signalée à l\'équipe', methode: 'sendSubscriptionRequestNotice', kind: 'SUBSCRIPTION_REQUEST_NOTICE', public: 'interne',
      envoyer: () => emails.sendSubscriptionRequestNotice(depots.abonnement),
    },
    {
      nom: 'candidature signalée à l\'équipe', methode: 'sendProducerInquiryNotice', kind: 'PRODUCER_INQUIRY_NOTICE', public: 'interne',
      envoyer: () => emails.sendProducerInquiryNotice(depots.candidature),
    },
    {
      nom: 'demande d\'accès producteur signalée à l\'équipe', methode: 'sendProducerAccessRequestNotice', kind: 'PRODUCER_ACCESS_REQUEST_NOTICE', public: 'interne',
      envoyer: () => emails.sendProducerAccessRequestNotice(depots.acces, adherente),
    },
    {
      nom: 'proposition de permanence signalée à l\'équipe', methode: 'sendShiftProposalNotice', kind: 'SHIFT_PROPOSAL_NOTICE', public: 'interne',
      envoyer: () => emails.sendShiftProposalNotice(permanence, adherente, { proposalId: 'proposition-de-test-0001', confirmedCount: 1 }),
    },
  ];
}
