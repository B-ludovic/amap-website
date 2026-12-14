/* L'étal du panier : ce que la page calcule (formules, compteurs, place de
   chaque entrée), les textes validés le 13/12/2026, et la liste qui y mène. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  absentLine,
  groupTitle,
  itemName,
  placeItems,
  sizeCount,
  sizesOnAdd,
  toggledSizes,
} from '../../src/lib/basketStall.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

const page = lire('src/app/admin/panier-hebdomadaire/[id]/page.js');
const liste = lire('src/app/admin/panier-hebdomadaire/page.js');
const api = lire('src/lib/api.js');
const styles = lire('src/styles/admin/weekly-basket-da.css');

const etal = {
  farms: [
    { id: 'f1', groups: [{ kind: 'SEASON', products: [{ id: 'poireau' }, { id: 'carotte' }] }] },
    { id: 'f2', groups: [] },
  ],
};

const entree = (id, champs) => ({ id, basketSizes: ['SMALL', 'LARGE'], productId: null, customProductName: null, ...champs });

describe('Formules d\'un produit', () => {
  it('le clic suit la fiche', () => {
    expect(sizesOnAdd({ basketSizes: ['LARGE'] })).toEqual(['LARGE']);
    expect(sizesOnAdd({ basketSizes: ['LARGE', 'SMALL'] })).toEqual(['SMALL', 'LARGE']);
  });

  it('une fiche sans formule vaut les deux', () => {
    expect(sizesOnAdd({ basketSizes: [] })).toEqual(['SMALL', 'LARGE']);
    expect(sizesOnAdd({})).toEqual(['SMALL', 'LARGE']);
  });

  it('P et G ajoutent ou retirent une formule, et la dernière retirée vide la liste', () => {
    expect(toggledSizes(['LARGE'], 'SMALL')).toEqual(['SMALL', 'LARGE']);
    expect(toggledSizes(['SMALL', 'LARGE'], 'LARGE')).toEqual(['SMALL']);
    expect(toggledSizes(['SMALL'], 'SMALL')).toEqual([]);
  });
});

describe('Compteurs et lignes de l\'étal', () => {
  it('compte les produits de chaque formule, au singulier comme au pluriel', () => {
    const items = [entree('a', { basketSizes: ['SMALL'] }), entree('b'), entree('c', { basketSizes: ['LARGE'] })];

    expect(sizeCount(items, 'SMALL')).toBe('Petit panier : 2 produits');
    expect(sizeCount(items.slice(0, 1), 'SMALL')).toBe('Petit panier : 1 produit');
    expect(sizeCount([], 'LARGE')).toBe('Grand panier : 0 produit');
  });

  it('nomme les fermes absentes, ou rien', () => {
    expect(absentLine([])).toBeNull();
    expect(absentLine(['Ferme A'])).toBe('Absente ce mercredi : Ferme A.');
    expect(absentLine(['Ferme A', 'Ferme B'])).toBe('Absentes ce mercredi : Ferme A, Ferme B.');
  });

  it('titre les trois groupes d\'une ferme', () => {
    expect(groupTitle('SEASON', 'WINTER', ['AUTUMN', 'SPRING'])).toBe('De saison : hiver');
    expect(groupTitle('NEIGHBOURS', 'WINTER', ['AUTUMN', 'SPRING'])).toBe('Saisons voisines : automne, printemps');
    expect(groupTitle('REST', 'WINTER', ['AUTUMN', 'SPRING'])).toBe('Le reste');
  });
});

describe('Place de chaque entrée du panier', () => {
  it('sur sa tuile, avec les ajouts à la main, ou hors de l\'étal', () => {
    const items = [
      entree('i1', { productId: 'poireau', product: { name: 'Poireau' } }),
      entree('i2', { customProductName: 'Persil' }),
      entree('i3', { productId: 'chou', product: { name: 'Chou' } }),
      entree('i4'),
      entree('i5', { productId: 'poireau', product: { name: 'Poireau' } }),
    ];

    const { byProduct, custom, gone } = placeItems(items, etal);

    expect([...byProduct.entries()].map(([cle, item]) => [cle, item.id])).toEqual([['poireau', 'i1']]);
    expect(custom.map((item) => item.id)).toEqual(['i2']);
    expect(gone.map((item) => item.id)).toEqual(['i3', 'i5', 'i4']);
    expect(gone.map(itemName)).toEqual(['Chou', 'Poireau', 'Produit retiré du catalogue']);
  });

  it('range les ajouts à la main par nom, accents confondus', () => {
    const items = ['Persil', 'échalote', 'Miel'].map((name, rang) => entree(`m${rang}`, { customProductName: name }));

    expect(placeItems(items, etal).custom.map(itemName)).toEqual(['échalote', 'Miel', 'Persil']);
  });
});

describe('Écran de l\'étal', () => {
  it('lit l\'étal du panier par sa route admin', () => {
    expect(api).toContain('getStall: async (id) => fetchAPI(`/weekly-baskets/${id}/stall`, { requiresAuth: true }),');
    expect(page).toContain('api.weeklyBaskets.getStall(id)');
  });

  it('porte les textes validés', () => {
    for (const texte of [
      '‹ Panier hebdomadaire',
      'Distribution : {longDate(basket.distributionDate)}',
      'Ce panier est publié : vos changements se voient tout de suite sur le site, sans nouveau courriel.',
      'Ce panier n’est pas encore publié : les adhérents ne le voient pas sur le site.',
      'Un clic met le produit dans le panier, dans les formules prévues sur sa fiche ; un second clic l’en retire. P et G le mettent dans le petit ou le grand panier, ou l’en retirent.',
      'Aucun produit actif : ajoutez à la main ce qu’elle apporte.',
      'Aucune ferme n’a de produit actif ce mercredi : ajoutez les produits à la main.',
      'Ajoutés à la main',
      'Un produit hors étal',
      'placeholder="Ex. : Persil"',
      'Plus à l’étal',
      'Dans le panier, mais plus proposés ce mercredi : ferme absente, produit arrêté ou retiré. Un clic les retire.',
    ]) {
      expect(page).toContain(texte);
    }
  });

  it('ajoute un produit dans les formules de sa fiche, et un nom écrit à la main dans les deux', () => {
    expect(page).toContain('addProduct(basket.id, { productId: product.id, basketSizes: sizesOnAdd(product) })');
    expect(page).toContain('addProduct(basket.id, { customProductName: name, basketSizes: BOTH_SIZES })');
  });

  it('sort le produit du panier quand sa dernière formule est retirée', () => {
    expect(page).toContain('next.length === 0 ? api.weeklyBaskets.removeProduct(basket.id, item.id)');
  });

  it('ignore un clic pendant l\'aller-retour du précédent', () => {
    expect(page).toContain('if (pendingRef.current) return;');
  });

  it('marque d\'une croix muette la tuile d\'un produit du panier', () => {
    expect(page).toContain('{name} {item && <span className="admin-stall-remove" aria-hidden="true">×</span>} </button>');
  });

  it('montre au survol ce que fera le clic, sans survol collé au doigt', () => {
    const survol = styles.slice(styles.indexOf('@media (hover: hover)'));
    expect(survol).toContain('.admin-stall-tile-name:hover { background-color: var(--surface-sand); }');
    expect(survol).toContain('.admin-stall-tile-in .admin-stall-tile-name:hover { background-color: var(--error-bg-soft); }');
    expect(survol).toContain('.admin-stall-tile-in .admin-stall-tile-name:hover .admin-stall-remove { color: var(--error-text); }');
    expect(styles.slice(0, styles.indexOf('@media (hover: hover)'))).not.toContain('admin-stall-tile-name:hover');
  });
});

describe('Liste des paniers', () => {
  it('ouvre l\'étal au lieu de la modale de composition', () => {
    expect(liste).toContain('href={`/admin/panier-hebdomadaire/${basket.id}`}');
    expect(liste).toContain('href={`/admin/panier-hebdomadaire/${current.id}`}');
    for (const disparu of ['Produit tiré', 'Choisir dans le catalogue…', 'Retirer cette entrée', 'Une entrée doit appartenir']) {
      expect(liste).not.toContain(disparu);
    }
  });
});
