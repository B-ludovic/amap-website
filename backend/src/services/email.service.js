import nodemailer from 'nodemailer';
import DOMPurify from 'isomorphic-dompurify';
import { prisma } from '../config/database.js';
import { CONTACT_EMAIL } from '../config/association.js';
import { euroAmount, splitPayment, formatInstallments, modaliteDuContrat } from '../utils/subscriptionPricing.js';
import { overridesOptOut } from './newsletterAudience.service.js';
import { unsubscribePageUrl, unsubscribeHeaders } from '../utils/unsubscribeToken.js';
import { estSupprimee } from './emailSuppression.service.js';
import { renderEmail, emailButton, emailToText } from './emailTheme.js';
import { safeMessage } from '../utils/safeMessage.js';
import { parisLongDate, parisMonthYear, parisYear } from '../utils/parisDate.js';

/* Pool : sans lui chaque message rouvrait une connexion TCP + TLS + auth.
   Délais de garde : le défaut de nodemailer est de dix minutes sur un socket
   muet, de quoi immobiliser la boucle d'envoi. Valeurs calibrées pour Brevo
   depuis l'Europe — un relais plus lent demanderait de les relever. */
// Hors production, SMTP_HOST peut viser un capteur local ; la production reste sur Brevo.
const relaisLocal = process.env.NODE_ENV !== 'production' && process.env.SMTP_HOST;

const transporter = nodemailer.createTransport({
  host: relaisLocal ? process.env.SMTP_HOST : 'smtp-relay.brevo.com',
  port: relaisLocal ? Number(process.env.SMTP_PORT) || 587 : 587,
  secure: false,
  auth: {
    user: process.env.BREVO_SMTP_USER,
    pass: process.env.BREVO_SMTP_KEY,
  },

  pool: true,
  maxConnections: 3,
  maxMessages: 100,

  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
});

/* Une clé révoquée se découvrait au premier envoi raté. Avertissement et non
   arrêt : une coupure chez Brevo ne doit pas empêcher de consulter le site. */
if (process.env.NODE_ENV === 'production') {
  transporter.verify()
    .then(() => console.log('[Email] relais Brevo joignable'))
    .catch((error) => console.error(`[Email] relais Brevo INJOIGNABLE : ${safeMessage(error)}`));
}

// Les sockets du pool retiendraient le processus au redéploiement.
export function closeEmailTransport() {
  transporter.close();
}

const EMAIL_FROM = process.env.EMAIL_FROM || 'Aux P\'tits Pois <contact@auxptitspois.fr>';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

/* Fuseau nommé plutôt qu'hérité : l'hébergeur tourne en UTC, où 23 h 30 à Paris
   est encore la veille — dans un message qui sert à reconnaître son propre
   geste, l'heure doit être celle de l'horloge du destinataire. */
const dateEtHeure = (value) => new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'long',
  timeStyle: 'short',
}).format(new Date(value));

// Recopiée dans six messages avant d'être rassemblée dans config/association.js.
const AMAP_EMAIL = CONTACT_EMAIL;

// Les mêmes mots que l'espace adhérent et l'écran des utilisateurs.
const ROLE_LABELS = { MEMBER: 'Adhérent', VOLUNTEER: 'Bénévole', ADMIN: 'Administrateur' };

const BASKET_SIZE_ORDER = ['SMALL', 'LARGE'];
const BASKET_LIST_TITLES = { SMALL: 'Contenu de votre petit panier', LARGE: 'Contenu de votre grand panier' };

/* Deux portes pour deux publics : l'adhérent a un espace, le candidat
   producteur n'a pas de compte — l'y envoyer serait une porte fermée. */
const droitsViaEspace = () =>
  `Pour consulter, modifier ou supprimer vos données, <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">ouvrez votre espace adhérent</a>.`;

const droitsViaEmail = () =>
  `Pour consulter, modifier ou supprimer vos données, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.`;

const rgpdNote = (email, raison) =>
  `Cet email a été envoyé à ${escapeHtml(email)} ${raison}.<br>${droitsViaEspace()}`;

const rgpdNoteSansCompte = (email, raison) =>
  `Cet email a été envoyé à ${escapeHtml(email)} ${raison}.<br>${droitsViaEmail()}`;

// « 18:15 » se lit « 18 h 15 », et « 18:00 » « 18 h ».
const heureLisible = (heure) => escapeHtml(heure)
  .replace(/^(\d{1,2}):(\d{2})$/, (_, h, min) => `${Number(h)}\u00a0h${min === '00' ? '' : `\u00a0${min}`}`);

// Les consignes de l'équipe, lignes conservées ; rien quand il n'y en a pas.
const consignes = ({ notes }) => (notes
  ? `<p><strong>Consignes :</strong> ${escapeHtml(notes).replace(/\r?\n/g, '<br>')}</p>`
  : '');

// Entre guillemets : « de Le Verger » ne se dirait pas.
const deLaFerme = (nom) => (nom ? ` de la ferme «\u00a0<strong>${escapeHtml(nom)}</strong>\u00a0»` : '');

// Règlement d'une commande épicerie acceptée, d'après ses règlements créés : le 1er à la première livraison, le 2e à sa date propre.
function reglementEpicerie({ paymentMethod, payments, season }) {
  const [premier, second] = payments;
  const euros = (cents) => euroAmount(cents / 100);
  const beneficiaire = `«\u00a0${escapeHtml(season.chequePayee)}\u00a0»`;
  const livraison = parisLongDate(premier.dueDate);

  if (paymentMethod === 'TRANSFER') {
    return second
      ? `2 virements sur le compte de ${beneficiaire}\u00a0: ${euros(premier.amountCents)}, attendu pour votre première livraison, le ${livraison}, puis ${euros(second.amountCents)}, attendu pour le ${parisLongDate(second.dueDate)}.`
      : `1 virement de ${euros(premier.amountCents)} sur le compte de ${beneficiaire}, attendu pour votre première livraison, le ${livraison}.`;
  }
  return second
    ? `2 chèques à l'ordre de ${beneficiaire}\u00a0: ${euros(premier.amountCents)}, encaissé à votre première livraison, le ${livraison}, puis ${euros(second.amountCents)}, encaissé le ${parisLongDate(second.dueDate)}.`
    : `1 chèque de ${euros(premier.amountCents)} à l'ordre de ${beneficiaire}, encaissé à votre première livraison, le ${livraison}.`;
}

// Les produits d'une livraison, avec son total.
function tableauLivraison(lignes) {
  const euros = (cents) => euroAmount(cents / 100);
  const rangs = lignes.map((ligne) => `
          <tr>
            <td>${ligne.family ? `<span class="cell-muted">${escapeHtml(ligne.family)} · </span>` : ''}${escapeHtml(ligne.label)}</td>
            <td style="text-align:right; white-space:nowrap;">${ligne.quantity} × ${euros(ligne.unitPriceCents)}</td>
            <td style="text-align:right; white-space:nowrap;"><strong>${euros(ligne.quantity * ligne.unitPriceCents)}</strong></td>
          </tr>`).join('');
  const total = lignes.reduce((somme, ligne) => somme + ligne.quantity * ligne.unitPriceCents, 0);

  return `
            <table class="listing">
              <thead>
                <tr><th>Produit</th><th style="text-align:right;">Quantité</th><th style="text-align:right;">Montant</th></tr>
              </thead>
              <tbody>${rangs}</tbody>
              <tfoot>
                <tr><td colspan="2"><strong>Total de la livraison</strong></td><td style="text-align:right;"><strong>${euros(total)}</strong></td></tr>
              </tfoot>
            </table>`;
}

// Le contrat récapitulé : encadré, livraisons une à une, précisions de l'adhérent.
function contratEnDetail(order, statut = null) {
  const euros = (cents) => euroAmount(cents / 100);

  const livraisons = [];
  for (const ligne of order.lines) {
    const jour = parisLongDate(ligne.date);
    const livraison = livraisons.at(-1)?.jour === jour ? livraisons.at(-1) : null;
    if (livraison) livraison.lignes.push(ligne);
    else livraisons.push({ jour, lignes: [ligne] });
  }

  const tableaux = livraisons.map(({ jour, lignes }) => `
            <h3>Livraison du ${jour}</h3>${tableauLivraison(lignes)}`).join('');

  const ferme = order.season.producer;
  const producteur = [ferme.name, ferme.address, [ferme.postalCode, ferme.city].filter(Boolean).join(' '), ferme.email]
    .filter(Boolean)
    .map(escapeHtml)
    .join('<br>');
  const virement = order.paymentMethod === 'TRANSFER'
    ? `
              <p>Libellé à indiquer : <strong>${escapeHtml(order.number)}</strong>.</p>
              <p>L'équipe vous communique les coordonnées bancaires de ce compte.</p>`
    : '';
  const precisions = order.notes
    ? `<p><strong>Vos précisions :</strong><br>${escapeHtml(order.notes).replace(/\r?\n/g, '<br>')}</p>`
    : '';
  const ligneStatut = statut ? `
              <p><strong>Statut :</strong> ${statut}</p>` : '';

  return `<div class="info-box">
              <h3>Votre contrat</h3>${ligneStatut}
              <p><strong>N° :</strong> ${escapeHtml(order.number)}</p>
              <p><strong>Producteur :</strong><br>${producteur}</p>
              <p><strong>Total :</strong> ${euros(order.totalCents)}</p>
              <p><strong>Règlement :</strong> ${reglementEpicerie(order)}</p>${virement}
            </div>
            ${tableaux}
            ${precisions}`;
}

// Le 1er règlement, rappelé avec la livraison où il tombe ; rien une fois réglé ou sorti du circuit.
function reglementALaLivraison({ order, premier, second }) {
  const euros = (cents) => euroAmount(cents / 100);
  const beneficiaire = `«\u00a0${escapeHtml(order.season.chequePayee)}\u00a0»`;

  if (order.paymentMethod === 'TRANSFER') {
    return premier.status === 'EXPECTED'
      ? `Votre virement de ${euros(premier.amountCents)} est attendu sur le compte de ${beneficiaire} pour cette livraison. Libellé à indiquer\u00a0: <strong>${escapeHtml(order.number)}</strong>. Si vous l'avez programmé, vous n'avez rien à faire.`
      : null;
  }
  if (premier.status === 'EXPECTED') {
    return second
      ? `À remettre au plus tard à cette livraison, si ce n'est déjà fait\u00a0: vos 2 chèques à l'ordre de ${beneficiaire}, ${euros(premier.amountCents)} encaissé à cette livraison et ${euros(second.amountCents)} encaissé le ${parisLongDate(second.dueDate)}.`
      : `À remettre au plus tard à cette livraison, si ce n'est déjà fait\u00a0: votre chèque de ${euros(premier.amountCents)} à l'ordre de ${beneficiaire}, encaissé à cette livraison.`;
  }
  return ['RECEIVED', 'REMITTED'].includes(premier.status)
    ? `Votre chèque de ${euros(premier.amountCents)} sera encaissé par la ferme à cette livraison.`
    : null;
}

class EmailService {

