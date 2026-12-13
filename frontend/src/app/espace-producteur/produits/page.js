'use client';

import { useCallback, useEffect, useState } from 'react';
import { useModal } from '../../../contexts/ModalContext';
import api from '../../../lib/api';
import { dayMonthYearLong } from '../../../lib/format';
import { CATEGORIES, SEASONS, labelOf } from '../../../lib/productLabels';
import { notYetOwned } from '../../../lib/catalogue';
import { groupBySeason } from '../../../lib/productSeasons';
import { getCurrentSeason } from '../../../constants/recipes';
import ProductForm from '../../../components/producer/ProductForm';

const SEASON_TITLES = { SPRING: 'Au printemps', SUMMER: 'En été', AUTUMN: 'En automne', WINTER: 'En hiver' };

const SIZES_TEXT = {
  'LARGE,SMALL': 'Petit et grand panier',
  SMALL: 'Petit panier seulement',
  LARGE: 'Grand panier seulement',
};

const seasonsText = (seasons) => {
  const text = seasons.map((season) => labelOf(SEASONS, season).toLowerCase()).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const factsOf = (product) => [
  !product.isActive && 'Hors des paniers',
  product.category && labelOf(CATEGORIES, product.category),
  seasonsText(product.seasons),
  SIZES_TEXT[[...product.basketSizes].sort().join(',')],
].filter(Boolean).join(' · ');

function ProductRow({ product, saving, onToggle, onEdit, onCancelDeletion }) {
  const pending = Boolean(product.deletionRequestedAt);
  const factsId = `${product.id}-faits`;

  return (
    <li className={`pspace-row ${product.isActive ? '' : 'is-off'}`}>
      <label className="pspace-row-check">
        {/* aria-disabled : une case disabled perd le focus clavier. toggle() fait la garde. */}
        <input
          type="checkbox"
          checked={product.isActive}
          aria-disabled={saving || pending || undefined}
          onChange={onToggle}
          aria-describedby={factsId}
        />
        <span className="pspace-row-name">{product.name}</span>
      </label>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={onEdit}
        disabled={saving}
        aria-label={`Modifier ${product.name}`}
      >
        Modifier
      </button>
      <p id={factsId} className="pspace-row-facts">{factsOf(product)}</p>

      {pending && (
        <div className="pspace-row-pending">
          <p className="pspace-product-status is-pending">
            Suppression demandée le {dayMonthYearLong(product.deletionRequestedAt)}, en attente de l&apos;AMAP.
          </p>
          <button type="button" className="btn btn-outline btn-sm" onClick={onCancelDeletion} disabled={saving}>
            Annuler la demande
          </button>
        </div>
      )}
    </li>
  );
}

export default function ProducerProductsPage() {
  const { showConfirm, showSuccess, showError } = useModal();

  const [products, setProducts] = useState(null);
  const [catalogue, setCatalogue] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [announce, setAnnounce] = useState('');

  const load = useCallback(() => api.producerSpace.getProducts()
    .then((response) => {
      setProducts(response.data.products);
      setLoadError('');
    })
    .catch((error) => setLoadError(error.message)), []);

  useEffect(() => {
    load();
  }, [load]);

  // Sans catalogue, la saisie libre suffit.
  useEffect(() => {
    api.producerSpace.getCatalogue()
      .then((response) => setCatalogue(response.data.products))
      .catch(() => {});
  }, []);

  const replace = (product) => setProducts((prev) => prev.map((p) => (p.id === product.id ? product : p)));

  const save = async (action) => {
    try {
      const response = await action();
      showSuccess('Produit', response.message);
      setEditing(null);
      await load();
    } catch (error) {
      showError('Erreur', error.message);
    }
  };

  const run = async (product, action) => {
    setSavingId(product.id);
    try {
      const response = await action();
      showSuccess('Produit', response.message);
      setEditing(null);
      await load();
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setSavingId(null);
    }
  };

  // La case s'enregistre d'elle-même ; un refus du serveur la remet en place.
  const toggle = async (product) => {
    if (savingId === product.id || product.deletionRequestedAt) return;
    const isActive = !product.isActive;
    setSavingId(product.id);
    replace({ ...product, isActive });
    try {
      const response = await api.producerSpace.updateProduct(product.id, { isActive });
      replace(response.data.product);
      setAnnounce(isActive ? `${product.name} revient dans les paniers.` : `${product.name} sort des paniers.`);
    } catch (error) {
      replace(product);
      showError('Erreur', error.message);
      // Un refus du serveur dit que la ligne affichée est périmée ; statut 0 : pas de réponse.
      if (error.status > 0) load();
    } finally {
      setSavingId(null);
    }
  };

  const requestDeletion = (product) => {
    showConfirm(
      'Demander la suppression',
      `La suppression de « ${product.name} » est faite par l'AMAP. En attendant, ce produit n'entre plus dans les paniers.`,
      () => run(product, () => api.producerSpace.requestProductDeletion(product.id))
    );
  };

  const renderProduct = (product) => (editing === product.id ? (
    <li key={product.id} className="pspace-product is-editing" aria-label={`Modifier ${product.name}`}>
      <ProductForm
        product={product}
        submitLabel="Enregistrer"
        onCancel={() => setEditing(null)}
        onSubmit={(data) => save(() => api.producerSpace.updateProduct(product.id, data))}
      />
      {!product.deletionRequestedAt && (
        <button type="button" className="btn btn-outline btn-sm pspace-row-delete" onClick={() => requestDeletion(product)}>
          Demander la suppression de ce produit
        </button>
      )}
    </li>
  ) : (
    <ProductRow
      key={product.id}
      product={product}
      saving={savingId === product.id}
      onToggle={() => toggle(product)}
      onEdit={() => setEditing(product.id)}
      onCancelDeletion={() => run(product, () => api.producerSpace.cancelProductDeletion(product.id))}
    />
  ));

  if (loadError) {
    return (
      <div className="notice-band">
        <span className="notice-band-dot" aria-hidden="true" />
        <p className="notice-band-text">{loadError}</p>
      </div>
    );
  }

  const currentSeason = getCurrentSeason().toUpperCase();
  const [current, ...later] = products ? groupBySeason(products, currentSeason) : [];
  const activeNow = current?.products.filter((product) => product.isActive).length ?? 0;

  return (
    <>
      <header className="pspace-head">
        <div className="eyebrow">Espace producteur</div>
        <h1 className="pspace-title">Mes produits</h1>
        <p className="pspace-lede">
          Cochez ce que vous produisez. Chaque semaine, l&apos;AMAP compose le panier parmi les produits cochés des fermes présentes.
        </p>
      </header>

      {editing === 'new' ? (
        <section className="pspace-product is-editing" aria-label="Nouveau produit">
          <ProductForm
            catalogue={notYetOwned(catalogue, products ?? [])}
            submitLabel="Ajouter le produit"
            onCancel={() => setEditing(null)}
            onSubmit={(data) => save(() => api.producerSpace.createProduct(data))}
          />
        </section>
      ) : (
        <button type="button" className="btn btn-primary btn-lg pspace-submit pspace-add" onClick={() => setEditing('new')}>
          Ajouter un produit
        </button>
      )}

      <p className="sr-only" role="status" aria-live="polite">{announce}</p>

      {products === null ? (
        <p className="pspace-loading">Chargement…</p>
      ) : products.length === 0 ? (
        <p className="pspace-lede">Aucun produit pour l&apos;instant.</p>
      ) : (
        <>
          <section className="pspace-season is-current" aria-labelledby="saison-en-cours">
            <h2 id="saison-en-cours" className="pspace-season-title">
              En ce moment : {labelOf(SEASONS, currentSeason).toLowerCase()}
              <span className="pspace-season-count">
                {current.products.length > 0 && `${activeNow} sur ${current.products.length} dans les paniers`}
              </span>
            </h2>
            {current.products.length > 0 ? (
              <ul className="pspace-rows">{current.products.map(renderProduct)}</ul>
            ) : (
              <p className="pspace-lede">Aucun de vos produits n&apos;est de saison en ce moment.</p>
            )}
          </section>

          {later.filter((group) => group.products.length > 0).map((group) => (
            <details key={group.season ?? 'sans-saison'} className="pspace-season">
              <summary className="pspace-season-title">
                {group.season ? SEASON_TITLES[group.season] : 'Sans saison'}
                <span className="pspace-season-count">{group.products.length}</span>
              </summary>
              <ul className="pspace-rows">{group.products.map(renderProduct)}</ul>
            </details>
          ))}
        </>
      )}
    </>
  );
}
