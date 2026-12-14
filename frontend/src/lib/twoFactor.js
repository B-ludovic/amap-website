// Seul un ADMIN l'active ; un compte rétrogradé qui l'a encore doit pouvoir la retirer.
export const carteDoubleAuthVisible = (user) => user?.role === 'ADMIN' || Boolean(user?.totpEnabledAt);

// Clé à recopier à la main : par blocs de quatre, comme l'affichent les applications.
export const formatSecret = (secret) => String(secret ?? '').replace(/(.{4})(?=.)/g, '$1 ');

// Six chiffres au plus : un code collé avec ses espaces garde ce qui compte.
export const codeSaisi = (value) => String(value ?? '').replace(/\D/g, '').slice(0, 6);

export const fichierCodesSecours = (codes, email) => [
  'Aux P\'tits Pois — codes de secours de la double authentification',
  `Compte : ${email}`,
  '',
  ...codes,
  '',
  'Chacun sert une fois, à la place du code de l\'application.',
  '',
].join('\n');
