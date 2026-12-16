'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import { plural } from '../../../lib/format';
import { STATUS_FILTERS, filterRecipes, labelOf } from '../../../lib/recipeAdmin';
import RecipeModal from '../../../components/admin/RecipeModal';
import '../../../styles/admin/recipes.css';

export default function AdminRecipesPage() {
  const { showError } = useModal();

  const [recipes, setRecipes] = useState([]);
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  // { id } d'une recette ouverte, { id: null } pour une création
  const [editing, setEditing] = useState(null);

  // Les noms connus changent avec chaque recette enregistrée : on relit les deux.
  const load = useCallback(() => (
    Promise.all([api.admin.recipes.getAll(), api.admin.recipes.getOptions()])
      .then(([recipesRes, optionsRes]) => {
        setRecipes(recipesRes.data);
        setOptions(optionsRes.data);
      })
      .catch(() => showError('Erreur', 'Impossible de charger les recettes.'))
  ), [showError]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const closeRecipe = (changed) => {
    setEditing(null);
    if (changed) load();
  };

  const filtered = useMemo(
    () => filterRecipes(recipes, { term: search, status }),
    [recipes, search, status]
  );

  const publishedCount = recipes.filter(recipe => recipe.isPublished).length;

  return (
    <div className="admin-recipes">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Recettes</h1>
          <p className="admin-title-lead">
            {recipes.length} {plural(recipes.length, 'recette', 'recettes')}, dont {publishedCount} {plural(publishedCount, 'publiée', 'publiées')} sur le site.
          </p>
        </div>
        <button type="button" className="admin-btn-primary admin-recipes-add-button" onClick={() => setEditing({ id: null })} disabled={!options}>
          <Plus className="admin-recipes-add-icon" aria-hidden="true" size={18} strokeWidth={2.5} />
          <span className="admin-recipes-add-label">Ajouter une recette</span>
        </button>
      </div>

      <div className="admin-toolbar-da">
        <label htmlFor="admin-recipes-search" className="sr-only">Rechercher une recette</label>
        <input
          id="admin-recipes-search"
          type="text"
          className="admin-search-field"
          placeholder="Rechercher une recette…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <label htmlFor="admin-recipes-status" className="sr-only">Filtrer par statut</label>
        <select
          id="admin-recipes-status"
          className="admin-select"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          {STATUS_FILTERS.map(filter => (
            <option key={filter.value} value={filter.value}>{filter.label}</option>
          ))}
        </select>

        <span className="admin-toolbar-count">
          {filtered.length} {plural(filtered.length, 'recette', 'recettes')}
        </span>
      </div>

      <div className="admin-panel admin-recipes-table">
        <div className="admin-table-head">
          <span>N°</span>
          <span>Titre</span>
          <span className="admin-recipes-category">Catégorie</span>
          <span>Photo</span>
          <span>Statut</span>
          <span className="admin-cell-right">Action</span>
        </div>

        {loading ? (
          <p className="admin-empty">Chargement…</p>
        ) : filtered.length === 0 ? (
          <p className="admin-empty">Aucune recette ne correspond à ces filtres.</p>
        ) : (
          filtered.map((recipe) => (
            <div key={recipe.id} className="admin-table-row">
              <span className="admin-cell-muted">{recipe.id}</span>
              <span className="admin-cell-strong">{recipe.title}</span>
              <span className="admin-cell-muted admin-recipes-category">
                {labelOf(options?.categories ?? [], recipe.category) ?? recipe.category}
              </span>
              <span className="admin-cell-muted">{recipe.hasPhoto ? 'Photo en ligne' : 'Sans photo'}</span>
              <span>
                <span className={`admin-badge ${recipe.isPublished ? 'admin-badge-green' : ''}`}>
                  {recipe.isPublished ? 'Publiée' : 'Brouillon'}
                </span>
              </span>
              <span className="admin-cell-right">
                <button type="button" className="admin-btn-link" onClick={() => setEditing({ id: recipe.id })} disabled={!options}>
                  Modifier
                </button>
              </span>
            </div>
          ))
        )}
      </div>

      {editing && options && (
        <RecipeModal recipeId={editing.id} options={options} onClose={closeRecipe} />
      )}
    </div>
  );
}
