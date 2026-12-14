/* Un règlement porte le même nom dans toute l'administration : le chèque décrit
   un lieu (la pochette, puis la ferme), le virement une arrivée. */
export const PAYMENT_STATUS = {
  CHEQUE: {
    RECEIVED: { label: 'En main', tone: 'admin-badge-amber' },
    REMITTED: { label: 'Remis à la ferme', tone: 'admin-badge-green' },
    FAILED: { label: 'Rejeté', tone: 'admin-badge-red' },
    RETURNED: { label: 'Rendu', tone: '' }
  },
  TRANSFER: {
    EXPECTED: { label: 'Attendu', tone: 'admin-badge-amber' },
    RECEIVED: { label: 'Reçu', tone: 'admin-badge-green' },
    FAILED: { label: 'Manquant', tone: 'admin-badge-red' },
    RETURNED: { label: 'Annulé', tone: '' }
  }
};

export const paymentStatus = (payment) => (
  PAYMENT_STATUS[payment.method ?? 'CHEQUE']?.[payment.status] ?? { label: payment.status, tone: '' }
);

export const isTransfer = (payment) => payment.method === 'TRANSFER';

/* Fermé, le virement s'affiche grisé, « bientôt disponible », et un virement venu
   d'un lien ou d'une commande retirée laisse le moyen à choisir. */
export const TRANSFER_OPEN = false;
export const openMethod = (method) => (method === 'TRANSFER' && !TRANSFER_OPEN ? '' : method);

// « 4 virements », « 1 chèque » : la modalité d'une demande.
export const requestedPayment = ({ paymentType, paymentMethod }) => {
  const nombre = Number(paymentType);
  const mot = paymentMethod === 'TRANSFER' ? 'virement' : 'chèque';
  return `${nombre} ${mot}${nombre > 1 ? 's' : ''}`;
};
