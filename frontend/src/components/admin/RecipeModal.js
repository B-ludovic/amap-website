'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import api from '../../lib/api';
import { useModal } from '../../contexts/ModalContext';
import AdminModal from './AdminModal';
import {
  counter,
  emptyForm,
  emptyIngredient,
  emptyStep,
  formProblems,
  ingredientMeasureKey,
  ingredientNameKey,
  makeAligner,
  moveLine,
  normalizeRecipeMeasure,
  normalizeRecipeText,
  overLimit,
  photoPath,
  removeIngredient,
  sameForm,
  stepKey,
  toForm,
  toPayload
} from '../../lib/recipeForm';

function MoveButtons({ index, count, label, onMove, onRemove, canRemove }) {
  return (
    <span className="admin-recipe-line-actions">
      <button type="button" className="admin-recipe-move" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Monter ${label}`}>
        <ChevronUp size={16} aria-hidden="true" />
      </button>
      <button type="button" className="admin-recipe-move" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Descendre ${label}`}>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <button type="button" className="admin-recipe-move" onClick={onRemove} disabled={!canRemove} aria-label={`Retirer ${label}`}>
        <X size={16} aria-hidden="true" />
      </button>
    </span>
  );
}

function Counter({ id, text, limit }) {
  const { text: label, over } = counter(text, limit);
  return <p id={id} className={`admin-recipe-counter${over ? ' admin-recipe-counter-over' : ''}`}>{label}</p>;
}

