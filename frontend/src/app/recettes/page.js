'use client';

import { useState } from 'react';
import { Search, Clock, Users, ChefHat } from 'lucide-react';
import { useModal } from '../../contexts/ModalContext';
import api from '../../lib/api';
import { cookingTime } from '../../lib/format';
import Link from 'next/link';
import '../../styles/public/recipes.css';

const SUGGESTIONS = [
    { label: 'Velouté', query: 'velouté' },
    { label: 'Tarte', query: 'tarte' },
    { label: 'Gratin', query: 'gratin' },
    { label: 'Salade', query: 'salade' },
];

export default function RecipesPage() {
    const [query, setQuery] = useState('');
    const [recipes, setRecipes] = useState([]);
    const [loading, setLoading] = useState(false);
    const { showError } = useModal();

    const runSearch = async (term) => {
        if (!term.trim()) {
            showError('Erreur', 'Veuillez entrer un terme de recherche.');
            return;
        }

        try {
            setLoading(true);
            const response = await api.recipes.search(term);
            setRecipes(response.data);
        } catch (error) {
            showError('Erreur', 'Une erreur est survenue lors de la recherche.');
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = (e) => {
        e.preventDefault();
        runSearch(query);
    };

    // L'état de la barre ne change qu'au rendu suivant : le bouton cherche son propre mot.
    const handleSuggestion = (term) => {
        setQuery(term);
        runSearch(term);
    };

    return (
        <div className="recipes-page">
            {/* Hero */}
            <section className="recipes-hero">
                <div className="container">
                    <h1>Recettes</h1>
                    <p className="hero-subtitle">
                        Découvrez des idées de recettes pour cuisiner les légumes de saison
                    </p>
                </div>
            </section>

            {/* Recherche */}
            <section className="recipes-search">
                <div className="container">
                    <form onSubmit={handleSearch} className="search-form">
                        <div className="search-input-wrapper">
                            <label htmlFor="search-recettes" className="sr-only">Rechercher une recette</label>
                            <Search size={20} aria-hidden="true" />
                            <input
                                id="search-recettes"
                                type="text"
                                placeholder="Rechercher une recette (ex : velouté de poireaux)..."
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                            />
                        </div>
                        <button type="submit" className="btn btn-primary" disabled={loading}>
                            {loading ? 'Recherche...' : 'Rechercher'}
                        </button>
                    </form>

                    <div className="search-suggestions">
                        <p>Suggestions :</p>
                        <div className="suggestion-tags">
                            {SUGGESTIONS.map(({ label, query: term }) => (
                                <button key={term} type="button" onClick={() => handleSuggestion(term)}>
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            {/* Résultats */}
            <section className="recipes-results">
                <div className="container">
                    {loading ? (
                        <div className="loading-state">
                            <ChefHat size={48} aria-hidden="true" />
                            <p>Recherche de recettes en cours...</p>
                        </div>
                    ) : recipes.length === 0 ? (
                        <div className="empty-state">
                            <ChefHat size={64} aria-hidden="true" />
                            <h3>Aucune recette trouvée</h3>
                            <p>Essayez avec d’autres termes de recherche</p>
                        </div>
                    ) : (
                        <>
                            <h2>{recipes.length} recette{recipes.length > 1 ? 's' : ''} trouvée{recipes.length > 1 ? 's' : ''}</h2>
                            <div className="recipes-grid">
                                {recipes.map((recipe) => (
                                    <Link key={recipe.id} href={`/recettes/${recipe.id}`} className="recipe-card">
                                        <div className="recipe-image">
                                            {/* eslint-disable-next-line @next/next/no-img-element -- image de recette, laissée hors de l'optimiseur pour épargner le quota d'images de Vercel. */}
                                            <img src={recipe.image} alt={recipe.title} loading="lazy" />
                                        </div>
                                        <div className="recipe-content">
                                            <h3>{recipe.title}</h3>
                                            <div className="recipe-meta">
                                                <span className="meta-item">
                                                    <Clock size={16} aria-hidden="true" />
                                                    {cookingTime(recipe.readyInMinutes)}
                                                </span>
                                                <span className="meta-item">
                                                    <Users size={16} aria-hidden="true" />
                                                    {recipe.servings} pers.
                                                </span>
                                            </div>
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </section>

            {/* CTA */}
            <section className="recipes-cta">
                <div className="container">
                    <div className="cta-card">
                        <h2>Cuisinez les légumes de saison</h2>
                        <p>
                            Découvrez chaque semaine des idées de recettes adaptées
                            au contenu de votre panier
                        </p>
                        <Link href="/panier-semaine" className="btn btn-primary btn-lg">
                            Voir le panier de la semaine
                        </Link>
                    </div>
                </div>
            </section>
        </div>
    );
}