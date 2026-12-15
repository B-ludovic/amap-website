import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import handlebars from 'handlebars';
import { prisma } from '../config/database.js';
import { logoDataUri, renderPdf } from './contract.service.js';
import { euroAmount } from '../utils/subscriptionPricing.js';
import { parisNumericDate, parisYear } from '../utils/parisDate.js';
import { HttpConflictError, HttpNotFoundError } from '../utils/httpErrors.js';
import { signalDAbandon } from '../utils/abandon.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Le texte du contrat épicerie de la cliente, pour chaque contrat.
const GABARIT = path.join(__dirname, '../../templates/extra-contract.html');

export const COMMANDE_PDF = {
  id: true,
  number: true,
  status: true,
  paymentCount: true,
  paymentMethod: true,
  notes: true,
  totalCents: true,
  processedAt: true,
  user: { select: { firstName: true, lastName: true, email: true, phone: true, address: true } },
  season: {
    select: {
      contract: { select: { productLabel: true } },
      chequePayee: true,
      maxPaymentCount: true,
      producer: {
        select: {
          name: true, address: true, postalCode: true, city: true, email: true, phone: true,
          representative: true, siret: true, certification: true,
        },
      },
      dates: { select: { id: true, date: true }, orderBy: { date: 'asc' } },
    },
  },
  lines: {
    select: {
      productId: true,
      dateId: true,
      quantity: true,
      unitPriceCents: true,
      product: { select: { family: true, label: true, description: true, position: true } },
    },
  },
};

const NOMBRES = ['', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze'];

const jourMois = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: 'long' });
const jourMoisChiffres = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' });

const euros = (cents) => euroAmount(cents / 100);

// « des produits certifiés BIO » du texte de la cliente, selon la fiche de la ferme.
const MENTION_BIO = { ORGANIC: 'certifiés BIO', CONVERSION: 'en conversion bio', NONE: '' };

// Groupé comme sur le contrat légumes de la cliente : 123 456 789 000 12.
const siretImprime = (siret) => siret?.replace(/^(\d{3})(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1 $2 $3 $4 $5') ?? '';

/* Les produits commandés, dans l'ordre du catalogue, groupés par famille : un
   groupe ne se coupe pas entre deux pages. Un produit sans famille ouvre un
   groupe sans titre, précédé d'une ligne vide comme sur le contrat. */
function groupesDuTableau(lines, dates) {
  const produits = new Map();
  for (const ligne of lines) {
    const produit = produits.get(ligne.productId)
      ?? { ...ligne.product, unitPriceCents: ligne.unitPriceCents, quantites: new Map() };
    produit.quantites.set(ligne.dateId, ligne.quantity);
    produits.set(ligne.productId, produit);
  }

  const groupes = [];
  for (const produit of [...produits.values()].sort((a, b) => a.position - b.position)) {
    if (!groupes.length || groupes.at(-1).family !== produit.family) {
      groupes.push({ family: produit.family, spacer: !produit.family && groupes.length > 0, rows: [] });
    }
    const quantite = [...produit.quantites.values()].reduce((somme, q) => somme + q, 0);
    groupes.at(-1).rows.push({
      label: produit.label,
      description: produit.description,
      unitPrice: euros(produit.unitPriceCents),
      cells: dates.map(({ id }) => produit.quantites.get(id) ?? ''),
      total: euros(quantite * produit.unitPriceCents),
    });
  }
  return groupes;
}

export function prepareExtraContractData(order) {
  const { user, season } = order;
  const dates = season.dates;
  const ferme = season.producer;

  const totalDuJour = (dateId) => order.lines
    .filter((ligne) => ligne.dateId === dateId)
    .reduce((somme, ligne) => somme + ligne.quantity * ligne.unitPriceCents, 0);

  const ville = user.address?.match(/\d{5}\s+(.+)$/)?.[1].trim() ?? '';
  // L'apostrophe droite du clavier devient celle du texte de la cliente.
  const produits = season.contract.productLabel.replaceAll("'", '’');

  return {
    productLabel: produits,
    productTitle: produits.toLocaleUpperCase('fr-FR'),
    contractYear: parisYear(dates[0].date),
    firstDate: parisNumericDate(dates[0].date),
    lastDate: parisNumericDate(dates.at(-1).date),

    producer: {
      name: ferme.name,
      address: ferme.address ?? '',
      cityLine: [ferme.postalCode, ferme.city].filter(Boolean).join(' '),
      email: ferme.email,
      phone: ferme.phone ?? '',
      representative: ferme.representative ?? '',
      siret: siretImprime(ferme.siret),
    },
    organicMention: MENTION_BIO[ferme.certification] ?? '',

    // Champ manquant : ligne laissée vide, comme sur le contrat légumes.
    member: {
      fullName: `${user.firstName} ${user.lastName}`,
      address: user.address ?? '',
      city: ville,
      phone: user.phone ?? '',
      email: user.email,
    },
    number: order.number,

    deliveryCount: NOMBRES[dates.length] ?? String(dates.length),
    deliveryDays: dates.map(({ date }) => jourMois.format(date)),

    chequePayee: season.chequePayee,
    chequeRange: season.maxPaymentCount > 1 ? `1 à ${season.maxPaymentCount}` : '1',
    chequeOptions: Array.from({ length: Math.max(season.maxPaymentCount, order.paymentCount) }, (_, rang) => ({
      label: `${rang + 1} chèque${rang ? 's' : ''}`,
      // Un virement ne coche aucune case : le texte de la cliente ne parle que de chèques.
      checked: order.paymentMethod === 'CHEQUE' && rang + 1 === order.paymentCount,
    })),

    dateHeaders: dates.map(({ date }) => jourMoisChiffres.format(date)),
    groups: groupesDuTableau(order.lines, dates),
    dateTotals: dates.map(({ id }) => {
      const total = totalDuJour(id);
      return total ? euros(total) : '';
    }),
    grandTotal: euros(order.totalCents),

    notes: order.notes ?? '',

    // Lieu et date de la signature : vides dans l'aperçu, avant la validation.
    contractCity: order.processedAt ? ville : '',
    contractDate: order.processedAt ? parisNumericDate(order.processedAt) : '',
  };
}

export function renderExtraContractHtml(order) {
  const gabarit = handlebars.compile(fs.readFileSync(GABARIT, 'utf8'));
  return gabarit({ ...prepareExtraContractData(order), logoBase64: logoDataUri() });
}

export const loadContractOrder = (where) => prisma.extraContractOrder.findFirst({ where, select: COMMANDE_PDF });

export const generateExtraContract = (order, options = {}) => renderPdf(renderExtraContractHtml(order), options);

// Le contrat naît à sa validation : avant, il n'y a rien à imprimer.
export async function sendExtraContractPdf(res, order, { compte } = {}) {
  if (!order) throw new HttpNotFoundError('Commande introuvable');
  if (order.status !== 'ACCEPTED') {
    throw new HttpConflictError('Le contrat se télécharge une fois validé.');
  }

  const pdf = await generateExtraContract(order, { compte, signal: signalDAbandon(res) });

  // Nom fait du seul numéro : un nom de famille hors latin-1 ferait échouer l'en-tête.
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="contrat-${order.number}.pdf"`);
  res.setHeader('Content-Length', pdf.length);
  res.setHeader('Cache-Control', 'no-cache');
  res.end(pdf);
}
