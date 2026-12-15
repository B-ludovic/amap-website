/* Fausse table Recipe : elle filtre, trie et choisit les champs comme la base,
   et refuse une option qu'elle ne sait pas imiter plutôt que de l'ignorer. */

import { readFileSync } from 'node:fs';

export const recettesDuFichier = () =>
  JSON.parse(readFileSync(new URL('../fixtures/recettes.json', import.meta.url), 'utf8'));

// Une recette du fichier telle que la base la rend.
export const enLigne = (recette, champs = {}) => ({ ...recette, id: Number(recette.id), isPublished: true, ...champs });

const filtre = (where = {}) => (ligne) => Object.entries(where).every(([champ, valeur]) => {
  if (!['id', 'isPublished'].includes(champ) || typeof valeur === 'object') {
    throw new Error(`Fausse table Recipe : where.${champ} non imité`);
  }
  return ligne[champ] === valeur;
});

const champs = (select) => (ligne) =>
  (select ? Object.fromEntries(Object.keys(select).filter((champ) => select[champ]).map((champ) => [champ, ligne[champ]])) : ligne);

export function tableDesRecettes(lignes = recettesDuFichier().map((recette) => enLigne(recette))) {
  return {
    async findMany({ where, orderBy, select, ...reste } = {}) {
      if (Object.keys(reste).length) throw new Error(`Fausse table Recipe : ${Object.keys(reste)} non imité`);
      const trouvees = lignes.filter(filtre(where));
      if (orderBy === undefined) return trouvees.reverse().map(champs(select)); // sans tri, aucun ordre garanti
      if (JSON.stringify(orderBy) !== '{"id":"asc"}') throw new Error('Fausse table Recipe : seul le tri par id croissant est imité');
      return trouvees.sort((a, b) => a.id - b.id).map(champs(select));
    },

    async findUnique({ where, select, ...reste }) {
      if (Object.keys(reste).length) throw new Error(`Fausse table Recipe : ${Object.keys(reste)} non imité`);
      if (!Number.isInteger(where?.id)) throw new Error('Fausse table Recipe : findUnique exige un id entier');
      const trouvee = lignes.find(filtre(where));
      return trouvee ? champs(select)(trouvee) : null;
    },
  };
}
