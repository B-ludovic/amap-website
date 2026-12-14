'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import api from '../../../../lib/api';
import { useModal } from '../../../../contexts/ModalContext';
import BasketNotesModal from '../../../../components/admin/BasketNotesModal';
import BasketPublishModal from '../../../../components/admin/BasketPublishModal';
import BasketDuplicateModal from '../../../../components/admin/BasketDuplicateModal';
import { longDate } from '../../../../lib/format';
import {
  BOTH_SIZES,
  absentLine,
  groupTitle,
  itemName,
  placeItems,
  sizeCount,
  sizeName,
  sizesOnAdd,
  toggledSizes
} from '../../../../lib/basketStall';
import '../../../../styles/admin/weekly-basket-da.css';

const SIZE_LETTERS = { SMALL: 'P', LARGE: 'G' };

function Tile({ name, item, onToggle, onSize }) {
  return (
    <li className={`admin-stall-tile${item ? ' admin-stall-tile-in' : ''}`}>
      <button type="button" className="admin-stall-tile-name" aria-pressed={Boolean(item)} onClick={onToggle}>
        {name}
        {item && <span className="admin-stall-remove" aria-hidden="true">×</span>}
      </button>
      {item && onSize && (
        <span className="admin-stall-sizes">
          {BOTH_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              className="admin-stall-size"
              aria-pressed={item.basketSizes.includes(size)}
              aria-label={sizeName(size)}
              onClick={() => onSize(item, size)}
            >
              {SIZE_LETTERS[size]}
            </button>
          ))}
        </span>
      )}
    </li>
  );
}

