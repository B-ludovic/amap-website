/* Un aller-retour HTTP sans serveur, pour appeler un contrôleur à la main. */

export function reponseFactice() {
  const res = {
    statutHttp: 200,
    corps: null,
    cookies: {},
    entetes: {},
    status(code) { this.statutHttp = code; return this; },
    json(payload) { this.corps = payload; return this; },
    // Réponses fichier (CSV) : en-têtes posés puis corps brut.
    setHeader(nom, valeur) { this.entetes[nom] = valeur; return this; },
    send(payload) { this.corps = payload; return this; },
    // Les contrôleurs d'authentification posent et retirent le cookie de session.
    cookie(nom, valeur) { this.cookies[nom] = valeur; return this; },
    clearCookie(nom) { delete this.cookies[nom]; return this; },
  };

  return res;
}

/* Le piège d'asyncHandler : il enveloppe l'appel dans
   `Promise.resolve(fn(...)).catch(next)` et ne rend pas cette promesse. La
   fonction qu'il produit retourne donc undefined, et un `await` posé dessus
   rend la main avant que le contrôleur ait touché à quoi que ce soit — les
   assertions passeraient alors sur une réponse encore vide.

   On n'attend donc pas le retour de l'appel mais son effet : la première des
   sorties possibles, res.json ou res.send pour une réponse, next pour une erreur. Le
   délai de garde évite qu'un contrôleur qui ne fait ni l'un ni l'autre fige la
   suite au lieu d'échouer. */
export async function appeler(controleur, req = {}, { delaiMs = 2000 } = {}) {
  const res = reponseFactice();
  let erreur = null;

  await new Promise((resolve, reject) => {
    const minuterie = setTimeout(
      () => reject(new Error('Le contrôleur n\'a ni répondu ni signalé d\'erreur')),
      delaiMs
    );
    const terminer = () => { clearTimeout(minuterie); resolve(); };

    const json = res.json.bind(res);
    res.json = (payload) => { const sortie = json(payload); terminer(); return sortie; };
    const send = res.send.bind(res);
    res.send = (payload) => { const sortie = send(payload); terminer(); return sortie; };

    controleur(req, res, (err) => { erreur = err; terminer(); });
  });

  return {
    erreur,
    statut: erreur ? erreur.statusCode : res.statutHttp,
    corps: res.corps,
    entetes: res.entetes,
    message: erreur ? erreur.message : res.corps?.message,
  };
}
