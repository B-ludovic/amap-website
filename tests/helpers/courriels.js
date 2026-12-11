/* La boîte de Mailpit, lue par son API : un parcours y retrouve le courriel que
   l'API vient d'envoyer. */

const BOITE = 'http://127.0.0.1:8025/api/v1';

const lire = async (chemin) => (await fetch(`${BOITE}${chemin}`)).json();

// Le courriel adressé à `a` dont l'objet contient `objet`, en entier ; attendu jusqu'à `delai` ms.
export async function attendreCourriel({ a, objet, delai = 10_000 }) {
  const recherche = new URLSearchParams({ query: `to:"${a}" subject:"${objet}"` });
  const fin = Date.now() + delai;
  do {
    const { messages } = await lire(`/search?${recherche}`);
    if (messages.length > 0) return lire(`/message/${messages[0].ID}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  } while (Date.now() < fin);
  throw new Error(`Aucun courriel « ${objet} » pour ${a} en ${delai} ms.`);
}
