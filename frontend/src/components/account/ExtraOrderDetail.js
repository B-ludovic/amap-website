import { linesByDate } from '../../lib/extraContractOrder';
import { deliveryDay, euroCents } from '../../lib/extraContractSeasons';
import '../../styles/public/extra-order-detail.css';

// Une commande œufs ou épicerie lue livraison par livraison.
export default function ExtraOrderDetail({ lines, headingLevel = 3 }) {
  const Heading = `h${headingLevel}`;

  return (
    <div className="extra-detail">
      {linesByDate(lines).map((delivery) => (
        <div key={String(delivery.date)} className="extra-detail-delivery">
          <Heading className="extra-detail-head">
            <span>{deliveryDay(delivery.date)}</span>
            <span className="extra-detail-amount">{euroCents(delivery.totalCents)}</span>
          </Heading>
          <ul className="extra-detail-lines">
            {delivery.lines.map((line) => (
              <li key={line.productId} className="extra-detail-line">
                <span className="extra-detail-label">
                  {line.family && <span className="extra-detail-muted">{line.family} · </span>}
                  {line.label}
                </span>
                <span className="extra-detail-muted extra-detail-qty">
                  {line.quantity} × {euroCents(line.unitPriceCents)}
                </span>
                <span className="extra-detail-amount">{euroCents(line.quantity * line.unitPriceCents)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
