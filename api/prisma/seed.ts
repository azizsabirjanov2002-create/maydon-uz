import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import 'dotenv/config';
import { Password, Phone } from '../src/shared/validation.js';

const prisma = new PrismaClient();

const SPORTS = [
  ['football', 'Football', 'Футбол', 'Futbol'],
  ['basketball', 'Basketball', 'Баскетбол', 'Basketbol'],
  ['volleyball', 'Volleyball', 'Волейбол', 'Voleybol'],
  ['tennis', 'Tennis', 'Теннис', 'Tennis'],
  ['badminton', 'Badminton', 'Бадминтон', 'Badminton'],
  ['table-tennis', 'Table tennis', 'Настольный теннис', 'Stol tennisi'],
] as const;

async function seedAdmin() {
  const { ADMIN_PHONE, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_PHONE || !ADMIN_PASSWORD) {
    console.log('Admin: skipped. Set ADMIN_PHONE and ADMIN_PASSWORD to create one.');
    return;
  }
  const phone = Phone.parse(ADMIN_PHONE);
  const password = Password.min(12).parse(ADMIN_PASSWORD);
  if (await prisma.admin.findUnique({ where: { phone } })) {
    console.log('Admin: already exists, left as is.');
    return;
  }
  await prisma.admin.create({ data: { phone, passwordHash: await bcrypt.hash(password, 12) } });
  console.log(`Admin: created ${phone}`);
}

async function seedDemo() {
  if (process.env.SEED_DEMO !== 'true') return;
  if (process.env.NODE_ENV === 'production') throw new Error('SEED_DEMO is not allowed in production');
  const phone = '+998900000001';
  if (await prisma.owner.findUnique({ where: { phone } })) {
    console.log('Demo: already exists, left as is.');
    return;
  }
  const password = randomBytes(9).toString('base64url');
  const sport = async (slug: string) => (await prisma.sportCategory.findUniqueOrThrow({ where: { slug } })).id;
  const week = (openMinute: number, closeMinute: number) => ({
    create: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, openMinute, closeMinute })),
  });
  await prisma.owner.create({
    data: {
      fullName: 'Demo Owner',
      phone,
      passwordHash: await bcrypt.hash(password, 12),
      venues: {
        create: [
          {
            name: 'Registon Arena',
            description: 'Two artificial pitches and a hall. Demo data, not a real venue.',
            address: 'Demo street 1',
            city: 'Samarkand',
            lat: 39.6547,
            lng: 66.9758,
            status: 'APPROVED',
            isActive: true,
            fields: {
              create: [
                { name: 'Pitch 1', pricePerHour: 200_000, coverageType: 'ARTIFICIAL', hasLighting: true, hasShower: true, hasParking: true, sportCategoryId: await sport('football'), schedules: week(480, 1380) },
                { name: 'Pitch 2', pricePerHour: 160_000, coverageType: 'ARTIFICIAL', hasLighting: true, hasParking: true, sportCategoryId: await sport('football'), schedules: week(480, 1380) },
                { name: 'Hall', pricePerHour: 150_000, coverageType: 'PARQUET', hasLighting: true, hasLockerRoom: true, hasShower: true, sportCategoryId: await sport('basketball'), schedules: week(540, 1320) },
              ],
            },
          },
          {
            name: 'Afrosiyob Courts',
            description: 'Open-air courts near the park. Demo data, not a real venue.',
            address: 'Demo street 24',
            city: 'Samarkand',
            lat: 39.6702,
            lng: 66.9903,
            status: 'APPROVED',
            isActive: true,
            fields: {
              create: [
                { name: 'Court A', pricePerHour: 120_000, coverageType: 'CONCRETE', hasLighting: true, sportCategoryId: await sport('tennis'), schedules: week(420, 1260) },
                { name: 'Mini pitch', pricePerHour: 110_000, coverageType: 'GRASS', sportCategoryId: await sport('football'), schedules: week(480, 1260) },
                { name: 'Beach court', pricePerHour: 90_000, coverageType: 'SAND', sportCategoryId: await sport('volleyball'), schedules: week(480, 1260) },
              ],
            },
          },
        ],
      },
    },
  });
  console.log(`Demo: owner ${phone}, password ${password} (shown once)`);
}

async function main() {
  for (const [i, [slug, nameEn, nameRu, nameUz]] of SPORTS.entries()) {
    await prisma.sportCategory.upsert({
      where: { slug },
      create: { slug, nameEn, nameRu, nameUz, sortOrder: i },
      update: {},
    });
  }
  console.log(`Sports: ${SPORTS.length} ready`);
  await seedAdmin();
  await seedDemo();
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
