'use client';

import { useState } from 'react';
import { getRecipeIcon } from '../../constants/productIcons';

// Une photo qui ne se charge pas (case cochée trop tôt, fichier absent) laisse sa place à la vignette.
export default function RecipeVisual({ recipe, className = '', loading }) {
  const [failedImage, setFailedImage] = useState(null);

  if (recipe.image && recipe.image !== failedImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- image de recette, laissée hors de l'optimiseur pour épargner le quota d'images de Vercel.
      <img className={className || undefined} src={recipe.image} alt={recipe.title} loading={loading} onError={() => setFailedImage(recipe.image)} />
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
