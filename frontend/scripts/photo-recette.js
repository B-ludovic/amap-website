/* Photo d'une recette : npm run photo:recette -- photo.jpg 12 [--remplacer]
   Redressée selon l'orientation du téléphone, recadrée au cadre de la fiche,
   convertie en WebP, sans aucune métadonnée (position GPS comprise), écrite
   sous le numéro de la recette. Le site la sert telle quelle, sans optimiseur. */

import { access, mkdir, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

export const LARGEUR = 1200;
export const HAUTEUR = 900;
const QUALITE = 80;
const MAX_RECIPE_ID = 2147483647;

const USAGE = 'Usage : npm run photo:recette -- <photo> <numéro de la recette> [--remplacer]';

export const cheminPhoto = (numero) => fileURLToPath(new URL(`../public/images/recettes/${numero}.webp`, import.meta.url));

export function lireArguments(args) {
  const remplacer = args.includes('--remplacer');
  const [source, numero, ...reste] = args.filter((arg) => arg !== '--remplacer');

  if (!source || !numero || reste.length > 0) throw new Error(USAGE);
  if (!/^[1-9]\d*$/.test(numero) || Number(numero) > MAX_RECIPE_ID) {
    throw new Error(`Numéro de recette invalide : « ${numero} ». ${USAGE}`);
  }
  if (['.heic', '.heif'].includes(extname(source).toLowerCase())) {
    throw new Error('Photo HEIC : ouvrez-la dans Aperçu, Fichier > Exporter, format JPEG, puis relancez avec le fichier exporté.');
  }
  return { source, numero, remplacer };
}

// sharp n'écrit aucune métadonnée sans withMetadata : l'orientation est appliquée aux pixels, puis oubliée.
export async function convertirPhoto(source) {
  let infos;
  try {
    infos = await sharp(source).metadata();
  } catch {
    throw new Error(`Image illisible : ${source}. Formats acceptés : JPEG, PNG, WebP.`);
  }
  // Orientations 5 à 8 : la photo est couchée dans le fichier, debout à l'écran.
  const [largeur, hauteur] = infos.orientation >= 5 ? [infos.height, infos.width] : [infos.width, infos.height];

  const contenu = await sharp(source)
    .rotate()
    .resize(LARGEUR, HAUTEUR, { fit: 'cover', position: sharp.strategy.attention })
    .webp({ quality: QUALITE })
    .toBuffer();
  return { contenu, largeur, hauteur, petite: largeur < LARGEUR || hauteur < HAUTEUR };
}

async function existe(chemin) {
  try {
    await access(chemin);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const { source, numero, remplacer } = lireArguments(process.argv.slice(2));
  const cible = cheminPhoto(numero);

  if (!remplacer && await existe(cible)) {
    throw new Error(`La recette n° ${numero} a déjà sa photo. Ajoutez --remplacer pour l'écraser.`);
  }

  const { contenu, petite, largeur, hauteur } = await convertirPhoto(source);
  await mkdir(new URL('../public/images/recettes/', import.meta.url), { recursive: true });
  await writeFile(cible, contenu);

  console.log(`Écrit : public/images/recettes/${numero}.webp (${LARGEUR} × ${HAUTEUR}, ${Math.round(contenu.length / 1024)} Ko).`);
  if (petite) console.log(`Attention : la photo d'origine ne fait que ${largeur} × ${hauteur}, elle a été agrandie et paraîtra floue.`);
  console.log(`Ensuite : commitez et déployez le site, puis cochez « Photo en ligne » sur la recette n° ${numero}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((erreur) => {
    console.error(erreur.message);
    process.exitCode = 1;
  });
}
