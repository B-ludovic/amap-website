/**
 * Charge une saison de contrat œufs ou épicerie depuis un fichier local, en brouillon.
 * Usage : node prisma/import-extra-contract-season.js <fichier.json> [--dates AAAA-MM-JJ,…] [--libelle "…"] [--ferme <id>]
 * Le fichier recopie le contrat d'un producteur : il reste hors du dépôt (mocks/).
 * Base de cette machine seulement. Sans --ferme, la fiche est cherchée au nom du producteur.
 */

import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { assertLocalDatabase } from './seedSafety.js';
import { EXTRA_CONTRACTS } from '../src/config/extraContracts.js';
import { parisMidnight } from '../src/utils/parisDate.js';
import {
  ExtraContractSeasonSchema,
  ExtraContractDateSchema,
  ExtraContractProductSchema,
} from '../src/utils/validation.schemas.js';

const SaisonSansFerme = ExtraContractSeasonSchema.omit({ producerId: true });

const premierDefaut = (resultat, ou) => {
  if (!resultat.success) throw new Error(`${ou} : ${resultat.error.issues[0].message}`);
  return resultat.data;
};

/* Fichier attendu : { kind, producer: { name }, dates: [jour], payment: { chequePayee,
   chequeCounts: [n] }, families: [{ name, products: [{ label, description, unitPriceCents }] }] }.
   Passe par les schémas de l'API : rien n'entre que l'écran admin refuserait. */
export function seasonFromFile(contenu, { dates, label } = {}) {
  const jours = dates ?? contenu.dates ?? [];
  if (!jours.length) throw new Error('Aucune date de livraison');
  jours.forEach((date, i) => premierDefaut(ExtraContractDateSchema.safeParse({ date }), `Date ${i + 1}`));
  if (new Set(jours).size !== jours.length) throw new Error('Une date de livraison est en double');

  const kind = contenu.kind;
  const annee = [...jours].sort()[0].slice(0, 4);
  const saison = premierDefaut(SaisonSansFerme.safeParse({
    kind,
    label: label ?? `${EXTRA_CONTRACTS[kind]?.label ?? kind} ${annee}`,
    maxPaymentCount: Math.max(...(contenu.payment?.chequeCounts ?? [1])),
    chequePayee: contenu.payment?.chequePayee,
  }), 'Saison');

  const products = (contenu.families ?? []).flatMap((famille) => (famille.products ?? []).map((produit) => ({
    family: famille.name,
    ...produit,
  }))).map((produit, position) => ({
    ...premierDefaut(ExtraContractProductSchema.safeParse(produit), `Produit ${position + 1} (${produit.label ?? 'sans libellé'})`),
    position,
  }));
  if (!products.length) throw new Error('Aucun produit');

  return { ...saison, producerName: contenu.producer?.name ?? null, dates: jours, products };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { dates: { type: 'string' }, libelle: { type: 'string' }, ferme: { type: 'string' } },
  });
  if (positionals.length !== 1) throw new Error('Usage : node prisma/import-extra-contract-season.js <fichier.json> [--dates …] [--libelle …] [--ferme <id>]');

  assertLocalDatabase(process.env.DATABASE_URL, process.env.NODE_ENV);

  const contenu = JSON.parse(await readFile(positionals[0], 'utf8'));
  const { producerName, dates, products, ...saison } = seasonFromFile(contenu, {
    dates: values.dates?.split(',').map((jour) => jour.trim()),
    label: values.libelle,
  });

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const ferme = values.ferme
      ? await prisma.producer.findUnique({ where: { id: values.ferme }, select: { id: true, name: true } })
      : await prisma.producer.findFirst({
        where: { name: { equals: producerName ?? '', mode: 'insensitive' } },
        select: { id: true, name: true },
      });
    if (!ferme) {
      throw new Error(`Aucune fiche ferme ${values.ferme ? `d'id ${values.ferme}` : `« ${producerName} »`} : créez-la dans l'admin, ou passez --ferme <id>`);
    }

    const doublon = await prisma.extraContractSeason.findFirst({ where: { kind: saison.kind, label: saison.label }, select: { id: true } });
    if (doublon) throw new Error(`La saison « ${saison.label} » existe déjà (${doublon.id})`);

    const contrat = await prisma.extraContract.findUnique({ where: { legacyKind: saison.kind }, select: { id: true } });
    if (!contrat) throw new Error(`Aucun contrat pour la sorte ${saison.kind} : la base a-t-elle toutes ses migrations ?`);

    const creee = await prisma.extraContractSeason.create({
      data: {
        ...saison,
        contractId: contrat.id,
        producerId: ferme.id,
        dates: { create: dates.map((jour) => ({ date: parisMidnight(jour) })) },
        products: { create: products },
      },
    });

    console.log(`Saison « ${creee.label} » (${creee.id}) créée en brouillon pour ${ferme.name} : ${dates.length} dates, ${products.length} produits.`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((erreur) => {
    console.error(erreur.message);
    process.exit(1);
  });
}
