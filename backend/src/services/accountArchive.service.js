// Effacée cinq ans après la plus tardive de la suppression du compte et de la fin de son dernier contrat.
export const ACCOUNT_ARCHIVE_RETENTION_YEARS = 5;

export const HAS_CONTRACT = {
  OR: [{ subscriptions: { some: {} } }, { extraContractOrders: { some: { status: 'ACCEPTED' } } }],
};

// Ni téléphone, ni adresse, ni mot de passe : seulement ce qui prouve qui s'est engagé à quoi.
export const ARCHIVE_SELECT = {
  firstName: true,
  lastName: true,
  email: true,
  deletedAt: true,
  cguAcceptances: { select: { version: true, acceptedAt: true }, orderBy: { acceptedAt: 'asc' } },
  subscriptions: {
    orderBy: { startDate: 'asc' },
    select: {
      subscriptionNumber: true,
      type: true,
      basketSize: true,
      pricingType: true,
      status: true,
      startDate: true,
      endDate: true,
      price: true,
      deliveredWeeks: true,
      paidAmount: true,
      payments: {
        orderBy: { dueDate: 'asc' },
        select: { amount: true, method: true, status: true, checkNumber: true, dueDate: true, receivedAt: true, remittedAt: true },
      },
    },
  },
  extraContractOrders: {
    where: { status: 'ACCEPTED' },
    orderBy: { createdAt: 'asc' },
    select: {
      number: true,
      paymentMethod: true,
      paymentCount: true,
      totalCents: true,
      createdAt: true,
      processedAt: true,
      season: { select: { label: true, contract: { select: { label: true } }, producer: { select: { name: true } } } },
      lines: {
        orderBy: [{ date: { date: 'asc' } }, { product: { position: 'asc' } }],
        select: {
          quantity: true,
          unitPriceCents: true,
          product: { select: { label: true, family: true } },
          date: { select: { date: true } },
        },
      },
      payments: {
        orderBy: { createdAt: 'asc' },
        select: {
          amountCents: true,
          status: true,
          checkNumber: true,
          dueDate: true,
          receivedAt: true,
          remittedAt: true,
          date: { select: { date: true } },
        },
      },
    },
  },
};

export function buildAccountArchive({ firstName, lastName, email, deletedAt, cguAcceptances, subscriptions, extraContractOrders }) {
  const orders = extraContractOrders.map(({ season, lines, payments, ...order }) => ({
    ...order,
    contract: season.contract.label,
    season: season.label,
    farm: season.producer.name,
    lines: lines.map(({ product, date, ...line }) => ({ date: date.date, product: product.label, family: product.family, ...line })),
    // Échéance : la livraison du 1er règlement, la date propre du 2e.
    payments: payments.map(({ date, dueDate, ...payment }) => ({ dueDate: date?.date ?? dueDate, ...payment })),
  }));

  const lastDate = Math.max(
    new Date(deletedAt).getTime(),
    ...subscriptions.map(({ endDate }) => new Date(endDate).getTime()),
    ...orders.flatMap(({ lines }) => lines.map(({ date }) => new Date(date).getTime())),
  );
  const eraseAfter = new Date(lastDate);
  eraseAfter.setUTCFullYear(eraseAfter.getUTCFullYear() + ACCOUNT_ARCHIVE_RETENTION_YEARS);

  return {
    firstName,
    lastName,
    email,
    deletedAt,
    eraseAfter,
    content: JSON.parse(JSON.stringify({ cguAcceptances, subscriptions, extraContractOrders: orders })),
  };
}
