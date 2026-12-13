// Légumes de saison proposés en pastilles
// queryFr : affiché dans la barre et envoyé à la recherche par ingrédients
// icon    : chemin vers l'icône dans /public/icons/

export const SEASONAL_VEGETABLES = {
  spring: [
    { id: 'radish',    name: 'Radis',         icon: '/icons/radis.svg',    queryFr: 'radis' },
    { id: 'spinach',   name: 'Épinards',       icon: '/icons/epinard.svg',  queryFr: 'épinard' },
    { id: 'asparagus', name: 'Asperges',       icon: '/icons/asperge.svg',  queryFr: 'asperge' },
    { id: 'pea',       name: 'Petits pois',    icon: '/icons/pea.png',      queryFr: 'petit pois' },
    { id: 'leek',      name: 'Poireaux',       icon: '/icons/oignon.svg',   queryFr: 'poireau' },
    { id: 'carrot',    name: 'Carottes',       icon: '/icons/carotte.svg',  queryFr: 'carotte' },
  ],
  summer: [
    { id: 'tomato',    name: 'Tomates',        icon: '/icons/tomate.svg',   queryFr: 'tomate' },
    { id: 'zucchini',  name: 'Courgettes',     icon: '/icons/courgette.svg',queryFr: 'courgette' },
    { id: 'eggplant',  name: 'Aubergines',     icon: '/icons/aubergine.svg',queryFr: 'aubergine' },
    { id: 'pepper',    name: 'Poivrons',       icon: '/icons/poivron.svg',  queryFr: 'poivron' },
    { id: 'cucumber',  name: 'Concombres',     icon: '/icons/concombre.svg',queryFr: 'concombre' },
    { id: 'bean',      name: 'Haricots verts', icon: '/icons/haricot.svg',  queryFr: 'haricot' },
  ],
  autumn: [
    { id: 'squash',    name: 'Courges',        icon: '/icons/courge.svg',   queryFr: 'courge' },
    { id: 'mushroom',  name: 'Champignons',    icon: '/icons/champignon.svg',queryFr: 'champignon' },
    { id: 'cabbage',   name: 'Choux',          icon: '/icons/choux.svg',    queryFr: 'chou' },
    { id: 'potato',    name: 'Pommes de terre',icon: '/icons/patate.svg',   queryFr: 'pomme de terre' },
    { id: 'red-kuri',  name: 'Potimarron',     icon: '/icons/potimarron.png',queryFr: 'potimarron' },
    { id: 'spinach',   name: 'Épinards',       icon: '/icons/epinard.svg',  queryFr: 'épinard' },
  ],
  winter: [
    { id: 'leek',      name: 'Poireaux',       icon: '/icons/oignon.svg',   queryFr: 'poireau' },
    { id: 'potato',    name: 'Pommes de terre',icon: '/icons/patate.svg',   queryFr: 'pomme de terre' },
    { id: 'carrot',    name: 'Carottes',       icon: '/icons/carotte.svg',  queryFr: 'carotte' },
    { id: 'cabbage',   name: 'Choux',          icon: '/icons/choux.svg',    queryFr: 'chou' },
    { id: 'beet',      name: 'Betteraves',     icon: '/icons/betterave.png',queryFr: 'betterave' },
    { id: 'mushroom',  name: 'Champignons',    icon: '/icons/champignon.svg',queryFr: 'champignon' },
  ],
};

// mars–mai → printemps, juin–août → été, sept–nov → automne, déc–fév → hiver
export const getCurrentSeason = () => {
  const month = new Date().getMonth(); // 0 = janvier
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
};

export const SEASON_LABELS = {
  spring: 'Printemps',
  summer: 'Été',
  autumn: 'Automne',
  winter: 'Hiver',
};

// Même borne que l'API : au-delà, la recherche est refusée.
export const RECIPE_QUERY_MAX_LENGTH = 60;