export default function AdminBasketStallPage() {
  const { id } = useParams();
  const router = useRouter();
  const { showConfirm, showSuccess, showError } = useModal();

  const [basket, setBasket] = useState(null);
  const [stall, setStall] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [pending, setPending] = useState(false);
  const [customName, setCustomName] = useState('');
  const [editingNotes, setEditingNotes] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  // Un geste à la fois : un second clic pendant l'aller-retour ajouterait le produit deux fois.
  const pendingRef = useRef(false);

  useEffect(() => {
    let current = true;
    Promise.all([api.weeklyBaskets.getById(id), api.weeklyBaskets.getStall(id)])
      .then(([basketRes, stallRes]) => {
        if (!current) return;
        setBasket(basketRes.data);
        setStall(stallRes.data);
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => { current = false; };
  }, [id]);

  const reloadBasket = async () => {
    const response = await api.weeklyBaskets.getById(id);
    setBasket(response.data);
  };

  const act = async (request) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await request();
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      await reloadBasket().catch(() => {});
      pendingRef.current = false;
      setPending(false);
    }
  };

  const toggleProduct = (product, item) => act(() => (item
    ? api.weeklyBaskets.removeProduct(basket.id, item.id)
    : api.weeklyBaskets.addProduct(basket.id, { productId: product.id, basketSizes: sizesOnAdd(product) })));

  const toggleSize = (item, size) => {
    const next = toggledSizes(item.basketSizes, size);
    return act(() => (next.length === 0
      ? api.weeklyBaskets.removeProduct(basket.id, item.id)
      : api.weeklyBaskets.updateProduct(basket.id, item.id, {
        productId: item.productId ?? undefined,
        customProductName: item.customProductName ?? undefined,
        basketSizes: next
      })));
  };

  const removeItem = (item) => act(() => api.weeklyBaskets.removeProduct(basket.id, item.id));

  const addCustom = (event) => {
    event.preventDefault();
    const name = customName.trim();
    if (!name) return;
    act(async () => {
      await api.weeklyBaskets.addProduct(basket.id, { customProductName: name, basketSizes: BOTH_SIZES });
      setCustomName('');
    });
  };

  const handleDelete = () => {
    showConfirm(
      'Supprimer le panier',
      `Supprimer la semaine ${basket.weekNumber} ? Ses produits et son mot de la semaine seront perdus. Si c'est le panier du mercredi qui vient, le site lui prépare un nouveau brouillon vide dans l'heure.`,
      async () => {
        try {
          await api.weeklyBaskets.delete(basket.id);
          showSuccess('Panier supprimé', 'Le panier a été retiré.');
          router.push('/admin/panier-hebdomadaire');
        } catch (error) {
          showError('Erreur', error.message);
        }
      }
    );
  };

  const back = (
    <Link href="/admin/panier-hebdomadaire" className="admin-btn-link admin-basket-back">‹ Panier hebdomadaire</Link>
  );

  if (!basket || !stall) {
    return (
      <div className="admin-baskets">
        {back}
        {loadError ? (
          <div className="form-alert">
            <span className="form-alert-dot" />
            <span className="form-alert-text">{loadError}</span>
          </div>
        ) : (
          <p className="admin-empty">Chargement…</p>
        )}
      </div>
    );
  }

  const { byProduct, custom, gone } = placeItems(basket.items, stall);
  const hasProducts = stall.farms.some((farm) => farm.groups.length > 0);
  const absent = absentLine(stall.absentFarms);

  return (
    <div className="admin-baskets">
      {back}

      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Semaine {basket.weekNumber} — {basket.year}</h1>
          <p className="admin-title-lead">
            Distribution : {longDate(basket.distributionDate)}{' '}
            <span className={`admin-badge ${basket.isPublished ? 'admin-badge-green' : 'admin-badge-amber'}`}>
              {basket.isPublished ? 'Publié' : 'Brouillon'}
            </span>
          </p>
        </div>
        <div className="admin-basket-head-actions">
          {!basket.isPublished && (
            <button type="button" className="admin-btn-forest" onClick={() => setPublishing(true)}>
              Publier le panier
            </button>
          )}
          <button type="button" className="admin-btn-ghost" onClick={() => setEditingNotes(true)}>
            Le mot de la semaine
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => setDuplicating(true)}>
            Dupliquer
          </button>
          <button type="button" className="admin-btn-danger" onClick={handleDelete}>
            Supprimer
          </button>
        </div>
      </div>

      <p className="admin-basket-state">
        {basket.isPublished
          ? 'Ce panier est publié : vos changements se voient tout de suite sur le site, sans nouveau courriel.'
          : 'Ce panier n’est pas encore publié : les adhérents ne le voient pas sur le site.'}
      </p>
      <p className="admin-basket-howto">
        Un clic met le produit dans le panier, dans les formules prévues sur sa fiche ; un second clic
        l’en retire. P et G le mettent dans le petit ou le grand panier, ou l’en retirent.
      </p>

      <div className="admin-basket-split" aria-live="polite">
        {BOTH_SIZES.map((size) => (
          <span key={size} className="admin-basket-split-item">{sizeCount(basket.items, size)}</span>
        ))}
      </div>

      {absent && <p className="admin-stall-note">{absent}</p>}

      <div aria-busy={pending}>
        {hasProducts ? stall.farms.map((farm) => (
          <section key={farm.id} className="admin-stall-farm">
            <h2 className="admin-stall-farm-name">{farm.name}</h2>
            {farm.groups.length === 0 ? (
              <p className="admin-stall-note">Aucun produit actif : ajoutez à la main ce qu’elle apporte.</p>
            ) : farm.groups.map((group) => (
              <div key={group.kind} className="admin-stall-group">
                <h3 className="admin-stall-group-title">{groupTitle(group.kind, stall.season, stall.neighbours)}</h3>
                <ul className="admin-stall-tiles">
                  {group.products.map((product) => {
                    const item = byProduct.get(product.id);
                    return (
                      <Tile
                        key={product.id}
                        name={product.name}
                        item={item}
                        onToggle={() => toggleProduct(product, item)}
                        onSize={toggleSize}
                      />
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )) : (
          <p className="admin-stall-note">Aucune ferme n’a de produit actif ce mercredi : ajoutez les produits à la main.</p>
        )}

        <section className="admin-stall-farm">
          <h2 className="admin-stall-farm-name">Ajoutés à la main</h2>
          {custom.length > 0 && (
            <ul className="admin-stall-tiles">
              {custom.map((item) => (
                <Tile key={item.id} name={itemName(item)} item={item} onToggle={() => removeItem(item)} onSize={toggleSize} />
              ))}
            </ul>
          )}
          <form className="admin-stall-custom" onSubmit={addCustom}>
            <label htmlFor="admin-stall-custom" className="admin-field-label">Un produit hors étal</label>
            <div className="admin-stall-custom-row">
              <input
                id="admin-stall-custom"
                type="text"
                className="admin-input"
                placeholder="Ex. : Persil"
                value={customName}
                onChange={(event) => setCustomName(event.target.value)}
              />
              <button type="submit" className="admin-btn-primary" disabled={!customName.trim()}>
                Ajouter
              </button>
            </div>
          </form>
        </section>

        {gone.length > 0 && (
          <section className="admin-stall-farm">
            <h2 className="admin-stall-farm-name">Plus à l’étal</h2>
            <p className="admin-stall-note">
              Dans le panier, mais plus proposés ce mercredi : ferme absente, produit arrêté ou retiré. Un clic les retire.
            </p>
            <ul className="admin-stall-tiles">
              {gone.map((item) => (
                <Tile key={item.id} name={itemName(item)} item={item} onToggle={() => removeItem(item)} />
              ))}
            </ul>
          </section>
        )}
      </div>

      {publishing && (
        <BasketPublishModal
          basket={basket}
          onClose={() => setPublishing(false)}
          onPublished={() => {
            setPublishing(false);
            reloadBasket();
          }}
        />
      )}

      {duplicating && (
        <BasketDuplicateModal
          basket={basket}
          onClose={() => setDuplicating(false)}
          onDuplicated={(copy) => {
            setDuplicating(false);
            showSuccess('Panier dupliqué', 'Voici la copie, en brouillon : les adhérents ne la voient pas encore.');
            router.push(`/admin/panier-hebdomadaire/${copy.id}`);
          }}
        />
      )}

      {editingNotes && (
        <BasketNotesModal
          basket={basket}
          onClose={() => setEditingNotes(false)}
          onSaved={() => {
            setEditingNotes(false);
            reloadBasket();
          }}
        />
      )}
    </div>
  );
}
