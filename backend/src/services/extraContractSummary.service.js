import { prisma } from '../config/database.js';
import { parisNumericDate } from '../utils/parisDate.js';

// Comptes supprimés écartés, comme dans la liste des commandes et la distribution.
const acceptees = (seasonId) => ({ seasonId, status: 'ACCEPTED', user: { deletedAt: null } });

/* Quantités et montants par produit et par date. Le montant vient du prix copié
   sur chaque ligne : deux commandes peuvent porter le même produit à deux prix.
   Seuls les produits commandés restent, dans l'ordre de la saison. */
export function summarize(dates, products, lines) {
  const cellules = new Map();
  for (const { productId, dateId, quantity, unitPriceCents } of lines) {
    const cle = `${productId}|${dateId}`;
    const cellule = cellules.get(cle) ?? { quantity: 0, amountCents: 0 };
    cellule.quantity += quantity;
    cellule.amountCents += quantity * unitPriceCents;
    cellules.set(cle, cellule);
  }

  const parDate = new Map(dates.map((date) => [date.id, 0]));
  const produits = [];
  for (const product of products) {
    const cells = {};
    let quantity = 0;
    let amountCents = 0;
    for (const date of dates) {
      const cellule = cellules.get(`${product.id}|${date.id}`);
      if (!cellule) continue;
      cells[date.id] = cellule;
      quantity += cellule.quantity;
      amountCents += cellule.amountCents;
      parDate.set(date.id, parDate.get(date.id) + cellule.amountCents);
    }
    if (quantity) produits.push({ id: product.id, family: product.family, label: product.label, cells, quantity, amountCents });
  }

  return {
    dates: dates.map((date) => ({ id: date.id, date: date.date, totalCents: parDate.get(date.id) })),
    products: produits,
    totalCents: produits.reduce((total, produit) => total + produit.amountCents, 0),
  };
}

// 1005 → « 10,05 », sans passer par un flottant.
const euros = (cents) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;

// La grille du contrat : une ligne par produit, une colonne par livraison.
export function summaryCsv({ dates, products, totalCents }) {
  const header = ['Famille', 'Produit', ...dates.map((date) => parisNumericDate(date.date)), 'Total', 'Montant (€)'];
  const rows = products.map((produit) => [
    produit.family ?? '',
    produit.label,
    ...dates.map((date) => produit.cells[date.id]?.quantity ?? 0),
    produit.quantity,
    euros(produit.amountCents),
  ]);
  rows.push(['', 'Montant de la livraison (€)', ...dates.map((date) => euros(date.totalCents)), '', euros(totalCents)]);
  return { header, rows };
}

export async function seasonSummary(seasonId) {
  const season = await prisma.extraContractSeason.findUnique({
    where: { id: seasonId },
    select: { id: true, label: true, status: true, contract: { select: { slug: true, label: true } }, producer: { select: { name: true } } },
  });
  if (!season) return null;

  const [dates, products, lines, acceptedCount, pendingCount] = await Promise.all([
    prisma.extraContractDate.findMany({ where: { seasonId }, orderBy: { date: 'asc' }, select: { id: true, date: true } }),
    prisma.extraContractProduct.findMany({
      where: { seasonId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, family: true, label: true },
    }),
    prisma.extraContractOrderLine.findMany({
      where: { order: acceptees(seasonId) },
      select: { productId: true, dateId: true, quantity: true, unitPriceCents: true },
    }),
    prisma.extraContractOrder.count({ where: acceptees(seasonId) }),
    prisma.extraContractOrder.count({ where: { seasonId, status: 'PENDING', user: { deletedAt: null } } }),
  ]);

  return { season, acceptedCount, pendingCount, ...summarize(dates, products, lines) };
}
