import { HttpError } from './httpErrors.js';

/* Levé quand le client coupe la connexion avant la fin de la réponse.
   Le 'close' de res, pas celui de req, qui part dès la requête lue.
   499 : le code de nginx pour une requête abandonnée par son client. */
export function signalDAbandon(res) {
  const controleur = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) {
      controleur.abort(new HttpError('Connexion fermée par le client avant la fin de la réponse.', 499));
    }
  });
  return controleur.signal;
}