// Création quand recipeId est nul ; la fiche reste ouverte sur la recette enregistrée.
export default function RecipeModal({ recipeId, options, onClose }) {
  const { showConfirm } = useModal();
  const { limits } = options;
  const align = useMemo(() => makeAligner(options.ingredients), [options.ingredients]);

  const [id, setId] = useState(recipeId);
  const [initial, setInitial] = useState(() => (recipeId ? null : emptyForm(limits)));
  const [form, setForm] = useState(initial);
  const [isPublished, setIsPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [changed, setChanged] = useState(false);

  const show = useCallback((recipe) => {
    const loaded = toForm(recipe);
    setId(recipe.id);
    setInitial(loaded);
    setForm(loaded);
    setIsPublished(recipe.isPublished);
  }, []);

  useEffect(() => {
    if (!recipeId) return;
    api.admin.recipes.get(recipeId)
      .then((response) => show(response.data.recipe))
      .catch((err) => setError(err.message));
  }, [recipeId, show]);

  const isDirty = Boolean(form) && !sameForm(form, initial);
  const problems = form ? formProblems(form, limits, align) : {};
  const shown = (key) => (attempted ? problems[key] : null);

  const update = (changes) => {
    setForm((current) => ({ ...current, ...changes }));
    setNotice('');
  };
  const setField = (field) => (event) => {
    update({ [field]: event.target.type === 'checkbox' ? event.target.checked : event.target.value });
  };
  const setLine = (list, uid, field) => (event) => {
    update({ [list]: form[list].map((line) => (line.uid === uid ? { ...line, [field]: event.target.value } : line)) });
  };
  const toggleUse = (stepUid, ingredientUid) => () => {
    update({
      steps: form.steps.map((step) => (step.uid !== stepUid ? step : {
        ...step,
        uses: step.uses.includes(ingredientUid) ? step.uses.filter((use) => use !== ingredientUid) : [...step.uses, ingredientUid]
      }))
    });
  };

  const submit = async (event) => {
    event.preventDefault();
    setAttempted(true);
    setNotice('');
    const first = Object.values(problems)[0];
    if (first) {
      setError(first);
      return;
    }

    setBusy(true);
    setError('');
    try {
      const response = id
        ? await api.admin.recipes.update(id, toPayload(form))
        : await api.admin.recipes.create(toPayload(form));
      show(response.data.recipe);
      setAttempted(false);
      setChanged(true);
      setNotice(response.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePublication = () => {
    const publier = !isPublished;
    const titre = normalizeRecipeText(form.title);
    showConfirm(
      publier ? 'Publier la recette' : 'Dépublier la recette',
      publier
        ? `« ${titre} » apparaîtra sur le site, dans la liste des recettes et dans les suggestions du panier.`
        : `« ${titre} » disparaîtra du site. Elle reste ici en brouillon, modifiable.`,
      async () => {
        setError('');
        try {
          const response = publier ? await api.admin.recipes.publish(id) : await api.admin.recipes.unpublish(id);
          setIsPublished(response.data.recipe.isPublished);
          setChanged(true);
          setNotice(response.message);
        } catch (err) {
          setError(err.message);
        }
      }
    );
  };

  // Comme AdminModal : Échap, le voile et ✕ demandent déjà avant de perdre une saisie.
  const close = () => {
    if (!isDirty) {
      onClose(changed);
      return;
    }
    showConfirm('Abandonner les modifications ?', 'Les modifications non enregistrées seront perdues.', () => onClose(changed));
  };

  const named = form ? form.ingredients.filter((ingredient) => normalizeRecipeText(ingredient.name)) : [];

  return (
    <AdminModal
      title={id ? `Recette n° ${id}` : 'Nouvelle recette'}
      width="820px"
      onClose={() => onClose(changed)}
      isDirty={isDirty}
    >
      {!form ? (
        error ? <p className="admin-form-error">{error}</p> : <p className="admin-empty">Chargement…</p>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="admin-form">
            {id && (
              <p className="admin-recipe-status">
                <span className={`admin-badge ${isPublished ? 'admin-badge-green' : ''}`}>
                  {isPublished ? 'Publiée' : 'Brouillon'}
                </span>
              </p>
            )}

            <div className="admin-form-field">
              <label htmlFor="recipe-title" className="admin-field-label">Titre *</label>
              <input id="recipe-title" type="text" className="admin-input" value={form.title} onChange={setField('title')} aria-describedby="recipe-title-count" />
              <Counter id="recipe-title-count" text={form.title} limit={limits.title} />
              {shown('title') && <p className="admin-form-error">{shown('title')}</p>}
            </div>

            <div className="admin-form-row">
              <div className="admin-form-field">
                <label htmlFor="recipe-minutes" className="admin-field-label">Durée, en minutes *</label>
                <input id="recipe-minutes" type="number" inputMode="numeric" min={limits.minutes.min} max={limits.minutes.max} className="admin-input admin-input-mono" value={form.readyInMinutes} onChange={setField('readyInMinutes')} />
                {shown('readyInMinutes') && <p className="admin-form-error">{shown('readyInMinutes')}</p>}
              </div>
              <div className="admin-form-field">
                <label htmlFor="recipe-servings" className="admin-field-label">Parts *</label>
                <input id="recipe-servings" type="number" inputMode="numeric" min={limits.servings.min} max={limits.servings.max} className="admin-input admin-input-mono" value={form.servings} onChange={setField('servings')} />
                {shown('servings') && <p className="admin-form-error">{shown('servings')}</p>}
              </div>
            </div>

            <div className="admin-form-row">
              <div className="admin-form-field">
                <label htmlFor="recipe-category" className="admin-field-label">Catégorie *</label>
                <select id="recipe-category" className="admin-select-full" value={form.category} onChange={setField('category')}>
                  <option value="">Choisir une catégorie</option>
                  {options.categories.map((category) => (
                    <option key={category.value} value={category.value}>{category.label}</option>
                  ))}
                </select>
                {shown('category') && <p className="admin-form-error">{shown('category')}</p>}
              </div>
              <div className="admin-form-field">
                <label htmlFor="recipe-area" className="admin-field-label">Origine</label>
                <select id="recipe-area" className="admin-select-full" value={form.area} onChange={setField('area')}>
                  <option value="">Aucune origine</option>
                  {options.areas.map((area) => (
                    <option key={area.value} value={area.value}>{area.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <fieldset className="admin-recipe-group">
              <legend className="admin-field-label">Ingrédients *</legend>
              <datalist id="recipe-ingredient-names">
                {options.ingredients.map((name) => <option key={name} value={name} />)}
              </datalist>
              <ol className="admin-recipe-lines">
                {form.ingredients.map((ingredient, index) => {
                  const nameProblem = overLimit(align(normalizeRecipeText(ingredient.name)), limits.ingredient, `Ingrédient ${index + 1}`) ?? shown(ingredientNameKey(ingredient.uid));
                  const measureProblem = overLimit(normalizeRecipeMeasure(ingredient.measure), limits.measure, `Mesure de l'ingrédient ${index + 1}`) ?? shown(ingredientMeasureKey(ingredient.uid));
                  return (
                    <li key={ingredient.uid} className="admin-recipe-line">
                      <div className="admin-recipe-ingredient">
                        <label htmlFor={`${ingredient.uid}-name`} className="sr-only">Ingrédient {index + 1}</label>
                        <input id={`${ingredient.uid}-name`} type="text" className="admin-input" list="recipe-ingredient-names" placeholder="Ex : Poireau" value={ingredient.name} onChange={setLine('ingredients', ingredient.uid, 'name')} />
                        <label htmlFor={`${ingredient.uid}-measure`} className="sr-only">Mesure de l&apos;ingrédient {index + 1}</label>
                        <input id={`${ingredient.uid}-measure`} type="text" className="admin-input" placeholder="Ex : 2 c. à s." value={ingredient.measure} onChange={setLine('ingredients', ingredient.uid, 'measure')} />
                        <MoveButtons
                          index={index}
                          count={form.ingredients.length}
                          label={`l'ingrédient ${index + 1}`}
                          onMove={(delta) => update({ ingredients: moveLine(form.ingredients, index, delta) })}
                          onRemove={() => update(removeIngredient(form, ingredient.uid))}
                          canRemove={form.ingredients.length > limits.ingredients.min}
                        />
                      </div>
                      {nameProblem && <p className="admin-form-error">{nameProblem}</p>}
                      {measureProblem && <p className="admin-form-error">{measureProblem}</p>}
                    </li>
                  );
                })}
              </ol>
              <button
                type="button"
                className="admin-btn-ghost admin-recipe-add"
                onClick={() => update({ ingredients: [...form.ingredients, emptyIngredient()] })}
                disabled={form.ingredients.length >= limits.ingredients.max}
              >
                Ajouter un ingrédient
              </button>
              {shown('ingredients') && <p className="admin-form-error">{shown('ingredients')}</p>}
            </fieldset>

            <fieldset className="admin-recipe-group">
              <legend className="admin-field-label">Étapes *</legend>
              <ol className="admin-recipe-lines">
                {form.steps.map((step, index) => (
                  <li key={step.uid} className="admin-recipe-line admin-recipe-step">
                    <div className="admin-recipe-step-head">
                      <label htmlFor={`${step.uid}-text`} className="admin-recipe-step-title">Étape {index + 1}</label>
                      <MoveButtons
                        index={index}
                        count={form.steps.length}
                        label={`l'étape ${index + 1}`}
                        onMove={(delta) => update({ steps: moveLine(form.steps, index, delta) })}
                        onRemove={() => update({ steps: form.steps.filter((other) => other.uid !== step.uid) })}
                        canRemove={form.steps.length > limits.steps.min}
                      />
                    </div>
                    <textarea id={`${step.uid}-text`} className="admin-textarea" rows={3} value={step.text} onChange={setLine('steps', step.uid, 'text')} aria-describedby={`${step.uid}-count`} />
                    <Counter id={`${step.uid}-count`} text={step.text} limit={limits.step} />
                    {shown(stepKey(step.uid)) && <p className="admin-form-error">{shown(stepKey(step.uid))}</p>}
                    {named.length > 0 && (
                      <div className="admin-choices admin-recipe-uses" role="group" aria-label={`Ingrédients utilisés à l'étape ${index + 1}`}>
                        {named.map((ingredient) => (
                          <label key={ingredient.uid} className="admin-choice">
                            <input type="checkbox" checked={step.uses.includes(ingredient.uid)} onChange={toggleUse(step.uid, ingredient.uid)} />
                            <span>{align(normalizeRecipeText(ingredient.name))}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="admin-btn-ghost admin-recipe-add"
                onClick={() => update({ steps: [...form.steps, emptyStep()] })}
                disabled={form.steps.length >= limits.steps.max}
              >
                Ajouter une étape
              </button>
              {shown('steps') && <p className="admin-form-error">{shown('steps')}</p>}
            </fieldset>

            <div className="admin-form-field">
              <label className="admin-check">
                <input type="checkbox" checked={form.hasPhoto} onChange={setField('hasPhoto')} aria-describedby="recipe-photo-hint" />
                <span>Photo en ligne</span>
              </label>
              <p id="recipe-photo-hint" className="admin-field-hint">
                {id
                  ? `Sa photo porte le nom ${photoPath(id).split('/').pop()}.`
                  : 'Sa photo portera le numéro donné à la recette à son enregistrement.'}
                {' '}Cochez la case une fois la photo en ligne. Tant qu&apos;elle ne l&apos;est pas, la fiche publique montre la vignette à pictogramme, case cochée ou non.
              </p>
            </div>

            {error && (
              <div className="form-alert" role="alert">
                <span className="form-alert-dot" />
                <span className="form-alert-text">{error}</span>
              </div>
            )}
            {notice && <p className="admin-form-note" role="status">{notice}</p>}
          </div>

          <div className="admin-modal-actions">
            <button type="submit" className="admin-btn-primary" disabled={busy}>
              {busy ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button type="button" className="admin-btn-ghost" onClick={close} disabled={busy}>
              Fermer
            </button>
            {id && (
              <span className="admin-modal-actions-end">
                <button
                  type="button"
                  className={isPublished ? 'admin-btn-ghost' : 'admin-btn-forest'}
                  onClick={togglePublication}
                  disabled={busy || isDirty}
                  aria-describedby={isDirty ? 'recipe-publish-hint' : undefined}
                >
                  {isPublished ? 'Dépublier' : 'Publier'}
                </button>
              </span>
            )}
          </div>
          {id && isDirty && (
            <p id="recipe-publish-hint" className="admin-field-hint admin-recipe-publish-hint">
              Enregistrez d&apos;abord : on publie la version enregistrée.
            </p>
          )}
        </form>
      )}
    </AdminModal>
  );
}