  /* La liste des adresses mortes, consultée juste avant d'écrire.

     Ce filet attrape les messages unitaires — bienvenue, réinitialisation — que
     les listes filtrées en amont ne voient pas. Une erreur de lecture laisse
     passer le message : une base indisponible ne doit pas couper le courrier,
     elle rendrait muette une application par ailleurs saine. */
  async #adresseSupprimee(email) {
    try {
      return await estSupprimee(email);
    } catch (error) {
      console.error(`[Email] liste des adresses supprimées illisible : ${safeMessage(error)}`);
      return null;
    }
  }

  /* Point de passage unique de tout message sortant : une ligne de log pour
     l'équipe, une ligne en base pour répondre à « untel a-t-il reçu son
     message le 12 mars ? », qu'aucun log rotatif ne sait tenir. */
  async #send(mailOptions, { kind, ref = null }) {
    const supprimee = await this.#adresseSupprimee(mailOptions.to);

    if (supprimee) {
      const motif = `adresse écartée (${supprimee.reason})`;
      console.warn(`[Email:${kind}] non envoyé : ${motif}`);
      await this.#trace({ kind, ref, mailOptions, status: 'FAILED', error: motif });

      return { success: false, error: motif };
    }

    try {
      // Ajoutée ici seulement : seul endroit par lequel les 19 messages passent.
      const message = mailOptions.html && !mailOptions.text
        ? { ...mailOptions, text: emailToText(mailOptions.html) }
        : mailOptions;

      const info = await transporter.sendMail(message);
      await this.#trace({ kind, ref, mailOptions, status: 'SENT', messageId: info?.messageId ?? null });

      if (process.env.NODE_ENV !== 'production') console.log(`[Email:${kind}] envoyé à ${mailOptions.to}`);

      return { success: true };
    } catch (error) {
      /* Donnée personnelle hors des logs de production (règle de utils/safeMessage.js).
         Elle est en base, dans EmailLog, qui est purgé. */
      const destinataire = process.env.NODE_ENV === 'production' ? '[adresse en base]' : mailOptions.to;
      console.error(`[Email:${kind}] échec d'envoi vers ${destinataire} : ${safeMessage(error)}`);

      await this.#trace({ kind, ref, mailOptions, status: 'FAILED', error: error.message });

      return { success: false, error: error.message };
    }
  }

  /* Ne doit jamais faire tomber l'envoi qu'elle décrit : une base injoignable
     transformerait un message parti en erreur 500, voire en rejet non capturé
     sur l'appel non attendu des paniers. Seule l'enveloppe est gardée — le HTML
     porte le prénom et l'adresse de retrait. */
  async #trace({ kind, ref, mailOptions, status, messageId = null, error = null }) {
    try {
      await prisma.emailLog.create({
        data: {
          kind,
          ref: ref ?? null,
          to: String(mailOptions.to),
          subject: String(mailOptions.subject ?? ''),
          status,
          messageId,
          error,
        },
      });
    } catch (traceError) {
      console.error(`[Email:${kind}] trace non enregistrée : ${safeMessage(traceError)}`);
    }
  }

  /* Envoie un email de bienvenue après inscription */
  async sendWelcomeEmail(user) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Bienvenue chez Aux P\'tits Pois',
      html: renderEmail({
        title: 'Bienvenue chez Aux P\'tits Pois',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Merci d'avoir créé votre compte sur Aux P'tits Pois, votre AMAP locale pour des produits frais, bio et de saison.</p>
            <p>Votre compte est maintenant actif et vous pouvez :</p>
            <ul>
              <li>Consulter le panier de la semaine</li>
              <li>Faire une demande d'abonnement</li>
              <li>Découvrir nos producteurs locaux</li>
            </ul>
            ${emailButton(`${process.env.FRONTEND_URL}/nos-abonnements`, 'Découvrir nos abonnements')}
            <p>Si vous avez des questions, n'hésitez pas à nous écrire à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car vous êtes inscrit(e) sur notre plateforme'),
      }),
    }, { kind: 'WELCOME', ref: user.id });
  }

  /* Envoie un email de vérification d'adresse email */
  async sendEmailVerification(user, verifyToken) {
    const verifyUrl = `${process.env.FRONTEND_URL}/auth/confirm-email/${verifyToken}`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Confirmez votre adresse email',
      html: renderEmail({
        title: 'Confirmez votre email',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Merci de vous être inscrit sur Aux P'tits Pois. Cliquez sur le bouton ci-dessous pour confirmer votre adresse email :</p>
            ${emailButton(verifyUrl, 'Confirmer mon email')}
            <div class="warning"><strong>Ce lien est valable 24 heures.</strong> Passé ce délai, il faudra en demander un nouveau depuis la page de connexion.</div>
            <p>Si vous n'avez pas créé de compte, ignorez simplement cet email.</p>
            <p style="font-size:13px;">
              Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>
              <a href="${verifyUrl}" style="word-break:break-all;">${verifyUrl}</a>
            </p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'dans le cadre de votre inscription'),
      }),
    }, { kind: 'EMAIL_VERIFICATION', ref: user.id });
  }

  /* Prévient qu'une inscription a été tentée sur une adresse déjà enregistrée.
     Remplace le 409 « cet email existe déjà », qui permettait à un tiers de
     vérifier l'appartenance d'une personne à l'AMAP. Les données affichées
     viennent exclusivement de la base, jamais du formulaire d'inscription :
     sinon n'importe qui pourrait faire arriver le texte de son choix dans la
     boîte mail de l'adhérent. */
  async sendAccountAlreadyExists(user) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Tentative de création de compte',
      html: renderEmail({
        title: 'Vous avez déjà un compte',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Quelqu'un vient de tenter de créer un compte sur Aux P'tits Pois avec votre adresse email. Un compte existe déjà à cette adresse : aucun nouveau compte n'a été créé et votre mot de passe n'a pas été modifié.</p>
            <p><strong>Si c'était vous</strong>, connectez-vous simplement avec votre mot de passe habituel :</p>
            ${emailButton(`${process.env.FRONTEND_URL}/auth/login`, 'Me connecter')}
            <p>Vous l'avez oublié ? <a href="${process.env.FRONTEND_URL}/auth/forgot-password">Réinitialisez-le en deux minutes</a>.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> il n'y a rien à faire, votre compte n'a pas été touché. Si ces messages se répètent, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</div>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car un compte existe à cette adresse'),
      }),
    }, { kind: 'ACCOUNT_ALREADY_EXISTS', ref: user.id });
  }

  /* Envoie un email de récupération de mot de passe */
  async sendPasswordResetEmail(user, resetToken) {
    const resetUrl = `${process.env.FRONTEND_URL}/auth/reset-password?token=${resetToken}`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Réinitialisation de votre mot de passe',
      html: renderEmail({
        title: 'Réinitialisation de mot de passe',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Vous avez demandé à réinitialiser votre mot de passe pour votre compte Aux P'tits Pois.</p>
            <p>Cliquez sur le bouton ci-dessous pour en créer un nouveau :</p>
            ${emailButton(resetUrl, 'Réinitialiser mon mot de passe')}
            <div class="warning"><strong>Ce lien est valable une heure.</strong> Au-delà, il faudra refaire une demande depuis la page de connexion.</div>
            <p>Si vous n'avez pas demandé cette réinitialisation, ignorez simplement cet email : votre mot de passe reste inchangé.</p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à une demande de réinitialisation faite sur notre site'),
      }),
    }, { kind: 'PASSWORD_RESET', ref: user.id });
  }

  /* Le seul message qui permette à un adhérent de découvrir qu'on lui a pris son
     compte. Il conseille de sécuriser la messagerie avant de reprendre la main
     ici : le lien de réinitialisation y est arrivé, reprendre le mot de passe
     sans fermer cette porte ne ferait que rejouer la scène. */
  async sendPasswordChanged(user, changeLe = new Date()) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre mot de passe a été modifié',
      html: renderEmail({
        title: 'Votre mot de passe a été modifié',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Le mot de passe de votre compte Aux P'tits Pois a été modifié le ${dateEtHeure(changeLe)}.</p>
            <p>Vos appareils déjà connectés ont été déconnectés : il faut désormais vous reconnecter avec le nouveau mot de passe.</p>
            <p><strong>Si c'était vous</strong>, il n'y a rien d'autre à faire.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> le lien de réinitialisation est arrivé dans cette boîte email, quelqu'un d'autre y a donc accès. Changez d'abord le mot de passe de votre messagerie, puis <a href="${process.env.FRONTEND_URL}/auth/forgot-password">reprenez la main sur votre compte</a>, et prévenez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</div>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car le mot de passe de votre compte vient d\'être modifié'),
      }),
    }, { kind: 'PASSWORD_CHANGED', ref: user.id });
  }

  // Un mot de passe réutilisé et fuité réussit du premier coup : seule la connexion le trahit.
  async sendAdminLoginNotice(user, { ip, codeDemande = false, le = new Date() }) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Connexion à votre compte administrateur',
      html: renderEmail({
        title: 'Connexion à votre compte administrateur',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            ${codeDemande
              ? `<p>Le mot de passe de votre compte administrateur Aux P'tits Pois a été saisi le ${dateEtHeure(le)}, depuis l'adresse IP ${escapeHtml(ip ?? 'inconnue')}. Le code de votre application d'authentification a ensuite été demandé : sans lui, personne n'entre.</p>`
              : `<p>Votre compte administrateur Aux P'tits Pois a été ouvert le ${dateEtHeure(le)}, depuis l'adresse IP ${escapeHtml(ip ?? 'inconnue')}.</p>`}
            <p><strong>Si c'était vous</strong>, il n'y a rien à faire.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> quelqu'un connaît votre mot de passe. <a href="${process.env.FRONTEND_URL}/auth/forgot-password">Changez-le</a> : toutes les sessions ouvertes seront fermées, la sienne comprise. S'il sert aussi sur un autre site, changez-le là-bas, puis prévenez les autres administrateurs.</div>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car vous administrez le site'),
      }),
    }, { kind: 'ADMIN_LOGIN_NOTICE', ref: user.id });
  }

  // par : l'admin qui a retiré le second facteur d'un autre compte.
  async sendTotpChanged(user, { actif, par = null, le = new Date() }) {
    const titre = actif ? 'Double authentification activée' : 'Double authentification désactivée';

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: titre,
      html: renderEmail({
        title: titre,
        content: actif
          ? `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>La double authentification a été activée sur votre compte Aux P'tits Pois le ${dateEtHeure(le)}. À chaque connexion, le code de votre application d'authentification vous sera demandé après le mot de passe.</p>
            <p>Gardez vos codes de secours en lieu sûr : chacun sert une fois, le jour où vous n'avez plus votre téléphone.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> quelqu'un a ouvert votre compte et y a attaché son propre téléphone. Prévenez sans attendre un autre administrateur, qui peut retirer ce second facteur, puis <a href="${process.env.FRONTEND_URL}/auth/forgot-password">changez votre mot de passe</a>.</div>
            <p>L'équipe Aux P'tits Pois</p>`
          : par ? `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>${escapeHtml(par.firstName)} ${escapeHtml(par.lastName)}, administrateur, a retiré la double authentification de votre compte Aux P'tits Pois le ${dateEtHeure(le)}. Vos sessions ouvertes ont été fermées, et la connexion ne demande plus que le mot de passe. Vous pouvez la réactiver depuis « Mon compte ».</p>
            <div class="warning"><strong>Si vous ne l'avez pas demandé :</strong> prévenez sans attendre les autres administrateurs, un compte administrateur sert peut-être à affaiblir le vôtre. Puis réactivez la double authentification.</div>
            <p>L'équipe Aux P'tits Pois</p>`
          : `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>La double authentification a été retirée de votre compte Aux P'tits Pois le ${dateEtHeure(le)} : la connexion ne demande plus que le mot de passe.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> quelqu'un connaît votre mot de passe et a eu accès à votre code. <a href="${process.env.FRONTEND_URL}/auth/forgot-password">Changez votre mot de passe</a>, puis prévenez les autres administrateurs.</div>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car la sécurité de votre compte vient de changer'),
      }),
    }, { kind: 'TOTP_CHANGED', ref: user.id });
  }

  async sendAdminLoginFailuresNotice(user, { echecs }) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Tentatives de connexion à votre compte administrateur',
      html: renderEmail({
        title: 'Tentatives de connexion à votre compte',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>${echecs} tentatives de connexion avec un mauvais mot de passe ont visé votre compte administrateur Aux P'tits Pois depuis une heure. Aucune n'a abouti.</p>
            <p><strong>Si c'était vous</strong>, il n'y a rien à faire.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> quelqu'un essaie d'entrer. Si votre mot de passe sert aussi sur un autre site, <a href="${process.env.FRONTEND_URL}/auth/forgot-password">changez-le ici</a> et là-bas. L'heure et l'adresse IP de chaque tentative sont dans le <a href="${process.env.FRONTEND_URL}/admin/journal">journal d'audit</a>.</div>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car vous administrez le site'),
      }),
    }, { kind: 'ADMIN_LOGIN_FAILURES_NOTICE', ref: user.id });
  }

  async sendEmailChangeConfirmation(user, newEmail, token) {
    const confirmUrl = `${process.env.FRONTEND_URL}/auth/confirm-email-change/${token}`;

    return this.#send({
      from: EMAIL_FROM,
      to: newEmail,
      subject: 'Confirmez votre nouvelle adresse email',
      html: renderEmail({
        title: 'Confirmez votre nouvelle adresse email',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Vous avez demandé que votre compte Aux P'tits Pois utilise désormais cette adresse. Cliquez sur le bouton ci-dessous pour la confirmer :</p>
            ${emailButton(confirmUrl, 'Confirmer cette adresse')}
            <div class="warning"><strong>Ce lien est valable 24 heures.</strong> Passé ce délai, refaites la demande depuis votre espace adhérent.</div>
            <p>Si vous n'êtes pas à l'origine de cette demande, ignorez cet email : cette adresse ne sera pas rattachée au compte.</p>
            <p style="font-size:13px;">
              Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>
              <a href="${confirmUrl}" style="word-break:break-all;">${confirmUrl}</a>
            </p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(newEmail, 'car cette adresse vient d\'être proposée pour un compte'),
      }),
    }, { kind: 'EMAIL_CHANGE_CONFIRMATION', ref: user.id });
  }

  // user porte encore l'ancienne adresse : c'est elle que l'avis prévient.
  async sendEmailChanged(user, changeLe = new Date()) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'L\'adresse email de votre compte a été modifiée',
      html: renderEmail({
        title: 'L\'adresse email de votre compte a été modifiée',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>L'adresse email de votre compte Aux P'tits Pois a été remplacée le ${dateEtHeure(changeLe)}. La connexion et nos emails passent désormais par la nouvelle adresse ; celle-ci ne recevra plus rien.</p>
            <p><strong>Si c'était vous</strong>, il n'y a rien d'autre à faire.</p>
            <div class="warning"><strong>Si ce n'était pas vous :</strong> quelqu'un connaît votre mot de passe. Écrivez-nous sans attendre à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</div>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNoteSansCompte(user.email, 'car l\'adresse email de votre compte vient d\'être modifiée'),
      }),
    }, { kind: 'EMAIL_CHANGED', ref: user.id });
  }

  /* Accusé d'effacement. Le compte est fermé sur-le-champ, les données partent
     à échéance : dire les deux temps évite qu'un adhérent croie ses données
     déjà détruites, ou au contraire conservées sans terme. C'est aussi la seule
     fenêtre pendant laquelle une suppression accidentelle peut être défaite. */
  async sendAccountDeleted(user, { effaceLe, permanencesLiberees = 0, parLEquipe = false }) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre compte a été supprimé',
      html: renderEmail({
        title: 'Votre compte a été supprimé',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>${parLEquipe ? 'L\'équipe d\'Aux P\'tits Pois a fermé votre compte' : 'Votre compte Aux P\'tits Pois est fermé'} : la connexion n'est plus possible et vous ne recevrez plus aucun message de notre part.</p>
            ${permanencesLiberees === 1
              ? '<p>Votre inscription à une permanence à venir est annulée, et l\'équipe en est prévenue : vous n\'avez pas à venir la tenir.</p>'
              : ''}
            ${permanencesLiberees > 1
              ? `<p>Vos inscriptions à ${permanencesLiberees} permanences à venir sont annulées, et l'équipe en est prévenue : vous n'avez pas à venir les tenir.</p>`
              : ''}
            <div class="info-box">
              <h3>Ce que deviennent vos données</h3>
              <p>Vos données, dont vos retraits de panier et demandes d'abonnement, seront <strong>effacées définitivement le ${parisLongDate(effaceLe)}</strong>.</p>
              <p>Si vous avez eu un contrat, une preuve en est gardée à part pendant cinq ans après la suppression de votre compte ou la fin de votre dernier contrat : vos nom et courriel, les CGU acceptées, vos contrats et vos règlements. Aucune page du site ne l'affiche.</p>
              <p>Les recettes et lettres d'information que vous avez rédigées pour l'association restent en ligne : elles appartiennent à l'AMAP, et ne portent plus votre nom.</p>
            </div>
            <div class="warning">Cette suppression n'est pas ce que vous vouliez ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a> avant cette date : passé ce délai, plus rien ne pourra être rétabli.</div>
            <p>Merci pour le temps passé avec nous,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNoteSansCompte(user.email, parLEquipe
          ? 'pour vous informer de la suppression de votre compte'
          : 'pour accuser réception de la suppression de votre compte'),
      }),
    }, { kind: 'ACCOUNT_DELETED', ref: user.id });
  }

  /* Trois rôles, mais une seule porte : seul ADMIN ouvre l'administration.
     Le message annonce donc ce qui change vraiment — un accès qui s'ouvre, un
     accès qui se ferme, ou un libellé — sans promettre à un bénévole des droits
     qu'aucun contrôle ne lui donne. */
  async sendRoleChanged(user, { role, ancienRole }) {
    const gagneLAdministration = role === 'ADMIN';
    const perdLAdministration = ancienRole === 'ADMIN' && role !== 'ADMIN';
    const libelle = ROLE_LABELS[role] ?? role;

    const corps = gagneLAdministration
      ? `<p>Vous avez désormais accès à <strong>l'espace d'administration</strong> d'Aux P'tits Pois. Vous y trouverez les adhérents, les contrats, les paniers et les permanences.</p>
         <div class="warning">Vous y voyez les coordonnées, les contrats et les règlements des autres adhérents. Ces données ne quittent pas l'association et ne servent qu'à la faire tourner.</div>
         ${emailButton(`${process.env.FRONTEND_URL}/admin`, 'Ouvrir l\'administration')}`
      : perdLAdministration
        ? `<p>Votre accès à l'espace d'administration a été retiré ; votre profil est désormais « ${libelle} ».</p>
           <p>Votre compte reste ouvert et votre abonnement n'est pas touché.</p>`
        : `<p>Votre profil est désormais « ${libelle} » dans l'espace adhérent.</p>`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre rôle a changé',
      html: renderEmail({
        title: 'Votre rôle a changé',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            ${corps}
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car votre rôle vient d\'être modifié par l\'association'),
      }),
    }, { kind: 'ROLE_CHANGED', ref: user.id });
  }

  /* Envoie un email de confirmation de demande d'abonnement */
  async sendSubscriptionRequestConfirmation(request) {
    return this.#send({
      from: EMAIL_FROM,
      to: request.email,
      subject: 'Demande d\'abonnement reçue',
      html: renderEmail({
        title: 'Demande d\'abonnement reçue',
        content: `
            <p>Bonjour ${escapeHtml(request.firstName)},</p>
            <p>Nous avons bien reçu votre demande d'abonnement à Aux P'tits Pois.</p>
            <div class="info-box">
              <h3>Récapitulatif de votre demande</h3>
              <p><strong>Type :</strong> ${request.type === 'ANNUAL' ? 'Abonnement Annuel' : 'Abonnement Découverte (3 mois)'}</p>
              <p><strong>Panier :</strong> ${request.basketSize === 'SMALL' ? 'Petit panier (2-4 kg)' : 'Grand panier (6-8 kg)'}</p>
              <p><strong>Tarification :</strong> ${request.pricingType === 'NORMAL' ? 'Tarif normal' : 'Tarif solidaire'}</p>
            </div>
            <h3>Prochaines étapes</h3>
            <ol>
              <li>Nous étudions votre demande, sous 48 heures</li>
              <li>Nous vous contactons pour valider les informations</li>
              <li>Vous effectuez le paiement</li>
              <li>Votre abonnement est activé</li>
            </ol>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        /* userId est optionnel dans le modèle et la purge compte des demandes
           sans compte : la mention suit la donnée plutôt qu'un pari. */
        footerNote: request.userId
          ? rgpdNote(request.email, 'suite à votre demande d\'abonnement')
          : rgpdNoteSansCompte(request.email, 'suite à votre demande d\'abonnement'),
      }),
    }, { kind: 'SUBSCRIPTION_REQUEST_CONFIRMATION', ref: request.id });
  }

  /* Même règle de pied de page que la confirmation, pour la même raison : une
     demande peut venir de quelqu'un qui n'a pas de compte. */
  #piedDeDemande(request, raison) {
    return request.userId
      ? rgpdNote(request.email, raison)
      : rgpdNoteSansCompte(request.email, raison);
  }

  /* Liste d'attente : sans ce message, la demande reste sans réponse aussi
     longtemps qu'une place ne se libère pas — c'est-à-dire parfois une saison
     entière, pendant laquelle le candidat ignore s'il a été oublié. */
  async sendSubscriptionRequestWaitlisted(request) {
    return this.#send({
      from: EMAIL_FROM,
      to: request.email,
      subject: 'Votre demande est en liste d\'attente',
      html: renderEmail({
        title: 'Votre demande est en liste d\'attente',
        content: `
            <p>Bonjour ${escapeHtml(request.firstName)},</p>
            <p>Nous avons étudié votre demande d'abonnement. Nous n'avons pas de panier disponible dans l'immédiat : votre demande est <strong>placée en liste d'attente</strong>.</p>
            <p>Elle reste enregistrée et nous vous recontactons dès qu'une place se libère. Vous n'avez aucune démarche à faire.</p>
            <div class="info-box">
              <h3>Votre demande</h3>
              <p><strong>Type :</strong> ${request.type === 'ANNUAL' ? 'Abonnement Annuel' : 'Abonnement Découverte (3 mois)'}</p>
              <p><strong>Panier :</strong> ${request.basketSize === 'SMALL' ? 'Petit panier (2-4 kg)' : 'Grand panier (6-8 kg)'}</p>
            </div>
            <p>Pour toute question, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: this.#piedDeDemande(request, 'suite à votre demande d\'abonnement'),
      }),
    }, { kind: 'SUBSCRIPTION_REQUEST_WAITLISTED', ref: request.id });
  }

  /* Le pendant du refus de candidature producteur, qui existait déjà : une
     demande refusée sans réponse laisse quelqu'un attendre indéfiniment. Les
     notes de l'administration restent internes, elles ne partent pas d'ici. */
  async sendSubscriptionRequestRejected(request) {
    return this.#send({
      from: EMAIL_FROM,
      to: request.email,
      subject: 'Réponse à votre demande d\'abonnement',
      html: renderEmail({
        title: 'Réponse à votre demande',
        content: `
            <p>Bonjour ${escapeHtml(request.firstName)},</p>
            <p>Nous avons bien étudié votre demande d'abonnement et nous vous remercions de l'intérêt que vous portez à notre AMAP.</p>
            <p>Après examen, nous ne sommes malheureusement pas en mesure d'y donner suite.</p>
            <p>Les places évoluent d'une saison à l'autre : n'hésitez pas à retenter votre chance, ou à nous écrire à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a> si vous souhaitez en parler.</p>
            <p>Cordialement,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: this.#piedDeDemande(request, 'suite à votre demande d\'abonnement'),
      }),
    }, { kind: 'SUBSCRIPTION_REQUEST_REJECTED', ref: request.id });
  }

  /* Envoie un email de confirmation de demande producteur */
  async sendProducerInquiryConfirmation(inquiry) {
    return this.#send({
      from: EMAIL_FROM,
      to: inquiry.email,
      subject: 'Candidature reçue',
      html: renderEmail({
        title: 'Candidature reçue',
        content: `
            <p>Bonjour,</p>
            <p>Nous avons bien reçu votre candidature et nous vous recontacterons très prochainement.</p>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNoteSansCompte(inquiry.email, 'suite à votre candidature de producteur'),
      }),
    }, { kind: 'PRODUCER_INQUIRY_CONFIRMATION', ref: inquiry.id });
  }

  /* Envoie un message de contact à l'adresse de l'AMAP */
  async sendContactMessage({ name, email, subject, message }) {
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeSubject = escapeHtml(subject);

    return this.#send({
      from: EMAIL_FROM,
      to: AMAP_EMAIL,
      replyTo: email,
      subject: `[Contact] ${String(subject).replace(/[\r\n]+/g, ' ')}`,
      html: renderEmail({
        title: 'Nouveau message de contact',
        eyebrow: 'Formulaire du site',
        content: `
            <div class="info-box">
              <p><strong>Nom :</strong> ${safeName}</p>
              <p><strong>Email :</strong> <a href="mailto:${safeEmail}">${safeEmail}</a></p>
              <p><strong>Sujet :</strong> ${safeSubject}</p>
            </div>
            <p><strong>Message :</strong></p>
            <div class="message-box">${DOMPurify.sanitize(message, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })}</div>`,
        /* Sans mention RGPD à dessein : destinataire interne, la personne
           dont il parle n'est pas celle qui le reçoit. */
        footerNote: 'Message automatique émis par le formulaire de contact du site. Répondre à cet email écrit directement à son auteur.',
      }),
    }, { kind: 'CONTACT_MESSAGE', ref: null });
  }

  /* Un dépôt attend l'équipe : quatre avis, une forme, à la boîte de l'AMAP.
     L'objet ne porte aucun nom : EmailLog le garde, et la suppression d'un compte
     ne l'y effacerait pas. */
  #avisDeDepot({ auteur, objet, rubrique, titre, phrase, faits, recueLe = new Date(), consigne, ecran, bouton }, trace) {
    const email = escapeHtml(auteur.email);
    const lignes = [
      ['De', `${escapeHtml(auteur.firstName)} ${escapeHtml(auteur.lastName)}`],
      ['Email', `<a href="mailto:${email}">${email}</a>`],
      ...faits,
      ['Reçue le', dateEtHeure(recueLe)],
    ];

    return this.#send({
      from: EMAIL_FROM,
      to: AMAP_EMAIL,
      replyTo: auteur.email,
      subject: `[${rubrique}] ${objet}`,
      html: renderEmail({
        title: titre,
        eyebrow: rubrique,
        content: `
            <p>${phrase}</p>
            <div class="info-box">
              ${lignes.map(([nom, valeur]) => `<p><strong>${nom} :</strong> ${valeur}</p>`).join('\n              ')}
            </div>
            <p>${consigne}</p>
            ${emailButton(`${process.env.FRONTEND_URL}/admin/${ecran}`, bouton)}`,
        // Sans mention des droits : destinataire interne.
        footerNote: 'Message automatique destiné à l\'équipe. Répondre à cet email écrit directement à la personne.',
      }),
    }, trace);
  }

  async sendSubscriptionRequestNotice(request) {
    const annuel = request.type === 'ANNUAL';
    const petit = request.basketSize === 'SMALL';

    return this.#avisDeDepot({
      auteur: request,
      objet: `Nouvelle demande : ${annuel ? 'annuel' : 'découverte'}, ${petit ? 'petit' : 'grand'} panier`,
      rubrique: 'Abonnements',
      titre: 'Nouvelle demande d\'abonnement',
      phrase: 'Une demande d\'abonnement attend votre réponse.',
      faits: [
        ['Formule', annuel ? 'Abonnement Annuel' : 'Abonnement Découverte (3 mois)'],
        ['Panier', petit ? 'Petit panier (2-4 kg)' : 'Grand panier (6-8 kg)'],
        ['Période', `du ${parisLongDate(request.contractStart)} au ${parisLongDate(request.contractEnd)}`],
      ],
      recueLe: request.createdAt,
      consigne: 'Le site promet une étude sous 48 heures. Acceptez, mettez en liste d\'attente ou refusez la demande depuis l\'administration.',
      ecran: 'demandes-abonnements',
      bouton: 'Ouvrir les demandes',
    }, { kind: 'SUBSCRIPTION_REQUEST_NOTICE', ref: request.id });
  }

  async sendProducerInquiryNotice(inquiry) {
    return this.#avisDeDepot({
      auteur: inquiry,
      objet: 'Nouvelle candidature',
      rubrique: 'Fermes',
      titre: 'Nouvelle candidature de ferme',
      phrase: 'Une ferme propose de rejoindre l\'AMAP.',
      faits: [
        ['Exploitation', escapeHtml(inquiry.farmName)],
        ['Lieu', escapeHtml([inquiry.postalCode, inquiry.city].filter(Boolean).join(' '))],
      ],
      recueLe: inquiry.createdAt,
      consigne: 'Le site promet une réponse sous 48 heures. Acceptez, mettez à l\'étude ou refusez la candidature depuis l\'administration.',
      ecran: 'demandes-producteurs',
      bouton: 'Ouvrir les candidatures',
    }, { kind: 'PRODUCER_INQUIRY_NOTICE', ref: inquiry.id });
  }

  async sendProducerAccessRequestNotice(request, user) {
    return this.#avisDeDepot({
      auteur: user,
      objet: 'Demande d\'accès à l\'espace producteur',
      rubrique: 'Fermes',
      titre: 'Demande d\'accès producteur',
      phrase: 'Une personne demande à ouvrir l\'espace producteur d\'une ferme.',
      faits: [['Ferme déclarée', escapeHtml(request.farmClaim)]],
      recueLe: request.createdAt,
      consigne: 'Vérifiez que cette personne travaille bien pour cette ferme avant d\'accorder l\'accès.',
      ecran: 'acces-producteurs',
      bouton: 'Ouvrir les demandes d\'accès',
    }, { kind: 'PRODUCER_ACCESS_REQUEST_NOTICE', ref: request.id });
  }

  async sendShiftProposalNotice(shift, user, { proposalId, confirmedCount }) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return this.#avisDeDepot({
      auteur: user,
      objet: `Proposition : ${date}`,
      rubrique: 'Permanences',
      titre: 'Une proposition de permanence',
      phrase: `Une personne se propose pour la permanence du <strong>${date}</strong>.`,
      faits: [
        ['Horaire', escapeHtml(`${shift.startTime} - ${shift.endTime}`)],
        ['Bénévoles confirmés', `${confirmedCount} sur ${shift.volunteersNeeded}`],
      ],
      consigne: 'Acceptez ou refusez la proposition depuis l\'administration : la personne est prévenue dans les deux cas.',
      ecran: 'permanences',
      bouton: 'Ouvrir les permanences',
    }, { kind: 'SHIFT_PROPOSAL_NOTICE', ref: proposalId });
  }

  /* Mise en forme du corps d'une newsletter.

     Deux sortes de contenus arrivent ici. Un texte saisi à la main, dont les
     retours à la ligne portent le sens et doivent devenir des <br>. Et du HTML
     déjà mis en forme, comme l'annonce de fermeture, dont les retours à la ligne
     ne sont que de l'indentation : les convertir ajoutait une ligne vide entre
     chaque balise — vingt-cinq pour une annonce de fermeture, dont sept avant le
     premier mot.

     On ne convertit donc que ce qui n'est pas déjà du HTML de bloc. Le test est
     volontairement grossier : la présence d'une balise ouvrante de bloc suffit à
     dire « ce contenu sait déjà se présenter, n'y touche pas ». */
  static formatNewsletterBody(content) {
    const raw = String(content ?? '');
    const looksLikeHtml = /<(p|div|h[1-6]|ul|ol|table|br|section|article)\b/i.test(raw);

    return looksLikeHtml ? raw : raw.replace(/\n/g, '<br>');
  }

  /* Le bas d'une newsletter, et les en-têtes qui l'accompagnent.

     Ce pied de page n'est pas une formule de politesse : c'est le seul endroit
     où se tient la promesse d'un désabonnement « simple et gratuit » que
     réclament l'article L34-5 du code des postes et l'article 21 du RGPD. Il
     porte donc un lien qui agit vraiment, scellé pour l'adresse à qui l'on
     écrit, et qui n'exige ni compte ouvert ni mot de passe retrouvé.

     Deux versions, selon ce qu'on envoie. Une lettre d'information annonce
     qu'on peut la couper. Une alerte — fermeture, distribution annulée —
     annonce l'inverse, puisqu'elle continuera d'arriver tant que le contrat
     court : mieux vaut l'écrire que laisser espérer un silence qui ne viendra
     pas. Cette version-là ne pose aucun en-tête de désabonnement, sans quoi le
     bouton de Gmail promettrait à son tour ce qu'on ne tiendra pas.

     Sans identifiant — un appelant qui passerait une adresse libre — rien n'est
     signable : on renvoie alors vers l'espace adhérent plutôt que d'afficher un
     lien mort. */
  static newsletterFooter(recipientId, respectsOptOut) {
    // Même ordre que les autres messages : motif, droits, désabonnement.
    const motif = 'Vous recevez cet email parce que vous êtes adhérent(e) de l\'AMAP Aux P\'tits Pois.';

    if (!recipientId) {
      return {
        html: `${motif}<br>${droitsViaEspace()}`,
      };
    }

    const unsubLink = escapeHtml(unsubscribePageUrl(recipientId));

    if (!respectsOptOut) {
      return {
        html: `Ce message concerne votre contrat en cours : il vous parvient même si vous avez quitté la lettre d'information.<br>
               ${droitsViaEspace()}<br>
               <a href="${unsubLink}">Gérer mes emails</a>`,
      };
    }

    return {
      headers: unsubscribeHeaders(recipientId),
      html: `${motif}<br>
             ${droitsViaEspace()}<br>
             <a href="${unsubLink}">Me désabonner</a>`,
    };
  }

  /* `onProgress` est appelé à la fin de chaque lot, pas à chaque message :
     l'envoi se poursuit hors de la requête, l'écran lit l'avancement en base. */
  async sendNewsletter(newsletter, recipients, { onProgress } = {}) {
    try {
      const results = { sent: 0, failed: 0, errors: [] };
      const batchSize = 50;
      const respectsOptOut = !overridesOptOut(newsletter.type);

      // Rendre compte ne doit pas interrompre ce dont on rend compte.
      const rapporter = async () => {
        if (!onProgress) return;

        try {
          await onProgress({ sent: results.sent, failed: results.failed });
        } catch (error) {
          console.error(`[Email:NEWSLETTER] progression non enregistrée : ${safeMessage(error)}`);
        }
      };

      for (let i = 0; i < recipients.length; i += batchSize) {
        const batch = recipients.slice(i, i + batchSize);

        for (const recipient of batch) {
          const footer = EmailService.newsletterFooter(recipient.id, respectsOptOut);

          // #send ne lève jamais : on lit le verdict et on continue la liste.
          const envoi = await this.#send({
            from: EMAIL_FROM,
            to: recipient.email,
            subject: newsletter.subject,
            ...(footer.headers && { headers: footer.headers }),
            /* Le sujet coiffe le message : le lecteur sait de quoi il s'agit
               avant d'avoir lu la première ligne. Échappé, parce qu'il est
               saisi à la main dans l'écran d'administration et qu'il entre
               ici dans du HTML — un chevron mal placé casserait la page. */
            html: renderEmail({
              title: escapeHtml(newsletter.subject),
              /* Le sur-titre doit dire la même chose que le pied de page :
                 une alerte n'est pas la lettre d'information, puisqu'elle
                 arrive même à qui s'en est désabonné. */
              eyebrow: respectsOptOut ? 'Lettre d\'information' : 'Information de service',
              content: DOMPurify.sanitize(EmailService.formatNewsletterBody(newsletter.content)),
              footerNote: footer.html,
            }),
          }, { kind: 'NEWSLETTER', ref: newsletter.id });

          if (envoi.success) {
            results.sent++;
          } else {
            results.failed++;
            results.errors.push({ email: recipient.email, error: envoi.error });
          }
        }
        await rapporter();

        if (i + batchSize < recipients.length) await new Promise(resolve => setTimeout(resolve, 1000));
      }
      return { success: true, results };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  /* Envoie un email de confirmation d'abonnement créé */
  /* Deux chemins mènent ici : l'administration qui crée un contrat déjà actif,
     et l'approbation d'une demande, qui le laisse en attente de règlement.
     Annoncer « activé » dans le second cas envoie l'adhérent à une distribution
     où il ne figure sur aucune liste. Le statut du contrat commande donc le
     texte, et le doute penche vers l'attente : on n'annonce jamais une
     activation dont on n'est pas sûr. */
  async sendSubscriptionConfirmation(subscription, user, { paymentType = null, paymentMethod = 'CHEQUE', transfers = [] } = {}) {
    const active = subscription.status === 'ACTIVE';
    const numero = escapeHtml(subscription.subscriptionNumber);

    const ordre = 'à l\'ordre de « Les Trois Parcelles »';
    const echeances = paymentType
      ? ` : ${formatInstallments(splitPayment(subscription.price, paymentType))} ${ordre}, à remettre lors d'une distribution`
      : `, par chèque ${ordre}, à remettre lors d'une distribution`;

    const etapeRestante = paymentMethod === 'TRANSFER' && paymentType
      ? `votre abonnement sera activé dès que l'équipe aura enregistré votre échéancier : ${formatInstallments(splitPayment(subscription.price, paymentType), 'virement')} sur le compte de la ferme Les Trois Parcelles, avec en libellé votre numéro de contrat, ${numero}. L'équipe vous communique les coordonnées bancaires de la ferme.`
      : `votre abonnement sera activé à réception de votre règlement${echeances}.`;

    const mois = transfers.map((virement) => parisMonthYear(virement.dueDate));
    const vosVirements = transfers.length === 0 ? '' : `<div class="info-box">
              <h3>Vos virements</h3>
              <p>${formatInstallments(transfers.map((virement) => virement.amount), 'virement')}, ${transfers.length > 1 ? 'attendus' : 'attendu'} en ${mois.length > 1 ? `${mois.slice(0, -1).join(', ')} et ${mois.at(-1)}` : mois[0]}, sur le compte de la ferme Les Trois Parcelles.</p>
              <p>Libellé à indiquer sur chaque virement : <strong>${numero}</strong>.</p>
              <p>Un avis vous est envoyé un mois avant ${transfers.length > 1 ? 'chacun' : 'son échéance'}.</p>
            </div>`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: active ? 'Votre abonnement est activé !' : 'Votre abonnement est enregistré',
      html: renderEmail({
        title: active ? 'Bienvenue dans l\'aventure' : 'Votre abonnement est enregistré',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            ${active
              ? '<p>Félicitations ! Votre abonnement Aux P\'tits Pois est maintenant <strong>activé</strong>.</p>'
              : '<p>Votre demande est validée : le contrat est enregistré à votre nom.</p>'}
            <div class="info-box">
              <h3>Votre abonnement</h3>
              <p><strong>N° :</strong> ${numero}</p>
              <p><strong>Type :</strong> ${subscription.type === 'ANNUAL' ? 'Abonnement Annuel' : 'Abonnement Découverte'}</p>
              <p><strong>Panier :</strong> ${subscription.basketSize === 'SMALL' ? 'Petit panier (2-4 kg)' : 'Grand panier (6-8 kg)'}</p>
              <p><strong>Période :</strong> du ${parisLongDate(subscription.startDate)} au ${parisLongDate(subscription.endDate)} (${subscription.deliveredWeeks} distributions)</p>
            </div>
            ${active ? vosVirements : `<div class="warning"><strong>Il reste une étape :</strong> ${etapeRestante} Tant qu'il ne l'est pas, aucun panier ne vous est réservé le mercredi.</div>`}
            <div class="highlight">
              <h3>${active ? 'Retrait de votre panier' : 'Votre point de retrait'}</h3>
              <p><strong>Chaque mercredi de 18h15 à 19h15</strong><br>
              ${escapeHtml(subscription.pickupLocation.name)}<br>
              ${escapeHtml(subscription.pickupLocation.address)}</p>
            </div>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, active
          ? 'suite à l\'activation de votre contrat'
          : 'suite à l\'enregistrement de votre contrat'),
      }),
    }, { kind: 'SUBSCRIPTION_CONFIRMATION', ref: subscription.id });
  }

  /* Proposition de continuer l'année suivante, en décembre. Le lien pré-remplit
     la demande d'un annuel : même taille, et le moyen et le nombre de
     règlements de ce contrat, enregistrés ou à défaut demandés. Le tarif
     solidaire ne se demande pas en ligne : l'adhérent solidaire est prévenu
     que le formulaire affiche le plein tarif. */
  async sendRenewalReminderEmail(subscription, user) {
    const type = subscription.type === 'ANNUAL' ? 'Annuel' : 'Découverte';
    const nextYear = parisYear(subscription.endDate) + 1;
    const modalite = modaliteDuContrat(subscription.payments, subscription.request);
    const prefill = new URLSearchParams({
      type: 'ANNUAL',
      size: subscription.basketSize,
      ...(modalite && { payment: modalite.paymentType, method: modalite.method }),
    });

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: `Continuer avec Aux P'tits Pois en ${nextYear}`,
      html: renderEmail({
        title: `On continue en ${nextYear} ?`,
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Votre abonnement Aux P'tits Pois se termine le <strong>${parisLongDate(subscription.endDate)}</strong>. Les adhésions pour ${nextYear} sont ouvertes : l'abonnement annuel couvre du 1er janvier au 31 décembre ${nextYear}.</p>
            <div class="info-box">
              <h3>Votre abonnement actuel</h3>
              <p><strong>N° :</strong> ${escapeHtml(subscription.subscriptionNumber)}</p>
              <p><strong>Type :</strong> ${type}</p>
              <p><strong>Panier :</strong> ${subscription.basketSize === 'SMALL' ? 'Petit panier (2-4 kg)' : 'Grand panier (6-8 kg)'}</p>
            </div>
            <p>Le bouton ci-dessous ouvre une demande d'abonnement annuel pour ${nextYear} avec votre formule actuelle ; vous pourrez la modifier avant de l'envoyer.</p>
            ${subscription.pricingType === 'SOLIDARITY' ? `<p>Le formulaire affiche le plein tarif : le tarif solidaire ne se choisit pas en ligne. L'équipe fait le point avec vous avant d'accepter votre demande.</p>` : ''}
            <div class="warning">
              Sans nouvelle demande, votre abonnement sera clos le ${parisLongDate(subscription.endDate)} et vous ne recevrez plus de paniers.
            </div>
            ${emailButton(escapeHtml(`${process.env.FRONTEND_URL}/demande-abonnement?${prefill}`), `Continuer en ${nextYear}`)}
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'parce que votre contrat arrive à échéance'),
      }),
    }, { kind: 'RENEWAL_REMINDER', ref: subscription.id });
  }

  /* Chèque : avis d'encaissement par la ferme, un mois avant le mois écrit au
     dos. Le rang (« 3ᵉ sur 4 ») dit à l'adhérent combien il en reste. */
  async sendChequeDepositNotice({ payment, subscription, user, rang, total }) {
    const montant = euroAmount(payment.amount);
    const mois = parisMonthYear(payment.dueDate);
    const rangTexte = rang === total
      ? 'Dernier chèque de votre contrat'
      : `${rang}${rang === 1 ? 'er' : 'e'} chèque sur ${total}`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: `Votre chèque de ${montant} sera encaissé en ${mois}`,
      html: renderEmail({
        title: 'Un chèque va être encaissé',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Un des chèques remis pour votre abonnement sera encaissé par la ferme en <strong>${mois}</strong>.</p>
            <div class="info-box">
              <p class="amount" style="margin:0 0 8px;">${montant}</p>
              <p>${rangTexte}, abonnement n° ${escapeHtml(subscription.subscriptionNumber)}.</p>
            </div>
            <p>Merci de vérifier que votre compte est approvisionné pour ce mois-là. Un chèque rejeté oblige la ferme à nous le signaler, et nous à vous recontacter.</p>
            <div class="note">
              Ce montant est celui inscrit sur votre contrat. Une suspension de panier ne le modifie pas : l'engagement porte sur la saison entière.
            </div>
            ${emailButton(`${process.env.FRONTEND_URL}/compte`, 'Voir mes chèques')}
            <p>Merci de votre soutien,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'parce qu\'un chèque de votre contrat arrive à échéance'),
      }),
    }, { kind: 'CHEQUE_DEPOSIT_NOTICE', ref: payment.id });
  }

  // Virement : avis un mois avant le mois où la ferme l'attend.
  async sendTransferDueNotice({ payment, subscription, user, rang, total }) {
    const montant = euroAmount(payment.amount);
    const mois = parisMonthYear(payment.dueDate);
    const numero = escapeHtml(subscription.subscriptionNumber);
    const rangTexte = total === 1
      ? 'Virement unique de votre contrat'
      : rang === total
        ? 'Dernier virement de votre contrat'
        : `${rang}${rang === 1 ? 'er' : 'e'} virement sur ${total}`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: `Votre virement de ${montant} est attendu en ${mois}`,
      html: renderEmail({
        title: 'Un virement est attendu',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>${total === 1 ? 'Le virement' : 'Un des virements'} de votre abonnement est attendu sur le compte de la ferme Les Trois Parcelles en <strong>${mois}</strong>.</p>
            <div class="info-box">
              <p class="amount" style="margin:0 0 8px;">${montant}</p>
              <p>${rangTexte}, abonnement n° ${numero}.</p>
            </div>
            <p>Libellé à indiquer : <strong>${numero}</strong>. Si vous avez programmé ce virement, vous n'avez rien à faire.</p>
            <div class="note">
              Ce montant est celui inscrit sur votre contrat. Une suspension de panier ne le modifie pas : l'engagement porte sur la saison entière.
            </div>
            ${emailButton(`${process.env.FRONTEND_URL}/compte`, 'Voir mes virements')}
            <p>Merci de votre soutien,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'parce qu\'un virement de votre contrat arrive à échéance'),
      }),
    }, { kind: 'TRANSFER_DUE_NOTICE', ref: payment.id });
  }

  /* Permanence : rappel à trois jours, tant que le désistement en ligne est ouvert */
  async sendShiftReminder(shift, user, { volunteerId }) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const jour = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' });
    const horaire = `${heureLisible(shift.startTime)} à ${heureLisible(shift.endTime)}`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: `Votre permanence de ${jour}`,
      html: renderEmail({
        title: `Votre permanence de ${jour}`,
        preheader: `Vous êtes attendu(e) le ${date}, de ${horaire}.`,
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Vous tenez la permanence du <strong>${date}</strong>, de <strong>${horaire}</strong>.</p>
            ${shift.notes ? `<div class="info-box">${consignes(shift)}</div>` : ''}
            <p>Un empêchement ? Désistez-vous depuis <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a> jusqu'à 48 heures avant. Passé ce délai, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>Merci pour votre aide !</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'parce que vous êtes inscrit(e) à cette permanence'),
      }),
    }, { kind: 'SHIFT_REMINDER', ref: volunteerId });
  }

  /* Permanence : Confirmation — proposition acceptée ou placement direct par un admin */
  async sendShiftConfirmation(shift, user) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: `Permanence confirmée : ${date}`,
      html: renderEmail({
        title: 'Permanence confirmée',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Vous êtes inscrit(e) à la permanence du <strong>${date}</strong>.</p>
            <div class="info-box">
              <h3>Détails de la permanence</h3>
              <p><strong>Date :</strong> ${date}</p>
              ${shift.startTime ? `<p><strong>Horaire :</strong> ${escapeHtml(shift.startTime)}${shift.endTime ? ` - ${escapeHtml(shift.endTime)}` : ''}</p>` : ''}
              ${consignes(shift)}
            </div>
            <p>Un empêchement ? Vous pouvez vous désister depuis <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a> jusqu'à 48 heures avant. Passé ce délai, prévenez le collectif à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>Merci pour votre engagement dans l'AMAP !</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à votre inscription à une permanence'),
      }),
    }, { kind: 'SHIFT_CONFIRMATION', ref: shift.id });
  }

  /* Permanence : avis à un admin qu'une place confirmée se libère. Le désistement
     arrive au plus tard 48 h avant : le message dit ce qu'il reste à pourvoir. */
  async sendShiftWithdrawalNotice(shift, admin, { volunteer, confirmedCount, accountDeleted = false }) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const qui = `${escapeHtml(volunteer.firstName)} ${escapeHtml(volunteer.lastName)}`;

    return this.#send({
      from: EMAIL_FROM,
      to: admin.email,
      subject: `${accountDeleted ? 'Place libérée' : 'Désistement'} : ${date}`,
      html: renderEmail({
        title: 'Une place se libère',
        eyebrow: 'Permanences',
        preheader: `${qui} ne tiendra pas la permanence du ${date}.`,
        content: `
            <p>Bonjour ${escapeHtml(admin.firstName)},</p>
            ${accountDeleted
              ? `<p>Le compte de <strong>${qui}</strong> a été supprimé : sa place à la permanence du <strong>${date}</strong> est libérée.</p>`
              : `<p><strong>${qui}</strong> s'est désisté(e) de la permanence du <strong>${date}</strong>.</p>`}
            <div class="info-box">
              <h3>Où en est l'équipe</h3>
              ${shift.startTime ? `<p><strong>Horaire :</strong> ${escapeHtml(shift.startTime)}${shift.endTime ? ` - ${escapeHtml(shift.endTime)}` : ''}</p>` : ''}
              <p><strong>Bénévoles confirmés :</strong> ${confirmedCount} sur ${shift.volunteersNeeded}</p>
            </div>
            ${accountDeleted
              // Une suppression de compte n'attend pas le délai de 48 h d'un désistement.
              ? '<p>Acceptez une proposition en attente ou placez quelqu\'un depuis l\'écran des permanences.</p>'
              : '<p>Il reste au moins 48 heures pour accepter une proposition en attente ou placer quelqu\'un.</p>'}
            ${emailButton(`${process.env.FRONTEND_URL}/admin/permanences`, 'Ouvrir les permanences')}`,
        footerNote: 'Message automatique destiné à l\'équipe qui tient le planning des permanences.',
      }),
    }, { kind: 'SHIFT_WITHDRAWAL_NOTICE', ref: shift.id });
  }

  /* Permanence : Proposition non retenue. Le refus est à la discrétion de l'admin,
     le message n'en donne donc aucun motif. */
  async sendShiftRefusal(shift, user) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre proposition de permanence',
      html: renderEmail({
        title: 'Proposition non retenue',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Merci de vous être proposé(e) pour la permanence du <strong>${date}</strong>. Votre proposition n'a pas été retenue pour cette date.</p>
            <p>Le planning des autres distributions reste consultable depuis <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à votre proposition de permanence'),
      }),
    }, { kind: 'SHIFT_REFUSAL', ref: shift.id });
  }

  /* Permanence : retrait de l'équipe par un admin. Comme le refus, sans motif. */
  async sendShiftRemoval(shift, user) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: `Permanence du ${date} : changement d'équipe`,
      html: renderEmail({
        title: 'Changement d\'équipe',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>L'équipe a réorganisé la permanence du <strong>${date}</strong> : vous n'y êtes plus inscrit(e), vous n'avez donc pas à venir la tenir.</p>
            <p>Le planning des autres distributions reste consultable depuis <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a>. Une question ? Écrivez au collectif à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'parce que vous étiez inscrit(e) à cette permanence'),
      }),
    }, { kind: 'SHIFT_REMOVAL', ref: shift.id });
  }

  /* Permanence : nouvelle date ou nouvel horaire. L'ancien créneau est rappelé,
     sans quoi rien ne distingue ce message d'une confirmation. */
  async sendShiftRescheduled(shift, user, { before, pending = false }) {
    const jour = (value) => new Date(value).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const creneau = (value) => `${jour(value.distributionDate)}, ${escapeHtml(value.startTime)} - ${escapeHtml(value.endTime)}`;
    const date = jour(shift.distributionDate);
    const deplacee = jour(before.distributionDate) !== date;
    const espace = `<a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a>`;

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: deplacee ? `Permanence déplacée au ${date}` : `Nouvel horaire pour la permanence du ${date}`,
      html: renderEmail({
        title: deplacee ? 'Permanence déplacée' : 'Horaire modifié',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>La permanence ${pending ? 'pour laquelle vous vous êtes proposé(e)' : 'à laquelle vous êtes inscrit(e)'} change de créneau.</p>
            <div class="info-box">
              <h3>Ce qui change</h3>
              <p><strong>Avant :</strong> ${creneau(before)}</p>
              <p><strong>Désormais :</strong> ${creneau(shift)}</p>
            </div>
            ${pending
              ? `<p>Votre proposition porte désormais sur ce créneau et reste en attente de validation. S'il ne vous convient plus, retirez-la depuis ${espace}.</p>`
              : `<p>Votre inscription est maintenue. Si ce créneau ne vous convient plus, désistez-vous depuis ${espace} jusqu'à 48 heures avant, ou prévenez le collectif à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>`}
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, pending ? 'suite à votre proposition de permanence' : 'parce que vous êtes inscrit(e) à cette permanence'),
      }),
    }, { kind: 'SHIFT_RESCHEDULED', ref: shift.id });
  }

  /* Permanence : Annulation */
  async sendShiftCancellation(shift, user) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Permanence annulée',
      html: renderEmail({
        title: 'Permanence annulée',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Nous vous informons que la permanence à laquelle vous étiez inscrit(e) a été <strong>annulée</strong>.</p>
            <div class="info-box">
              <h3>Permanence concernée</h3>
              <p><strong>Date :</strong> ${date}</p>
            </div>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'parce que vous étiez inscrit(e) à cette permanence'),
      }),
    }, { kind: 'SHIFT_CANCELLATION', ref: shift.id });
  }

  /* Abonnement : Annulation */
  async sendSubscriptionCancellation(subscription, user) {
    const type = subscription.type === 'ANNUAL' ? 'Annuel' : 'Découverte';
    const basket = subscription.basketSize === 'SMALL' ? 'Petit panier (2-4 kg)' : 'Grand panier (6-8 kg)';

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre abonnement a été annulé',
      html: renderEmail({
        title: 'Abonnement annulé',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Nous vous informons que votre abonnement Aux P'tits Pois a été <strong>annulé</strong>.</p>
            <div class="info-box">
              <h3>Abonnement concerné</h3>
              <p><strong>N° :</strong> ${escapeHtml(subscription.subscriptionNumber)}</p>
              <p><strong>Type :</strong> ${type}</p>
              <p><strong>Panier :</strong> ${basket}</p>
            </div>
            <p>Si vous avez des questions ou souhaitez vous réabonner, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à l\'annulation de votre contrat'),
      }),
    }, { kind: 'SUBSCRIPTION_CANCELLATION', ref: subscription.id });
  }

  /* Le rappel envoyé un mois plus tôt annonce une clôture « automatique à
     l'échéance » : ce message est celui qui la constate. Sans lui, l'adhérent
     ignore que son contrat est clos et que la voie du réabonnement est ouverte. */
  async sendSubscriptionExpired(subscription, user) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre abonnement est arrivé à échéance',
      html: renderEmail({
        title: 'Votre abonnement est arrivé à échéance',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Votre abonnement Aux P'tits Pois s'est achevé le ${parisLongDate(subscription.endDate)}. Il est désormais clos, et aucun panier ne vous est plus préparé.</p>
            <div class="info-box">
              <h3>Abonnement clos</h3>
              <p><strong>N° :</strong> ${escapeHtml(subscription.subscriptionNumber)}</p>
              <p><strong>Type :</strong> ${subscription.type === 'ANNUAL' ? 'Abonnement Annuel' : 'Abonnement Découverte'}</p>
            </div>
            <p>Nous serions heureux de vous compter à nouveau parmi nos adhérents : une nouvelle demande se fait en quelques minutes.</p>
            ${emailButton(`${process.env.FRONTEND_URL}/nos-abonnements`, 'Se réabonner')}
            <p>Merci pour cette saison,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à l\'échéance de votre contrat'),
      }),
    }, { kind: 'SUBSCRIPTION_EXPIRED', ref: subscription.id });
  }

  /* Candidature producteur : Acceptée */
  async sendProducerInquiryAccepted(inquiry) {
    return this.#send({
      from: EMAIL_FROM,
      to: inquiry.email,
      subject: 'Votre candidature a été acceptée',
      html: renderEmail({
        title: 'Candidature acceptée',
        content: `
            <p>Bonjour ${escapeHtml(inquiry.firstName)},</p>
            <p>Nous avons le plaisir de vous informer que la candidature de <strong>${escapeHtml(inquiry.farmName)}</strong> a été <strong>acceptée</strong> par l'AMAP Aux P'tits Pois.</p>
            <div class="info-box">
              <h3>Prochaines étapes</h3>
              <ol>
                <li>Nous vous contacterons prochainement pour organiser une rencontre</li>
                <li>Nous définirons ensemble les modalités du partenariat</li>
                <li>Votre exploitation sera présentée à nos adhérents</li>
              </ol>
            </div>
            <p>Pour toute question, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNoteSansCompte(inquiry.email, 'suite à votre candidature de producteur'),
      }),
    }, { kind: 'PRODUCER_INQUIRY_ACCEPTED', ref: inquiry.id });
  }

  /* Candidature producteur : Rejetée */
  async sendProducerInquiryRejected(inquiry) {
    return this.#send({
      from: EMAIL_FROM,
      to: inquiry.email,
      subject: 'Réponse à votre candidature de producteur',
      html: renderEmail({
        title: 'Réponse à votre candidature',
        content: `
            <p>Bonjour ${escapeHtml(inquiry.firstName)},</p>
            <p>Nous avons bien étudié la candidature de <strong>${escapeHtml(inquiry.farmName)}</strong> et nous vous remercions de l'intérêt que vous portez à notre AMAP.</p>
            <p>Après examen, nous ne sommes malheureusement pas en mesure de donner suite à votre candidature pour le moment.</p>
            <p>Pour toute question, n'hésitez pas à nous écrire à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>Cordialement,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNoteSansCompte(inquiry.email, 'suite à votre candidature de producteur'),
      }),
    }, { kind: 'PRODUCER_INQUIRY_REJECTED', ref: inquiry.id });
  }

  /* Accès producteur accordé, rétabli ou passé à une autre ferme. L'espace ne
     couvre que le panier de la semaine : le message le dit, pour qu'une ferme
     sous contrat n'y cherche pas ses œufs ou ses pommes. */
  async sendProducerAccessApproved(user, { requestId, farmName }) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre espace producteur est ouvert',
      html: renderEmail({
        title: 'Votre espace producteur est ouvert',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Vous pouvez maintenant ouvrir l'espace producteur${deLaFerme(farmName)}. Vous y indiquez les produits que vous proposez pour le panier de la semaine, et vos absences.</p>
            <p>Les contrats (œufs, pommes, épicerie…) restent gérés par l'équipe : pour les vôtres, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>Votre session a été fermée pour activer cet accès : reconnectez-vous.</p>
            ${emailButton(`${process.env.FRONTEND_URL}/espace-producteur`, 'Ouvrir mon espace producteur')}
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à votre demande d\'accès producteur'),
      }),
    }, { kind: 'PRODUCER_ACCESS_APPROVED', ref: requestId });
  }

  // Sans motif, comme la page de demande d'accès.
  async sendProducerAccessRejected(user, { requestId, nextRequestAt }) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Réponse à votre demande d\'accès producteur',
      html: renderEmail({
        title: 'Réponse à votre demande d\'accès producteur',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Nous avons étudié votre demande et nous ne pouvons pas y donner suite. Votre compte reste ouvert.</p>
            <p>Vous pourrez déposer une nouvelle demande à partir du <strong>${parisLongDate(nextRequestAt)}</strong>.</p>
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à votre demande d\'accès producteur'),
      }),
    }, { kind: 'PRODUCER_ACCESS_REJECTED', ref: requestId });
  }

  async sendProducerAccessRevoked(user, { requestId, farmName, nextRequestAt }) {
    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Votre accès producteur a été retiré',
      html: renderEmail({
        title: 'Votre accès producteur a été retiré',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Vous n'avez plus accès à l'espace producteur${deLaFerme(farmName)}. Votre compte reste ouvert, et votre session a été fermée : reconnectez-vous.</p>
            <p>Vous pourrez déposer une nouvelle demande à partir du <strong>${parisLongDate(nextRequestAt)}</strong>.</p>
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'car votre accès producteur vient d\'être retiré par l\'association'),
      }),
    }, { kind: 'PRODUCER_ACCESS_REVOKED', ref: requestId });
  }

  /* Panier hebdomadaire : Notification aux abonnés actifs (avec batching) */
  async sendWeeklyBasketNotification(basket, recipients) {
    try {
      const results = { sent: 0, failed: 0, errors: [] };
      const batchSize = 50;

      const distDate = new Date(basket.distributionDate).toLocaleDateString('fr-FR', {
        timeZone: 'Europe/Paris',
        weekday: 'long', day: 'numeric', month: 'long'
      });

      const productHtml = (item) => `<li>${escapeHtml(item.product?.name || item.customProductName || 'Produit')}</li>`;

      for (let i = 0; i < recipients.length; i += batchSize) {
        const batch = recipients.slice(i, i + batchSize);

        for (const recipient of batch) {
          // Chacun reçoit la liste de sa formule ; sans formule connue, les deux.
          const lists = BASKET_SIZE_ORDER
            .filter((size) => (recipient.basketSizes ?? BASKET_SIZE_ORDER).includes(size))
            .map((size) => ({ size, items: basket.items.filter((item) => item.basketSizes.includes(size)) }))
            .filter((list) => list.items.length > 0);
          const count = new Set(lists.flatMap((list) => list.items)).size;
          const listsHtml = lists.map((list) => `
                  <div class="basket-box">
                    <p class="basket-title">${BASKET_LIST_TITLES[list.size]}</p>
                    <ul class="product-list">
                      ${list.items.map(productHtml).join('')}
                    </ul>
                  </div>`).join('');

          const envoi = await this.#send({
            from: EMAIL_FROM,
            to: recipient.email,
            subject: `Votre panier de la semaine - ${distDate}`,
            html: renderEmail({
              title: 'Au menu cette semaine',
              eyebrow: 'Panier de la semaine',
              /* Ce que le sujet ne dit pas : combien de produits, et le geste à
                 faire avant de partir. Le sujet donne déjà la date. */
              preheader: `${count} produit${count > 1 ? 's' : ''} de saison vous attendent — pensez à vos sacs et cabas.`,
              content: `
                  <p>Bonjour ${escapeHtml(recipient.firstName)},</p>
                  <p>Le panier de la semaine est prêt. Voici ce que nos producteurs ont récolté pour votre distribution du <strong>${distDate}</strong> :</p>${listsHtml}
                  <p style="font-size:13px; text-align:center;">
                    Le contenu peut varier légèrement, au gré des aléas de dernière minute à la récolte.
                  </p>
                  <p>N'oubliez pas vos sacs et cabas pour rapporter vos légumes.</p>
                  <p>À mercredi,<br>L'équipe Aux P'tits Pois</p>`,
              footerNote: rgpdNote(recipient.email, 'parce que vous avez un abonnement actif'),
            }),
          }, { kind: 'WEEKLY_BASKET', ref: basket.id });

          if (envoi.success) {
            results.sent++;
          } else {
            results.failed++;
            results.errors.push({ email: recipient.email, error: envoi.error });
          }
        }

        if (i + batchSize < recipients.length) await new Promise(resolve => setTimeout(resolve, 1000));
      }

      if (process.env.NODE_ENV !== 'production') console.log(`[DEV] Notifs paniers envoyées : ${results.sent} succès, ${results.failed} échecs`);
      return { success: true, results };
    } catch (error) {
      console.error(`Erreur envoi notifs panier : ${safeMessage(error)}`);
      return { success: false, error: error.message };
    }
  }

  /* Permanence : Confirmation de désistement (adhérent) */
  async sendShiftWithdrawal(shift, user) {
    const date = new Date(shift.distributionDate).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return this.#send({
      from: EMAIL_FROM,
      to: user.email,
      subject: 'Désinscription confirmée',
      html: renderEmail({
        title: 'Désinscription confirmée',
        content: `
            <p>Bonjour ${escapeHtml(user.firstName)},</p>
            <p>Votre désinscription de la permanence a bien été enregistrée.</p>
            <div class="info-box">
              <h3>Permanence concernée</h3>
              <p><strong>Date :</strong> ${date}</p>
            </div>
            <p>Si vous souhaitez vous proposer pour une autre permanence, rendez-vous sur <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(user.email, 'suite à votre désinscription d\'une permanence'),
      }),
    }, { kind: 'SHIFT_WITHDRAWAL', ref: shift.id });
  }

  async sendExtraContractOrderSigned(order) {
    const contrat = order.season.contract.label;

    return this.#send({
      from: EMAIL_FROM,
      to: order.user.email,
      subject: `${contrat} : votre contrat est validé`,
      html: renderEmail({
        title: 'Votre contrat est validé',
        content: `
            <p>Bonjour ${escapeHtml(order.user.firstName)},</p>
            <p>Vous avez signé votre contrat pour <strong>${escapeHtml(order.season.label)}</strong> le ${dateEtHeure(order.signedAt)} : il est validé, c'est votre contrat avec la ferme.</p>
            ${contratEnDetail(order, 'Validé, en attente de paiement')}
            ${emailButton(`${process.env.FRONTEND_URL}/compte`, 'Voir mon contrat')}
            <p>Pour modifier votre contrat, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(order.user.email, 'suite à la signature de votre contrat'),
      }),
    }, { kind: 'EXTRA_CONTRACT_ORDER_SIGNED', ref: order.id });
  }

  async sendExtraContractOrderNotice(order) {
    const contrat = order.season.contract.label;
    const qui = `${escapeHtml(order.user.firstName)} ${escapeHtml(order.user.lastName)}`;
    const email = escapeHtml(order.user.email);
    const moyen = order.paymentMethod === 'TRANSFER' ? 'virement' : 'chèque';
    const commandes = escapeHtml(`${process.env.FRONTEND_URL}/admin/contrats/saisons/${encodeURIComponent(order.season.id)}/commandes`);

    return this.#send({
      from: EMAIL_FROM,
      to: AMAP_EMAIL,
      replyTo: order.user.email,
      subject: `[Contrats] Contrat signé : ${contrat}, n° ${order.number}`,
      html: renderEmail({
        title: 'Contrat signé',
        eyebrow: 'Autres contrats',
        content: `
            <p><strong>${qui}</strong> a signé son contrat pour «\u00a0${escapeHtml(order.season.label)}\u00a0». Il est validé, en attente de paiement.</p>
            <div class="info-box">
              <p><strong>N° :</strong> ${escapeHtml(order.number)}</p>
              <p><strong>Adhérent :</strong> ${qui}</p>
              <p><strong>Email :</strong> <a href="mailto:${email}">${email}</a></p>
              <p><strong>Total :</strong> ${euroAmount(order.totalCents / 100)}</p>
              <p><strong>Règlement :</strong> ${order.paymentCount} ${moyen}${order.paymentCount > 1 ? 's' : ''}</p>
              <p><strong>Signé le :</strong> ${dateEtHeure(order.signedAt)}</p>
            </div>
            <p>Pointez ses règlements à leur réception depuis la page des commandes de la saison.</p>
            ${emailButton(commandes, 'Ouvrir les commandes')}`,
        // Sans mention des droits : destinataire interne.
        footerNote: 'Message automatique destiné à l\'équipe qui suit les autres contrats. Répondre à cet email écrit directement à l\'adhérent.',
      }),
    }, { kind: 'EXTRA_CONTRACT_ORDER_NOTICE', ref: order.id });
  }

  // Avis 30 jours avant une livraison, ou dès son déplacement (ancienneDate) ; ref : la ligne qui garde l'envoi.
  async sendExtraContractDeliveryNotice({ order, date, lignes, premier = null, second = null, ref, ancienneDate = null }) {
    const contrat = order.season.contract.label;
    const jour = parisLongDate(date);
    const avant = ancienneDate && parisLongDate(ancienneDate);
    const reglement = premier ? reglementALaLivraison({ order, premier, second }) : null;
    const leContrat = `votre contrat n° ${escapeHtml(order.number)} (${escapeHtml(order.season.label)})`;

    return this.#send({
      from: EMAIL_FROM,
      to: order.user.email,
      subject: avant ? `${contrat} : livraison déplacée au ${jour}` : `${contrat} : votre livraison du ${jour}`,
      html: renderEmail({
        title: avant ? 'Votre livraison est déplacée' : 'Votre livraison approche',
        content: `
            <p>Bonjour ${escapeHtml(order.user.firstName)},</p>
            ${avant
              ? `<p>La livraison du ${avant} de ${leContrat} est déplacée au <strong>${jour}</strong>. Ce que vous y aviez commandé suit.</p>`
              : `<p>La prochaine livraison de ${leContrat} a lieu le <strong>${jour}</strong>.</p>`}
            ${tableauLivraison(lignes)}
            ${reglement ? `<div class="info-box"><p>${reglement}</p></div>` : ''}
            <p>Si vous ne pouvez pas venir ce jour-là, faites-la récupérer par la personne de votre choix et prévenez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            ${emailButton(`${process.env.FRONTEND_URL}/compte`, 'Voir mon contrat')}
            <p>Merci de votre soutien,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(order.user.email, avant
          ? `parce qu'une livraison de votre ${contrat.toLowerCase()} a changé de date`
          : `parce qu'une livraison de votre ${contrat.toLowerCase()} approche`),
      }),
    }, { kind: 'EXTRA_CONTRACT_DELIVERY_NOTICE', ref });
  }

  // Avis 30 jours avant le 2e règlement, qui tombe hors livraison.
  async sendExtraContractPaymentNotice({ order, payment }) {
    const contrat = order.season.contract.label;
    const montant = euroAmount(payment.amountCents / 100);
    const jour = parisLongDate(payment.dueDate);
    const numero = escapeHtml(order.number);
    const virement = order.paymentMethod === 'TRANSFER';
    const mot = virement ? 'virement' : 'chèque';

    const annonce = virement
      ? `<p>Le 2e virement de votre ${contrat.toLowerCase()} est attendu sur le compte de «\u00a0${escapeHtml(order.season.chequePayee)}\u00a0» le <strong>${jour}</strong>.</p>`
      : `<p>Le 2e chèque de votre ${contrat.toLowerCase()} sera encaissé par la ferme le <strong>${jour}</strong>.</p>`;
    const consigne = virement
      ? `<p>Libellé à indiquer : <strong>${numero}</strong>. Si vous avez programmé ce virement, vous n'avez rien à faire.</p>`
      : '<p>Merci de vérifier que votre compte est approvisionné à cette date. Un chèque rejeté oblige la ferme à nous le signaler, et nous à vous recontacter.</p>';

    return this.#send({
      from: EMAIL_FROM,
      to: order.user.email,
      subject: virement
        ? `Votre virement de ${montant} est attendu le ${jour}`
        : `Votre chèque de ${montant} sera encaissé le ${jour}`,
      html: renderEmail({
        title: virement ? 'Un virement est attendu' : 'Un chèque va être encaissé',
        content: `
            <p>Bonjour ${escapeHtml(order.user.firstName)},</p>
            ${annonce}
            <div class="info-box">
              <p class="amount" style="margin:0 0 8px;">${montant}</p>
              <p>2e ${mot} sur 2, contrat n° ${numero}.</p>
            </div>
            ${consigne}
            ${emailButton(`${process.env.FRONTEND_URL}/compte`, 'Voir mon contrat')}
            <p>Merci de votre soutien,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(order.user.email, `parce qu'un règlement de votre ${contrat.toLowerCase()} arrive à échéance`),
      }),
    }, { kind: 'EXTRA_CONTRACT_PAYMENT_NOTICE', ref: payment.id });
  }

  // Sans motif, et sans rien promettre pour les règlements déjà remis.
  async sendExtraContractOrderCancelled(order) {
    const contrat = order.season.contract.label;

    return this.#send({
      from: EMAIL_FROM,
      to: order.user.email,
      subject: `${contrat} : votre contrat est annulé`,
      html: renderEmail({
        title: 'Votre contrat est annulé',
        content: `
            <p>Bonjour ${escapeHtml(order.user.firstName)},</p>
            <p>Votre contrat n° ${escapeHtml(order.number)} pour <strong>${escapeHtml(order.season.label)}</strong> est annulé par l'équipe.</p>
            <p>Les règlements encore attendus sont annulés : vous n'avez rien à remettre. Pour un règlement déjà remis ou reçu, écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>Pour un nouveau contrat, faites une nouvelle demande depuis votre espace adhérent.</p>
            ${emailButton(escapeHtml(`${process.env.FRONTEND_URL}/compte`), 'Ouvrir mon espace')}
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(order.user.email, 'suite à l\'annulation de votre contrat'),
      }),
    }, { kind: 'EXTRA_CONTRACT_ORDER_CANCELLED', ref: order.id });
  }

  async sendExtraContractOrderReopened(order) {
    const contrat = order.season.contract.label;
    const page = `${process.env.FRONTEND_URL}/compte/contrats/${encodeURIComponent(order.season.contract.slug)}`;

    return this.#send({
      from: EMAIL_FROM,
      to: order.user.email,
      subject: `${contrat} : votre contrat est à corriger`,
      html: renderEmail({
        title: 'Votre contrat est à corriger',
        content: `
            <p>Bonjour ${escapeHtml(order.user.firstName)},</p>
            <p>L'équipe vous renvoie votre contrat n° ${escapeHtml(order.number)} pour <strong>${escapeHtml(order.season.label)}</strong> en correction.</p>
            <p>Vos quantités sont reprises dans le formulaire : modifiez-les, relisez votre contrat, puis signez-le à nouveau. Il garde son numéro et prend les prix du jour.</p>
            <p>D'ici là, votre contrat n'est plus validé : ses règlements attendus sont supprimés, ils seront recréés à votre nouvelle signature.</p>
            ${emailButton(escapeHtml(page), 'Corriger mon contrat')}
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(order.user.email, 'suite au renvoi en correction de votre contrat'),
      }),
    }, { kind: 'EXTRA_CONTRACT_ORDER_REOPENED', ref: order.id });
  }

  // Demandes des autres contrats. Les notes de l'équipe ne partent jamais.
  #pageDuContrat(demande, espace) {
    return escapeHtml(`${process.env.FRONTEND_URL}/${espace}/contrats/${encodeURIComponent(demande.contract.slug)}`);
  }

  async sendExtraContractRequestNotice(demande) {
    const qui = `${escapeHtml(demande.user.firstName)} ${escapeHtml(demande.user.lastName)}`;
    const email = escapeHtml(demande.user.email);

    return this.#send({
      from: EMAIL_FROM,
      to: AMAP_EMAIL,
      replyTo: demande.user.email,
      subject: `[Contrats] Nouvelle demande : ${demande.contract.label}`,
      html: renderEmail({
        title: 'Nouvelle demande',
        eyebrow: 'Autres contrats',
        content: `
            <p><strong>${qui}</strong> demande à rejoindre «\u00a0${escapeHtml(demande.contract.label)}\u00a0».</p>
            <div class="info-box">
              <p><strong>Adhérent :</strong> ${qui}</p>
              <p><strong>Email :</strong> <a href="mailto:${email}">${email}</a></p>
              <p><strong>Reçue le :</strong> ${dateEtHeure(demande.createdAt)}</p>
            </div>
            <p>Acceptez, mettez à l'étude ou refusez la demande depuis la page du contrat.</p>
            ${emailButton(this.#pageDuContrat(demande, 'admin'), 'Ouvrir les demandes')}`,
        // Sans mention des droits : destinataire interne.
        footerNote: 'Message automatique destiné à l\'équipe qui suit les autres contrats. Répondre à cet email écrit directement à l\'adhérent.',
      }),
    }, { kind: 'EXTRA_CONTRACT_REQUEST_NOTICE', ref: demande.id });
  }

  async sendExtraContractRequestInProgress(demande) {
    return this.#send({
      from: EMAIL_FROM,
      to: demande.user.email,
      subject: `${demande.contract.label} : votre demande est à l'étude`,
      html: renderEmail({
        title: 'Votre demande est à l\'étude',
        content: `
            <p>Bonjour ${escapeHtml(demande.user.firstName)},</p>
            <p>Votre demande pour «\u00a0${escapeHtml(demande.contract.label)}\u00a0» est à l'étude : l'équipe vous répond dès que possible, par email. Vous n'avez aucune démarche à faire.</p>
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(demande.user.email, 'suite à votre demande'),
      }),
    }, { kind: 'EXTRA_CONTRACT_REQUEST_IN_PROGRESS', ref: demande.id });
  }

  // L'accord vaut pour la saison ouverte quand l'équipe accepte, sinon pour la prochaine.
  async sendExtraContractRequestApproved(demande) {
    const contrat = `«\u00a0${escapeHtml(demande.contract.label)}\u00a0»`;
    const saison = demande.season;
    const suite = saison
      ? `
            <p>Votre demande pour ${contrat} est acceptée par l'équipe : vous pouvez remplir votre contrat pour <strong>${escapeHtml(saison.label)}</strong>.</p>
            <p>Choisissez vos produits pour chaque date de livraison depuis votre espace adhérent.</p>
            ${emailButton(this.#pageDuContrat(demande, 'compte'), 'Remplir mon contrat')}
            <p>Cet accord vaut pour cette saison. Pour la suivante, vous ferez une nouvelle demande.</p>`
      : `
            <p>Votre demande pour ${contrat} est acceptée par l'équipe.</p>
            <p>La saison n'est pas encore ouverte : un email vous préviendra à son ouverture, et le bouton «\u00a0Remplir mon contrat\u00a0» apparaîtra alors dans votre espace adhérent.</p>
            ${emailButton(escapeHtml(`${process.env.FRONTEND_URL}/compte`), 'Ouvrir mon espace')}
            <p>Cet accord vaut pour la prochaine saison. Pour la suivante, vous ferez une nouvelle demande.</p>`;

    return this.#send({
      from: EMAIL_FROM,
      to: demande.user.email,
      subject: `${demande.contract.label} : votre demande est acceptée`,
      html: renderEmail({
        title: 'Votre demande est acceptée',
        content: `
            <p>Bonjour ${escapeHtml(demande.user.firstName)},</p>${suite}
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(demande.user.email, 'suite à votre demande'),
      }),
    }, { kind: 'EXTRA_CONTRACT_REQUEST_APPROVED', ref: demande.id });
  }

  // L'accord donné hors saison vaut pour celle qui ouvre.
  async sendExtraContractSeasonOpened(demande, { prochaineLivraison = null } = {}) {
    const contrat = `«\u00a0${escapeHtml(demande.contract.label)}\u00a0»`;

    return this.#send({
      from: EMAIL_FROM,
      to: demande.user.email,
      subject: `${demande.contract.label} : la saison est ouverte`,
      html: renderEmail({
        title: 'La saison est ouverte',
        content: `
            <p>Bonjour ${escapeHtml(demande.user.firstName)},</p>
            <p>La saison <strong>${escapeHtml(demande.season.label)}</strong> de ${contrat} est ouverte : votre demande ayant été acceptée, vous pouvez remplir votre contrat dès maintenant.</p>
            ${prochaineLivraison ? `<p>La prochaine livraison a lieu le ${parisLongDate(prochaineLivraison)} ; chaque livraison se commande jusqu'à la veille.</p>` : ''}
            ${emailButton(this.#pageDuContrat(demande, 'compte'), 'Remplir mon contrat')}
            <p>Cet accord vaut pour cette saison. Pour la suivante, vous ferez une nouvelle demande.</p>
            <p>Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>À très bientôt,<br>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(demande.user.email, 'suite à votre demande'),
      }),
    }, { kind: 'EXTRA_CONTRACT_SEASON_OPENED', ref: demande.id });
  }

  async sendExtraContractRequestRejected(demande) {
    return this.#send({
      from: EMAIL_FROM,
      to: demande.user.email,
      subject: `${demande.contract.label} : votre demande n'a pas été retenue`,
      html: renderEmail({
        title: 'Votre demande n\'a pas été retenue',
        content: `
            <p>Bonjour ${escapeHtml(demande.user.firstName)},</p>
            <p>Votre demande pour «\u00a0${escapeHtml(demande.contract.label)}\u00a0» n'a pas été retenue.</p>
            <p>Vous pouvez en faire une nouvelle depuis <a href="${escapeHtml(`${process.env.FRONTEND_URL}/compte`)}">votre espace adhérent</a>. Une question ? Écrivez-nous à <a href="mailto:${AMAP_EMAIL}">${AMAP_EMAIL}</a>.</p>
            <p>L'équipe Aux P'tits Pois</p>`,
        footerNote: rgpdNote(demande.user.email, 'suite à votre demande'),
      }),
    }, { kind: 'EXTRA_CONTRACT_REQUEST_REJECTED', ref: demande.id });
  }
}

export default new EmailService();