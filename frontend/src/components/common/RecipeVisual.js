import { getRecipeIcon } from '../../constants/productIcons';

export default function RecipeVisual({ recipe, className = '', loading }) {
  if (recipe.image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- image de recette, laissée hors de l'optimiseur pour épargner le quota d'images de Vercel.
      <img className={className || undefined} src={recipe.image} alt={recipe.title} loading={loading} />
    );
  }

  const icon = getRecipeIcon(recipe);
  return (
    <div className={`${className} recipe-visual-fallback`.trim()}>
      {icon && (
        // eslint-disable-next-line @next/next/no-img-element -- pictogramme affiché en petit, SVG presque toujours : l'optimiseur n'y gagnerait presque rien.
        <img className="recipe-visual-icon" src={icon} alt="" aria-hidden="true" />
      )}
    </div>
  );
}
