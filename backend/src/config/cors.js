/* CORS : les pages autorisées à lire les réponses de l'API, cookie compris.
   Frontend sur Vercel, backend sur Render ; FRONTEND_URL posée sur Render
   (https://auxptitspois.fr). Une URL Vercel de prévisualisation s'ajoute ici.
   localhost hors production seulement. */
const ORIGINES_DU_SITE = ['https://auxptitspois.fr', 'https://www.auxptitspois.fr'];
const ORIGINES_LOCALES = ['http://localhost:3000', 'http://localhost:3001'];

export function originesAutorisees(env = process.env) {
  return [
    ...(env.NODE_ENV === 'production' ? [] : ORIGINES_LOCALES),
    env.FRONTEND_URL,
    ...ORIGINES_DU_SITE,
  ].filter(Boolean);
}

export function optionsCors(env = process.env) {
  const origines = originesAutorisees(env);

  return {
    origin: (origin, callback) => {
      // Requête sans Origin : appel serveur à serveur (composants serveur Next,
      // health check Render, Postman). Ce n'est pas un navigateur, CORS ne
      // s'applique pas — on laisse passer sans en-tête d'autorisation.
      if (!origin) {
        return callback(null, false);
      }
      // Refuser, ce n'est pas planter : callback(null, false) n'ajoute aucun
      // en-tête CORS, le navigateur bloque donc la lecture de la réponse. Lever
      // une Error ferait répondre 500 à tout le monde, y compris aux clients
      // non-navigateur. La protection CSRF, elle, tient au cookie SameSite=Lax.
      callback(null, origines.includes(origin));
    },
    credentials: true,
  };
}
