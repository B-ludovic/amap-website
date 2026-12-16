/* Photo d'une recette : le script qui la prépare, et les fichiers déposés. */

import { describe, it, expect } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { HAUTEUR, LARGEUR, cheminPhoto, convertirPhoto, lireArguments } from '../../scripts/photo-recette.js';

const ROUGE = { r: 200, g: 0, b: 0 };
const BLEU = { r: 0, g: 0, b: 200 };

const aplat = (width, height, background) => sharp({ create: { width, height, channels: 3, background } });

// 900 × 1200 dans le fichier, moitié haute rouge, prise téléphone couché (orientation 6).
async function photoDeTelephone() {
  const haut = await aplat(900, 600, ROUGE).png().toBuffer();
  return aplat(900, 1200, BLEU)
    .composite([{ input: haut, top: 0, left: 0 }])
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Copyright: 'Essai' }, IFD3: { GPSLatitudeRef: 'N', GPSLongitudeRef: 'E' } })
    .toBuffer();
}

async function pixel(image, x, y) {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return { r: data[i], g: data[i + 1], b: data[i + 2] };
}

const dominante = ({ r, b }) => (r > b ? 'rouge' : 'bleu');

describe('Arguments du script', () => {
  it('lit la photo, le numéro et --remplacer à n\'importe quelle place', () => {
    expect(lireArguments(['photo.jpg', '12'])).toEqual({ source: 'photo.jpg', numero: '12', remplacer: false });
    expect(lireArguments(['--remplacer', 'photo.jpg', '12'])).toEqual({ source: 'photo.jpg', numero: '12', remplacer: true });
  });

  it.each([
    [[], /^Usage/],
    [['photo.jpg'], /^Usage/],
    [['photo.jpg', '12', 'en trop'], /^Usage/],
    [['photo.jpg', '012'], /^Numéro de recette invalide : « 012 »/],
    [['photo.jpg', 'douze'], /^Numéro de recette invalide/],
    [['photo.jpg', '2147483648'], /^Numéro de recette invalide/],
    [['IMG_0042.HEIC', '12'], /^Photo HEIC : ouvrez-la dans Aperçu/],
  ])('refuse %j', (args, message) => {
    expect(() => lireArguments(args)).toThrow(message);
  });

  it('écrit sous le numéro, dans les images publiques des recettes', () => {
    expect(cheminPhoto('12').endsWith('/frontend/public/images/recettes/12.webp')).toBe(true);
  });
});

describe('Conversion', () => {
  it('redresse la photo, la recadre au cadre de la fiche et la passe en WebP', async () => {
    const entree = await photoDeTelephone();
    const { contenu, largeur, hauteur, petite } = await convertirPhoto(entree);

    const sortie = await sharp(contenu).metadata();
    expect(sortie).toMatchObject({ format: 'webp', width: LARGEUR, height: HAUTEUR });
    expect({ largeur, hauteur, petite }).toEqual({ largeur: 1200, hauteur: 900, petite: false });
    // Tournée d'un quart de tour : le haut rouge du fichier passe à droite.
    expect(dominante(await pixel(contenu, 900, 450))).toBe('rouge');
    expect(dominante(await pixel(contenu, 300, 450))).toBe('bleu');
  });

  it('recadre une photo en hauteur au lieu de la loger dans le cadre', async () => {
    const { contenu } = await convertirPhoto(await aplat(900, 1600, BLEU).jpeg().toBuffer());

    expect(await sharp(contenu).metadata()).toMatchObject({ width: LARGEUR, height: HAUTEUR });
  });

  it('efface toutes les métadonnées, position GPS comprise', async () => {
    const entree = await photoDeTelephone();
    expect(await sharp(entree).metadata()).toMatchObject({ orientation: 6, exif: expect.any(Buffer) });

    const sortie = await sharp((await convertirPhoto(entree)).contenu).metadata();
    expect(sortie.exif).toBeUndefined();
    expect(sortie.orientation).toBeUndefined();
  });

  it('agrandit une petite photo au cadre, et le signale', async () => {
    const { contenu, petite, largeur, hauteur } = await convertirPhoto(await aplat(400, 300, ROUGE).jpeg().toBuffer());

    expect(await sharp(contenu).metadata()).toMatchObject({ width: LARGEUR, height: HAUTEUR });
    expect({ petite, largeur, hauteur }).toEqual({ petite: true, largeur: 400, hauteur: 300 });
    expect((await convertirPhoto(await aplat(1600, 800, ROUGE).jpeg().toBuffer())).petite).toBe(true);
  });

  it('refuse ce qui n\'est pas une image', async () => {
    await expect(convertirPhoto(Buffer.from('pas une image'))).rejects.toThrow(/^Image illisible/);
  });
});

describe('Photos déposées', () => {
  const dossier = fileURLToPath(new URL('../../public/images/recettes/', import.meta.url));
  const fichiers = existsSync(dossier) ? readdirSync(dossier).filter((nom) => !nom.startsWith('.')) : [];

  it.each(fichiers.length ? fichiers : ['(aucune)'])('%s sort du script : nom, format, cadre, sans métadonnée', async (nom) => {
    if (nom === '(aucune)') return;
    expect(nom).toMatch(/^[1-9]\d*\.webp$/);
    const infos = await sharp(`${dossier}${nom}`).metadata();
    expect(infos).toMatchObject({ format: 'webp', width: LARGEUR, height: HAUTEUR });
    expect(infos.exif).toBeUndefined();
  });
});
