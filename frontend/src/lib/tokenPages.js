/* Pages ouvertes depuis un lien d'email : leur adresse porte un jeton
   (?token=, /:token, ?u=&t=) qui ne doit sortir ni vers Google Analytics ni en
   référent. Écrites au format des sources de next.config. */
export const TOKEN_PAGE_SOURCES = [
  '/auth/reset-password',
  '/auth/confirm-email/:token',
  '/auth/confirm-email-change/:token',
  '/desabonnement',
];

const TOKEN_PAGE = new RegExp(
  `^(${TOKEN_PAGE_SOURCES.map((source) => source.replace(':token', '[^/]+')).join('|')})$`,
);

export function isTokenPage(pathname) {
  return TOKEN_PAGE.test(pathname);
}
