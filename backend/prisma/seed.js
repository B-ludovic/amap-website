import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { BCRYPT_COST } from '../src/config/bcrypt.js';
import { assertLocalDatabase, drawAdminPassword } from './seedSafety.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  assertLocalDatabase(process.env.DATABASE_URL, process.env.NODE_ENV);

  console.log('🌱 Début du seed...');

  console.log('🧹 Nettoyage de la base...');
  await prisma.recipeProduct.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.shiftVolunteer.deleteMany();
  await prisma.shift.deleteMany();
  await prisma.newsletter.deleteMany();
  await prisma.producerInquiry.deleteMany();
  await prisma.weeklyPickup.deleteMany();
  await prisma.weeklyBasketItem.deleteMany();
  await prisma.weeklyBasket.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.subscriptionPause.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.subscriptionRequest.deleteMany();
  await prisma.extraContractRequest.deleteMany();
  await prisma.extraContractPayment.deleteMany();
  await prisma.extraContractOrderLine.deleteMany();
  await prisma.extraContractOrder.deleteMany();
  await prisma.extraContractSeason.deleteMany();
  await prisma.themeConfig.deleteMany();
  await prisma.product.deleteMany();
  // Les comptes avant les fiches : User.producerId est en Restrict.
  await prisma.user.deleteMany();
  // Les contrats viennent des migrations : on les garde, détachés de leur ferme.
  await prisma.extraContract.updateMany({ data: { producerId: null } });
  await prisma.producer.deleteMany();
  await prisma.pickupLocation.deleteMany();

  // === ADMIN ===
  console.log('👤 Création du compte admin...');

  const adminPassword = drawAdminPassword();
  const hashedPassword = await bcrypt.hash(adminPassword, BCRYPT_COST);

  await prisma.user.create({
    data: {
      email: 'admin@auxptitspois.fr',
      password: hashedPassword,
      firstName: 'Admin',
      lastName: 'Aux P\'tits Pois',
      phone: '06 01 02 03 04',
      role: 'ADMIN',
      emailVerified: true
    }
  });

  console.log('✅ Admin créé');

  // === POINT DE RETRAIT ===
  console.log('📍 Création du point de retrait...');

  await prisma.pickupLocation.create({
    data: {
      name: 'Paroisse Saint-François-de-Sales',
      address: '340 Avenue du Général De Gaulle',
      city: 'Clamart',
      postalCode: '92140',
      schedule: 'Chaque mercredi entre 18h15 et 19h15',
      instructions: '',
      isActive: true
    }
  });

  console.log('✅ Point de retrait créé');

  // === THÈMES SAISONNIERS ===
  console.log('🎨 Création des thèmes...');

  await prisma.themeConfig.createMany({
    data: [
      {
        season: 'SPRING',
        primaryColor: '#6b9d5a',
        secondaryColor: '#d4a574',
        accentColor: '#fb923c',
        backgroundColor: '#fafaf8',
        isActive: true
      },
      {
        season: 'SUMMER',
        primaryColor: '#fef08a',
        secondaryColor: '#fde047',
        accentColor: '#fb923c',
        backgroundColor: '#fffbeb',
        isActive: false
      },
      {
        season: 'AUTUMN',
        primaryColor: '#f4a460',
        secondaryColor: '#daa520',
        accentColor: '#cd853f',
        backgroundColor: '#fffaf0',
        isActive: false
      },
      {
        season: 'WINTER',
        primaryColor: '#a5b4fc',
        secondaryColor: '#818cf8',
        accentColor: '#6366f1',
        backgroundColor: '#eef2ff',
        isActive: false
      }
    ]
  });

  console.log('✅ Thèmes créés');

  console.log('');
  console.log('🎉 Seed terminé avec succès !');
  console.log('');
  console.log(`📧 Compte admin : admin@auxptitspois.fr / ${adminPassword}`);
  console.log('   (mot de passe tiré pour ce seed, affiché une seule fois)');
  console.log('');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error('❌ Erreur lors du seed:', e);
    await prisma.$disconnect();
    process.exit(1);
  });
