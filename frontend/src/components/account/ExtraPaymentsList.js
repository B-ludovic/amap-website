// Les règlements d'une commande épicerie acceptée (memberPayments), sur la carte de /compte et la page du contrat.
export default function ExtraPaymentsList({ payments }) {
  if (!payments) return null;

  return (
    <div className="account-cheques account-cheques--extra">
      <div className="account-label">{payments.title}</div>
      <ul className="account-cheques-list">
        {payments.rows.map((row) => (
          <li key={row.id} className="account-cheques-item">
            <span className="account-cheques-amount">{row.amount}</span>
            <span className="account-cheques-state">{row.phrase}</span>
          </li>
        ))}
      </ul>
      {payments.reference && (
        <p className="account-cheques-note">
          Libellé à indiquer sur chaque virement : <strong>{payments.reference}</strong>.
        </p>
      )}
    </div>
  );
}
