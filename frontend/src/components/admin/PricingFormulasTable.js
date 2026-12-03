import { euro } from '../../lib/format';

const ROWS = [
  ['ANNUAL', 'SMALL', 'Annuel · petit panier'],
  ['ANNUAL', 'LARGE', 'Annuel · grand panier'],
  ['DISCOVERY', 'SMALL', 'Découverte · petit panier'],
  ['DISCOVERY', 'LARGE', 'Découverte · grand panier'],
];

// Montant, précédé de l'ancien quand il change : « 931,00 € → 1 029,00 € ».
function Amount({ value, before }) {
  if (before === undefined || before === value) return euro(value);

  return (
    <>
      <span className="admin-pricing-before">{euro(before)}</span>
      <span className="admin-pricing-arrow" aria-hidden="true">→</span>
      <span className="sr-only">devient </span>
      {euro(value)}
    </>
  );
}

/* Les formules telles que le serveur les calcule : le navigateur n'en refait
   aucune multiplication. `before` est la grille d'avant, pour la comparaison. */
export default function PricingFormulasTable({ formulas, before }) {
  return (
    <div className="admin-pricing-formulas">
      <div className="admin-table-head">
        <span>Formule</span>
        <span className="admin-cell-right">Semaines</span>
        <span className="admin-cell-right">Tarif normal</span>
        <span className="admin-cell-right">Tarif solidaire</span>
      </div>
      {ROWS.map(([type, size, label]) => {
        const formula = formulas[type][size];
        const previous = before?.[type]?.[size];

        return (
          <div key={`${type}-${size}`} className="admin-table-row">
            <span className="admin-cell-strong">{label}</span>
            <span className="admin-cell-mono admin-cell-right">{formula.weeks}</span>
            <span className="admin-pricing-amount">
              <Amount value={formula.price} before={previous?.price} />
            </span>
            <span className="admin-pricing-amount">
              <Amount value={formula.priceSolidarity} before={previous?.priceSolidarity} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
