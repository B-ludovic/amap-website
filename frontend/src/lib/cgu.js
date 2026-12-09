// Lisibles avant d'accepter : le texte à accepter et les mentions légales.
const READABLE = ['/cgu', '/mentions-legales'];

// false seulement quand l'API le dit : un compte encore en chargement n'est pas arrêté.
export const needsCguAcceptance = (user, pathname) =>
  user?.cguAccepted === false && !READABLE.some((path) => pathname === path || pathname.startsWith(`${path}/`));
